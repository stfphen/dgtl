"""A motion project: what it may hold, and what is wrong with this one.

A project is data. `clean` turns whatever an agent, the window or a person wrote into that data:
unknown keys go, names that aren't in the catalogue are refused, scenes are put in order and cover
the whole length. `check` then reads it the way a producer would, against the kit's own rules, and
says what to fix. An "error" stops a render; a "warning" doesn't, and a "note" is for whoever posts the video.
"""

from __future__ import annotations

import difflib
import json
import os
import re
import tempfile
import time
import uuid
from functools import lru_cache
from pathlib import Path

from .. import paths
from . import kits as K, universe
from .universe import MotionError          # noqa: F401  (said to the user as it is)

VERSION = 1
FPS = 30
FORMATS = ("reel", "story", "feed", "square")
MAX_SECONDS, MAX_SCENES = 180.0, 60
_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,79}$")


@lru_cache(maxsize=1)
def catalogue() -> dict:
    return json.loads((paths.UI_DIR / "motion" / "catalogue.json").read_text())


def kit(name: str) -> dict:
    """A brand kit by its id: the app's own, or one kept outside it (kits.py). Read each time, since a kit outside can be rebuilt."""
    return K.read(str(name))


def kits() -> list[dict]:
    return K.listing()


def rekit(p: dict, name: str) -> dict:
    """The project in another kit. Its page becomes that kit's, and an end card still carrying the old page's call to action gets the new one."""
    old, new = kit(p.get("kit") or K.OWN), kit(name)
    if new["id"] == old["id"]:
        return p
    was = call(old["pages"].get(p.get("page")) or old["pages"][old["defaultPage"]])
    scenes = [{**s, "cta": call(new["pages"][new["defaultPage"]])} if s.get("type") == "end" and (s.get("cta") or "") == was else s for s in p.get("scenes") or []]
    return {**p, "kit": new["id"], "page": new["defaultPage"], "scenes": scenes}


def call(page: dict) -> str:
    """The end card's call to action for a page: where to go, or who it is when the brand has no address. With neither there is none."""
    to = page.get("link") or page.get("handle")
    return f"{to} →" if to else ""


# -- where they live ------------------------------------------------------------------------------


def root() -> Path:
    d = paths.data_dir() / "motion"
    d.mkdir(parents=True, exist_ok=True)
    return d


def folder(pid: str) -> Path:
    if not _ID.fullmatch(str(pid)):
        raise MotionError("That motion project does not exist.")
    return root() / pid


def slug(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", str(name).lower()).strip("-")[:60] or "motion"
    out, n = s, 2
    while (root() / out).exists():
        out, n = f"{s}-{n}", n + 1
    return out


def load(pid: str) -> dict:
    try:
        return clean(json.loads((folder(pid) / "project.json").read_text()))
    except (OSError, json.JSONDecodeError):
        raise MotionError("That motion project does not exist.") from None


def stamp(pid: str) -> int:
    """Changes whenever the file does, so the window sees what an agent wrote."""
    try:
        return (folder(pid) / "project.json").stat().st_mtime_ns
    except OSError:
        return 0


def save(p: dict) -> dict:
    p = clean(p)
    p["updated"] = round(time.time(), 1)
    d = folder(p["id"])
    d.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=d, suffix=".json")
    with os.fdopen(fd, "w") as f:
        json.dump(p, f, indent=1, ensure_ascii=False)
    os.replace(tmp, d / "project.json")
    return p


def load_all() -> list[dict]:
    out = []
    for f in root().glob("*/project.json"):
        try:
            p = load(f.parent.name)
        except MotionError:
            continue
        out.append({"id": p["id"], "name": p["name"], "length": p["length"], "scenes": len(p["scenes"]),
                    "format": p["format"], "updated": p["updated"], "from": p["from"]})
    return sorted(out, key=lambda p: -p["updated"])


