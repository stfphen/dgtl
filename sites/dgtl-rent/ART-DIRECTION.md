# DGTL.rent — art direction

Applied directly to `public/flight.html`. This document is the spec behind
those edits: if the scene is re-authored, or the LiDAR scan lands and the
geometry is replaced, these are the rules to re-apply.

Handback option **B** — direct edits, live camera intact, no retiming. `KEYS`,
`data-from`/`data-to` and `THRESHOLDS` are byte-for-byte unchanged.

---

## 1 · The palette carries the disclosure

The one rule that cannot bend used to live in a sentence. It now lives in the
palette, so it cannot be edited out by accident.

| | Hue | Means |
|---|---|---|
| **Gold** `#F0CF50` | warm | a claim being made — measured, or the thing you are buying |
| **Steel** `#7C93A3` | cool, low chroma | the plausible envelope. Invented, and drawn as such |

Steel is deliberately near-neutral: it reads as *cold grey*, not as a second
brand colour. Gold spend drops by roughly two thirds against the previous
build, which is what makes gold mean something again.

The persistent legend bottom-left states it in words as well:

    ▬▬  EXACT        140 × 100 ft floor plate
    ──  INDICATIVE   envelope · lobby · shaft · setups

---

## 2 · Four line weights

`LineBasicMaterial.linewidth` is ignored by every desktop GL driver — that is
the mechanical reason the old build could only vary by opacity, and why
everything read as one flat gold. Heavy tiers use `LineSegments2` +
`LineMaterial` (screen-space pixel widths, ships with three, no new
dependency). Opacities are written `outside → inside`.

| Tier | Spec | Carries |
|---|---|---|
| **Heavy gold** | 2.7 px · 0.14 → 1.00 | floor-plate boundary; its two dimension lines; lobby level datum, sill and dimension. **Nothing else.** |
| **Heavy steel** | 2.0–2.1 px · shell 0.95 → 0.09, interior 0.18 → 0.95 | envelope profile + parapet, roll-up and dock door frames, columns, far-wall outline, counter nosing |
| **Thin gold** | 1 px · 0.80 → 1.00 | attention only: entrance reveal + canopy, freight doors, shaft floor rings + guide rails, route ticks, dimension slashes, one hero element per setup |
| **Mid steel** | 1 px · shell 0.55 → 0.07, interior 0.10 → 0.62 | walls, slabs, lobby objects, setup bodies, scale figures |
| **Fine steel** | 1 px · shell 0.22 → 0.03, interior 0.03 → 0.22 | window bays, joists, 5 m floor grid, hatching, door slats |

Heavy weight is a *statement of fact*, not a statement of distance. A heavy
gold line means somebody measured it.

## 3 · Depth

Three mechanisms, in order of payoff:

1. **Two fog ranges**, cross-faded on the insideness ramp: `90–300` outside,
   `7–86` inside. Inside a 42 m room the old 90–300 range was effectively off,
   which is the real reason the floor had no depth — the far wall was as bright
   as the near column. The near end of the room now sits in front of black.
2. **Weight tiering** as above, so foreground columns (heavy steel) separate
   from the grid they stand on (fine steel).
3. **Opaque panels.** `#0B0D11`, `DoubleSide`, `polygonOffset 1/1`, and *not*
   transparent — see trap 6 below. Window glass stays transparent, 0.55 → 0.08.

**Insideness ramp:** still starts at the doorway (`0.245`) — starting earlier
dims the facade while the visitor is still looking at it — but now completes by
`~0.305` instead of `0.375`. The old ramp meant the entire lobby beat played at
roughly a quarter interior brightness. That, more than the empty geometry, is
why the lobby read as a dark box.

## 4 · The lobby is a composition problem, not a furniture problem

The camera walks 6 m up the middle at eye height on a 50° lens. Every object
was projected to NDC across t 0.27–0.33 to check: **anything against the side
walls is never in shot.** Furniture there is wasted work.

So everything that has to be seen lives in **one composed elevation on the far
wall** — freight doors centre, dock door and reception either side, plinth line
and reveal datum running across — with the floor markings converging on it.
You walk toward a designed wall instead of standing in a box.

The copy claims level access, no steps, cart-friendly. That is drawn, not
asserted: **two heavy gold rails, unbroken along their entire length, door sill
to lift sill**, with a drafted dimension line beside them. A dimension line is
the most honest object available here — it says *measured drawing* out loud and
cannot be mistaken for a photograph of a room that does not exist.

Also added: 1.75 m drawn human figures, two in the lobby, two on the floor.
Oldest scale device in architectural drawing and the most honest one going —
nobody mistakes it for survey data, and it answers "how big is this" faster
than any number on screen.

## 5 · The floor plate is the only thing drawn as measured

`42.7 × 30.5 m` gets the only heavy gold on that level: the boundary, plus two
drafted dimension lines with witness ticks and 45° slashes. They sit at
`z = −9.5` and `x = −2.0` — where the camera actually is at t 0.64–0.73, not
tidily at the perimeter where they fall below frame and behind the lens.

Columns are invented, so they are steel — but *heavy* steel, because they are
the nearest thing in frame and they carry the foreground.

