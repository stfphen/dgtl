#!/usr/bin/env python3
"""Upload built DMGs to downloads.dgtl.mov and switch their buttons on.

For every artifact in releases/suite.json that has no url yet:

  1. find the DMG on this Mac and check its SHA-256 against the manifest
  2. rsync it to the VPS at  <slug>/<version>/<filename>   (only with --upload)
  3. download it back from the public address and check the SHA-256 again
  4. only then write the url into the manifest

Without --upload it changes nothing: it prints what it would do. Run
refresh-releases.py first so the manifest describes the files you have.

  python3 sites/dgtl-suite/tools/publish-dmg.py                  the plan, no changes
  python3 sites/dgtl-suite/tools/publish-dmg.py --upload         upload, verify, write urls
  python3 sites/dgtl-suite/tools/publish-dmg.py --link-only      files are already up:
                                                                 verify them and write urls
  python3 sites/dgtl-suite/tools/publish-dmg.py dgtlize --upload one app only

Uploads go over SSH with rsync, as you, to the folder the nginx publish host
(deploy/publish-host) serves at downloads.dgtl.mov. This script holds no key
and reads none: it uses whatever SSH access your Mac already has to the VPS.

A path is never overwritten. If the address already serves different bytes,
the script stops: a new build gets a new version, and so a new path.
"""
import argparse
import datetime
import hashlib
import http.client
import importlib.util
import json
import socket
import ssl
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
MANIFEST = TOOLS.parent / "releases" / "suite.json"
DEFAULT_HOST = "root@37.27.198.189"  # the VPS, as deploy/*/README.md reach it
DEFAULT_REMOTE_DIR = "/opt/dgtl-publish/site/downloads"
DEFAULT_BASE = "https://downloads.dgtl.mov"
AGENT = "dgtl-suite-publish"


