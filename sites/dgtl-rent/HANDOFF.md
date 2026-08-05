# DGTL.rent — design handoff

## ⚠ Start from the current baseline, not from your last zip

**Every round so far has branched from the previously delivered zip rather than
from the merged build.** That is the single thing costing us time: work already
merged gets reverted, and it has to be hand-reconciled before your new work can
land.

Before you start a pass:

```
cd ~/Desktop/dgtl-rent
git log --oneline -1        # this is your baseline
```

If you are working from a zip, use the one dated with the **latest** commit, and
check `git log` matches before you edit. When you hand back, say which commit
you branched from — one line is enough.

### Two things that have now been re-lost twice — do not revert them

**1 · The `layoutBeats()` guard on `innerHeight`.**

```js
const vh = innerHeight || document.documentElement.clientHeight || 800;
```

Unguarded, a zero viewport at init gives every beat `min-height: 0`, the track
collapses and the whole flight becomes unscrollable — recoverable only if a
resize later happens to fire. This has been observed for real, not theorised.
There is also a deferred re-layout immediately after the `layoutBeats()` call.
Keep both.

**2 · The README's current state.** It has been reverted twice to a version that
says the booking picker does not exist — which *you* built. If you edit the
README, edit the one in the repo rather than pasting back an older copy.

## The brief

DGTL.rent is a booking page for a **14,000 sq ft production floor** in Toronto.
The premise: every competing listing shows one flattering photograph, so this
one lets you **walk the whole building before you book it** — street, front
door, freight elevator, floor — driven entirely by scroll.

A working prototype exists. It is engineering-grade, not design-grade. Your job
is to take it from "clearly works" to "clearly worth money", and hand back
something that drops into the same scroll engine.

## What you're getting

| | |
|---|---|
| **Project** | `~/Desktop/dgtl-rent` |
| **The page** | `public/flight.html` — one self-contained file, no build step |
| **Run it** | `npm install && npm run dev` → http://localhost:4173/flight.html |
| **Scrubber** | append `?debug=1` to walk the flight without scrolling |
| **Reference build** | `~/Desktop/deploy-6a52f9f8ac2324e64110c722` — the earlier DGTL Tower scroll-flight, same engine, different subject. Open `index.html` for the tone we're extending. |

Everything is three.js, rendered live. Dark filled panels with glowing gold
edges. Black `#08090A`, gold `#F0CF50`, Manrope. Matches dgtlgroup.io.

## The shot list

Scroll position `t` runs 0→1 across nine copy beats.

| `t` | Shot |
|---|---|
| 0.00 – 0.16 | Exterior, building in context from the street |
| 0.16 – 0.25 | The entrance, then closing on the door |
| **0.25** | **through the front door** |
| 0.25 – 0.35 | Lobby, level access across to the freight car |
| 0.35 – 0.52 | **The elevator pitch** — looking up the shaft as it climbs |
| **0.52** | **doors open onto the floor** |
| 0.52 – 0.64 | Step out, the floor opens up |
| 0.64 – 0.73 | The empty 14,000 sq ft span |
| 0.73 – 0.82 | Setup 01 — film & photo |
| 0.82 – 0.91 | Setup 02 — launch & event |
| 0.91 – 1.00 | Setup 03 — brand activation |

## The one rule that cannot bend

**Only one number in this model is real: the floor plate.**

```
140 ft × 100 ft = 14,000 sq ft exactly  →  42.7 m × 30.5 m
```

The facade, lobby, elevator shaft, column grid and all three setups are
**plausible fiction**. This is a generic industrial massing sized to be
believable; it is *not* a model of the real Strashin building, and no one has
scanned the actual floor yet.

The product's entire promise is accuracy. So:

- Do not make the invented parts **look photographic**. Schematic is the honest
  register and it is doing real work.
- Keep the "placeholder geometry" language in the Setup 01 copy, or replace it
  with equivalent disclosure.
- If you make it look like a photograph of a room that does not exist, the first
  operator who opens it stops trusting the whole thing.

Make it beautiful. Do not make it look surveyed.

## Where it's weak — in priority order

1. **The lobby (t 0.25–0.35) is the flat spot.** A dark empty box between two
   strong moments, carrying good copy — level access, no steps, cart-friendly —
   with nothing to look at. Wants a roll-up loading door, a reception mass,
   floor markings. Highest payoff in the whole sequence.
2. **Depth cueing is flat.** Everything is the same gold at similar weight.
   Foreground/background separation, line hierarchy, maybe a second accent.
3. **The setup transitions are cross-fades.** They read as swaps. A build-in
   would sell "the same floor reconfigures" much harder.
4. **`Check availability` goes nowhere.** A working date + hour picker would
   prove more about the product than any further render fidelity.

## Handing it back — pick one, this matters

**A · Art direction only (recommended).** You return specs, palette, line
weights, lighting treatment and motion notes. Engineering applies them to the
existing scene. Stays live, stays editable, and the LiDAR scan can drop in later
without re-authoring the camera.

**B · You edit `flight.html` directly.** One file, no build step, plain
three.js. Return the file. Fastest path if you're comfortable in code.

**C · You deliver a pre-rendered video and we scroll-scrub it.** Highest ceiling
on beauty, and it **throws away the live architecture** — the camera stops being
editable, and when the real scan arrives the whole thing gets re-rendered from
scratch. Only choose this if the visual gain is worth losing that.

Whichever you pick, **say which one before you start.** The integration work is
completely different for C.

## If you touch the camera or timing

Three things are coupled and nothing warns you when they drift apart:

1. `KEYS` — the camera path, with explicit `t` values
2. `data-from` / `data-to` on each `.beat` in the HTML
3. `THRESHOLDS` — where the gold flash fires (currently `[0.25, 0.52]`)

Retime a shot and all three move together, or the copy stops matching the
picture. `README.md` documents the rest, including four specific traps that
already cost time — slabs needing holes punched for the lift shaft, the ascent
having to look *up*, and two opacity-gating mistakes.

## Constraints

- Self-contained, no build step, no framework. It currently ships as one HTML
  file plus a dependency-free static server.
- Must survive being sent as a zip to a studio operator who runs one command.
- Mobile matters — operators will open this on a phone.
- Respect `prefers-reduced-motion`.
