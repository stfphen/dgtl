#!/usr/bin/env node
// Connects one desk to its Instagram account. It posts nothing.
//
//   npm run posting:connect -- <desk-id>
//
// A person runs it in a terminal and pastes the access token, which is not
// shown. The token goes to graph.facebook.com and into <data dir>/posting.json
// (0600), the file lib/posting.js reads, and nowhere else. Before saving, it
// asks Meta which accounts the token covers and whether it may publish there.
// Making the token: README → Posting → Connecting an account.
//
// Instagram only. A Facebook Page is still added to posting.json by hand.

import { existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { dataDir } from "../lib/paths.js";
import { DEFAULT_API_VERSION, postingAccounts } from "../lib/posting.js";
import { PROFILES } from "../profiles/index.js";
import { graphCall } from "./meta-graph.mjs";

const USAGE = "Use: npm run posting:connect -- <desk-id>";

/** The desk id to save under: lower case, numbers and dashes, as every desk's id is. */
export function deskArgument(args) {
  const [desk, ...rest] = args;
  if (!desk || rest.length || !/^[a-z0-9][a-z0-9-]{0,80}$/.test(desk)) throw new Error(`Name one desk by its id. ${USAGE}`);
  return desk;
}

/** Every Instagram account the token was given. */
export async function accountsFor(token, fetchImpl = fetch) {
  const accounts = [];
  let after;
  do {
    // Meta's own "next" link has the token in it, so only its cursor is used.
    const body = await graphCall({ token, path: "me/assigned_instagram_accounts", params: { fields: "id,username", limit: "100", ...(after ? { after } : {}) } }, fetchImpl);
    accounts.push(...(body.data || []));
    after = body.paging?.next ? body.paging.cursors?.after : undefined;
  } while (after);
  return accounts.filter((account) => /^\d{5,25}$/.test(String(account.id)));
}

/** Reads the account's publishing quota, which Meta answers only for a token that may publish. */
export async function assertCanPublish(account, token, fetchImpl = fetch) {
  try {
    const body = await graphCall({ token, path: `${account.id}/content_publishing_limit`, params: { fields: "quota_usage" } }, fetchImpl);
    if (!Array.isArray(body.data)) throw new Error("Meta gave no publishing quota.");
  } catch (error) {
    throw new Error(`This token cannot publish to @${account.username}. ${error.message} Check that it includes instagram_content_publish.`);
  }
}

/** Sets the desk's Instagram account, and leaves its other network and every other desk as they were. */
export function saveInstagram(file, desk, account, token) {
  let saved = {};
  if (existsSync(file)) {
    try {
      saved = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      // Not the parser's own message: it quotes the file, and the file holds tokens.
      throw new Error(`${file} is not valid JSON. Fix or move it, then run this again. It was not changed.`);
    }
  }
  const next = { apiVersion: DEFAULT_API_VERSION, ...saved, desks: { ...saved.desks, [desk]: { ...saved.desks?.[desk], instagram: { igUserId: String(account.id), accessToken: token, handle: account.username } } } };
  // A new file with the right mode, moved into place: never half-written, never readable by others.
  const temporary = `${file}.tmp`;
  rmSync(temporary, { force: true });
  writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  renameSync(temporary, file);
}

/** One question in the terminal. hidden: nothing typed or pasted is shown. "" when it is closed instead. */
export function ask(question, { hidden = false, input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve) => {
    if (hidden) output.write(question);
    const silent = new Writable({ write: (chunk, encoding, done) => done() });
    const line = createInterface({ input, output: hidden ? silent : output, terminal: true });
    line.on("close", () => {
      if (hidden) output.write("\n");
      resolve("");
    });
    line.question(hidden ? "" : question, (answer) => {
      resolve(answer.trim());
      line.close();
    });
  });
}

async function main() {
  const desk = deskArgument(process.argv.slice(2));
  if (!existsSync(dataDir())) throw new Error(`${dataDir()} does not exist yet. Open the Culture Engine once first.`);
  if (!process.stdin.isTTY) throw new Error("Run this yourself in a terminal: it asks for the token there, so that it is not kept anywhere else.");
  const file = path.join(dataDir(), "posting.json");
  console.log(`Connecting the desk "${desk}" to Instagram. Nothing will be posted.`);
  if (!PROFILES.some((profile) => profile.id === desk)) console.log("This is not one of the built-in desks. For an imported desk, check that the id is exactly right.");
  const token = await ask("Access token (nothing shows as you paste): ", { hidden: true });
  if (!token) throw new Error("No token was entered. Nothing was saved.");
  const accounts = await accountsFor(token);
  if (!accounts.length) throw new Error("This token covers no Instagram accounts. Check that the account is a professional one, is in the business portfolio that owns the app, and was chosen when the token was made. Nothing was saved.");
  console.log("\nInstagram accounts this token covers:");
  accounts.forEach((account, i) => console.log(`  ${i + 1}. @${account.username}`));
  const now = postingAccounts(desk).instagram;
  if (now) console.log(`\n"${desk}" posts to ${now.label} now. Choosing an account replaces it.`);
  const account = accounts[Number(await ask(`\nWhich one is for "${desk}"? (its number, or Enter to stop) `)) - 1];
  if (!account) {
    console.log("Stopped. Nothing was saved.");
    return;
  }
  await assertCanPublish(account, token);
  saveInstagram(file, desk, account, token);
  console.log(`\nSaved @${account.username} for "${desk}" in ${file}. The app uses it from now on; no need to reopen it.`);
  console.log(`Check it without posting: npm run posting:check -- ${desk} <public address of a JPEG>`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`\n${error.message}`);
    process.exitCode = 1;
  });
}
