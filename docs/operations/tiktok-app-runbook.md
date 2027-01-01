# TikTok app: create it, test it in the sandbox, submit it for review

Written 2027-01-01 from TikTok's own pages (listed at the end). It turns on **Continue with TikTok**
at `https://creators.dgtlgroup.io/join/dgtl-group`. What the feature does is in
`brain/20-Modules/2J-Connected-Accounts.md`.

Everything here is for the owner to do. Claude does not create accounts, accept terms, handle keys or
submit for you. Lines marked **(our reading)** are inferred; TikTok's pages do not say so directly.

## Before you start: three decisions

The sandbox needs none of these settled. **Submitting does.**

1. **TikTok's terms limit what this data may become.** Section 3(h) of the Developer Terms forbids
   using it to "build, help build, or supplement any profiles, databases, or similar records on any
   individual". They also say data may be made available to end users only on a "personal" basis.
   Our feature shows staff a stored summary of each creator, and can show numbers to a brand. The
   creator agrees to both, but the terms do not say that consent is enough. Ask a lawyer, or ask
   TikTok through the portal's Support form, before you submit. Describe the feature as it is in
   the review. Do not reword it to get past this clause.
2. **It must be a public service.** TikTok rejects apps "for private or personal use" and apps
   "still in development or testing". An internal roster tool would likely fail **(our reading)**.
   `dgtlgroup.io` needs a public page that explains the creator service and links to the join page.
3. **The privacy policy needs a new section.** `dgtlgroup.io/privacy` covers the site's subdomains,
   but lists only forms, logs and referrals as sources. There is a draft in step 8.

## 1 · Deploy the code

