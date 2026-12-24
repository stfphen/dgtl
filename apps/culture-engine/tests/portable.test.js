// The copy given to other people (native/build-dmg.sh): no Claude chat, and only DGTL's desks.

import assert from "node:assert/strict";
import test from "node:test";
import { __resetChatStatusForTests, chatStatus, runChatTurn } from "../lib/chat.js";

async function portable(run) {
  process.env.CULTURE_PORTABLE = "1";
  __resetChatStatusForTests();
  try {
    await run();
  } finally {
    delete process.env.CULTURE_PORTABLE;
    __resetChatStatusForTests();
  }
}

test("the portable copy says chat is not included, even with the SDK installed", () =>
  portable(async () => {
    const status = await chatStatus();
    assert.equal(status.available, false);
    assert.equal(status.signedIn, false);
    assert.match(status.error, /isn't included/);
  }));

test("the portable copy never runs a chat turn", () =>
  portable(async () => {
    const events = [];
    for await (const event of runChatTurn({ prompt: "hello" })) events.push(event);
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "done");
    assert.equal(events[0].ok, false);
    assert.match(events[0].error, /isn't included/);
  }));

test("only DGTL's own desks ship in the portable copy", async () => {
  const { PROFILES } = await import("../profiles/portable.js");
  assert.deepEqual(PROFILES.map((profile) => profile.id), ["dgtl-group", "influence-journal"]);
});
