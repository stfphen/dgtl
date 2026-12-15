// Culture Engine Capture — pick a section of the page.
//
// The pointer highlights what would be captured: a whole post when the page is
// a feed of them (a tweet in a timeline, a Reddit post in a listing, a video
// card), else the nearest block worth reading. ↑ takes the block around it,
// ↓ goes back, a click captures it, Esc leaves. The overlay lives in a closed
// shadow root, so the page's styles cannot reach it and it cannot restyle the
// page. Its colours come from the extension's token copy, passed in by the
// service worker (background.js), so this file names no colour of its own.
//
// Needs content/extract.js injected first (globalThis.CultureCapture).

(() => {
  if (globalThis.CulturePicker) return;

  let active = null;

  function start(css, palette) {
    if (active) return;
    const host = document.createElement("culture-capture-picker");
    host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;";
    for (const [name, value] of Object.entries(palette || {})) host.style.setProperty(name, value);
    const root = host.attachShadow({ mode: "closed" });
    // Built node by node, never through innerHTML: pages that enforce Trusted
    // Types (YouTube, most Google sites) refuse a plain HTML string.
    const make = (tagName, props = {}, ...children) => {
      const el = document.createElement(tagName);
      Object.assign(el, props);
      el.append(...children);
      return el;
    };
    const style = make("style", { textContent: css });
    const tag = make("span", { className: "tag" });
    const box = make("div", { className: "box", hidden: true }, tag);
    const bar = make("div", { className: "bar" },
      make("strong", {}, "Pick a section"),
      make("span", {}, "Click to capture · ", make("kbd", {}, "↑"), " wider · ", make("kbd", {}, "↓"), " narrower · ", make("kbd", {}, "Esc"), " cancel"),
      make("button", { type: "button", className: "cancel" }, "Cancel"));
    bar.setAttribute("role", "status");
    root.append(style, box, bar);
    document.documentElement.append(host);
    const state = { host, target: null, label: "", trail: [] };

    const show = (el, label) => {
      state.target = el;
      state.label = label;
      const rect = el.getBoundingClientRect();
      box.hidden = false;
      box.style.transform = `translate(${Math.max(rect.left, 0)}px, ${Math.max(rect.top, 0)}px)`;
      box.style.width = `${Math.min(rect.width, innerWidth)}px`;
      box.style.height = `${Math.min(rect.height, innerHeight)}px`;
      tag.textContent = label;
      tag.classList.toggle("below", rect.top < 28);
    };

    const onMove = (event) => {
      if (bar.contains(event.composedPath?.()[0])) return;
      const under = document.elementFromPoint(event.clientX, event.clientY);
      if (!under || under === host) return;
      const snap = globalThis.CultureCapture.snapTarget(under);
      if (!snap || snap.el === state.target) return;
      state.trail = [];
      show(snap.el, snap.label);
    };

    const onKey = (event) => {
      if (event.key === "Escape") {
        stop();
      } else if (event.key === "ArrowUp" && state.target?.parentElement && state.target.parentElement !== document.body) {
        state.trail.push(state.target);
        show(state.target.parentElement, "Section");
      } else if (event.key === "ArrowDown" && state.trail.length) {
        const child = state.trail.pop();
        show(child, globalThis.CultureCapture.snapTarget(child)?.label || "Section");
      } else if (event.key === "Enter" && state.target) {
        pick();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };

    const swallow = (event) => {
      if (event.composedPath?.().includes(host)) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    };

    const onClick = (event) => {
      if (event.composedPath?.().includes(host)) return;
      swallow(event);
      if (state.target) pick();
    };

    const onScroll = () => state.target && show(state.target, state.label);

    async function pick() {
      const el = state.target;
      stop();
      let capture;
      try {
        capture = await globalThis.CultureCapture.readElement(el);
      } catch (error) {
        capture = { ok: false, error: String(error?.message || error) };
      }
      chrome.runtime.sendMessage({ type: "ce:picked", capture });
    }

    function stop() {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("click", onClick, true);
      for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup", "auxclick", "contextmenu"]) document.removeEventListener(type, swallow, true);
      removeEventListener("scroll", onScroll, true);
      host.remove();
      active = null;
    }

    root.querySelector(".cancel").addEventListener("click", stop);
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("click", onClick, true);
    for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup", "auxclick", "contextmenu"]) document.addEventListener(type, swallow, true);
    addEventListener("scroll", onScroll, true);
    active = { stop };
  }

  globalThis.CulturePicker = { start, stop: () => active?.stop() };
})();
