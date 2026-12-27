#!/usr/bin/env python3
"""Mixes one episode. Run by podcast.py with a Python that has numpy:  podcast_mix.py plan.json report.json

The voices come as takes: one recording holds several lines. Each take is cut between lines at its quietest point, every
line is brought to the same level, the pauses the voices left are kept unless they drag, and an interruption really does
start before the other voice has finished. Music and background sound sit under that and step back while somebody talks.

A sound in tools/podcast_sound.json may set how it is staged: "lead" (seconds it is heard before the voice), "alone" and
"under" (LUFS in a gap and beneath a voice), "in" (seconds to fade up), and where it sits: "wide" (0 to 1) spreads a steady
sound such as rain across both ears, "pan" ([-0.8, 0.8], left to right) moves one past. Without them it is a quiet place
under the line."""
import json
import subprocess
import sys

import numpy as np

RATE = 44100
SPEECH = -20.0                     # dB, the level every line is brought to before mastering
BREAK, OPEN, UNDER, ROOM = -20.0, -30.0, -38.0, -33.0      # LUFS: music alone, a bed in a pause, a bed under speech, background sound
db = lambda v: 10 ** (v / 20)


def decode(path, channels, filters):
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-af", filters, "-ac", str(channels), "-ar", str(RATE), "-f", "f32le", "-"],
                       capture_output=True, check=True)
    return np.frombuffer(r.stdout, np.float32).reshape(-1, channels).copy()


def loudness(path, filters):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", f"{filters},ebur128", "-f", "null", "-"], capture_output=True, text=True, check=True)
    return float(r.stderr.rsplit("I:", 1)[1].split("LUFS")[0])