TikTok only returns people to an `https` address, so this cannot be tested on localhost. Merge
[stfphen/dgtl#176](https://github.com/stfphen/dgtl/pull/176), then follow **section 1** of
`docs/operations/dgtl-pass-production-runbook.md` (backup, pull, build, migrate, restart). The
migration to look for is `017_connected_accounts.sql`. Sign-in stays closed until step 6.

Then, in `/opt/dgtl/platform` on the server, check the brand exists:

```bash
docker compose exec content-funnel-postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select slug, status, team_id from tenants order by slug"'
```

You want `dgtl-group`, `active`, with a team. **Only if that row is missing**, add it. On an existing
row this command would overwrite edits made in the Tenant Editor:

```bash
docker compose run --rm --no-deps content-funnel npm run seed:tenants -- --only dgtl-group
```

## 2 · Point the address at the server

`dgtlgroup.io` uses Cloudflare for DNS (not Hostinger, unlike `dgtl.ltd`). In Cloudflare, open
**dgtlgroup.io → DNS → Add record**:

| Type | Name | Content | Proxy |
|---|---|---|---|
| A | `creators` | `37.27.198.189` | **DNS only** (grey cloud), so the server can get its own certificate |

Touch nothing else. After a few minutes, from the Mac:

```bash
curl -sI https://creators.dgtlgroup.io/admin/login | head -1
```

It should be `404` with no certificate error: the address works, and staff pages are not served on
it. Do not open the join page yet. Until step 6 sets the address, it redirects to another domain.

Why this address: TikTok wants the domain in the demo video to match your website, and the website
cannot be a login page. `os.dgtl.ltd` opens on a login page. `dgtlgroup.io` is a full site with its
Privacy and Terms links in view. That a subdomain counts as matching is **(our reading)**.

## 3 · Create the app

1. Sign up at [developers.tiktok.com](https://developers.tiktok.com) with an email you check. TikTok
   can end an integration if its messages go unanswered.
2. Create an **organization** for DGTL Group. TikTok recommends it over a personal account.
3. Profile icon → **Manage apps** → **Connect an app**. Choose the organization → **Confirm**.

Keep these values ready. They go into the sandbox in step 4, and reach Production in step 9.

| Field | Value |
|---|---|
| App icon | `platform/public/assets/brand/icons/png/spark-black-gold-1024.png` (1024 × 1024 PNG, 25 KB) |
| App name | `DGTL Group` (must match the website; never mention TikTok or describe the app) |
| Category | The closest to business or creator tools |
| Description | `DGTL Group works with creators. Connect your account to see a summary of your public posts and stats, and share it with our team.` |
| Terms of Service URL | `https://dgtlgroup.io/terms` |
| Privacy Policy URL | `https://dgtlgroup.io/privacy` |
| Platform | **Web** only |
| Web URL | `https://dgtlgroup.io` |
| Redirect URI (in Login Kit, Web) | `https://creators.dgtlgroup.io/api/connect/tiktok/callback` |
| Webhook callback URL | `https://creators.dgtlgroup.io/api/webhooks/tiktok` |

The redirect address must match character for character, with no slash at the end.

## 4 · Create the sandbox

1. On the app page, switch the toggle by the app's name to **Sandbox** → **Create Sandbox**. Name it
   `creator-sign-in` → **Confirm**.
2. Fill in App details from the table above.
3. **Add products → Login Kit**, and enter the redirect URI under Web. If **Display API** is listed
   as a product, add it. If it is not, the scopes below are what grant it.
4. **Scopes → Add Scopes**, exactly these four:
   - `user.info.basic` (added with Login Kit)
   - `user.info.profile`
   - `user.info.stats`
   - `video.list`

   Add nothing else. TikTok delays a review for any product or scope the video does not show.
5. Enter the webhook callback URL where the portal offers it.
6. **Apply changes.** Nothing takes effect until you do.

## 5 · Add test accounts

**Sandbox settings → Target users → Add account**, then log in to the TikTok account. You can add up
to 10, all accounts you own. Use one with several public videos. It can take an hour to appear.

## 6 · Put the keys on the server

Type keys only into the server's `.env`. Never put them in chat, a repo or a command line. Copy the
**Client key** and **Client secret** shown while the toggle is on **Sandbox**.

```bash
cd /opt/dgtl/platform
cp -p .env ".env.bak-$(date -u +%Y%m%dT%H%M%SZ)"
openssl rand -base64 32     # the token key: save it in your password manager
openssl rand -hex 32        # the session secret: save it too
nano .env
```

Add:

```dotenv
# --- Creator sign-in ---
CONNECTIONS_PUBLIC_URL=https://creators.dgtlgroup.io
CONNECTIONS_DEFAULT_TENANT=dgtl-group
CONNECTION_TOKEN_KEYS=k1:<the base64 output>
CONNECTION_TOKEN_ACTIVE_KEY=k1
CREATOR_SESSION_SECRET=<the hex output>
TIKTOK_CLIENT_KEY=<sandbox client key>
TIKTOK_CLIENT_SECRET=<sandbox client secret>
```

Losing the token key means every creator has to sign in again. Then restart and check. The last
command prints no secrets:

```bash
docker compose config --quiet
docker compose up -d content-funnel
docker compose exec content-funnel node --input-type=module -e "import('./lib/connections/config.js').then(({ connectionsStatus }) => { console.log(connectionsStatus()); process.exit(0) })"
```

Expect `ready: true`, `missing: []` and TikTok under `providers`. Then, from the Mac, this should say
`200`:

```bash
curl -sI https://creators.dgtlgroup.io/join/dgtl-group | head -1
```

## 7 · Test it

In a private window, with a test account:

- [ ] `https://creators.dgtlgroup.io/join/dgtl-group?from=sandbox-test` shows **Continue with TikTok**.
- [ ] TikTok lists the permissions. Approve them all. You land on your own summary page.
- [ ] Name, handle, bio, followers, likes and top posts match the TikTok app.
- [ ] In Core (`https://os.dgtl.ltd/creators`) the creator shows "From sandbox-test".
- [ ] **Read again now** works.
- [ ] **Disconnect and delete my data** returns you to the join page. In Core, the account is gone
      and the consent record says Withdrawn.
- [ ] Repeat the sign-in on a phone that has the TikTok app, since most creators will use one. If it
      ends in "That did not go through", note which browser it came back to and tell Claude.
- [ ] Sign in again (the same creator returns, not a second one), then remove the app's access inside TikTok. The account should disconnect in
      Core soon after. This tests the webhook.

| What you see | Likely cause |
|---|---|
| TikTok shows an error about the redirect | The redirect URI differs from step 3, or **Apply changes** was not pressed |
| TikTok refuses the account | It is not a target user yet, or the hour has not passed |
| "Sign-in is not open here yet" | The check in step 6 lists what is missing |
| "That did not go through" straight after approving | The client secret is wrong, or the key and secret are from different modes |
| Signed in, but no numbers or posts | That permission was switched off on TikTok's page, or its scope is missing |

## 8 · Get ready for review

**Website.** Publish the creator page from decision 2 on `dgtlgroup.io`. Keep the Privacy and Terms
links visible without opening a menu, and check that on a phone too.

**Privacy policy.** A draft for you or a lawyer to approve, then publish:

> **Connected social accounts.** If you choose to connect a social account such as TikTok, we receive,
> with your permission, your public profile (name, handle, bio and verified status), your account
> counts (followers, following, likes and number of videos) and, for your public videos, the link,
> caption, date, length and counts of views, likes, comments and shares. We store the access tokens
> the network issues in encrypted form. We do not keep copies of your videos or photos, and we
> cannot post from your account. Our team uses this to understand your work and discuss projects with
> you. We show your numbers to a brand only if you separately agree to that. You can disconnect at any
> time on your creator page or in the network's own settings. We then delete the tokens,
> profile details, posts and numbers. We keep your name, the network's ID for the account, and the
> record of what you agreed to and when.

**Prove you own the addresses.** With the toggle on **Production**: **URL properties → Verify
properties**. The Terms, Privacy and Web URLs all need it. Choose **Domain** and enter
`dgtlgroup.io`, then follow what the portal shows. If it gives you a DNS record, add it in
Cloudflare. The other choice, URL prefix, means uploading a file to the site.

**Record the demo video.** TikTok requires the sandbox for a first review. Under 50 MB each, at most 5
videos. Keep the address bar visible so the domain can be seen:

1. `dgtlgroup.io`: the creator page and the Privacy and Terms links. Click through to the join page.
2. The join page: read the consent, tick the box, press **Continue with TikTok**. *(Login Kit)*
3. TikTok's permission page, with every permission visible. Approve.
4. The creator page. Point to each in turn:
   - the name *(`user.info.basic`)*
   - handle, bio and verified mark *(`user.info.profile`)*
   - followers, following, total likes and posts *(`user.info.stats`)*
   - top posts, then open one *(`video.list`)*
5. Core's creator page: what the team sees.
6. **Disconnect and delete my data**, and the confirmation.

Show no other creator's data, and no keys.

## 9 · Submit

1. Toggle to **Production** → **Draft** → **Import** → choose `creator-sign-in`. This overwrites the
   draft.
2. Check every field against step 3, and that only the four scopes are there.
3. In **App review**, paste the text below and upload the video. **Save**, then **Submit for review**.

> DGTL Group is a creative agency that works with creators. Creators visit our sign-in page, read what
> will be shared, agree, and connect their TikTok account.
>
> Login Kit: signs the creator in on the web. It is their only login, so they need no password.
>
> user.info.basic: shows the creator's display name, and recognises them when they return.
>
> user.info.profile: shows their handle, bio and verified status on their summary page, and links to
> their TikTok profile.
>
> user.info.stats: shows follower, following, like and video counts on their summary page.
>
> video.list: lists their recent public videos with caption, date and counts, linked back to TikTok, so
> they can see which perform best. We do not download videos or cover images.
>
> The creator and our team see the same summary. Our team stores it to discuss projects with the
> creator. Numbers are shown to a brand only if the creator separately agrees. Access is read-only: we
> never post. The creator can disconnect on their page at any time, which ends the authorization and
> deletes their tokens, profile details, posts and numbers. We keep their name, the account ID and
> the consent record. Removing access inside TikTok does the same.

If you change how the feature works, change this text to match.

TikTok gives no review time and no guarantee. The status is in the left panel:

- **In review**: nothing can be edited. **Recall** takes it back to a draft.
- **Not approved**: read the comments on the app page, fix what they name, resubmit.
- **Live**: approved. Later changes go through **Create revision** and another review.

## 10 · After approval

1. Disconnect every test account first, while the sandbox keys still work.
2. Switch the toggle to **Production**, copy that client key and secret into `.env`, and run the
   three commands at the end of step 6 again.
3. Sign in with an account that was never a target user, and repeat step 7.
4. Share the join link, with a different `?from=` for each place you put it.

**To turn it off:** empty `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET` in `.env`, then
`docker compose up -d content-funnel`. The join page says it is not open. Stored data stays until
each account is disconnected, so disconnect those first if you want it gone.

## Sources

Read 2027-01-01 on developers.tiktok.com:
[Register Your App](https://developers.tiktok.com/docs/en/getting-started-create-an-app),
[Add a Sandbox](https://developers.tiktok.com/docs/en/add-a-sandbox),
[App Review Guidelines](https://developers.tiktok.com/docs/en/app-review-guidelines),
[Developer Guidelines](https://developers.tiktok.com/docs/en/our-guidelines-developer-guidelines),
[Login Kit for Web](https://developers.tiktok.com/docs/en/login-kit-web),
[Display API](https://developers.tiktok.com/docs/en/display-api-get-started),
[Scopes](https://developers.tiktok.com/docs/en/scopes-overview),
[Webhooks](https://developers.tiktok.com/docs/en/webhooks-overview), and the
[Developer Terms](https://www.tiktok.com/legal/page/global/tik-tok-developer-terms-of-service/en)
(searched for the clauses quoted here, not read in full). The portal itself was not opened, so button
names come from these pages.
