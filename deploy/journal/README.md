# dgtl-journal — the Influence Journal on `dgtlinfluence.com`

Static host for `journal/`, served by nginx in a container and fronted by the **Coolify** proxy
already running on the VPS. Mirrors `deploy/decks/`, with one structural difference: the Journal
serves at the **domain root**, not a subpath.

**Live URL pattern:** `https://dgtlinfluence.com/packs/<slug>/`

> **Do not use `deploy/vps/traefik/`.** Coolify's proxy already owns ports 80/443 on this host, and
> that compose file's own header says not to run it here. This resource attaches to Coolify's
> existing `coolify` network instead.

## Status: LIVE since 2026-08-01

`https://dgtlinfluence.com/` serves this container. `www.dgtlinfluence.com` and plain `http://`
answer with one permanent (301) redirect to the same path on `https://dgtlinfluence.com/`
(the `journal-canonical` middleware in `docker-compose.yml`), and nginx adds a missing trailing
slash with a relative redirect so the visitor stays on https. The site has a
LetsEncrypt cert (`CN=dgtlinfluence.com`, issued 2026-08-01). Deployed by hand on the VPS with
`docker compose up -d --build`; Coolify's proxy picks the container up from the Traefik labels,
so no Coolify dashboard resource was needed.

### DNS (done)

```
A     @      37.27.198.189
A     www    37.27.198.189
```

Same VPS already serving `dgtlmag.com`. DNS is managed at **Hostinger** (nameservers
`ns1/ns2.dns-parking.com`).

> **The IP is `37.27.198.189` (Hetzner), not the `[retired-vps]` you will find in
> `deploy/LIVE-SETUP-RUNBOOK.md` and `DGTL-Domain-and-Deploy-Blueprint.md`.** Those describe the
> retired Hostinger box, offboarded 2026-07-21. `deploy/vps/README-VPS-DEPLOY.md` is the current
> runbook. Confirm with `dig +short dgtlmag.com A` before pointing anything.

Let DNS propagate before the first HTTPS hit, or LetsEncrypt's challenge fails and Traefik backs
off for a while. If a domain was previously parked, its old record can sit in resolver caches for
hours after you change it — check against the authority (`dig +short @ns1.dns-parking.com <domain>`)
rather than your own resolver before concluding something is broken.

### Deploy / redeploy

No Coolify dashboard resource is required — its proxy routes by container label, the same way
`deploy/decks/` is brought up in `deploy/vps/README-VPS-DEPLOY.md` §5:

```bash
ssh root@37.27.198.189
cd /opt/dgtl && git checkout main && git pull
cd deploy/journal && docker compose up -d --build
```

The build context is the repo root (`context: ../..`), which is why this runs from
`/opt/dgtl/deploy/journal` and not from a copy of this folder on its own.

One-liner from the Mac:

```bash
ssh root@37.27.198.189 'cd /opt/dgtl && git pull && cd deploy/journal && docker compose up -d --build'
```

### Auto-deploy on merge

`.github/workflows/deploy-journal.yml` redeploys when `journal/` or `deploy/journal/` changes on
`main`, then checks that `/`, `/sitemap.xml` and `/robots.txt` answer 200, asking for up to a minute while the
new container starts. It runs
`deploy/journal/deploy.sh` on the VPS over SSH, with a key that can do nothing else. The script also clears the
copy of `journal/` each build leaves in Docker's cache; a deploy by hand does not. Until the
setup below is done the job warns and passes.

