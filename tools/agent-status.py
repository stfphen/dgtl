#!/usr/bin/env python3
"""Agent / worktree status board for this repo.

Prints a Markdown snapshot of every git worktree, every local branch whose
work is not on origin, the files several worktrees are editing at once, and
the open pull requests. Read-only: it never commits, pushes, prunes or
switches anything. `--fetch` runs `git fetch --prune` first.

    python3 tools/agent-status.py            # board to stdout
    python3 tools/agent-status.py --fetch    # refresh origin first
    python3 tools/agent-status.py --no-gh    # skip the GitHub PR list

Works from any worktree of the repo. Stdlib only, so it can be copied into
another repository unchanged.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import shutil
import subprocess
from collections import defaultdict

# Append-only logs: overlapping edits are expected and resolved by keeping
# both sides in date order, so they are reported apart from real collisions.
APPEND_ONLY = {
    "brain/50-Audit-Log/51-Timeline.md",
    "brain/50-Audit-Log/52-Decision-Log.md",
    "brain/50-Audit-Log/53-Known-Issues.md",
}


def git(*args: str, cwd: str | None = None, check: bool = False) -> str:
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)
    if check and r.returncode != 0:
        raise SystemExit(f"git {' '.join(args)} failed: {r.stderr.strip()}")
    return r.stdout.strip() if r.returncode == 0 else ""


def ref_exists(ref: str) -> bool:
    return subprocess.run(
        ["git", "rev-parse", "--verify", "--quiet", ref], capture_output=True
    ).returncode == 0


def age(iso: str) -> str:
    if not iso:
        return "?"
    when = dt.datetime.fromisoformat(iso)
    return f"{(dt.datetime.now(when.tzinfo) - when).days}d"


def worktrees() -> list[dict]:
    out, cur = [], {}
    for line in git("worktree", "list", "--porcelain", check=True).splitlines() + [""]:
        if not line:
            if cur:
                out.append(cur)
            cur = {}
            continue
        key, _, val = line.partition(" ")
        cur[key] = val or True
    return out


def status(path: str) -> dict:
    raw = subprocess.run(
        ["git", "status", "--porcelain=v1", "-z"], cwd=path, capture_output=True, text=True
    ).stdout
    parts = raw.split("\0")
    files, counts = [], {"modified": 0, "untracked": 0, "conflicted": 0}
    i = 0
    while i < len(parts):
        entry = parts[i]
        i += 1
        if len(entry) < 4:
            continue
        xy, name = entry[:2], entry[3:]
        if xy[0] in "RC":  # rename/copy: the next field is the old path
            i += 1
        files.append(name)
        if xy == "??":
            counts["untracked"] += 1
        elif "U" in xy or xy in ("AA", "DD"):
            counts["conflicted"] += 1
        else:
            counts["modified"] += 1
    return {"files": files, **counts}


def remote_ref(branch: str, cwd: str | None = None) -> str | None:
    up = git("rev-parse", "--abbrev-ref", "--symbolic-full-name", f"{branch}@{{u}}", cwd=cwd)
    if up and ref_exists(up):
        return up
    same = f"origin/{branch}"
    return same if ref_exists(same) else None


def unique_commits(base: str, branch: str, cwd: str | None = None) -> int:
    """Non-merge commits on branch whose patch is not already in base."""
    out = git("cherry", base, branch, cwd=cwd)
    return sum(1 for l in out.splitlines() if l.startswith("+"))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--base", default="origin/main")
    ap.add_argument("--fetch", action="store_true", help="git fetch --prune first")
    ap.add_argument("--no-gh", action="store_true", help="skip the open-PR list")
    args = ap.parse_args()

    if args.fetch:
        git("fetch", "--all", "--prune")
    base = args.base
    base_tip = git("log", "-1", "--format=%h %ci %s", base, check=True)
    repo_root = os.path.dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir"))
    wt_prefix = os.path.join(repo_root, ".claude", "worktrees") + os.sep

    def short(p: str) -> str:
        if p.startswith(wt_prefix):
            return p[len(wt_prefix):]
        return "(main checkout)" if p == repo_root else p.replace(os.path.expanduser("~"), "~")

    now = dt.datetime.now().astimezone().strftime("%Y-%m-%d %H:%M %Z")
    print(f"# Agent status board\n\nGenerated {now} against `{base}` = `{base_tip}`.\n")
    print("A snapshot: sessions keep moving, so re-check a row right before acting on it.\n")

    # ---- worktrees ---------------------------------------------------------
    rows, touched, prunable = [], defaultdict(set), []
    checked_out = set()
    for wt in worktrees():
        path = wt["worktree"]
        branch = wt.get("branch", "").removeprefix("refs/heads/") or "(detached)"
        checked_out.add(branch)
        if not os.path.isdir(path):
            prunable.append((path, branch, "locked" if wt.get("locked") else "prunable"))
            continue
        st = status(path)
        behind, ahead = (git("rev-list", "--left-right", "--count", f"{base}...HEAD", cwd=path) or "0 0").split()
        rem = remote_ref(branch, cwd=path) if branch != "(detached)" else None
        if rem:
            unpushed = int(git("rev-list", "--count", f"{rem}..HEAD", cwd=path) or 0)
            pushed = "pushed" if unpushed == 0 else f"**{unpushed} unpushed**"
        else:
            pushed = "**not on origin**" if unique_commits(base, "HEAD", cwd=path) else "-"
        last = git("log", "-1", "--format=%cI", cwd=path)
        dirty = []
        if st["conflicted"]:
            dirty.append(f"**{st['conflicted']} conflicted**")
        if st["modified"]:
            dirty.append(f"{st['modified']} modified")
        if st["untracked"]:
            dirty.append(f"{st['untracked']} untracked")
        merged = ahead == "0" and not dirty
        verdict = (
            "merged/clean: can be cleaned up" if merged
            else "conflicts: mid-merge" if st["conflicted"]
            else "uncommitted work" if dirty
            else "ready to push/PR" if "not on origin" in pushed or "unpushed" in pushed
            else "pushed, awaiting PR/merge"
        )
        rows.append((short(path), branch, ", ".join(dirty) or "clean", f"{ahead}/{behind}", pushed, age(last), verdict))
        mb = git("merge-base", base, "HEAD", cwd=path)
        changed = git("diff", "--name-only", f"{mb}..HEAD", cwd=path).splitlines() if mb else []
        for f in set(changed) | set(st["files"]):
            touched[f].add(short(path))

    print("## Worktrees\n")
    print("| Worktree | Branch | Working tree | Ahead/behind main | Origin | Last commit | Verdict |")
    print("|---|---|---|---|---|---|---|")
    for r in sorted(rows, key=lambda r: (r[6].startswith("merged"), r[0])):
        print("| " + " | ".join(f"`{c}`" if i < 2 else c for i, c in enumerate(r)) + " |")

    if prunable:
        print("\n### Worktree entries whose folder is gone\n")
        print("Their branches still exist. Do not prune until the branch is backed up or confirmed dead.\n")
        for p, b, how in prunable:
            print(f"- `{short(p)}`: branch `{b}` ({how})")

    # ---- at-risk branches --------------------------------------------------
    print("\n## Local work that exists only on this Mac\n")
    print("Local branches with commits whose patches are not in main and are not on origin.\n")
    risky = []
    for line in git("for-each-ref", "--format=%(refname:short)|%(committerdate:iso-strict)|%(subject)", "refs/heads").splitlines():
        b, when, subj = line.split("|", 2)
        n = unique_commits(base, b)
        if not n:
            continue
        rem = remote_ref(b)
        unpushed = int(git("rev-list", "--count", f"{rem}..{b}") or 0) if rem else n
        if rem and unpushed == 0:
            continue
        # Backed up under another name (e.g. backup/<branch>): some remote ref holds the tip.
        if git("branch", "-r", "--contains", b):
            continue
        where = "checked out" if b in checked_out else "no worktree"
        risky.append((b, n, "not on origin" if not rem else f"{unpushed} ahead of {rem}", age(when), where, subj[:70]))
    if risky:
        print("| Branch | Unique commits | Origin | Age | Worktree | Tip |")
        print("|---|---|---|---|---|---|")
        for r in sorted(risky, key=lambda r: r[3]):
            print(f"| `{r[0]}` | {r[1]} | {r[2]} | {r[3]} | {r[4]} | {r[5]} |")
    else:
        print("None.")

    # ---- collisions --------------------------------------------------------
    hot = {f: sorted(w) for f, w in touched.items() if len(w) > 1}
    real = {f: w for f, w in hot.items() if f not in APPEND_ONLY}
    logs = {f: w for f, w in hot.items() if f in APPEND_ONLY}
    print("\n## Files edited in more than one worktree\n")
    print("CLAUDE.md: never edit the same files in two worktrees at once. Land these one at a time;")
    print("each next branch merges main before its PR.\n")
    if real:
        by_dir = defaultdict(list)
        for f, w in sorted(real.items()):
            by_dir[os.path.dirname(f) or "."].append((f, w))
        for d, items in sorted(by_dir.items()):
            for f, w in items:
                print(f"- `{f}`: {', '.join(f'`{x}`' for x in w)}")
    else:
        print("None outside the append-only logs.")
    if logs:
        print("\nAppend-only logs (conflicts expected; keep both sides in date order):\n")
        for f, w in sorted(logs.items()):
            print(f"- `{f}`: {len(w)} worktrees")

    # ---- PRs ---------------------------------------------------------------
    if not args.no_gh and shutil.which("gh"):
        r = subprocess.run(
            ["gh", "pr", "list", "--state", "open", "--limit", "100",
             "--json", "number,title,headRefName,updatedAt,isDraft"],
            capture_output=True, text=True,
        )
        print("\n## Open pull requests\n")
        if r.returncode != 0:
            print(f"(gh failed: {r.stderr.strip()[:200]})")
        else:
            prs = json.loads(r.stdout or "[]")
            if not prs:
                print("None.")
            for p in sorted(prs, key=lambda p: p["number"]):
                days = int(age(p["updatedAt"]).rstrip("d"))
                stale = " **stale**" if days > 30 else ""
                draft = " draft" if p["isDraft"] else ""
                print(f"- #{p['number']}{draft} `{p['headRefName']}`, last updated {days}d ago{stale}: {p['title']}")


if __name__ == "__main__":
    main()
