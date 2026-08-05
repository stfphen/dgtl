# Handoff — DGTL.rent flight.html

For Claude Code or whoever picks this up next.

## What this is

One file changed: **`public/flight.html`**. No new dependencies, no build step,
no framework. Still one HTML file plus `server.js`; still survives being zipped
to an operator who runs one command.

`ART-DIRECTION.md` is the spec behind the edits — read it before changing any
weight, colour or timing value, because most of the numbers are load-bearing
against each other.

## Run and review

```
npm install && npm run dev          # http://localhost:4173/flight.html
open http://localhost:4173/flight.html?debug=1   # scrubber
```

Review order, because these are the four things that changed most:
`t = 0.12` (facade), `0.29` (lobby — the big one), `0.44` (ascent),
`0.68 → 1.00` (plate, then the three build-ins).

## Timing is untouched — deliberately

`KEYS`, every `data-from`/`data-to`, and `THRESHOLDS` are **unchanged**. The
three-way coupling the README warns about was never disturbed, so nothing needs
re-syncing. The one camera change considered — nudging the `t = 0.31` key
off-axis to bring the lobby's side content into frame — was **reverted**: the
right fix was to compose the far wall the camera already looks at.

## New dependency-adjacent detail

Three imports added, all from the existing import map, all shipped inside the
installed `three` package:

```js
import { LineSegments2 }        from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial }         from "three/addons/lines/LineMaterial.js";
```

`LineMaterial` needs a pixel resolution. Every fat material is registered in
`FATS` and updated in the existing resize handler:

```js
for (const m of FATS) m.resolution.set(innerWidth, innerHeight);
```

**If you add a fat material, build it through `mk.fat()`** or it will not be in
`FATS` and its width will be wrong after the first resize.

## Change map

| Area | What happened |
|---|---|
| `mk` / `M` | two-hue, five-tier material set; `mk.fat()` for screen-space widths; `mk.solid()` for opaque panels |
| `exterior()` | profile lines split to heavy steel; closed roll-up loading door; window-bay loop now skips both the doorway and the roll-up |
| `interior()` | lobby side walls + ceiling closed; far-wall elevation with the freight opening punched; dock door; reception; level datum + route + hatching + dimension line; bollards, pallets, cart; `figure()` scale device; shaft back wall punched; `fdoor()` bi-parting freight doors at both stops; plate boundary + two dimension lines in heavy gold; joists and grid demoted to fine |
| setups | each returns ordered parts with one `gold: true` hero; `staged()` builds per-part materials and pivots |
| `setSetups()` | staggered build-in, reverse strike, 1.1 m drop; last configuration never strikes |
| `setInsideness()` | new material set; animates `scene.fog.near/far` between `FOG.out` and `FOG.in`; ramp completes ~0.305 |
| CSS | `--tan` / `--steel` / `--body` tokens; `h1 em`/`h2 em` gold accent; `.note` disclosure register; `.key` legend; `.veil--floor` reduced; radial threshold flash; `.cta` `white-space: nowrap` (it was wrapping mid-word) |
| HTML | legend markup; one gold `<em>` per headline; Setup 01 placeholder-geometry note; booking picker replaces `.slot` |
| booking | `(function booking(){…})` — date range, hours, configuration, summary, submit state. Vanilla, ~90 lines, no deps |

## Two more traps for the README

The README lists four traps that already cost time. Two more were found here:

**5 · The shaft's back wall needs the doorway punched out of it.** Same class of
bug as the slabs. The camera crosses `x = ELEV.x0` travelling from the lobby
into the car, and a solid panel there blacks the shot out for a beat. Now built
as quads around a `±LEAF` opening.

**6 · The wall and slab panels must be opaque, not `0.92` transparent.** A
transparent panel lands in three's transparent pass, which is sorted by centroid
distance — so a large far object sorts ahead of a small near wall and draws
straight through it. At 0.92 over a near-black background the difference is
invisible, and correct occlusion is the entire reason the panels exist. Use
`mk.solid()` for anything that is meant to block sight. `mk.panel(o)` stays for
things that genuinely fade: window glass, setup bodies.

## Second pass — scroll, checkpoints, iris