def new(name: str, **kw) -> dict:
    name = str(name or "").strip()[:80] or "Untitled"
    return {"version": VERSION, "id": slug(name), "name": name, "made": round(time.time(), 1), "scenes": [], **kw}


# -- cleaning ---------------------------------------------------------------------------------------


def _text(v, limit: int = 400) -> str:
    return re.sub(r"\s+", " ", str(v if v is not None else "")).strip()[:limit]


def _num(v, lo: float = -1e12, hi: float = 1e12) -> float | int | None:
    if isinstance(v, bool) or v is None:
        return None
    try:
        n = float(str(v).replace(",", ""))
    except ValueError:
        return None
    if n != n:
        return None
    n = min(hi, max(lo, n))
    return int(n) if n == int(n) else n


def _figure(d: dict) -> dict:
    out = {"value": _num(d.get("value"))}
    for k, n in (("prefix", 6), ("suffix", 12), ("display", 24)):
        if d.get(k):
            out[k] = str(d[k])[:n] if k != "display" else _text(d[k], n)
    if isinstance(d.get("decimals"), int):
        out["decimals"] = min(3, max(0, d["decimals"]))
    if _num(d.get("from")) is not None:
        out["from"] = _num(d["from"])
    return out


def _item(d) -> dict:
    d = d if isinstance(d, dict) else {"label": d}
    out = {"label": _text(d.get("label"), 120), **{k: v for k, v in _figure(d).items() if v is not None}}
    if _num(d.get("at")) is not None:
        out["at"] = max(0.0, float(_num(d["at"])))
    return out


def _one_of(v, allowed, default):
    return v if v in allowed else default


def _name(v) -> str:
    """A name as it was given, if it could be one. What it names is `check`'s business: the DGTL Universe
    isn't on every Mac, and a project that uses it still has to open on the others."""
    v = str(v or "").strip().lower()
    return v if _ID.fullmatch(v) else ""


def _world(d: dict) -> dict:
    """Where a scene is, and who is in it."""
    out: dict = {}
    p = d.get("place")
    p = p if isinstance(p, dict) else {"id": p}
    if _name(p.get("id")):
        out["place"] = {"id": _name(p["id"]), "time": _name(p.get("time")) or "day", "weather": _name(p.get("weather")) or "clear", "light": _name(p.get("light")) or "bright"}
    cast = d.get("cast")
    cast = [cast] if isinstance(cast, (dict, str)) else cast if isinstance(cast, list) else []
    people = []
    for c in cast[:8]:
        c = c if isinstance(c, dict) else {"who": c}
        if _name(c.get("who")):
            people.append({"who": _name(c["who"]), "do": _name(c.get("do")) or "stand", "mood": _name(c.get("mood")) or "calm", "face": _name(c.get("face")) or "camera"})
    if people:
        out["cast"] = people
    return out


LIMITS = {"label": 48, "source": 100, "name": 60, "role": 60, "cta": 40}


