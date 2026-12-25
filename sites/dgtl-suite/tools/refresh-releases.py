#!/usr/bin/env python3
"""Refresh sites/dgtl-suite/releases/suite.json from the app checkouts.

Standard library only. Every source is read, never written: git is used only
as `git -C <dir> log -1 ...` and `git -C <dir> show <ref>:<file>`, and DMGs are
only stat'ed and hashed. Nothing is fetched, pulled or checked out.

Refreshed per app:  version, commit, updated, artifacts (filename, size_bytes,
                    sha256, built) and distribution, which moves only between
                    "dmg" and "dmg-unbuilt". "source" and "web" are never touched.
Kept as written:    slug, vol, name, category, tagline, page, site, channel,
                    platform, distribution_note, and an artifact's id, label,
                    notarized and url.
manifest_updated becomes today only when something else changed.

An artifact's url survives only while its file is byte-for-byte the one the url
was set for (same filename and same SHA-256). If the file changed, the url is
set to null and a warning says the new file must be uploaded.

Usage:
  python3 sites/dgtl-suite/tools/refresh-releases.py            # rewrite in place
  python3 sites/dgtl-suite/tools/refresh-releases.py --check    # report, exit 1 if stale
  python3 sites/dgtl-suite/tools/refresh-releases.py --root dgtlize=/path/to/clone
  python3 sites/dgtl-suite/tools/refresh-releases.py --dmg-dir dgtlize=/path/to/dist
"""
import argparse
import datetime
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
MANIFEST = TOOLS.parent / "releases" / "suite.json"
REPO = TOOLS.parents[2]  # the dgtl checkout this site lives in
HOME = Path.home()

PACKAGE_JSON = ("package.json", r'"version"\s*:\s*"([^"]+)"')

# slug -> where to look. `version` is (file, regex with one group) or None.
# `dmgs` is a list of (artifact id, label, filename template).
APPS = {
    "clipvault": {
        "root": HOME / "Documents" / "clip-vault",
        "refs": ["origin/main", "HEAD"],
        "version": ("pyproject.toml", r'(?m)^version\s*=\s*"([^"]+)"'),
        "dmg_dirs": [HOME / "Code" / "clipvault-dmg" / "dist", HOME / "Documents" / "clip-vault" / "dist"],
        "dmgs": [
            ("macos-arm64", "Apple Silicon", "ClipVault-{version}-apple-silicon.dmg"),
            ("macos-x86_64", "Intel", "ClipVault-{version}-intel.dmg"),
        ],
    },
    "dgtlize": {
        "root": HOME / "Code" / "dgtlize",
        "refs": ["origin/main"],
        # the same line native/build-dmg.sh reads with sed
        "version": ("dgtlize/__init__.py", r'(?m)^__version__ = "(.*)"$'),
        "dmg_dirs": [HOME / "Code" / "dgtlize-dmg" / "dist", HOME / "Code" / "dgtlize" / "dist"],
        "dmgs": [
            ("macos-arm64", "Apple Silicon", "DGTLize-{version}-apple-silicon.dmg"),
            ("macos-x86_64", "Intel", "DGTLize-{version}-intel.dmg"),
        ],
    },
    "sample-forge": {
        "root": HOME / "Code" / "sample-forge-main",
        "refs": ["origin/main"],
        "version": PACKAGE_JSON,
        "dmg_dirs": [HOME / "Code" / "sample-forge-dmg" / "dist", HOME / "Code" / "sample-forge-main" / "dist",
                     HOME / "Code" / "sample-forge" / "dist"],
        "dmgs": [("macos-universal", "Intel and Apple Silicon", "Sample-Forge-{version}.dmg")],
    },
    "dgtl-remix": {
        "root": HOME / "Code" / "dgtl-remix",
        "refs": ["origin/main"],
        "version": PACKAGE_JSON,
        "dmg_dirs": [HOME / "Code" / "dgtl-remix-dmg" / "dist", HOME / "Code" / "dgtl-remix" / "dist"],
        "dmgs": [
            ("macos-arm64", "Apple Silicon", "DGTL-Remix-{version}-apple-silicon.dmg"),
            ("macos-x86_64", "Intel", "DGTL-Remix-{version}-intel.dmg"),
        ],
    },
    "slate": {
        "root": HOME / "Code" / "slate",
        "refs": ["origin/main"],
        "version": PACKAGE_JSON,
        "dmg_dirs": [HOME / "Code" / "slate-dmg" / "dist", HOME / "Code" / "slate" / "dist"],
        "dmgs": [("macos-universal", "Intel and Apple Silicon", "Slate-{version}.dmg")],
    },
    "culture-engine": {
        "root": HOME / "Code" / "culture-engine",
        "refs": ["origin/main"],
        "version": PACKAGE_JSON,
        "dmg_dirs": [HOME / "Code" / "culture-engine-dmg" / "dist", HOME / "Code" / "culture-engine" / "dist"],
        "dmgs": [("macos-universal", "Intel and Apple Silicon", "Culture-Engine-{version}.dmg")],
    },
    "dgtl-os": {"root": REPO, "refs": ["HEAD"], "version": None, "pathspec": "apps/dgtl-os"},
}

