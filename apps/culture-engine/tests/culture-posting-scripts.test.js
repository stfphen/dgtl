// Culture Engine: the two posting scripts. posting-connect saves an account's
// token; posting-check walks the way to a post and stops before it. Meta is
// always a fake here: no test posts, and none reaches the network.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import test, { after } from "node:test";

const dir = mkdtempSync(path.join(os.tmpdir(), "culture-posting-scripts-"));
process.env.CULTURE_DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

const { APP_ROOT } = await import("../lib/paths.js");
const { postingAccounts } = await import("../lib/posting.js");
const { accountsFor, ask, assertCanPublish, deskArgument, saveInstagram } = await import("../scripts/posting-connect.mjs");
const { allowed, checkPosting } = await import("../scripts/posting-check.mjs");

const TOKEN = "secret-token-0123456789";
const ID = "17840000000000001";
const IMAGE = "https://journal.example/a.jpg";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const account = { id: ID, accessToken: TOKEN, label: "@journal" };
const lookup = async () => [{ address: "157.240.1.1", family: 4 }];
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fake Meta and a fake image host. Every call is kept, and every call is checked for where the token goes. */
function net(answers = {}) {
  const calls = [];
  const fetchImpl = async (raw, init = {}) => {
    const url = new URL(raw);
    const method = init.method || "GET";
    const headers = new Headers(init.headers);
    assert.ok(!url.href.includes(TOKEN), "the token is never in an address");
    if (url.host !== "graph.facebook.com") {
      assert.equal(headers.get("authorization"), null, "the token goes to Meta only");
      calls.push(`${method} image`);
      return answers.image?.() || new Response(JPEG, { headers: { "content-type": "image/jpeg" } });
    }
    assert.equal(headers.get("authorization"), `Bearer ${TOKEN}`);
    assert.equal(init.redirect, "error", "a redirect would carry the token to another host");
    const name = url.pathname.replace("/v27.0/", "");
    const params = Object.fromEntries(init.body ? new URLSearchParams(init.body) : url.searchParams);
    calls.push(`${method} ${name}`);
    const answer = answers[`${method} ${name}`];
    if (answer) return answer(params, calls);
    if (name === ID) return reply({ username: "journal", media_count: 7, id: ID });
    if (name === "me/permissions") return reply({ data: [{ permission: "instagram_content_publish", status: "granted" }, { permission: "ads_read", status: "declined" }] });
    if (name === `${ID}/media`) return reply({ id: "99900011" });
    if (name === "99900011") return reply({ status_code: "FINISHED" });
    throw new Error(`unexpected call ${method} ${name}`);
  };
  return { calls, fetchImpl };
}

async function check(answers, with_ = {}) {
  const fake = net(answers);
  const lines = [];
  const error = await checkPosting({ account: { ...account, ...with_ }, apiVersion: "v27.0", image: IMAGE }, { fetchImpl: fake.fetchImpl, lookup, log: (line) => lines.push(line), wait: async () => {} }).then(() => null, (e) => e);
  assert.ok(![...lines, error?.message].join("\n").includes(TOKEN), "the token is never printed");
  return { error, calls: fake.calls, text: lines.join("\n") };
}

test("the check makes one draft, reads its state and publishes nothing", async () => {
  let asked = 0;
  const { error, calls, text } = await check({ "GET 99900011": () => reply({ status_code: (asked += 1) < 3 ? "IN_PROGRESS" : "FINISHED" }) });
  assert.equal(error, null);
  assert.deepEqual(calls, [`GET ${ID}`, "GET me/permissions", "GET image", `POST ${ID}/media`, "GET 99900011", "GET 99900011", "GET 99900011", `GET ${ID}`]);
  assert.match(text, /instagram_content_publish/);
  assert.ok(!text.includes("ads_read"), "a permission that was declined is not listed as one the token has");
});

test("the check cannot publish: the call is not in the script, and any call not named there is refused", () => {
  for (const [method, name] of [["POST", `${ID}/media_publish`], ["GET", `${ID}/media_publish`], ["POST", "17840000000000002/media"], ["POST", "99900011"], ["DELETE", "99900011"], ["POST", "me/permissions"], ["GET", "me/accounts"]]) {
    assert.equal(allowed(method, name, ID), false, `${method} ${name}`);
  }
  assert.equal(allowed("POST", `${ID}/media`, ID), true);
  for (const file of readdirSync(path.join(APP_ROOT, "scripts"))) {
    const source = readFileSync(path.join(APP_ROOT, "scripts", file), "utf8");
    assert.ok(!/media_publish|postInstagram|postFacebook|postAsset|\/api\/posts/.test(source), `scripts/${file} must not be able to post`);
  }
});

test("the check stops at the first thing that is wrong, before a draft when it can", async () => {
  const drafted = (calls) => calls.includes(`POST ${ID}/media`);
  let out = await check({}, { label: "@someone-else" });
  assert.match(out.error.message, /posting\.json says @someone-else, but this account is @journal/);
  assert.ok(!drafted(out.calls));
  out = await check({ image: () => new Response("no", { status: 404 }) });
  assert.match(out.error.message, /answered 404/);
  assert.ok(!drafted(out.calls));
  out = await check({ [`POST ${ID}/media`]: () => reply({ error: { message: `Bad token ${TOKEN}`, code: 10, error_subcode: 5 } }, 403) });
  assert.match(out.error.message, /Meta said: Bad token \[token\] \(code 10\/5\)/);
  out = await check({ "GET 99900011": () => reply({ status_code: "ERROR" }) });
  assert.match(out.error.message, /did not finish the draft \(ERROR\)/);
  let count = 7;
  out = await check({ [`GET ${ID}`]: () => reply({ username: "journal", media_count: count++ }) });
  assert.match(out.error.message, /number of posts changed/);
  // Meta not listing the permissions is no reason to stop: making the draft is the real test of them.
  out = await check({ "GET me/permissions": () => reply({ error: { message: "no" } }, 400) });
  assert.equal(out.error, null);
});

