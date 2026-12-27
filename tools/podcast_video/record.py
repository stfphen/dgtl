"""Record a live web page as frames for the long-form video, one step of the page's own clock at a time.

    python3 tools/podcast_video/record.py <jobs.json> <out folder> [name ...]

A job is {"name", "url", "seconds", "warm", "before": [actions], "during": [[second, action], ...]}.
An action is ["click", css or text], ["tap", x, y], ["wait", seconds], ["scroll", y], ["glide", y, seconds] or ["js", code].
Playwright's fake clock drives timers, dates and animation frames, and CSS animations are stepped to match, so a
clip is smooth however busy the computer is. "stir": true nudges the pointer, for a page that notices when nobody is there. Sound is off. Nothing is typed into a page and no form is sent.
"""
import asyncio
import json
import sys
from pathlib import Path

from playwright.async_api import async_playwright

FPS, SIZE = 30, {"width": 1600, "height": 900}

# CSS animations and transitions run on the browser's clock, not the page's: hold each one and move it by hand.
HOLD = """(ms) => { for (const a of document.getAnimations()) { try {
  if (a.__t === undefined) { a.__t = a.currentTime || 0; a.pause(); }
  a.__t += ms; a.currentTime = a.__t;
  const end = a.effect && a.effect.getComputedTiming().endTime;
  if (a.__t >= end) a.finish();
} catch (e) {} } }"""

# A control by selector, or by its label or words whatever their case.
CLICK = """(what) => {
  const say = (e) => [e.getAttribute('aria-label'), e.innerText].map((s) => (s || '').trim().replace(/\\s+/g, ' ').toLowerCase());
  const seen = (e) => e.getClientRects().length > 0, all = [...document.querySelectorAll('button, a, [role=button], [role=tab], label')].filter(seen);
  const w = what.toLowerCase();
  const e = /^[#.[]/.test(what) ? document.querySelector(what) : all.find((x) => say(x).includes(w)) || all.find((x) => say(x).some((s) => s.startsWith(w)));
  if (!e) return false;
  e.click();
  return true;
}"""


async def act(page, action):
    kind, *rest = action
    if kind == "click":
        if not await page.evaluate(CLICK, rest[0]):
            print(f"   nothing to click called {rest[0]!r}", flush=True)
    elif kind == "tap":
        await page.mouse.click(rest[0], rest[1])
    elif kind == "scroll":
        await page.evaluate("y => scrollTo(0, y)", rest[0])
    elif kind == "js":
        await page.evaluate(rest[0])
    elif kind == "wait":
        await run(page, rest[0])


async def run(page, seconds, stir=False):
    for n in range(round(seconds * 10)):
        if stir and n % 10 == 0:
            await page.mouse.move(1400 + n % 20, 40)
        await page.clock.run_for(100)
        await page.evaluate(HOLD, 100)


async def record(browser, job, out):
    context = await browser.new_context(viewport=SIZE, device_scale_factor=1)
    page = await context.new_page()
    await page.clock.install()
    await page.goto(job["url"], wait_until="load", timeout=45000)
    await page.wait_for_timeout(1500)                    # real time, for fonts and pictures to arrive
    await run(page, job.get("warm", 4), job.get("stir"))
    for action in job.get("before", []):
        await act(page, action)
    folder = out / job["name"]
    folder.mkdir(parents=True, exist_ok=True)
    due, glide = sorted(job.get("during", []), key=lambda d: d[0]), None
    count = round(job["seconds"] * FPS)
    for n in range(count):
        t = n / FPS
        while due and due[0][0] <= t:
            _, action = due.pop(0)
            if action[0] == "glide":
                glide = (t, await page.evaluate("scrollY"), action[1], action[2])
            else:
                await act(page, action)
        if glide:
            p = min(1, (t - glide[0]) / glide[3])
            p = 4 * p ** 3 if p < 0.5 else 1 - (-2 * p + 2) ** 3 / 2
            await page.evaluate("y => scrollTo({top: y, behavior: 'instant'})", glide[1] + (glide[2] - glide[1]) * p)
        if job.get("stir") and n % 30 == 0:
            await page.mouse.move(1400 + n % 60 // 3, 40)
        step = round((n + 1) * 1000 / FPS) - round(n * 1000 / FPS)      # the clock takes whole milliseconds
        await page.clock.run_for(step)
        await page.evaluate(HOLD, step)
        await page.screenshot(path=folder / f"{n:04d}.jpg", type="jpeg", quality=88, timeout=20000)
    await context.close()
    print(f"{job['name']}: {count} frames", flush=True)


async def main():
    jobs, out, only = json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2]), sys.argv[3:]
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"])
        gate = asyncio.Semaphore(3)

        async def one(job):
            async with gate:
                try:
                    await record(browser, job, out)
                except Exception as e:  # noqa: BLE001  (one page failing should not lose the others)
                    print(f"{job['name']}: FAILED {str(e)[:200]}", flush=True)
        await asyncio.gather(*[one(j) for j in jobs if not only or j["name"] in only])
        await browser.close()


asyncio.run(main())