def _scene(d: dict, i: int) -> dict:
    cat = catalogue()
    kind = d.get("type")
    if kind not in cat["scenes"]:
        raise MotionError(f"Scene {i + 1}: there is no scene type called {kind}. Use one of {', '.join(cat['scenes'])}.")
    s: dict = {"key": _text(d.get("key"), 12) or uuid.uuid4().hex[:8], "type": kind, "at": max(0.0, float(_num(d.get("at")) or 0.0)),
               "ground": _one_of(d.get("ground"), cat["grounds"], "black"), "camera": _one_of(d.get("camera"), cat["cameras"], "push"),
               "in": _one_of(d.get("in"), cat["transitions"], "cut"), "gold": _one_of(d.get("gold"), cat["gold"], "none")}
    for k in ("text", "note", *LIMITS):                    # kept whole: `check` says when one is too long to show
        if _text(d.get(k)):
            s[k] = _text(d[k])
    a = d.get("asset")
    if isinstance(a, str):
        a = {"id": a}
    if isinstance(a, dict) and a.get("id") and cat["scenes"][kind].get("asset"):
        if a["id"] not in cat["assets"]:
            near = difflib.get_close_matches(str(a["id"]), cat["assets"], 3, 0.5)
            raise MotionError(f"Scene {i + 1}: there is no 3D asset called {a['id']}." + (f" Closest: {', '.join(near)}." if near else ""))
        s["asset"] = {"id": a["id"]}
        s["layout"] = _one_of(d.get("layout"), cat["layouts"], "stack")
    if _name(d.get("shot")) and (d.get("place") or d.get("cast")):
        s["shot"] = _name(d["shot"])
    if kind != "end":
        s.update(_world(d))
    if s.get("cast") and cat["scenes"][kind].get("asset") and kind != "number":
        s["layout"] = _one_of(d.get("layout"), cat["layouts"], "stack")
    if kind in ("number", "gauge"):
        s.update({k: v for k, v in _figure(d).items() if v is not None})
    if kind == "dots":
        s["total"], s["lit"] = int(_num(d.get("total"), 1, 200) or 100), int(_num(d.get("lit"), 0, 200) or 0)
    if "items" in cat["scenes"][kind]:
        s["items"] = [_item(x) for x in (d.get("items") or [])[:12]]
        if isinstance(d.get("pick"), int):
            s["pick"] = d["pick"]
    if kind == "formula":
        s["op"] = _one_of(d.get("op"), ("÷", "×", "+", "−", "="), "÷")
        s["result"] = _item(d.get("result") or {})
    return s


LOOK = {"captions": "light", "motion": "calm", "picture": "plain"}


def _look(d) -> dict:
    """How the whole video is set, moved and coloured. One of each for all its scenes, so it reads as one piece."""
    d = d if isinstance(d, dict) else {}
    out: dict = {}
    for k, usual in LOOK.items():
        v, known = _text(d.get(k), 20).lower() or usual, catalogue()["looks"][k]
        if v not in known:
            raise MotionError(f"There is no {'caption style' if k == 'captions' else k + ' style'} called {v}. Use one of {', '.join(known)}.")
        out[k] = v
    return {**out, "said": d.get("said") is True}


def _sound(d) -> dict:
    d = d if isinstance(d, dict) else {}
    return {"fx": d.get("fx") is not False, "music": _num(d.get("music"), -40, 0), "duck": d.get("duck") is not False}


def _track(d, extra=()) -> dict | None:
    if not isinstance(d, dict) or not d.get("path"):
        return None
    out = {"path": str(d["path"]), "start": max(0.0, float(_num(d.get("start")) or 0.0))}
    if _num(d.get("end")) is not None:
        out["end"] = float(_num(d["end"]))
    out.update({k: d[k] for k in extra if d.get(k)})
    return out