test("connecting lists every account the token covers, and asks Meta whether it may publish", async () => {
  const page = (params) => (params.after ? reply({ data: [{ id: "17840000000000002", username: "second" }] }) : reply({ data: [{ id: ID, username: "journal" }, { id: "not-an-id", username: "odd" }], paging: { next: `https://graph.facebook.com/next?access_token=${TOKEN}`, cursors: { after: "c1" } } }));
  const { calls, fetchImpl } = net({ "GET me/assigned_instagram_accounts": page });
  assert.deepEqual((await accountsFor(TOKEN, fetchImpl)).map((a) => a.username), ["journal", "second"]);
  assert.equal(calls.length, 2);
  const quota = `GET ${ID}/content_publishing_limit`;
  await assertCanPublish({ id: ID, username: "journal" }, TOKEN, net({ [quota]: () => reply({ data: [{ quota_usage: 0 }] }) }).fetchImpl);
  await assert.rejects(assertCanPublish({ id: ID, username: "journal" }, TOKEN, net({ [quota]: () => reply({ error: { message: `No ${TOKEN}`, code: 10 } }, 403) }).fetchImpl), (e) => /cannot publish to @journal.*\[token\]/.test(e.message) && !e.message.includes(TOKEN));
});

test("saving sets one desk's Instagram account and leaves everything else as it was", () => {
  const file = path.join(dir, "posting.json");
  saveInstagram(file, "influence-journal", { id: ID, username: "journal" }, TOKEN);
  assert.equal(statSync(file).mode & 0o777, 0o600, "only its owner can read the file");
  assert.deepEqual(postingAccounts("influence-journal", { file }).instagram, account, "the app reads what the script wrote");
  const facebook = { pageId: "102000000000001", accessToken: "page-token", name: "Page" };
  const saved = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...saved, apiVersion: "v28.0", desks: { "influence-journal": { ...saved.desks["influence-journal"], facebook }, other: { facebook } } }), { mode: 0o644 });
  saveInstagram(file, "influence-journal", { id: "17840000000000002", username: "new" }, "new-token");
  const now = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(now, { apiVersion: "v28.0", desks: { "influence-journal": { instagram: { igUserId: "17840000000000002", accessToken: "new-token", handle: "new" }, facebook }, other: { facebook } } });
  assert.deepEqual(readdirSync(dir), ["posting.json"], "no second copy of a token is left behind");
  // A damaged file is left alone, and the error does not quote it: it holds tokens.
  const broken = `{"accessToken": ${TOKEN}`;
  writeFileSync(file, broken);
  assert.throws(() => saveInstagram(file, "influence-journal", { id: ID, username: "journal" }, "x"), (e) => /not valid JSON/.test(e.message) && !e.message.includes("secret"));
  assert.equal(readFileSync(file, "utf8"), broken);
  rmSync(file);
});

test("a hidden answer is never shown, and closing the prompt answers nothing", async () => {
  const terminal = () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let shown = "";
    output.on("data", (chunk) => (shown += chunk));
    return { input, output, shown: () => shown };
  };
  let t = terminal();
  let answer = ask("Access token: ", { hidden: true, ...t });
  t.input.write(`${TOKEN}\n`);
  assert.equal(await answer, TOKEN);
  assert.equal(t.shown(), "Access token: \n");
  t = terminal();
  answer = ask("Access token: ", { hidden: true, ...t });
  t.input.write("\u0003");
  assert.equal(await answer, "", "Ctrl-C");
});

test("each script says how to use it, and neither starts without what it needs", () => {
  const run = (script, ...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", input: "", env: { ...process.env, CULTURE_DATA_DIR: dir } });
    return { status, out: stdout + stderr };
  };
  const at = (name) => path.join(APP_ROOT, "scripts", name);
  for (const [out, says] of [
    [run(at("posting-connect.mjs")), /Name one desk/],
    [run(at("posting-connect.mjs"), "influence-journal"), /yourself in a terminal/],
    [run(at("posting-check.mjs")), /Use: npm run posting:check/],
    [run(at("posting-check.mjs"), "influence-journal", "http://journal.example/a.jpg"), /Use: npm run posting:check/],
    [run(at("posting-check.mjs"), "influence-journal", IMAGE), /No Instagram account is connected for "influence-journal"/]
  ]) {
    assert.equal(out.status, 1);
    assert.match(out.out, says);
  }
  // Through a linked folder too: run directly must not mean "does nothing".
  const link = path.join(dir, "link");
  symlinkSync(path.join(APP_ROOT, "scripts"), link);
  assert.equal(run(path.join(link, "posting-check.mjs")).status, 1);
  rmSync(link);
  assert.ok(!existsSync(path.join(dir, "pgdata")), "neither opens the database: the app may be running");
  for (const bad of [[], ["a", "b"], ["__proto__"], ["Influence Journal"], ["--help"]]) assert.throws(() => deskArgument(bad), /Name one desk/);
  assert.equal(deskArgument(["ds-example"]), "ds-example");
});