## 6 · The ascent: you ride in the car

The old build looked *up* the shaft, because aiming forward from inside the car
stared into an empty tenant floor. That is now solved by giving the car an
interior instead of avoiding it.

You board through **bi-parting doors that open in the lobby** — the destination
of the previous beat becomes a thing that opens for you — and ride up inside a
cab with ribbed walls, a handrail, a deck plate, a gold ceiling coffer, and a
**button panel**: `4 3 2 1 B` with door-open and door-close, a position readout
above them, and `4` lit for the whole ride because that is where you are going.
The panel is a canvas texture mapped to a plane — numerals are unavoidable in a
lift, and canvas is the honest way to get type into the scene without a font
loader. It redraws only when the reading changes.

**The climb reads on information, not on convergence:** the readout stepping
1 → 2 → 3 → 4, and the shaft wall's rungs sweeping past the vision slot cut through
the door leaves. The rear freight gate stays shut for the ride — which is what
keeps the empty floor out of frame — then rolls up into its drum as the floor
arrives. That roll-up *is* the `t = 0.52` threshold now.

Two rules this beat depends on:

- **The cab rides at the camera's eye height by construction.** Every ascent key
  sits at `EYE` above one of the car's own stops and `CAR.position.y =
  camera.y − EYE`, clamped to the stops it serves. They cannot drift apart.
- **Never turn 180°.** Doors are on −X, the gate is on +X, so boarding is +X,
  turning to the panel is 90°, and turning back out is 90° the other way. A
  target that sweeps through the camera makes `lookAt` flip.
- **The cab has its own line weights.** It is a 3 m enclosed box you are standing
  in; weights tuned for a 42 m span leave it nearly invisible at 2 m.

This beat's copy moved from centre to **left**-aligned, because the panel now
occupies the right third (72–81% of frame width, verified in NDC with the view
offset applied) and centred copy read straight through the buttons.

## 7 · Scroll is the instrument

The two thresholds used to be announced by a gold flash behind a closing iris.
That is **gone**. A full-screen flash is a transition effect borrowed from video,
and it was *asserting* that the moment mattered rather than making it matter.

`THRESHOLDS` now drives **resistance**. Scroll input is warped through an
integrated resistance field so `t` crawls at each anchor and releases past it:
the doorway costs about **1.8 viewports of scrolling** and runs **4.4× slower**
than a flat stretch. You have to push through the door, and the door matters
because it costs you something. Each configuration landing gets a lighter hold
of the same kind.

The whole tuning surface is five lines:

```js
const MAGNETS = [
  ...THRESHOLDS.map((t) => ({ t, w: 0.028, s: 3.4 })),   // s = weight, w = width in t
  { t: 0.73, w: 0.020, s: 1.2 },
  { t: 0.82, w: 0.020, s: 1.2 },
  { t: 0.91, w: 0.020, s: 1.2 },
];
```

`s: 0` turns a magnet off. Nothing else needs touching.

The warp is a reparameterisation of **scroll → t and nothing else** — `KEYS`,
`data-from`/`data-to` and `THRESHOLDS` are all still in `t` and still agree.

**The rail is navigation.** One checkpoint per shot, labelled on hover, click to
glide there (eased, distance-scaled, capped at 1.1 s, cancelled by any real
scroll input). It is linear in `t` rather than in scroll, so it visibly *stalls*
at each magnet — which is the affordance that explains why the scroll just got
heavy.

**Copy had to leave the scroll flow.** The nine cards now live in one fixed
stage, cross-fading on `t`; the beats are pure scroll length. Copy inside the
sections cannot survive a warped scroll — a statically centred card leaves its
own beat a third of the way through, and a sticky card can only pin for
(section − 1 viewport), which the short setup beats have not got to give. Beat
heights are derived from the warp (`layoutBeats`), never uniform.

## 8 · Motion

- **Setups build, they do not cross-fade.** Each configuration is split into
  ordered parts (film: cyc → grid → track → stands → second set). Parts arrive
  across the first ~47% of the window, each dropping the last 1.1 m into place,
  and **strike in reverse order** — last thing built leaves first. Windows
  overlap by design, so the next configuration is already going up while this
  one comes down. That is what sells *the same floor reconfigures*.
- **The last configuration never strikes.** Its window ends where the page
  ends; striking it leaves the visitor on an empty floor at t = 1.
- Everything is scroll-position driven, so `prefers-reduced-motion` is honoured
  by the existing lerp bypass with nothing further to do.

## 9 · Type

Unchanged geometry, corrected hierarchy — all of it grounded in the DGTL kit:

- Eyebrows → dim gold `#B3A06A`, not full gold. They were competing with the
  headline for the same accent.
- Body → `#C8CED3`. `#8A9096` stays for labels and metadata only.
- **One accent word per headline, gold**, per the house rule. `h1 em, h2 em`.
- Disclosure copy gets its own register: 12 px, 2 px steel rule, never styled
  as body. Used for the Setup 01 placeholder-geometry note.
- `.veil--floor` cut from a 30% fade to 13%. It was written for the
  photogrammetry tile island, which is no longer on this page, and it was
  sitting directly on top of the new floor markings.