def clean(d: dict) -> dict:
    if not isinstance(d, dict) or not _ID.fullmatch(str(d.get("id") or "")):
        raise MotionError("That is not a motion project.")
    k = kit(d.get("kit") or K.OWN)
    words = [{"t": round(float(w["t"]), 3), "d": round(float(w.get("d") or 0.2), 3), "w": str(w["w"])[:60]}
             for w in d.get("words") or [] if isinstance(w, dict) and _num(w.get("t")) is not None and w.get("w")]
    words.sort(key=lambda w: w["t"])
    voice = _track(d.get("voice"), ("ai", "credit"))
    music = _track(d.get("music"), ("credit",))
    length = _num(d.get("length"), 1.0, MAX_SECONDS)
    if length is None:
        length = min(MAX_SECONDS, words[-1]["t"] + words[-1]["d"] + 2.4) if words else 12.0
    raw = [s for s in d.get("scenes") or [] if isinstance(s, dict)][:MAX_SCENES]
    scenes = sorted((_scene(s, i) for i, s in enumerate(raw)), key=lambda s: s["at"])
    seen: set[str] = set()
    for i, s in enumerate(scenes):
        s["at"] = 0.0 if i == 0 else round(min(s["at"], length - 0.1), 3)
        if s["key"] in seen:
            s["key"] = uuid.uuid4().hex[:8]
        seen.add(s["key"])
    if scenes:
        scenes[0]["in"] = "cut"
    src = d.get("from") if isinstance(d.get("from"), dict) else {}
    return {"version": VERSION, "id": d["id"], "name": _text(d.get("name"), 80) or "Untitled",
            "made": float(_num(d.get("made")) or 0), "updated": float(_num(d.get("updated")) or 0),
            "kit": k["id"], "page": _one_of(d.get("page"), k["pages"], k["defaultPage"]), "format": _one_of(d.get("format"), FORMATS, "reel"),
            "fps": FPS, "length": round(float(length), 3), "brief": str(d.get("brief") or "")[:6000], "script": str(d.get("script") or "")[:20000],
            "from": {x: _text(src.get(x), 200) for x in ("kind", "ref", "title", "url") if src.get(x)},
            "facts": [_text(f, 500) for f in (d.get("facts") or [])[:60] if _text(f)],
            "voice": voice, "music": music, "sound": _sound(d.get("sound")), "look": _look(d.get("look")), "words": words, "scenes": scenes}


# -- the producer's read --------------------------------------------------------------------------------


def plain(text: str) -> str:
    return re.sub(r"\s+", " ", str(text or "").replace("*", "").replace("|", " ")).strip()


def end_of(p: dict, i: int) -> float:
    return p["scenes"][i + 1]["at"] if i + 1 < len(p["scenes"]) else p["length"]


def shown(s: dict) -> str:
    """Every word a scene puts on screen, furniture aside."""
    parts = [s.get("label"), s.get("text"), s.get("name"), s.get("role"), s.get("cta")]
    for it in [*s.get("items", []), *([s["result"]] if s.get("result") else [])]:
        parts += [it.get("label"), it.get("display") or (f"{it.get('prefix', '')}{it['value']}{it.get('suffix', '')}" if "value" in it else None)]
    if "value" in s:
        parts.append(s.get("display") or f"{s.get('prefix', '')}{s['value']}{s.get('suffix', '')}")
    return " ".join(plain(x) for x in parts if x)


def _to_see(s: dict) -> bool:
    return bool(s.get("asset") or s.get("place") or s.get("cast"))


