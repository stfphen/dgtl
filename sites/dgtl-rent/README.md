# DGTL.rent

A booking page for a 14,000 sq ft production floor that lets you walk the whole
building before you book it — street, front door, freight elevator, floor —
driven entirely by scroll.

## Deploy it

**Staging on the Hetzner VPS: see [`DEPLOY.md`](DEPLOY.md).** That is the
step-by-step for `staging.dgtl.rent`, including DNS, the Coolify/Traefik labels
and how to turn email on.

```
npm install
npm run build      # → dist/
npm start          # serve dist/ + POST /api/lead on :8080
```

### The one dynamic part

The page was built as a pure static upload and the walkthrough still is — but
the contact form needs a server to send from, so there is now a small one:

- `serve.js` serves `dist/` **and** handles `POST /api/lead`. No dependencies.
- `dist/` on its own is still a complete, correct static site. Dropped on
  Netlify/S3/any static host, everything renders and the form degrades to
  "Could not reach the server — email us at …". That degradation is deliberate;
  keep it working. If a change makes `dist/` unusable standalone, it belongs in
  `serve.js` instead.

Paths inside `dist/` are relative, so it also works from a subdirectory
(`example.com/floor/`). `dist/index.html` is the flight — the tile inspector is
a dev tool and is deliberately **not** in `dist`.

### Lead capture

Name, email and phone, posted to `/api/lead`, emailed to `MAIL_TO`
(default `stephen@dgtlgroup.io`) and appended to `LEADS_FILE`.

**There is no database, by decision.** The JSONL file is the durable record and
the email is a notification of it — so the write happens first and a mail outage
loses nothing. See `lib/leads.js`.

Mail transport is chosen by environment, not by code: `RESEND_API_KEY` → Resend,
else `SMTP_HOST` → SMTP, else none. With none configured the endpoint answers
`{"ok":true,"status":"recorded"}` instead of `"sent"` — the visitor sees success
either way, and QA can tell the difference. Copy `.env.example` to `.env`.

The picker's `Request these dates` no longer opens a mail client; it carries the
selected dates into the same form and posts them as `kind:"booking"`. One form,
one endpoint, one inbox.

## Run it locally

```
npm install
npm run dev
```

Then open http://localhost:4173/flight.html.
Add `?debug=1` for a scrubber that walks the flight without scrolling.

`npm run dev` mounts the same `/api/lead` the VPS runs, so the form is testable
locally. With no `.env` it records to `data/leads.jsonl` (gitignored) and sends
nothing — `tail -f data/leads.jsonl` instead of watching an inbox.

`npm test` covers validation, persistence, the honeypot and the rate limit
(14 tests, no dev dependencies).

`http://localhost:4173/` is the tile inspector — the Google Earth photogrammetry
capture of the real site. **The page no longer uses it**; it survives as
reference and as a waypoint picker (click the mesh to log world coordinates).

It has to be served. `flight.html` uses ES modules and an import map; opening it
directly gives a blank page.

## The shot list

Scroll position `t` runs 0→1 across the nine copy beats. Everything is timed
against it explicitly.

| `t` | Shot |
|---|---|
| 0.00 – 0.16 | Exterior. Building in context, approach from the street |
| 0.16 – 0.25 | The entrance, in context, then closing on the door |
| **0.25** | **← through the front door** |
| 0.25 – 0.35 | Lobby, level, across to the freight car |
| 0.35 – 0.52 | **The elevator pitch** — looking up the shaft as it climbs |
| **0.52** | **← doors open onto the floor** |
| 0.52 – 0.64 | Step out, the floor opens up |
| 0.64 – 0.73 | The empty 14,000 sq ft span |
| 0.73 – 0.82 | Setup 01 — film & photo |
| 0.82 – 0.91 | Setup 02 — launch & event |
| 0.91 – 1.00 | Setup 03 — brand activation |

## The building is authored, not surveyed

Earlier versions drew the photogrammetry capture, then a massing fitted to it.
Both are gone from the page. This is a generic industrial massing **sized to be
plausible**, and it is *not* a model of the real Strashin facade.

The one number that is real and load-bearing:

```
140 ft × 100 ft = 14,000 sq ft exactly  →  42.7 m × 30.5 m
```

