# CapCut, and handing a DGTLize edit to other tools

Researched 2026-12-13 for the first build. These are findings from public pages and the
projects' own docs, not tests against a live CapCut install. Re-check anything here before
building on it: CapCut changes quickly and none of the draft tools below are ByteDance's.

## What DGTLize ships today

Every export folder (`~/Movies/DGTLize/[<project>/]<date> <pace>/`) holds, per variation:

| File | For |
|---|---|
| `DGTLize <Pace> vN.mp4` | Posting, or bringing into CapCut. H.264 1080×1920, 30 fps, AAC, capped at 18 Mbps. |
| `DGTLize <Pace> vN.otio` | DaVinci Resolve (18.5+), Premiere Pro (26.0.1+), anything with OpenTimelineIO. |
| `DGTLize <Pace> vN.xml` | FCP7 XML: Premiere and Resolve import it natively. |
| `manifest.json` | Every cut: source file, source in-point, speed, and the reasons the director chose it. |

The timelines point at the **original** clips at their source in-points, sequence 1080×1920,
with the song on A1 and a `drop` marker. Since 2026-12-14 the MP4 is hard cuts with one
constant speed per shot, so the timelines are the same edit: a slow-motion shot carries
its speed (OTIO `LinearTimeWarp`, FCP7 `timeremap`). Only the 9:16 reframe and the optional
audio-reactive overlay exist in the MP4 alone.

When the song has a Sound setting (pitch, reverb and the rest) or is a looped Sample Forge
export, the export folder also holds `<song> (DGTLize sound).wav`, the processed song, and
A1 points at that copy, so the timeline plays what the MP4 plays. `manifest.json` names the
original song and records the setting under `sound`.

## CapCut: no supported way in

- **No public API or developer program** for editing. developers.capcut.com doesn't resolve
  and the business pages lead to Pippit, which has no API docs
  ([vendor overview, Oct 2026](https://www.wireflow.ai/blog/capcut-api)).
- **"CapCut in ChatGPT"** (live 30 Nov 2026, US, ChatGPT desktop) builds drafts that sync to
  the user's CapCut account. It is an end-user plugin with no developer endpoints
  ([capcut.com/mcp/chatgpt](https://www.capcut.com/mcp/chatgpt)).
- **CapCut doesn't import other editors' projects.** Its own help page says it "does not
  support direct importing or exporting of project files"
  ([help](https://www.capcut.com/help/how-to-export-pro-project)).
- **Terms of service** (updated 15 Apr 2026): §6 forbids reverse engineering and automated
  scripts that interact with the Services, and §9 forbids modifying the Services
  ([terms](https://www.capcut.com/clause/terms-of-service)). Writing local draft files isn't
  named, but every draft generator depends on a reverse-engineered, unsupported format.
- **TikTok's Content Posting API** (`video.upload`) can drop a finished MP4 into the user's
  TikTok inbox as a draft, after TikTok approves the scope. That lands in TikTok, not CapCut
  ([docs](https://developers.tiktok.com/doc/content-posting-api-get-started-upload-content)).

### Unofficial draft generators

None is affiliated with ByteDance. Star counts as of the research date.

| Project | Targets | Notes |
|---|---|---|
| [pyJianYingDraft](https://github.com/GuanYixuan/pyJianYingDraft) (~5.3k, Apache-2.0) | JianYing (China) | Writes `draft_content.json`. Not international CapCut. |
| [pyCapCut](https://github.com/GuanYixuan/pyCapCut) (~810) | International CapCut | Port in progress; some features checked on 8.2.0 and 9.5.0. Its README says to open drafts in **Windows** CapCut. |
| [VectCutAPI](https://github.com/sun-guannan/VectCutAPI) (~2.4k, Apache-2.0) | Mostly JianYing | Formerly CapCutAPI. HTTP + MCP server on pyJianYingDraft; you copy its output folder into the drafts folder by hand. |
| [capcut-mate](https://github.com/Hommy-master/capcut-mate) (~2.3k, Apache-2.0) | JianYing | Built for Coze/n8n and cloud rendering. |
| [capcut-cli](https://github.com/renezander030/capcut-cli) (~1.4k, MIT, v0.39.1) | International CapCut on Mac | The only one that tracks current Mac builds ([version notes](https://raw.githubusercontent.com/renezander030/capcut-cli/master/docs/version-support.md), [changelog](https://raw.githubusercontent.com/renezander030/capcut-cli/master/CHANGELOG.md)). |

What those projects report about the format:

- Mac drafts live in `~/Movies/CapCut/User Data/Projects/com.lveditor.draft/<draftId>/`
  (Settings › Draft shows the real path): `draft_content.json` (times in microseconds),
  `draft_info.json`, `draft_meta_info.json`, newer builds add `Timelines/<id>/`, plus
  `Resources/` and a cover.
- **Encryption is a JianYing problem**, not an international-CapCut one: JianYing 6.0+
  encrypts `draft_content.json`. capcut-cli documents international CapCut drafts as plain
  JSON, except projects from the template library.
- **The real risk is churn between minor versions.** capcut-cli reports that Mac CapCut 9.2.8
  reads the nested `Timelines/<id>/draft_info.json` and silently ignores the root files, and
  that newer builds only import media registered under `draft_materials`. A report that
  CapCut 10.x rejects tool-written drafts is unverified.

## Verdict

**Don't build a CapCut draft writer as a supported feature now.** There is no official path,
CapCut won't import from other editors, the layout moves between minor versions, and the ToS
rules out reverse engineering. For CapCut users the MP4 is the supported route: import it as
a clip and add text, stickers and sounds on top.

If it's ever worth an experiment, build it on capcut-cli and keep it boxed in:

- label it experimental and off by default;
- only create new drafts, never touch existing ones;
- refuse to write while CapCut is running;
- read the installed CapCut version first and stop on one that isn't known to work;
- back up `com.lveditor.draft` before writing.

## Building DGTLize into other tools

DGTLize keeps its engine separate from its window, so it can sit inside other software
without a rewrite:

- **The CLI is already an integration point.** `python -m dgtlize make --audio SONG --pace drive CLIPS…`
  runs import, draft and export with no UI, and `python -m dgtlize job job.json` streams JSON
  progress lines. Any tool that can run a process can drive it.
- **An MCP server, like Culture Engine's** (`apps/culture-engine/mcp/`): expose `add_clips`,
  `set_song`, `draft`, `export` over the local HTTP API, so Claude can cut a montage from a
  folder on request. The API is already JSON over 127.0.0.1 with the `X-DGTLize` header.
- **ClipVault (built 2026-12-14, DGTLize side).** DGTLize's ClipVault tab browses ClipVault's
  library and imports from it, and ClipVault's tags steer the cut (`dgtlize/clipvault.py`). Still
  open on ClipVault's side: a "Make a montage" action that posts a selection's paths to
  DGTLize's `/api/clips`, and writing DGTLize's exports back into a ClipVault collection.
- **Culture Engine.** Culture Engine produces graphics per desk; a desk could hand its
  approved footage and a track to DGTLize to get on-brand video alongside the stills.
- **Resolve and Premiere** take the `.otio`/`.xml` today. Resolve also has a Python scripting
  API (`DaVinciResolveScript`) that could import the timeline and media in one step; worth a
  look if editors finish DGTLize cuts in Resolve.
- **TikTok inbox upload** is possible with an approved `video.upload` app, but that's a
  hosted-product decision (OAuth, app review), not something a local tool should do quietly.