def _and(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def _has(s: dict, need: str) -> bool:
    if need == "items":
        n = len(s.get("items", []))
        return 2 <= n if s["type"] in ("bars", "compare", "steps") else n == 2
    if need == "result":
        return "value" in s.get("result", {})
    return s.get(need) not in (None, "")


def _nearest(name: str, known) -> str:
    near = difflib.get_close_matches(name, list(known), 3, 0.5)
    return f" Closest: {', '.join(near)}." if near else ""


def _check_world(n: int, s: dict, pack: dict, say) -> None:
    """The people and the place of one scene, against what the pack holds and what each can do."""
    cat, spec = catalogue(), catalogue()["scenes"][s["type"]]
    place, cast = s.get("place"), s.get("cast", [])
    P, shot = None, s.get("shot")
    if cast and not spec.get("cast"):
        say("error", n, "Nobody from the cast stands beside someone's words: people would read them as theirs." if s["type"] == "quote" else f"A {spec['name'].lower()} scene has no room for people. Give them a scene of their own.")
    if place:
        P = pack["places"].get(place["id"])
        if not spec.get("place"):
            say("error", n, f"A {spec['name'].lower()} scene has no place behind it.")
        if not P:
            say("error", n, f"There is no place called {place['id']}.{_nearest(place['id'], pack['places'])}")
        for k, all_ in (("time", cat["place"]["times"]), ("weather", cat["place"]["weathers"]), ("light", cat["place"]["lights"])):
            if place[k] not in all_:
                say("error", n, f"There is no {k} called {place[k]}. Use {', '.join(all_)}.")
        if P and not P["sky"] and place["weather"] != "clear":
            say("warning", n, f"The weather doesn't show at {P['name']}.")
        if P and P["open"] and place["light"] != "bright" and P["kind"] == "town":
            say("warning", n, "The light is for rooms. Outside, change the time.")
    if shot and shot not in cat["shots"]:
        say("error", n, f"There is no shot called {shot}. Use {', '.join(cat['shots'])}.")
    if shot == "aerial" and P and not (P["kind"] == "town" and P["open"]):
        say("error", n, "Only the town can be seen from above.")
    if cast and shot in ("establishing", "aerial"):
        say("error", n, f"Nobody can be made out in an {shot} shot. Leave the people out, or use wide.")
    if s.get("asset") and cast:
        say("error", n, "People or an object, not both in one scene.")
    if len(cast) > cat["cast"]["most"]:
        say("error", n, f"{len(cast)} people are too many for one frame. Keep it to {cat['cast']['most']}.")
    elif shot == "close" and len(cast) > 2:
        say("error", n, "A close shot holds two people at most.")
    if len({c["who"] for c in cast}) < len(cast):
        say("error", n, "The same person is in this scene twice.")
    for c in cast:
        who = pack["cast"].get(c["who"])
        if not who:
            say("error", n, f"Nobody in the cast is called {c['who']}.{_nearest(c['who'], pack['cast'])}")
            continue
        can = cat["cast"]["monsters" if who["kind"] == "monster" else "people"]
        if c["do"] not in can:
            say("error", n, f"{who['name']} can't {c['do']}. Use {', '.join(can)}.")
        if c["mood"] not in cat["cast"]["moods"]:
            say("error", n, f"There is no mood called {c['mood']}. Use {', '.join(cat['cast']['moods'])}.")
        if c["face"] not in cat["cast"]["faces"]:
            say("error", n, f"Nobody can face {c['face']}. Use {', '.join(cat['cast']['faces'])}.")
        if c["face"] == "each-other" and len(cast) < 2:
            say("warning", n, f"{who['name']} is alone, so there's nobody to look at.")
    if cast and re.search(r"[\u201c\u201d\"]", " ".join(str(s.get(k, "")) for k in ("text", "label"))):
        say("error", n, "The cast are drawn from real people, so nothing on their scene is in quotation marks. Use a quote scene, with nobody in it.")


def uses_universe(p: dict) -> bool:
    return any(s.get("place") or s.get("cast") for s in p["scenes"])


def credits(p: dict) -> dict:
    """What a video that uses the universe has to say, and to whom: {map: [...], people: [...]}."""
    pack = universe.current() if uses_universe(p) else None
    if not pack:
        return {"map": [], "people": []}
    kinds = {pack["places"].get(s["place"]["id"], {}).get("credit") for s in p["scenes"] if s.get("place")}
    who = dict.fromkeys(c["who"] for s in p["scenes"] for c in s.get("cast", []))
    return {"map": [pack["credits"][k]["full"] for k in sorted(k for k in kinds if k)],
            "people": [pack["cast"][w]["name"] for w in who if pack["cast"].get(w, {}).get("kind") == "person"]}


_NUMBER = re.compile(r"(\d[\d,]*(?:\.\d+)?)\s?(K|M|k|million|thousand)?\b")
_TIMES = {"K": 1e3, "k": 1e3, "thousand": 1e3, "M": 1e6, "million": 1e6}


def figures(text: str) -> set[str]:
    """Every figure in a text, written one way: "25K", "25,000" and "25000" are the same."""
    out = set()
    for n, by in _NUMBER.findall(str(text or "")):
        out.add(f"{round(float(n.replace(',', '')) * _TIMES.get(by, 1), 6):.12g}")
    return out


def check(p: dict) -> list[dict]:
    """What is wrong, worst first: [{level, scene, text}], scene counting from 1 (None: the whole video)."""
    cat, k, out = catalogue(), kit(p["kit"]), []
    say = lambda level, scene, text: out.append({"level": level, "scene": scene, "text": text})  # noqa: E731
    sc, m = p["scenes"], k["motion"]
    if not sc:
        say("error", None, "There are no scenes yet.")
        return out
    if sc[-1]["type"] != "end":
        say("error", None, "The last scene has to be the end card.")
    if any(s["type"] == "end" for s in sc[:-1]):
        say("error", None, "The end card belongs at the end, once.")
    if sc[0]["type"] == "end":
        say("error", 1, "Open with a hook, not the end card.")
    elif sc[0]["type"] in ("statement", "keyword") and not _to_see(sc[0]):
        say("warning", 1, "The hook has nothing to look at. Give it an object.")
    pack = universe.current() if uses_universe(p) else None
    if uses_universe(p) and not pack:
        say("error", None, "This video uses the DGTL Universe, which isn't on this Mac. Bring it in, or take its people and places out.")
    look = p["look"]
    if look["picture"] != "plain" and not uses_universe(p):
        say("warning", None, f"{cat['looks']['picture'][look['picture']]['name']} changes how places and people look, and no scene has any.")
    if look["said"] and not p["words"]:
        say("warning", None, "What is said can't be captioned until there is a voice with its words timed.")
    known = figures(p["script"]) | figures(" ".join(w["w"] for w in p["words"])) | figures(" ".join(p["facts"]))
    streak, assets = 1, 0
    for i, s in enumerate(sc):
        n, spec, dur = i + 1, cat["scenes"][s["type"]], end_of(p, i) - s["at"]
        for need in spec["needs"]:
            if not _has(s, need) and (need != "cta" or call(k["pages"][p["page"]])):      # a brand with no address has none to give
                say("error", n, f"A {spec['name'].lower()} scene needs {'two or more items' if need == 'items' else need}.")
        for field, most in LIMITS.items():
            if len(s.get(field, "")) > most:
                say("error", n, f"The {'call to action' if field == 'cta' else field} is {len(s[field])} characters. Keep it to {most}.")
        if len(s.get("items", [])) > spec.get("most", 12):
            say("error", n, f"A {spec['name'].lower()} scene holds {spec['most']} items at most.")
        for it in s.get("items", []):
            if "value" in spec.get("items", []) and "value" not in it:
                say("error", n, f"\"{it['label'] or 'An item'}\" has no figure.")
        # one gold moment a scene
        text, starred = s.get("text", ""), "*" in s.get("text", "")
        if text.count("*") % 2:
            say("error", n, "A gold phrase is opened and never closed: put a * at both ends.")
        elif text.count("*") > 2:
            say("error", n, "Mark one phrase in gold, not several.")
        if s["type"] == "end" and s["gold"] not in ("chip", "none"):
            say("error", n, "On the end card the gold belongs to the call to action.")
        if starred and s["gold"] != "text":
            say("error", n, f"The text marks a gold phrase but the scene's gold is \"{s['gold']}\". One gold moment a scene.")
        if s["gold"] == "text" and not starred:
            say("error", n, "The gold is on the text, but no phrase is marked *like this*.")
        if s["gold"] == "asset" and not s.get("asset"):
            say("error", n, "The gold is on the object, but there is no object.")
        if s["gold"] == "value" and s["type"] not in ("number", "bars", "dots", "gauge", "compare", "formula", "steps"):
            say("error", n, "The gold is on a figure, but this scene has none.")
        if s["gold"] == "value" and s["type"] in ("bars", "compare", "steps") and not 0 <= s.get("pick", -1) < len(s.get("items", [])):
            say("error", n, "Say which item is the gold one with `pick` (counting from 0).")
        # figures come from somewhere
        if spec.get("source") and not s.get("source"):
            say("error", n, "Every figure or quote needs a source line.")
        loose = figures(shown(s)) - known
        if loose and (p["script"].strip() or p["words"] or p["facts"]):
            say("error", n, f"{', '.join(sorted(loose))} isn't in the script or the facts.")
        # long enough to read, short enough to fit
        if s["type"] == "end":
            if dur < m["endCard"] - 0.02:
                say("error", n, f"Hold the end card for {m['endCard']} seconds.")
            if s.get("cta") and not s["cta"].endswith("→"):
                say("warning", n, "End the call to action with an arrow →.")
        else:
            count = len(shown(s).split())
            want = max(m["holdMin"], m["holdWord"] * count * (0.6 if p["words"] else 1))
            if dur < min(want, 6.0) - 0.05:
                say("error" if dur < 0.7 else "warning", n, f"{count} words need about {want:.1f} s; this scene has {dur:.1f} s.")
        words = plain(text).split()
        if s["type"] == "keyword" and len(words) > 4:
            say("error", n, "A keyword scene holds three words at most. Use a statement.")
        if s["type"] == "keyword" and any(len(w) > 13 for w in words):
            say("warning", n, "That word is too long to set large. Pick a shorter one.")
        if s["type"] == "statement" and len(words) > 22:
            say("error", n, "Too many words for one frame. Split the scene.")
        if s["type"] in ("number", "dots", "gauge", "formula") and len(words) > 14:
            say("warning", n, "Keep the line beside a figure under 14 words.")
        if re.search(r"[!#]|[\U0001F300-\U0001FAFF]", shown(s)):
            say("error", n, "No exclamation marks, hashtags or emoji on screen.")
        if re.search(r"\b[A-Z]{4,}\b", plain(text)) and plain(text).upper() == plain(text) and len(words) > 1:
            say("warning", n, "Sentence case, not capitals.")
        if pack:
            _check_world(n, s, pack, say)
        if s.get("place") or s.get("cast"):
            assets += 1
            if i and all(s.get(k) == sc[i - 1].get(k) for k in ("place", "cast", "shot")):
                say("warning", n, "The same shot twice in a row. Change the shot, or what they do.")
        elif s.get("asset"):
            assets += 1
            if i and sc[i - 1].get("asset", {}).get("id") == s["asset"]["id"]:
                say("warning", n, "The same object twice in a row. Change one.")
        # rhythm
        if i:
            same = s["ground"] == sc[i - 1]["ground"] and not s.get("place") and not sc[i - 1].get("place")      # a place has no ground
            streak = streak + 1 if same else 1
            if streak == 3:
                say("warning", n, f"Three scenes in a row on the {s['ground']} ground. Change one.")
    if len(sc) > 3:
        big = sum(s["in"] != "cut" for s in sc)
        if big > len(sc) * 0.5:
            say("warning", None, "More than half the scenes arrive with a transition. Most should cut.")
        if assets < len(sc) / 3 and not sum(s["type"] in ("number", "bars", "dots", "gauge", "formula") for s in sc) > len(sc) / 3:
            say("warning", None, "Few scenes have an object or a figure. Give more of them something to look at.")
    real = credits(p)["people"] if pack else []
    if real:
        say("note", None, f"{_and(real)} {'is a real person' if len(real) == 1 else 'are real people'}. Get their yes before this is posted.")
    if p["words"] and p["words"][-1]["t"] > sc[-1]["at"] + 0.4:
        say("warning", len(sc), "Someone is still talking over the end card.")
    order = {"error": 0, "warning": 1, "note": 2}
    return sorted(out, key=lambda x: (order[x["level"]], x["scene"] or 0))


def errors(p: dict) -> list[dict]:
    return [x for x in check(p) if x["level"] == "error"]


def report(p: dict) -> str:
    """check, as lines an agent can read."""
    rows = check(p)
    if not rows:
        return "Nothing to fix."
    return "\n".join(f"{x['level']}: {'scene ' + str(x['scene']) + ': ' if x['scene'] else ''}{x['text']}" for x in rows)
