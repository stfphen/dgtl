"""Articles and podcast episodes from the Influence Journal, read-only.

DGTL_JOURNAL names a journal folder. Without it, the DGTL repository on this Mac is asked what is on
origin/main, through git and without touching its checkout, so only merged pieces show and it doesn't
matter which branch is checked out. With neither (another Mac) the list is empty and the window
leaves the choice out.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

from .. import paths
from .project import MotionError, figures
from .words import cues

_REF = re.compile(r"^[a-z0-9-]{1,120}$")
KINDS = {"article": ("articles", "article.json"), "podcast": ("podcast", "episode.json")}


def _folder() -> Path | None:
    env = os.environ.get("DGTL_JOURNAL")
    d = Path(env).expanduser() if env else None
    return d if d and d.is_dir() else None


def _repo() -> Path | None:
    if "DGTL_JOURNAL" in os.environ:
        return None
    d = Path(os.environ.get("DGTL_REPO") or Path.home() / "dgtl").expanduser()
    return d if (d / ".git").exists() else None


def _git(repo: Path, *args: str, stdin: bytes | None = None) -> bytes:
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0"}
    r = subprocess.run(["git", "-C", str(repo), *args], input=stdin, capture_output=True, timeout=60, env=env)
    if r.returncode:
        raise MotionError("Could not read the journal from the DGTL repository.")
    return r.stdout


def _manifests() -> list[tuple[str, str, dict]]:
    """[(kind, ref, manifest)] for everything in the journal."""
    out: list[tuple[str, str, dict]] = []
    if (d := _folder()):
        for kind, (sub, name) in KINDS.items():
            for f in sorted(d.glob(f"{sub}/*/{name}")):
                try:
                    out.append((kind, f.parent.name, json.loads(f.read_text())))
                except (OSError, ValueError):
                    continue
    elif (r := _repo()):
        names = [n for n in _git(r, "ls-tree", "-r", "--name-only", "origin/main", "journal/articles", "journal/podcast").decode().splitlines()
                 if n.count("/") == 3 and n.rsplit("/", 1)[1] in ("article.json", "episode.json")]
        raw, at = _git(r, "cat-file", "--batch", stdin="".join(f"origin/main:{n}\n" for n in names).encode()), 0
        for n in names:
            end = raw.index(b"\n", at)
            size = int(raw[at:end].split()[-1])
            body, at = raw[end + 1:end + 1 + size], end + size + 2
            try:
                out.append(("article" if n.endswith("article.json") else "podcast", n.split("/")[2], json.loads(body)))
            except ValueError:
                continue
    return out


def available() -> bool:
    return bool(_folder() or _repo())


def listing() -> list[dict]:
    rows = [{"kind": k, "ref": ref, "title": str(m.get("title") or ref), "date": str(m.get("datePublished") or m.get("date") or "")[:10],
             "about": str(m.get("dek") or m.get("description") or "")[:240]} for k, ref, m in _manifests()]
    return sorted(rows, key=lambda r: r["date"], reverse=True)


def _file(kind: str, ref: str, rel: str) -> Path:
    """A file that belongs to a piece. Out of git it is copied once, under its own hash, and kept: projects point at it."""
    sub = KINDS[kind][0]
    if ".." in Path(rel).parts or Path(rel).is_absolute():
        raise MotionError("That file is outside the journal.")
    if (d := _folder()):
        f = d / sub / ref / rel
    else:
        r = _repo()
        name = f"origin/main:journal/{sub}/{ref}/{rel}"
        sha = _git(r, "rev-parse", name).decode().strip()
        f = paths.data_dir() / "journal" / sha[:16] / Path(rel).name
        if not f.is_file():
            f.parent.mkdir(parents=True, exist_ok=True)
            tmp = f.with_suffix(f"{f.suffix}.{os.getpid()}")
            tmp.write_bytes(_git(r, "cat-file", "blob", sha))
            tmp.replace(f)
    if not f.is_file():
        raise MotionError(f"{rel} is missing from {ref}.")
    return f


def _plain(md: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\*\*|__|`", "", re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", str(md or "")))).strip()


def _paragraphs(body: list) -> list[str]:
    out: list[str] = []
    for b in body or []:
        if not isinstance(b, dict):
            continue
        if b.get("type") == "figure":
            out += [_plain(b.get(k)) for k in ("alt", "caption") if b.get(k)]
        elif b.get("items"):
            out += [_plain(x if isinstance(x, str) else x.get("text") or x.get("a") or "") for x in b["items"]]
        elif b.get("rows"):
            out += [" | ".join(_plain(c) for c in row) for row in b["rows"] if isinstance(row, list)]
        elif b.get("text"):
            out.append(_plain(b["text"]))
    return [p for p in out if p]


def read(kind: str, ref: str) -> dict:
    """One piece: its lines with times (a podcast) or its paragraphs (an article), its facts and its sources."""
    if kind not in KINDS or not _REF.fullmatch(ref):
        raise MotionError("There is no such piece in the journal.")
    m = next((x for k, r, x in _manifests() if k == kind and r == ref), None)
    if m is None:
        raise MotionError("There is no such piece in the journal.")
    out = {"kind": kind, "ref": ref, "title": str(m.get("title") or ref), "about": str(m.get("dek") or m.get("description") or ""),
           "url": f"https://dgtlinfluence.com/{KINDS[kind][0]}/{ref}/",
           "sources": [f"{s.get('name', '')}: {s.get('title', '')}".strip(": ") for s in m.get("sources") or [] if isinstance(s, dict)]}
    if kind == "podcast":
        audio = m.get("audio") or {}
        if not audio.get("file"):
            raise MotionError("That episode has no recording yet.")
        out["voice"] = str(_file(kind, ref, audio["file"]))
        out["ai"] = any(isinstance(h, dict) and h.get("voice") for h in (m.get("hosts") or {}).values())
        out["lines"] = cues(_file(kind, ref, str(Path(audio["file"]).parent / "transcript.vtt")))
        out["facts"] = [_plain(t) for t in m.get("takeaways") or []]
    else:
        out["paragraphs"] = _paragraphs(m.get("body"))
        out["facts"] = [p for p in [out["about"], *out["paragraphs"]] if figures(p)] or out["paragraphs"][:12]
    return out
