#!/usr/bin/env node
// Checks that a desk can post to Instagram, without posting.
//
//   npm run posting:check -- <desk-id> <public address of a JPEG>
//
// It takes the steps the Post button takes, up to the one that makes a post
// public: the account and token work, the image is live, and Instagram builds a
// draft from it. The draft is left unpublished. Nobody can see it, and Meta
// drops it after 24 hours. What this cannot check is that last step itself.
//
// The owner's rule is that no script posts. So the call that publishes is not
// in this file, and `allowed` refuses every call that is not named there. Keep
// both true: tests/culture-posting-scripts.test.js checks them.
//
// It reads posting.json and never opens the database, so the app may be open.

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assertLive, postingAccounts } from "../lib/posting.js";
import { graphCall } from "./meta-graph.mjs";

const USAGE = "Use: npm run posting:check -- <desk-id> <public address of a JPEG>";
const CAPTION = "A draft from the Culture Engine's posting check. It is not meant to be published.";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The only calls this script may make: read the token's permissions, the account or a draft, and make a draft. */
export function allowed(method, pathname, accountId) {
  if (method === "POST") return pathname === `${accountId}/media`;
  return method === "GET" && (pathname === "me/permissions" || /^\d{5,25}$/.test(pathname));
}

/** account and apiVersion are as postingAccounts gives them. Throws, in plain words, at the first thing that is wrong. */
export async function checkPosting({ account, apiVersion, image }, { fetchImpl = fetch, lookup, log = console.log, wait = sleep, tries = 20 } = {}) {
  const call = async (method, pathname, params) => {
    if (!allowed(method, pathname, account.id)) throw new Error(`This check may not call ${method} ${pathname}.`);
    return graphCall({ token: account.accessToken, apiVersion, method, path: pathname, params }, fetchImpl);
  };
  const profile = () => call("GET", account.id, { fields: "username,media_count" });

  const before = await profile();
  if (account.label.startsWith("@") && account.label !== `@${before.username}`) throw new Error(`posting.json says ${account.label}, but this account is @${before.username}.`);
  log(`1. Account: @${before.username}, with ${before.media_count} posts.`);

  try {
    const { data = [] } = await call("GET", "me/permissions");
    log(`2. The token may use: ${data.filter((p) => p.status === "granted").map((p) => p.permission).sort().join(", ") || "nothing Meta lists"}.`);
  } catch (error) {
    log(`2. The token's permissions could not be listed. ${error.message}`);
  }

  await assertLive([image], { fetchImpl, lookup });
  log("3. The image is live.");

  const { id } = await call("POST", `${account.id}/media`, { image_url: image, caption: CAPTION });
  let status;
  for (let i = 0; i < tries; i += 1) {
    ({ status_code: status } = await call("GET", String(id), { fields: "status_code" }));
    if (status !== "IN_PROGRESS") break;
    await wait(3000);
  }
  if (status !== "FINISHED") throw new Error(`Instagram did not finish the draft (${status}).`);
  log("4. Instagram built a draft from the image. It is left unpublished.");

  const after = await profile();
  log(`5. Posts now: ${after.media_count}.`);
  if (after.media_count !== before.media_count) throw new Error("The number of posts changed during the check. The check does not publish, so look at the account.");
}

async function main() {
  const [desk, image, ...rest] = process.argv.slice(2);
  if (!desk || !/^https:\/\//.test(image || "") || rest.length) throw new Error(USAGE);
  const { instagram: account, apiVersion } = postingAccounts(desk);
  if (!account) throw new Error(`No Instagram account is connected for "${desk}". Run: npm run posting:connect -- ${desk}`);
  console.log(`Checking Instagram for "${desk}". Nothing will be posted.\n`);
  await checkPosting({ account, apiVersion, image });
  console.log("\nPASSED: everything up to the publish step works. Nothing was posted.");
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`\nFAILED: ${error.message}`);
    process.exitCode = 1;
  });
}