Everything is metric internally. The front elevation faces **−X** and the camera
travels **+X** through the whole building, so "forward" is +X the entire way —
lobby, shaft, floor. That single convention is what keeps the path readable.

```js
const BLD  = { x0:-23, x1:23, z0:-16.5, z1:16.5, roof:15.5, parapet:1.2 };
const SLAB = [0, 4.5, 9.0, 15.5];                 // floor levels
const WARE = { x0:-21.35, x1:21.35, z0:-15.25, z1:15.25, y:9.0, h:6.5 };
const ELEV = { x0:-15.6, x1:-12.4, z0:-1.8, z1:1.8, y0:0, y1:15.5 };
```

## Editing the flight path

`KEYS` in `public/flight.html`, with **explicit `t` values**:

```js
{ t: 0.38, pos: [-14.0, 2.0, 0], tgt: [-14.0, 10.0, 0] },   // look up the shaft
```

Interpolation is piecewise smoothstep, not a Catmull-Rom. That's deliberate:
knowing the elevator occupies 0.35–0.52 matters more here than curve elegance,
and an earlier version using arc-length parameterisation silently handed the
approach 89% of the scroll.

**If you retime a shot, three things move together:** the `KEYS`, the beat's
`data-from`/`data-to` in the HTML, and `THRESHOLDS`. Nothing warns you if they
drift apart — the copy just stops matching the picture.

Since the design pass there is a fourth: `WARP`, `layoutBeats()` and the rail's
checkpoint positions are a set. Checkpoints are placed in `t`; beat heights are
placed in warped scroll. Change `MAGNETS` and both follow — hardcode either and
they drift the same way. See `CLAUDE-CODE-HANDOFF.md`.

## Things that are easy to get wrong here

**Slabs need holes punched for the shaft.** `slabWithShaft()` builds each floor
as four quads around the lift opening. Without it the camera rises into an
opaque panel and the ascent goes black.

**The ascent used to have to look *up*.** Aiming forward from inside the car
stared into an empty tenant floor, so the camera aimed up at the converging
rungs. **Superseded:** the car now has an interior — ribbed cab, doors, a rear
gate and a floor-button panel — so forward has something in it, and the climb
reads on the position readout and the rungs sweeping past the door's vision
slot. The cab rides at `camera.y - EYE`, clamped to its stops; if you re-aim the
ascent, keep that relationship or the camera walks out through the ceiling.

**`M.accent` must not be gated on insideness.** It carries the entrance, which is
on screen while the camera is still outside. Fading it in with the interior
makes the door dimmest exactly when it should draw the eye.

**The insideness ramp starts *at* the doorway (0.245), not before it.** Starting
early dims the facade while the visitor is still looking at it.

**The shaft's back wall needs the doorway punched out of it too.** Same class of
bug as the slabs. The camera crosses `x = ELEV.x0` on its way from the lobby
into the car; a solid panel there blacks the shot out for a beat.

**Wall and slab panels must be opaque, not 0.92 transparent.** A transparent
panel lands in three's transparent pass, sorted by centroid distance, so a large
far object sorts ahead of a small near wall and draws straight through it. Use
`mk.solid()` for anything meant to block sight; `mk.panel(o)` only for things
that genuinely fade (window glass, setup bodies).

## Materials

Opaque panels plus glowing edges. The panels are what make interiors read —
without them every wall is transparent and inside is indistinguishable from out.
They also give correct occlusion for free, which is why there is no manual
depth-sorting anywhere.

`setInsideness(k)` cross-fades shell → interior across the doorway, and also
animates the fog range.

Line weights and the two-hue palette — **gold means measured, steel means
invented** — are specified in `ART-DIRECTION.md`. Read it before changing any
colour or weight; the values are load-bearing against each other, and the
palette is what carries the disclosure.

## The setups are invented

The three configurations are plausible for this envelope but not measured, and
neither is the lobby or the shaft. Only the 14,000 sq ft floor plate is real.
They are drawn schematic on purpose — nothing here should read as a photograph
of a room that exists.

Each setup owns a `t` window in `SETUP_AT` and is hidden outright outside it, so
it costs nothing and can never ghost into the neighbouring shot.

## Next

The booking picker is built but its availability is **seeded demo data**, and
says so on screen. `Request these dates` switches to a local confirmation state
— it is one POST away from real. Wire both to the actual calendar.