def load_refresh():
    """refresh-releases.py knows where each app's DMGs are built."""
    spec = importlib.util.spec_from_file_location("refresh_releases", TOOLS / "refresh-releases.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def opener_for(connect_to):
    """A normal opener, or one that dials connect_to in place of a DNS lookup.

    The certificate is still checked against the URL's hostname, so pinning the
    address cannot make a wrong server pass. It is for a Mac whose resolver has
    not caught up with a new DNS record yet.
    """
    if not connect_to:
        return urllib.request.build_opener()

    class Pinned(http.client.HTTPSConnection):
        def connect(self):
            raw = socket.create_connection((connect_to, self.port), self.timeout)
            self.sock = ssl.create_default_context().wrap_socket(raw, server_hostname=self.host)

    class Handler(urllib.request.HTTPSHandler):
        def https_open(self, request):
            return self.do_open(Pinned, request)

    return urllib.request.build_opener(Handler())


def remote_sha256(url, connect_to=None):
    """SHA-256 and size of what the public address serves, or None if it is not there."""
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    try:
        with opener_for(connect_to).open(request, timeout=300) as response:
            digest, size = hashlib.sha256(), 0
            for block in iter(lambda: response.read(1 << 20), b""):
                digest.update(block)
                size += len(block)
            return digest.hexdigest(), size
    except urllib.error.HTTPError as error:
        if error.code in (403, 404):
            return None
        raise


def upload(host, remote_dir, key, path):
    """rsync one file into place. --ignore-existing: a served path is never replaced."""
    folder = "%s/%s" % (remote_dir.rstrip("/"), key.rsplit("/", 1)[0])
    steps = [
        ["ssh", host, "mkdir -p '%s'" % folder],
        ["rsync", "--ignore-existing", "--partial", "--progress",
         str(path), "%s:%s/" % (host, folder)],
        # nginx reads the folder as another user. Set the mode here, not with rsync's
        # --chmod: the rsync that ships with macOS does not take the F644 form.
        ["ssh", host, "chmod 755 '%s' && chmod 644 '%s/%s'" % (folder, folder, path.name)],
    ]
    for command in steps:
        print("    $ " + " ".join(command))
        if subprocess.run(command).returncode != 0:
            return False
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("apps", nargs="*", help="slugs to publish (default: every app with a DMG)")
    parser.add_argument("--upload", action="store_true", help="upload, verify and write urls")
    parser.add_argument("--link-only", action="store_true",
                        help="do not upload; verify files already at the address and write urls")
    parser.add_argument("--host", default=DEFAULT_HOST, help="SSH target (default: %(default)s)")
    parser.add_argument("--remote-dir", default=DEFAULT_REMOTE_DIR)
    parser.add_argument("--base-url", default=DEFAULT_BASE)
    parser.add_argument("--connect-to", metavar="IP",
                        help="dial this address for the public check instead of looking the "
                             "name up; the certificate is still checked against the hostname")
    parser.add_argument("--dmg-dir", action="append", default=[], metavar="slug=path",
                        help="look for a slug's DMGs here instead (repeatable)")
    args = parser.parse_args()
    if args.upload and args.link_only:
        parser.error("--upload and --link-only do not go together")

    refresh = load_refresh()
    overrides = {}
    for pair in args.dmg_dir:
        slug, _, path = pair.partition("=")
        overrides.setdefault(slug, []).append(Path(path).expanduser())

    manifest = json.loads(MANIFEST.read_text())
    base = args.base_url.rstrip("/")
    changed, failed, pending = 0, 0, 0

    for app in manifest["apps"]:
        slug = app["slug"]
        if args.apps and slug not in args.apps:
            continue
        for artifact in app.get("artifacts", []):
            name = artifact["filename"]
            key = "%s/%s/%s" % (slug, app["version"], name)
            url = "%s/%s" % (base, key)
            print("%s  %s" % (slug, name))
            if artifact.get("url"):
                print("    already linked: %s" % artifact["url"])
                continue

            dirs = overrides.get(slug) or refresh.APPS.get(slug, {}).get("dmg_dirs", [])
            local = refresh.find_dmg(dirs, name)
            if local is None and not args.link_only:
                print("    STOP: not found in %s" % ", ".join(str(d) for d in dirs))
                failed += 1
                continue
            if local is not None:
                local_sha = sha256_file(local)
                if local_sha != artifact["sha256"]:
                    print("    STOP: %s does not match the manifest's SHA-256." % local)
                    print("          Run refresh-releases.py, then try again.")
                    failed += 1
                    continue
                print("    local file matches the manifest: %s" % local)

            print("    address: %s" % url)
            if not (args.upload or args.link_only):
                print("    would rsync to %s:%s/%s, verify, then write the url" % (args.host, args.remote_dir, key))
                pending += 1
                continue

            found = remote_sha256(url, args.connect_to)
            if found and found[0] != artifact["sha256"]:
                print("    STOP: that address already serves different bytes (%s)." % found[0])
                print("          A path is never overwritten. Bump the version and rebuild.")
                failed += 1
                continue
            if not found:
                if args.link_only:
                    print("    STOP: nothing is served at that address yet.")
                    failed += 1
                    continue
                if not upload(args.host, args.remote_dir, key, local):
                    print("    STOP: the upload failed. Nothing was written to the manifest.")
                    failed += 1
                    continue
                found = remote_sha256(url, args.connect_to)
                if not found or found[0] != artifact["sha256"]:
                    print("    STOP: uploaded, but the public address does not serve the same bytes yet.")
                    print("          Check the DNS record and the publish-host container, then run with --link-only.")
                    failed += 1
                    continue
            else:
                print("    already uploaded")
            print("    verified from the public address: %d bytes, SHA-256 matches" % found[1])
            artifact["url"] = url
            changed += 1

    if changed:
        manifest["manifest_updated"] = datetime.date.today().isoformat()
        MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
        print("\nwrote %d url(s) to %s" % (changed, MANIFEST))
    elif pending:
        print("\n%d file(s) ready. Nothing changed. Run again with --upload." % pending)
    elif not failed:
        print("\nnothing to do")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
