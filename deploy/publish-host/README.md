# DGTL Publish Host

One nginx container serving the publish destinations that live on new hostnames:

| Hostname | Root | Destination key |
|---|---|---|
| `pitch.dgtl.ltd/<slug>/` | `/data/pitch-ltd` | `pitch-ltd` |
| `shoots.dgtl.gallery/<slug>/` | `/data/gallery` | `gallery` |
| `sets.dgtl.pics/<slug>/` | `/data/pics` | `pics` |
| `watch.dgtl.mov/<slug>/` | `/data/mov` | `mov` |
| `downloads.dgtl.mov/<app>/<version>/<file>` | `/data/downloads` | none: rsync, not the portal |

Content is written by [`../publish-portal`](../publish-portal) and mounted here
read-only, the same split `report-host` uses.

**Subdomains, not apexes, on purpose.** `dgtl.gallery` and `dgtl.pics` serve their own
placeholder sites on Hostinger (`2.57.91.91`) and `dgtl.mov` serves a live site on this
VPS. Repointing those apexes would have taken three live sites offline.

Every host is **private by URL**: the apex serves the baked-in branded placeholder, the
`robots.txt` disallows all, and every response carries
`X-Robots-Tag: noindex, nofollow`. Published slugs are never listed. The one destination
that *does* publish an index of its slugs is `pitch.dgtlmag.com`, served by the older
[`../decks`](../decks) container.

```bash
sudo mkdir -p /opt/dgtl-publish/site/{pitch-ltd,gallery,pics,mov,downloads}
docker compose up -d --build
curl -sI http://127.0.0.1:8093/ -H 'Host: pitch.dgtl.ltd'
```

Adding a hostname: a `map` line in `nginx.conf`, a `Host()` in `docker-compose.yml`, a
volume in both this compose and the portal's, an entry in
`../publish-portal/targets.json`, and an A record → `37.27.198.189`.

## `downloads.dgtl.mov`: app installers

The DMGs linked from the DGTL Software site (`sites/dgtl-suite`). It has its own `server`
block because it is not a publish destination. Only `.dmg` and `.sha256` files are served,
with `Cache-Control: immutable` and `Content-Disposition: attachment`. Everything else is a
404 and nothing is listed.

Files are put there by `sites/dgtl-suite/tools/publish-dmg.py`, which rsyncs to
`/opt/dgtl-publish/site/downloads/<app>/<version>/`, never overwrites a file, and checks the
SHA-256 from the public address before it links anything. Needs an A record
`downloads.dgtl.mov` → `37.27.198.189`, then a rebuild of this container.
