# Textures

The grounds the `grain_poster` pack sets its type on. Generated in this repo by
`scripts/make-textures.mjs` from SVG noise (resvg `feTurbulence`), so they are
owned outright: none is taken from a photo, a stock library or a reference post.

| File | Ground |
|---|---|
| `grain.jpg` | black with a fine salt grain |
| `denim.jpg` | a charcoal diagonal twill |
| `blue_wall.jpg` | a pale blue painted block wall |

Each has a `<name>_tall.jpg` at 1080×1920 for a story or a reel: the same ground drawn
taller from the same noise, so its grain is not stretched on a 9:16 canvas.

Change a ground in the script and run `node scripts/make-textures.mjs` (needs ffmpeg). Name files
to write only those: `node scripts/make-textures.mjs grain_tall`.