| Area | What happened |
|---|---|
| iris | **removed entirely** — CSS, markup, and the `band()`/flash/mask code in `apply()`. `THRESHOLDS` survives and now feeds `MAGNETS` |
| `WARP` | integrated resistance field + inverse lookup table. `WARP.t(u)` for scroll → t, `WARP.u(t)` for the checkpoints. Monotonic by construction |
| `readScroll()` | `target = WARP.t(scrollY / end)` — the only line that changed |
| `layoutBeats()` | beat heights derived from each window's share of warped scroll, recomputed on resize. `TRACK_VH = 14` |
| `.stage` | the nine cards are lifted out of their sections at init into a fixed grid and cross-faded on `t`. Beats become spacers; `.tail` gives the last one its viewport |
| `.rail` | nine `.cp` checkpoint buttons generated from the beats' new `data-label`, 46px hit targets, active state, `glideTo()` with an eased distance-scaled jump that any wheel/touch/key input cancels. Now shown on mobile too, labels hidden |
| `.cp--end` | a tenth node for the booking panel, hung 26px below the rail on a `::after` continuation and drawn as a ring rather than a dot — it is a destination, not a shot. It scrolls to `#book.offsetTop` rather than to a `t`, and its active state is driven from `readScroll()` (`scrollY > scrollEnd - 2`), the same test that clears the copy stage. **Note `let bookCp = null` is declared above `readScroll()` on purpose:** `readScroll()` runs at init before the rail is built, and a `const` in TDZ throws even when guarded with `typeof` |
| misc | `.tag`, `.hint`, `.spec span` got `white-space: nowrap` — they were wrapping mid-phrase |

**Watch out for one thing if you touch scroll:** `WARP`, `layoutBeats()` and the
checkpoint `style.top` are a set. Checkpoints are positioned in `t` (linear on
the rail); beat heights are positioned in warped scroll. Change `MAGNETS` and
both follow automatically — but if you hardcode either, they drift apart the
same way `KEYS` and the beats do.

## Third pass — riding inside the car

| Area | What happened |
|---|---|
| `CAB` / `CAR` | new cab group: floor, ceiling, ribbed side walls, corner posts, handrail, kick plate, gold ceiling coffer, door frame, gate frame + drum |
| `DOOR_L` / `DOOR_R` | bi-parting leaves with a real vision slot (four quads around the hole), sliding ±1.5 in z |
| `GATE` | rear roll-up with its own vision band, built head-down so `scale.y` compresses it into the drum |
| `PANEL` | canvas-texture button panel — `4 3 2 1 B`, door open/close, position readout, selected floor. `PANEL.draw(floor, sel, doorLit)` early-returns unless the reading changed; redrawn once on `document.fonts.ready` so Manrope lands |
| `setCar(t)` | drives cab Y (`camera.y − EYE`, clamped to `STOPS`), door open/close ramps, gate roll-up, and the panel reading. Called at the end of `apply()`, after the camera is placed |
| `landing()` | was `fdoor()` — now frame, sill, call panel and call buttons only. The moving leaves belong to the car |
| `KEYS` | ascent keys replaced: `0.35` board, `0.385` turn to the panel, `0.450` / `0.478` ride, `0.505` turn out, `0.52` exit. Beat window `0.35–0.52` and `THRESHOLDS` unchanged |
| shaft wall | openings punched only **at** the two stops, not full height, so the vision slot always frames wall and rungs |
| `M.cab*` | dedicated cab line weights, ungated |
| copy | the elevator beat's `data-align` is now `left` (was `center`) |

This supersedes the README trap "the ascent has to look up" — that trap existed
because forward had nothing in it. Forward now has a cab in it. Do not re-aim it
upward without also deciding what the cab is for.

## What is still open

1. **The booking picker's availability is seeded demo data**, and says so on
   screen. Wire it to the real calendar; keep a disclosure line when it is
   partial. The `held()` hash is deterministic so the demo is at least stable
   between reloads.
2. ~~**`Request these dates` has no backend.**~~ **Closed 2026-08-05.** It now
   carries the selection into the contact form below it and posts to
   `/api/lead` as `kind:"booking"`. See `lib/` and `DEPLOY.md`.
3. **Mobile has not been tested on a device**, only at breakpoint. `.key` drops
   its descriptions under 820 px, `.picker` goes single-column under 900 px, and
   the rail keeps its checkpoints with labels hidden. Magnetic scroll on a
   touch device is the thing most worth checking by hand — momentum scrolling
   interacts with resistance differently to a wheel.
4. **When the LiDAR scan lands**, the honest register has to be re-earned per
   element, not thrown away wholesale — the palette is the disclosure, so
   anything promoted from steel to gold is a claim that it was surveyed. That
   is the point of doing it in colour rather than in a caption.
