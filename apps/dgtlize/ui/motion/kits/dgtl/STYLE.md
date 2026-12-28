# DGTL motion: style guide

The look every motion video from this kit shares. The values are in `kit.json`; the colours, sizes and
safe zones are DGTL's own (`dgtl-tokens.css`, `dgtl-social.css`, copied from dgtl's
`engine/dgtl-brand-kit/assets/`). `motion check` holds a storyboard to the rules marked ✓.

## The one idea

A black room, one light, one object, one sentence. Gold is the thing to remember.

## Colour

- **Black ladder** for the grounds. Neighbouring scenes change ground, so each cut reads as a new thought ✓.
- **One gold moment a scene** ✓: a phrase, the object, the figure or the button. Never two. A scene
  with none is fine, and makes the next one land harder.
- **Everything else is bone, steel or ink.** No other hue, no gradients of colour, no coloured light.
- **The one exception is the DGTL Universe**, whose people and places keep their own colours. The colour stays in the
  picture: type, figures, objects and grounds are the kit's as always, and the picture is darkened wherever words sit on it.
  The light on faces, the rain and the snow come from `daylight` in `kit.json`, never from code.

## Type

- Manrope only. Keywords and figures at 800, sentences at 700, supporting lines at 500.
- Sentence case ✓. No emoji, hashtags or exclamation marks ✓. Full stops on sentences.
- Words are the script's own, and they light as they are said.
- Text stays inside the reel text zone (x 72 to 920, y 220 to 1460), so TikTok's and Instagram's own buttons
  never cover it. Nothing is set under 26 px.

## Scenes

| Say | Use |
|---|---|
| One idea in a word | Keyword |
| A sentence | Statement, with an object if there's one that means it |
| A figure | Number. Its line says what it counts |
| How one figure is worked out | Formula |
| Several figures of one kind | Bars. Two of them: Compare |
| A share | Gauge for a percentage, Dots for "8 of 100" |
| A short list | Steps |
| Someone's words | Quote, exact, with their name |
| Where to go next | End card |

- **One phrase, one scene**, 1.2 to 5 seconds ✓. The cut lands on the word that starts the phrase.
- **The first frame is the hook** ✓: it works with the sound off, as a still. It has an object ✓, and when the
  words lean on something said earlier ("that", "it"), the small label names the subject.
- **Every figure has a source line** ✓, and is in the script or the facts ✓.
- **The end card holds for 1.5 seconds or more** ✓, with one call to action ending in `→` ✓.
- **AI voices are named on screen.** The kit adds the line by itself when the voice is marked as AI.

## Objects

- An object has to mean the phrase. A coin for a price, a calculator for a sum. If none fits, use the words alone.
- One hero object a scene, and not the same one twice in a row ✓.
- All of them are built in code (`ui/motion/assets.js`) from five materials (`kit.json`), with rounded edges and
  no textures except a drawn screen. A new one uses those materials, is recognisable in silhouette at
  thumbnail size, and works in both tones: gold, and bone when the gold is elsewhere.
- No logos, products or people from outside. No copied characters.

## People and places

The cast and the places come from the DGTL Universe (DGTL Camera), once they have been brought in on this Mac.

- **They are for stories**: somewhere it happened, someone it is about. A fact, a price or a tip still gets an object or a figure.
- A place takes the ground's part and people take the object's: a scene has people or an object, never both ✓.
- **Going somewhere new, show the place first**, then come closer. Two scenes in a row in one place change the shot ✓.
  One time of day and one weather until the story moves on.
- Three people at most ✓, two in a close shot ✓. Nobody is shown in a shot too wide to know them ✓.
- **The cast are real people.** Each is shown only as themselves, doing something the material says or something
  ordinary. Nobody stands in for somebody else. No words are put in their mouth: their scenes hold no quotation marks and
  a quote scene holds no people ✓. Their yes comes before posting; the check says whose is needed.
- The monsters (The Critic, The Deadline, The Burnout, The Impostor, The Entity) belong to nobody. They give a worry a face.
- **The town's shopfronts are real businesses.** Never set a claim, a price or a complaint in front of one it isn't about.
- The map's credit is added by itself on every scene in the town, and the render writes a `credits.txt` with the full
  line for the caption. Keep both: the map's licence asks for them.

## The look

One caption style, one way of moving and one picture style for the whole video, so it reads as one piece. `light`,
`calm` and `plain` are the kit's own; the rest are for when a video wants a different feel. All of them keep the rules
above: Manrope, sentence case, the text zone, and gold on the marked phrase only. The word being said is told apart by
its brightness or its shape, never by gold.

| Captions | Good for |
|---|---|
| Light up (`light`) | Anything. Calm, and the whole sentence is readable from the start |
| Highlighter (`tag`) | Talk. The eye follows the voice |
| Plates (`plate`) | Busy pictures: the town in daylight, a crowd of colour |
| One at a time (`big`) | Short, quick lines. Hard to follow over 14 words |
| Poster (`stack`) | A hook or a claim of six words or fewer |
| Typed (`type`) | Something being worked out or looked up |
| Outline (`outline`) | Big, short lines over a dark ground |
| Solid 3D (`solid`) | A title or a hook, best with a camera move that shows its sides |

| Movement | Good for |
|---|---|
| Calm (`calm`) | Anything. Things arrive in 0.3 s, rising 24 px |
| Punchy (`punch`) | Quick talk and music with a beat |
| Cinematic (`glide`) | Places. Needs scenes of 3 seconds or more to finish its moves |
| Stop motion (`steps`) | The cast and the town, which look like models already |

| Picture | What it does to places and people |
|---|---|
| As it is (`plain`) | Nothing |
| Black and white (`mono`), Old film (`film`) | The past |
| Halftone (`print`), Comic (`ink`) | Graphic. Faces stay readable from a medium shot in |
| Miniature (`miniature`) | Streets from above or wide. Leaves little sharp in a close shot |

- A picture style never touches type, figures, objects or the kit's own grounds.
- **Caption what is said** (`said`) puts the voice's words over scenes that are only a place or people. Scenes with their
  own words keep them.

## Movement

- Things arrive as the look says and leave on the cut. Nothing bounces, spins or shakes in any of them.
- One camera move a scene. Change it from scene to scene.
- `crane`, `track` and `vertigo` travel far enough to need somewhere to travel: use them in a place. Vertigo is for one
  moment in a video.
- A list follows the voice. With no voice its items land 0.6 s apart, and the rest of the scene is for reading.
- Cuts are the default. A push, panel or disc marks a turn in the argument: two or three in a video.

## Sound

- The voice leads. Music sits under it and dips when someone speaks.
- A soft sweep under a moving transition, a low tap when a figure or a keyword lands, a small tick for each item.
- Mastered to −14 LUFS with peaks under −1 dBTP, so every video plays at the same level.
