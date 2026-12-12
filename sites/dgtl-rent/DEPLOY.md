# DGTL.rent — staging deploy on the Hetzner VPS

Target: **https://staging.dgtl.rent** on `37.27.198.189`, behind the Coolify
proxy that already fronts the rest of the stack.

The apex `dgtl.rent` is deliberately left unrouted until you have QA'd staging.
Promotion is one label change at the end (§8).

> **Why this is on the VPS and not Hostinger.** `brain/60-Reference/65-Domain-Fleet.md`
> assigned `dgtl.rent` to the Hostinger static fleet, back when it was a
> placeholder page. It now has a server-side endpoint, and the documented split
> is "Hetzner = everything dynamic". The fleet note has been updated to match.

---

## 0 · What you need

| | |
|---|---|
| SSH | `root@37.27.198.189` |
| DNS | registrar control for `dgtl.rent` |
| Mail | **nothing yet** — see §5. The site runs without it. |

---

## 1 · DNS

At the registrar, add one A record:

| Type | Name | Value | TTL |
|---|---|---|---|
| A | `staging` | `37.27.198.189` | 300 |

Leave the apex alone for now. Confirm before continuing — Let's Encrypt will
fail the HTTP-01 challenge if the name does not resolve yet:

```bash
dig +short staging.dgtl.rent          # must print 37.27.198.189
```

TTL 300 keeps the later apex cutover fast.

---

## 2 · Get the code on the box

The repo is already cloned at `/opt/dgtl` (per `deploy/vps/README-VPS-DEPLOY.md`).

```bash
ssh root@37.27.198.189
cd /opt/dgtl
git fetch origin
git checkout feat/dgtl-rent-site     # or main, once this is merged
git pull
cd sites/dgtl-rent
```

---

## 3 · Confirm the proxy names

This host runs Coolify, whose `coolify-proxy` container **is** Traefik and owns
80/443. Our labels target it directly. Do not start `deploy/vps/traefik/`.

```bash
docker network ls | grep coolify      # a network named "coolify" must exist
```

If that prints nothing, stop — the labels in `docker-compose.yml` will not bind
and the site will 404 at the proxy.

---

## 4 · Configuration

```bash
cp .env.example .env
nano .env
```

For a first staging bring-up you can leave every mail variable commented out.
The form still works: leads are validated and appended to `/data/leads.jsonl`
inside the container, and the endpoint answers `{"ok":true,"status":"recorded"}`.
Nothing is lost; nobody is emailed yet.

Set at minimum:

```
MAIL_TO=stephen@dgtlgroup.io
LEADS_FILE=/data/leads.jsonl
PORT=8080
```

> `.env` is gitignored here and at the repo root. It sits inside the clone, so
> `git pull` will not overwrite it — but it also will not survive `git clean -fdx`.
> Keep a copy in the password manager.

---

## 5 · Turn on email (do this when you have picked a provider)

Until one of these is set, `/api/health` reports `"mail":"none"` and the
container logs `!  No mail transport configured`.

**Option A — Resend.** Verify `dgtl.rent` as a sending domain in Resend, then:

```
RESEND_API_KEY=re_xxxxxxxxxxxx
MAIL_FROM=noreply@dgtl.rent
```

**Option B — SMTP.** Any authenticated mailbox. This is the same shape
`apps/creator-intake` already uses against Hostinger:

```
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=noreply@dgtl.rent
SMTP_PASS=...
MAIL_FROM=noreply@dgtl.rent
```

Port 465 is implicit TLS; 587 upgrades via STARTTLS. Both are handled — the
mode is derived from the port unless you set `SMTP_SECURE`.

`MAIL_FROM` must be on a domain you control, with SPF/DKIM published, or the
mail will be rejected or spam-foldered. `MAIL_TO` is where leads land and does
not need to match.

After editing `.env`: `docker compose up -d` (recreates with the new env).

---

## 5a · The walkthrough footage (not in git)

The page scrubs a video from `media/` (about 46 MB: `walk-1280x720.mp4`,
`walk-720x1280.mp4` and two posters). It is gitignored and dockerignored on
purpose. It reaches the box by copy, and the container sees it through the
read-only bind mount `./media:/app/media:ro` in `docker-compose.yml`.

From your Mac, with the footage in `sites/dgtl-rent/media/`:

```bash
rsync -az sites/dgtl-rent/media/ root@37.27.198.189:<site-dir>/media/
```