One-time setup (the owner's, since it creates a key and changes the VPS):

```bash
# 1. On the Mac: a key used for this and nothing else.
ssh-keygen -t ed25519 -N "" -C "github-journal-deploy" -f ~/.ssh/journal_deploy

# 2. On the VPS: allow that key to run the deploy script, and only that.
#    Append ONE line to /root/.ssh/authorized_keys (paste the .pub contents at the end):
#    command="/opt/dgtl/deploy/journal/deploy.sh",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 AAAA… github-journal-deploy

# 3. On the Mac: the host key GitHub will pin.
ssh-keyscan -t ed25519 37.27.198.189
```

Then in GitHub, repository Settings > Secrets and variables > Actions:

| Kind | Name | Value |
|---|---|---|
| Secret | `JOURNAL_DEPLOY_SSH_KEY` | the contents of `~/.ssh/journal_deploy` (the private key) |
| Secret | `JOURNAL_DEPLOY_KNOWN_HOSTS` | the line `ssh-keyscan` printed |
| Variable | `JOURNAL_DEPLOY_TARGET` | `root@37.27.198.189` |

Delete `~/.ssh/journal_deploy` from the Mac once the secret is saved. Because of the forced
command, whatever the workflow sends after the host name is ignored: the VPS runs `deploy.sh`.
The script fast-forwards `/opt/dgtl` to `origin/main` and rebuilds only the Journal container.

**Alternative: Coolify.** New Coolify resource → *Docker Compose* → this repo, branch
`main`, compose file `deploy/journal/docker-compose.yml`. Run `docker compose down` on the manual
container first, or both will claim the `dgtlinfluence.com` router.

**Rollback** (removes only the Journal; platform, decks and the proxy are untouched):

```bash
ssh root@37.27.198.189 'cd /opt/dgtl/deploy/journal && docker compose down'
```

## Build context — the one thing that trips people up

`journal/` lives at the repo root, and Docker cannot `COPY` from outside its build context. So the
context is the **repo root** and the Dockerfile is referenced by path:

```yaml
build:
  context: ../..
  dockerfile: deploy/journal/Dockerfile
```

Building by hand therefore also happens from the repo root:

```bash
docker build -f deploy/journal/Dockerfile -t dgtl-journal .
```

`Dockerfile.dockerignore` trims that root context down to `journal/` plus the two files this image
copies, so the build doesn't stream `platform/`, `brain/` and `sites/` to the daemon.

## Podcast films

Films are not in git. They sit in `/opt/dgtl-publish/site/journal-video` on the VPS, mounted read-only and served at `/video/<file>`.
Make a web copy, copy it over, and never replace a file that is already there: a new cut is `-v2`.

```bash
ffmpeg -i <slug>.mp4 -c:v libx264 -preset medium -crf 25 -x264-params aq-mode=3:keyint=120 -pix_fmt yuv420p -c:a copy -movflags +faststart <slug>-v1.mp4
```

```bash
rsync --ignore-existing --partial --progress <slug>-v1.mp4 root@37.27.198.189:/opt/dgtl-publish/site/journal-video/
```

The file needs mode 644 and the folder 755. `df -h /opt` first: the disk was 94% full on 2026-12-27.

## Verify after deploy

```bash
curl -I http://127.0.0.1:8091/                      # on the VPS — expect 200
curl -I http://127.0.0.1:8091/packs/casper/         # expect 200
curl -I http://127.0.0.1:8091/nope/                 # expect 404 (branded)
curl -sI https://dgtlinfluence.com/ | grep -i -E 'x-content-type|referrer|x-frame'
```

The last one should show all three headers — `journal/_headers` is Netlify syntax that nginx does
not read, so `nginx.conf` reapplies those rules (plus `X-Frame-Options`) itself.

## Layout

| Path | What |
|---|---|
| `Dockerfile` | nginx:alpine + `journal/` as the web root |
| `Dockerfile.dockerignore` | trims the repo-root build context |
| `nginx.conf` | root serve, clean URLs, asset caching, security headers, branded 404 |
| `docker-compose.yml` | container + Traefik labels on the `coolify` network |
| `404.html` | branded 404 (a deploy artifact, so it lives here, not in `journal/`) |

## Canonical URLs

Settled on 2026-12-21: every page's canonical and `og:url` is its own address on
`https://dgtlinfluence.com/`, and the sitemap lists only those pages. The redirects above make the
apex over https the single address a crawler can reach.
