// Culture Engine — the local database: PGlite (Postgres in WASM) persisted to
// ~/.culture-engine/pgdata. Opened once per process; the schema is applied on
// every open (every statement is idempotent). Close it on exit, so Postgres
// shuts down cleanly instead of recovering from its WAL on the next start.

import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { APP_ROOT, dataDir } from "./paths.js";
import { interruptRunningRuns, setCultureDb } from "./store.js";

const MIGRATIONS = path.join(APP_ROOT, "migrations");

export async function applySchema(db) {
  for (const file of readdirSync(MIGRATIONS).filter((name) => /^\d{3}_.+\.sql$/.test(name)).sort()) {
    await db.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
  }
}

/** memory: true for tests (nothing touches disk). */
export async function openCultureDb({ memory = false, dir } = {}) {
  let db;
  if (memory) {
    db = new PGlite();
  } else {
    const target = dir || path.join(dataDir(), "pgdata");
    mkdirSync(target, { recursive: true });
    db = new PGlite(target);
  }
  await applySchema(db);
  setCultureDb(db);
  const interrupted = await interruptRunningRuns();
  if (interrupted) console.log(`[culture] closed ${interrupted} pull(s) interrupted by the last quit`);
  return db;
}

export async function closeCultureDb(db) {
  setCultureDb(null);
  if (db && !db.closed) await db.close();
}