`<site-dir>` is wherever `docker-compose.yml` lives on the box. No rebuild is
needed after replacing footage: the files are read per request.

**If the footage is missing, nothing breaks.** `/media/*` returns a 404, the video
never becomes ready, and the page is exactly the wireframe build. `?mode=wire`
forces that version on purpose.

The footage itself is built from the Higgsfield clips by `tools/scrub.py <clips-dir>`. It holds the
clips back to back with hard cuts, at 24 fps, with a keyframe every 4 frames so
scroll-seeking is instant. The clip ↔ `t` map is `FOOT` in `public/flight.html`.
If you re-cut the file, change both.

---

## 6 · Bring it up

```bash
docker compose up -d --build
docker compose logs -f dgtl-rent      # ctrl-C once it prints the serving line
```

Expect:

```
dgtl-rent serving /app/dist on http://0.0.0.0:8080
  mail transport : none            ← or "resend" / "smtp"
  leads to       : stephen@dgtlgroup.io
  leads file     : /data/leads.jsonl
  media          : /app/media      ← "(no footage …)" here means §5a was skipped
```

The first `--build` takes a minute or two (it runs `npm ci` and `node build.js`
inside the image). Later deploys are `git pull && docker compose up -d --build`.

---

## 7 · Verify

**On the box**, straight at the container, bypassing the proxy:

```bash
curl -s localhost:8095/api/health
# {"ok":true,"mail":"none","to":"stephen@dgtlgroup.io"}
```

**From anywhere**, through Traefik:

```bash
curl -sI https://staging.dgtl.rent | head -3        # 200, and a valid cert
curl -s https://staging.dgtl.rent/api/health
```

If the cert is still issuing, give it 60s and retry; `docker logs coolify-proxy`
shows ACME progress.

**The form, end to end** — do this one in a browser at
`https://staging.dgtl.rent`, scroll to *Get in early*, submit real details, and
confirm:

- the panel collapses to "You're on the list"
- the lead is on disk:
  ```bash
  docker compose exec dgtl-rent cat /data/leads.jsonl | tail -1
  ```
- once mail is configured, it is in the `stephen@dgtlgroup.io` inbox

`status:"recorded"` in the JSON response means *saved but not emailed* — that is
your signal the mail transport is misconfigured, even though the visitor saw
success. `status:"sent"` means both.

---

## 8 · Promote to the apex

When staging passes QA:

1. DNS: `A dgtl.rent → 37.27.198.189` (and `A www → 37.27.198.189` if wanted).
2. In `docker-compose.yml`, change both `Host()` rules from
   `staging.dgtl.rent` to `dgtl.rent`.
3. Delete the two `dgtl-rent-norobots` label lines — they send
   `X-Robots-Tag: noindex`, which is correct for staging and fatal for launch.
4. `docker compose up -d`.

---

## Reading the lead list

There is no database by design. The list is one JSON object per line:

```bash
# everything
docker compose exec dgtl-rent cat /data/leads.jsonl

# just the contact-list signups, as CSV
docker compose exec dgtl-rent cat /data/leads.jsonl \
  | jq -r 'select(.kind=="list") | [.at,.name,.email,.phone] | @csv'

# back it up off the box
ssh root@37.27.198.189 'docker compose -f /opt/dgtl/sites/dgtl-rent/docker-compose.yml \
  exec -T dgtl-rent cat /data/leads.jsonl' > leads-$(date +%F).jsonl
```

It lives in the named volume `dgtl-rent-data`, so it survives redeploys and
`docker compose down`. It does **not** survive `docker compose down -v`.

---

## Troubleshooting

| Symptom | Cause |
|---|---|
| 404 from the proxy | `coolify` network missing, or the container is not on it. `docker network inspect coolify \| grep dgtl-rent` |
| Cert never issues | `staging.dgtl.rent` does not resolve yet, or port 80 is blocked — HTTP-01 needs both |
| Form says "Could not reach the server" | The container is down, or `dist/` was served by something that is not `serve.js` (no `/api/lead`) |
| Response is `status:"recorded"`, no email | Mail transport unset or failing — `docker compose logs dgtl-rent \| grep "not emailed"` gives the reason |
| `429 Too many submissions` while testing | Rate limit: 5 per IP per 10 min, by design. `docker compose restart dgtl-rent` clears it (it is in memory) |
| Leads vanished after a deploy | Someone ran `down -v`, or the `dgtl-rent-data` volume was not mounted |