warnings = []


def warn(message):
    warnings.append(message)
    print("warning: " + message, file=sys.stderr)


def git(root, *args):
    """Run a read-only git command in root. Returns stdout, or None on failure."""
    try:
        out = subprocess.run(["git", "-C", str(root)] + list(args), capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return out.stdout if out.returncode == 0 else None


def head_of(root, refs, pathspec=None):
    """(ref, short hash, commit date) of the first ref that resolves."""
    for ref in refs:
        args = ["log", "-1", "--format=%h%x09%cs", ref]
        if pathspec:
            args += ["--", pathspec]
        out = git(root, *args)
        if out and "\t" in out:
            commit, day = out.strip().split("\t", 1)
            return ref, commit, day
    return None


def read_version(root, ref, spec):
    """The version as committed at ref; the working file only if git can't show it."""
    path, pattern = spec
    text = git(root, "show", "%s:%s" % (ref, path))
    if text is None:
        try:
            text = (root / path).read_text(encoding="utf-8")
        except OSError:
            return None
    found = re.search(pattern, text)
    return found.group(1) if found else None


def sha256_of(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def find_dmg(dirs, filename):
    """The newest file of that name across the dist folders, or None."""
    found = [d / filename for d in dirs if (d / filename).is_file()]
    return max(found, key=lambda p: p.stat().st_mtime) if found else None


def refresh_artifacts(slug, app, spec, version, dmg_dirs):
    """New artifacts list for a dmg / dmg-unbuilt app, keeping hand-set fields."""
    old_by_id = {a.get("id"): a for a in app.get("artifacts", [])}
    fresh = []
    for art_id, label, template in spec["dmgs"]:
        filename = template.format(version=version)
        old = old_by_id.get(art_id)
        path = find_dmg(dmg_dirs, filename)
        if path is None:
            if old and old.get("filename") == filename:
                # Recorded for this version, but the file is not on this Mac: keep
                # the record instead of erasing a checksum we cannot recompute.
                warn("%s: %s is in the manifest but was not found in %s; kept as recorded, not re-verified."
                     % (slug, filename, ", ".join(str(d) for d in dmg_dirs)))
                fresh.append(old)
            elif old and old.get("url"):
                warn("%s: %s is gone and no %s has been built; its download url is dropped with it."
                     % (slug, old.get("filename"), filename))
            continue
        stat = path.stat()
        entry = dict(old) if old else {"id": art_id, "label": label, "filename": None, "url": None,
                                       "size_bytes": None, "sha256": None, "built": None, "notarized": False}
        new_sha = sha256_of(path)
        if old and old.get("url") and (old.get("filename") != filename or old.get("sha256") != new_sha):
            warn("%s: %s changed (was %s, sha256 %s). url set to null: upload the new file, check its "
                 "SHA-256, then set the url by hand." % (slug, filename, old.get("filename"), old.get("sha256")))
            entry["url"] = None
        entry["filename"] = filename
        entry["size_bytes"] = stat.st_size
        entry["sha256"] = new_sha
        entry["built"] = datetime.date.fromtimestamp(stat.st_mtime).isoformat()
        fresh.append(entry)
    return fresh


def refresh_app(app, roots, dmg_overrides):
    """Mutates app in place. Returns a list of 'field: old -> new' strings."""
    slug = app["slug"]
    spec = APPS.get(slug)
    if spec is None:
        warn("%s: no source is configured in this script; left untouched." % slug)
        return []
    root = Path(roots.get(slug, spec["root"])).expanduser()
    if not root.is_dir():
        warn("%s: checkout not found at %s; left untouched." % (slug, root))
        return []
    head = head_of(root, spec["refs"], spec.get("pathspec"))
    if head is None:
        warn("%s: could not read a commit from %s (%s); left untouched." % (slug, root, ", ".join(spec["refs"])))
        return []
    ref, commit, day = head

    new = {"commit": commit, "updated": day}
    if spec["version"]:
        version = read_version(root, ref, spec["version"])
        if version is None:
            warn("%s: could not read the version from %s at %s; left untouched." % (slug, spec["version"][0], ref))
            return []
        new["version"] = version
    else:
        version = app.get("version")

    if spec.get("dmgs") and app.get("distribution") in ("dmg", "dmg-unbuilt"):
        dmg_dirs = [Path(p).expanduser() for p in dmg_overrides.get(slug, spec["dmg_dirs"])]
        new["artifacts"] = refresh_artifacts(slug, app, spec, version, dmg_dirs)
        new["distribution"] = "dmg" if new["artifacts"] else "dmg-unbuilt"

    changes = []
    for key, value in new.items():
        if app.get(key) != value:
            if key == "artifacts":
                changes.extend(describe_artifacts(app.get(key, []), value))
            else:
                changes.append("%s: %s -> %s" % (key, json.dumps(app.get(key)), json.dumps(value)))
            app[key] = value
    return changes


def describe_artifacts(old, new):
    lines = []
    old_by_id = {a.get("id"): a for a in old}
    new_by_id = {a.get("id"): a for a in new}
    for art_id, entry in new_by_id.items():
        before = old_by_id.get(art_id)
        if before is None:
            lines.append("artifacts[%s]: added %s (%d bytes, sha256 %s, built %s)"
                         % (art_id, entry["filename"], entry["size_bytes"], entry["sha256"], entry["built"]))
            continue
        for key in entry:
            if before.get(key) != entry[key]:
                lines.append("artifacts[%s].%s: %s -> %s"
                             % (art_id, key, json.dumps(before.get(key)), json.dumps(entry[key])))
    for art_id, before in old_by_id.items():
        if art_id not in new_by_id:
            lines.append("artifacts[%s]: removed %s" % (art_id, before.get("filename")))
    if not lines and old != new:
        lines.append("artifacts: reordered")
    return lines


def pairs(values, flag):
    out = {}
    for item in values or []:
        if "=" not in item:
            sys.exit("%s takes name=path, got %r" % (flag, item))
        name, path = item.split("=", 1)
        if name not in APPS:
            sys.exit("%s: unknown app %r (known: %s)" % (flag, name, ", ".join(APPS)))
        out.setdefault(name, []).append(path)
    return out


def main():
    parser = argparse.ArgumentParser(description="Refresh releases/suite.json from the app checkouts (read-only).")
    parser.add_argument("--check", action="store_true",
                        help="print what would change and exit 1 if the manifest is stale; write nothing")
    parser.add_argument("--root", action="append", metavar="NAME=PATH",
                        help="use another checkout for an app, e.g. --root dgtlize=~/Code/dgtlize-cut")
    parser.add_argument("--dmg-dir", action="append", metavar="NAME=PATH",
                        help="look for an app's DMGs here instead of the defaults (repeatable)")
    parser.add_argument("--manifest", default=str(MANIFEST), help=argparse.SUPPRESS)
    args = parser.parse_args()

    roots = {name: paths[-1] for name, paths in pairs(args.root, "--root").items()}
    dmg_overrides = pairs(args.dmg_dir, "--dmg-dir")

    manifest_path = Path(args.manifest)
    original = manifest_path.read_text(encoding="utf-8")
    manifest = json.loads(original)

    changed = False
    for app in manifest["apps"]:
        for line in refresh_app(app, roots, dmg_overrides):
            changed = True
            print("%s  %s" % (app["slug"], line))

    if changed:
        today = datetime.date.today().isoformat()
        if manifest.get("manifest_updated") != today:
            print("manifest_updated: %s -> %s" % (json.dumps(manifest.get("manifest_updated")), json.dumps(today)))
            manifest["manifest_updated"] = today

    text = json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"
    stale = text != original
    if stale and not changed:
        print("formatting only: the file is not in this script's canonical JSON layout")

    summary = "%d app(s) read, %d warning(s)" % (len(manifest["apps"]), len(warnings))
    if args.check:
        print(("STALE: suite.json needs a refresh" if stale else "OK: suite.json is current") + " (" + summary + ")")
        return 1 if stale else 0
    if stale:
        manifest_path.write_text(text, encoding="utf-8")
        print("wrote %s (%s)" % (manifest_path, summary))
    else:
        print("no changes: suite.json is current (%s)" % summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