def envelope(x, hop=441):
    """RMS in dB for every 10 ms."""
    n = len(x) // hop
    return 20 * np.log10(np.sqrt((x[:n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-7)


def fade(n):
    return 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, max(1, n)))


def cut_take(x, windows):
    """[(start, end)] in samples for each line. windows are (last word ends, next word starts) in seconds between lines."""
    env = envelope(x)
    floor = np.percentile(env, 95) - 38
    marks = [0]
    for a, b in windows:
        # The listener's word times can be a third of a second out, so look wider and take the real silence:
        # the longest quiet stretch, marked down the further it is from where the words were heard to part.
        lo, hi = max(int((min(a, b) - 0.4) * 100), marks[-1] // 441 + 5), int((max(a, b) + 0.4) * 100)
        quiet = np.flatnonzero(np.diff(np.concatenate([[0], env[lo:hi] < floor, [0]]))).reshape(-1, 2) + lo
        best = max(quiet, key=lambda r: r[1] - r[0] - 0.6 * max(0, a * 100 - r[1], r[0] - b * 100), default=None)
        if best is None:
            best = [lo + int(np.convolve(env[lo:hi], np.ones(4) / 4, "same").argmin())] * 2
        marks.append(int(best[0] + best[1]) // 2 * 441)
    marks.append(len(x))
    out = []
    for a, b in zip(marks, marks[1:]):
        loud = np.flatnonzero(env[a // 441:b // 441] > floor)
        if not len(loud):
            raise SystemExit("a line in this take is silent")
        out.append((max(a, a + (loud[0] - 4) * 441), min(b, a + (loud[-1] + 9) * 441)))
    return out


def bed(x, loop, length):
    """length samples of a bed, looped with a crossfade so the join is not heard."""
    part = x[int(loop[0] * RATE):int(loop[1] * RATE)]
    if len(part) >= length:
        return part[:length].copy()
    over, out = int(3 * RATE), np.zeros((length, 2), np.float32)
    at, step = 0, len(part) - over
    up = fade(over)[:, None]
    while at < length:
        p = part.copy()
        if at:
            p[:over] *= up
        p[-over:] *= up[::-1]
        n = min(len(p), length - at)
        out[at:at + n] += p[:n]
        at += step
    return out


def staged(x, c):
    """A sound placed in the stereo field. Both ears added together give back the original, so a phone speaker loses nothing."""
    if c.get("pan"):
        angle = (np.linspace(*c["pan"], len(x)) + 1) * np.pi / 4
        return (x.mean(1)[:, None] * np.stack([np.cos(angle), np.sin(angle)], 1) * 2 ** 0.5).astype(np.float32)
    if c.get("wide"):
        side = x[::-1].mean(1)[:, None] * c["wide"] * np.array([1, -1], np.float32)       # the same rain, backwards: alike, never in step
        return ((x + side) / (1 + c["wide"] ** 2) ** 0.5).astype(np.float32)
    return x.copy()


def main(plan_path, report_path):
    plan = json.load(open(plan_path, encoding="utf-8"))
    kit, lines = plan["kit"], plan["lines"]
    shape = {k: ("acompressor=threshold=-26dB:ratio=3:attack=30:release=400" if v["kind"] == "bed" else "anull") for k, v in kit.items()}
    sound = {k: decode(v["path"], 2, shape[k]) for k, v in kit.items()}
    level = {k: loudness(v["path"], shape[k]) for k, v in kit.items()}

    parts, spans = {}, {}
    for name, take in plan["takes"].items():
        x = decode(take["path"], 1, "highpass=f=75,acompressor=threshold=-24dB:ratio=2.2:attack=6:release=140")[:, 0]
        parts[name], spans[name] = x, cut_take(x, take["windows"])

    # Where everything starts.
    voices, music, now, report = [], [], 0.4, []
    bed_on = None
    def end_bed(at):
        nonlocal bed_on
        if bed_on:
            music.append(("bed", bed_on[0], bed_on[1], at))
        bed_on = None
    for i, line in enumerate(lines):
        x, (a, b) = parts[line["take"]], spans[line["take"]][line["index"]]
        clip = x[a:b].copy()
        env = envelope(clip)
        active = env[env > np.percentile(env, 95) - 25]
        clip *= db(np.clip(SPEECH - 10 * np.log10((10 ** (active / 10)).mean()), -14, 14))
        n = min(330, len(clip) // 4)
        clip[:n] *= fade(n)
        clip[-n:] *= fade(n)[::-1]
        cue = line.get("cue") or {}
        same_take = i and lines[i - 1]["take"] == line["take"]
        natural = (a - spans[line["take"]][line["index"] - 1][1]) / RATE if same_take else 0.6
        if i == 0:
            start = now
        elif cue.get("break"):
            c = kit[cue["break"]]
            top = now - c["lead"]
            start = top + c["voiceAt"]
            end_bed(top + 1.0)
            music.append(("break", cue["break"], top, start))
        elif line.get("pause") is not None:
            start = now + line["pause"]
        elif line.get("over"):
            start = max(now - line["over"], voices[-1][0] + 0.35)
        elif line["opens"]:
            start = now + 0.9
        else:
            start = now + float(np.clip(natural, 0.04, 0.55))
        if cue.get("sound"):
            lead = kit[cue["sound"]].get("lead", 1.2)
            start = max(start, now + lead + 0.1) if i else max(2.6, lead)
            music.append(("sound", cue["sound"], max(0, start - lead) if i else 0, None))
        if cue.get("bed"):
            end_bed(start - 0.2)
            if cue["bed"] != "none":
                bed_on = (cue["bed"], max(0, start - (0.8 if not cue.get("break") else 0)))
        voices.append((start, clip, line["pan"]))
        report.append({"start": round(start, 3), "end": round(start + len(clip) / RATE, 3), "from": round(a / RATE, 3)})
        now = max(now, start + len(clip) / RATE) if line.get("over") else start + len(clip) / RATE
        if cue.get("out"):
            c = kit[cue["out"]]
            end_bed(now + 0.5)
            music.append(("out", cue["out"], now - 0.6, None))
            now += c["out"][1] - c["out"][0] - 0.6
    end_bed(now + 1.5)

    total = int((now + 2.0) * RATE)
    bus, talk = np.zeros((total, 2), np.float32), np.zeros(total // 441 + 2, np.float32)
    for start, clip, pan in voices:
        at = int(start * RATE)
        angle = (pan + 1) * np.pi / 4
        bus[at:at + len(clip), 0] += clip * np.cos(angle) * 2 ** 0.5
        bus[at:at + len(clip), 1] += clip * np.sin(angle) * 2 ** 0.5
        talk[at // 441:(at + len(clip)) // 441 + 1] = 1
    # Beds step back a little before a voice comes in and return slowly: look ahead 0.25 s, then smooth.
    held = np.convolve(talk, np.ones(70), "full")[25:25 + len(talk)] > 0
    k = np.hanning(61)
    duck = np.convolve(np.pad(held.astype(np.float32), 30, "edge"), k / k.sum(), "valid")
    duck = np.repeat(duck, 441)[:total]
    duck = np.pad(duck, (0, total - len(duck)))[:, None]

    def add(x, at, gain):
        at = int(at * RATE)
        if at < 0:
            x, at = x[-at:], 0
        x = x[:total - at]
        bus[at:at + len(x)] += x * (gain[at:at + len(x)] if isinstance(gain, np.ndarray) else gain)

    for what, name, at, until in music:
        c, x, own = kit[name], sound[name], level[name]
        if what == "bed":
            n = int((until - at) * RATE) + 2 * RATE
            y = bed(x, c["loop"], n)
            up, down = min(int(1.5 * RATE), n // 3), min(int(2.5 * RATE), n // 3)
            y[:up] *= fade(up)[:, None]
            y[-down:] *= fade(down)[::-1][:, None]
            add(y, at, db(OPEN - own + (UNDER - OPEN) * duck))
        elif what == "break":
            lead, solo = int(c["lead"] * RATE), int(c["voiceAt"] * RATE)
            y = x[int(c["start"] * RATE):int((c["start"] + c["voiceAt"] + c["tail"]) * RATE)].copy()
            g = np.full(len(y), db(BREAK - own), np.float32)
            under = db(UNDER + 5 - own)
            n = min(lead, len(g))
            g[:n] = under + (g[0] - under) * fade(n) ** 2            # rises under the last words before it
            dip = int(0.9 * RATE)
            s = max(0, solo - int(0.5 * RATE))
            top = g[s - 1] if s else g[0]
            g[s:s + dip] = (top + (under - top) * fade(dip))[:len(g[s:s + dip])]
            g[s + dip:] = under
            rest = len(g) - solo
            if rest > 0:
                g[-rest:] *= fade(rest)[::-1]
            add(y * g[:, None], at, 1.0)
        elif what == "out":
            y = x[int(c["out"][0] * RATE):int(c["out"][1] * RATE)].copy()
            n = int(1.2 * RATE)
            y[:n] *= fade(n)[:, None]
            y[-n:] *= fade(n)[::-1][:, None]
            add(y, at, db(BREAK - own))
        else:
            y = staged(x, c)
            alone, under = c.get("alone", ROOM + 5), c.get("under", ROOM)
            up, down = max(1, int(c.get("in", 0.8) * RATE)), min(int(4 * RATE), len(y) // 2)
            y[:up] *= fade(up)[:, None]
            y[-down:] *= fade(down)[::-1][:, None]
            add(y, at, db(alone - own - (alone - under) * duck))
    peak = float(np.abs(bus).max())
    if peak > 0.98:
        bus *= 0.98 / peak
    p = subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-c:a", "pcm_s24le", plan["to"]], input=bus.tobytes())
    if p.returncode:
        raise SystemExit("ffmpeg could not write the mix")
    json.dump({"lines": report, "seconds": total / RATE, "music": [[w, n, round(a, 2), u and round(u, 2)] for w, n, a, u in music],
               "speaking": round(float(talk.mean()), 3)}, open(report_path, "w", encoding="utf-8"), indent=1)


main(sys.argv[1], sys.argv[2])
