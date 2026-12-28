// Culture Engine — a desk's podcast, and the tool that makes it.
//
// Every rule about an episode lives in the podcast tool (tools/podcast.py in the
// DGTL repo): its templates, its checks, the AI disclosure, the voices, the mix.
// Nothing here repeats one. This finds the tool, says which show belongs to a desk,
// sets one up for a desk that has none, puts an approved article in it, and runs
// the tool's own commands.
//
//   ~/.dgtl-studio/podcast/desk.json   where the tool is: { repo, python }, written
//                                      by `python3 tools/podcast.py desk`
//   ~/.dgtl-studio/shows/<show>/       a brand's show: podcast/show.json, articles/,
//                                      podcast/<episode>/. On this Mac only, never in
//                                      the DGTL repo, which is public.
//
// A desk whose podcast already lives in the tool's own repository names it
// (culture.podcast.show). Its articles reach it through that repository, reviewed,
// so nothing here writes there.
//
// Nothing here publishes: `publish` needs a person who listened, and is theirs to run.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isPortable } from "./paths.js";
import { CultureError } from "./store.js";

const HOME = () => os.homedir();
export const kitDir = (env = process.env) => env.DGTL_PODCAST || path.join(HOME(), ".dgtl-studio", "podcast");
export const showsDir = (env = process.env) => env.DGTL_SHOWS || path.join(HOME(), ".dgtl-studio", "shows");

const SHOW_ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** What the desk knows about its brand and the tool's prompts need: kept in show.json beside the show's own facts. */
const DESK_FIELDS = ["rules", "disclaimer", "voice", "audience"];

const read = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};
const readJson = (file) => {
  try {
    return JSON.parse(read(file));
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------- the tool

/**
 * The podcast tool on this Mac: { ready, repo, python, shows, rules } or
 * { ready: false, why }. `shows` is false for a checkout from before brands had
 * their own shows, `rules` for one whose writer does not read a brand's rules.
 */
export function podcastTool(env = process.env) {
  if (isPortable()) return { ready: false, why: "Podcasts are not part of this copy of the Culture Engine." };
  const at = readJson(path.join(kitDir(env), "desk.json"));
  if (!at) return { ready: false, why: "The podcast tool is not set up on this Mac. In the DGTL folder, run: python3.12 tools/podcast.py desk" };
  const { repo, python } = at;
  const good = typeof repo === "string" && path.isAbsolute(repo) && existsSync(path.join(repo, "tools", "podcast.py")) && typeof python === "string" && path.isAbsolute(python) && /^python3?(\.\d+)*$/.test(path.basename(python)) && existsSync(python);
  if (!good) return { ready: false, why: "The podcast tool has moved. In the DGTL folder, run: python3.12 tools/podcast.py desk" };
  const main = read(path.join(repo, "tools", "podcast.py"));
  const shows = read(path.join(repo, "tools", "shows.py"));
  return { ready: true, repo, python, state: /^def state\(/m.test(main), shows: Boolean(shows) && main.includes('"--show"'), rules: /["']rules["']/.test(main) || /["']rules["']/.test(shows) };
}

const TOO_OLD = "The DGTL checkout the podcast tool runs from is older than this. Update it, then try again.";

/** Run one of the DGTL repo's tools. `say` hears each line; stopping ends it and everything it started. */
function runTool(script, args, { signal, say, env = process.env } = {}) {
  const tool = podcastTool(env);
  if (!tool.ready) throw new CultureError("podcast_not_ready", tool.why, 409);
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CultureError("stopped", "Stopped."));
    // A Finder-launched app has a bare PATH: ffmpeg and claude are looked for where they are installed.
    const { PATH } = env;
    const childEnv = { ...env, PYTHONUNBUFFERED: "1", PATH: [PATH, "/usr/local/bin", "/opt/homebrew/bin", path.join(HOME(), ".local", "bin")].filter(Boolean).join(":") };
    const child = spawn(tool.python, ["-W", "ignore", path.join("tools", script), ...args], { cwd: tool.repo, env: childEnv, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let part = "";
    const kill = (how) => {
      try {
        process.kill(-child.pid, how);
      } catch {
        // it has already ended
      }
    };
    const halt = () => {
      kill("SIGTERM");
      setTimeout(() => kill("SIGKILL"), 1500).unref();
    };
    signal?.addEventListener("abort", halt, { once: true });
    child.stdout.setEncoding("utf8").on("data", (text) => {
      out += text;
      if (!say) return;
      const lines = (part + text).split("\n");
      part = lines.pop();
      for (const line of lines) if (line.trim()) say(line.trim().slice(0, 300));
    });
    child.stderr.setEncoding("utf8").on("data", (text) => (err += text));
    child.on("error", () => reject(new CultureError("podcast_failed", "Python did not start. Run the desk command again in the DGTL folder.", 502)));
    child.on("close", (code) => {
      signal?.removeEventListener("abort", halt);
      if (signal?.aborted) return reject(new CultureError("stopped", "Stopped."));
      if (code === 0) return resolve(out);
      const crashed = /^Traceback/m.test(err);
      if (crashed) console.error("[culture] podcast tool:", err);
      const said = crashed ? "The podcast tool stopped with an error. The server log has the details." : err.replace(/^(podcast|shows): /gm, "").replace(/\s+/g, " ").trim();
      reject(new CultureError("podcast_failed", said.slice(0, 700) || "The podcast tool stopped.", 409));
    });
  });
}

/** Which way the tool is told whose show this is. The tool's own first show needs no flag. */
const showArgs = (show) => (show.own ? [] : ["--show", show.id]);

// ---------------------------------------------------------------- whose show

/** The show a desk has, or null: { id, own, folder, file, show }. */
export function showFor(tenantId, settings, env = process.env) {
  const tool = podcastTool(env);
  if (settings.podcast?.show) {
    if (!tool.ready) return null;
    const folder = path.join(tool.repo, "journal");
    const file = path.join(folder, "podcast", "show.json");
    const show = readJson(file);
    return show ? { id: settings.podcast.show, own: true, folder, file, show } : null;
  }
  const home = showsDir(env);
  let ids = [];
  try {
    ids = readdirSync(home).filter((id) => SHOW_ID.test(id)).sort();
  } catch {
    return null;
  }
  for (const id of ids) {
    const file = path.join(home, id, "podcast", "show.json");
    const show = readJson(file);
    if (show?.desk === tenantId) return { id, own: false, folder: path.join(home, id), file, show };
  }
  return null;
}

const line = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const linesOf = (value, max = 12, each = 300) => (Array.isArray(value) ? value : String(value ?? "").split("\n")).map((v) => line(v, each)).filter(Boolean).slice(0, max);

/** A show for this desk's brand, from what the desk already says about it. The editor corrects it before it is made. */
export function suggestShow(tenantId, settings) {
  const name = settings.brand?.name || settings.desk;
  const lane = (settings.lane || []).slice(0, 2);
  const subjects = lane.join(lane.some((l) => / and /i.test(l)) ? ", and " : " and ");
  const id = String(tenantId).replace(/^ds-/, "").replace(/[^a-z0-9-]+/g, "-").slice(0, 32);
  return {
    // "journal" is the podcast tool's own first show.
    id: id === "journal" || !SHOW_ID.test(id) ? `${id || "desk"}-podcast` : id,
    title: /podcast|radio|show$/i.test(name) ? name : `${name} Podcast`,
    publisher: name,
    about: `a factual podcast about ${subjects || `the world of ${name}`}`,
    description: line(`${subjects ? `Stories about ${subjects}` : `Stories from the world of ${name}`}, told from named sources.`, 300),
    site: "",
    rules: settings.rules || [],
    disclaimer: settings.disclaimer?.text || "",
    voice: settings.voice || "",
    audience: settings.audience || ""
  };
}

const OWN_RULES = 12;

/** `always` is left out of the editor's own rules before they are counted, so a desk with many rules leaves room for theirs. */
const cleanShow = (input, base, always = []) => {
  const own = linesOf(input.rules ?? base.rules, 200, 2000).filter((rule) => !always.includes(rule));
  if (own.length > OWN_RULES) throw new CultureError("invalid_show", `A show can add ${OWN_RULES} rules to the ones that always apply, and this has ${own.length}.`, 400, "rules");
  if (own.some((rule) => rule.length > 300)) throw new CultureError("invalid_show", "A rule can be 300 characters at most.", 400, "rules");
  const out = {
    title: line(input.title ?? base.title, 90),
    publisher: line(input.publisher ?? base.publisher, 80),
    about: line(input.about ?? base.about, 240),
    description: line(input.description ?? base.description, 400),
    site: line(input.site ?? base.site, 120).replace(/^https?:\/\//i, "").replace(/\/+$/, ""),
    rules: own,
    disclaimer: line(input.disclaimer ?? base.disclaimer, 600),
    voice: line(input.voice ?? base.voice, 1200),
    audience: line(input.audience ?? base.audience, 300)
  };
  for (const key of ["title", "publisher", "about"]) if (!out[key]) throw new CultureError("invalid_show", `A show needs its ${key === "about" ? "subject" : key}.`, 400, key);
  return out;
};

/** Every rule the editor cannot take off this desk's show: the desk's own hard rules, whole. */
export const alwaysRules = (settings) => linesOf(settings.rules || [], 100, 2000);

/**
 * What applies whatever the show's own settings say: the desk's rules are always in the
 * list and its disclaimer is never blank. The editor can add to them for the show,
 * never take one away.
 */
function withDeskRules(show, settings) {
  const own = alwaysRules(settings);
  return { ...show, rules: [...new Set([...own, ...(show.rules || [])])], disclaimer: show.disclaimer || line(settings.disclaimer?.text, 600) };
}

function writeShow(file, show) {
  const next = `${file}.${process.pid}.tmp`;
  writeFileSync(next, `${JSON.stringify(show, null, 2)}\n`);
  renameSync(next, file);
}

/** Set up a show for a desk that has none, or change the one it has. The tool makes it, so its shape stays the tool's. */
export async function saveShow(tenantId, settings, input = {}, { env = process.env } = {}) {
  const tool = podcastTool(env);
  if (!tool.ready) throw new CultureError("podcast_not_ready", tool.why, 409);
  const existing = showFor(tenantId, settings, env);
  if (existing?.own || settings.podcast?.show) throw new CultureError("show_built_in", "This desk's podcast is set up in the podcast tool's own repository. Change it there.", 409);
  const suggested = suggestShow(tenantId, settings);
  const clean = withDeskRules(cleanShow(input, existing ? { ...suggested, ...existing.show } : suggested, alwaysRules(settings)), settings);
  let found = existing;
  if (!found) {
    if (!tool.shows) throw new CultureError("podcast_too_old", TOO_OLD, 409);
    // "--title=…" and not "--title …": a value that opens with a dash stays a value.
    await runTool("shows.py", ["new", suggested.id, `--title=${clean.title}`, `--publisher=${clean.publisher}`, `--about=${clean.about}`, `--description=${clean.description}`, `--site=${clean.site}`, `--desk=${tenantId}`], { env });
    found = showFor(tenantId, settings, env);
    if (!found) throw new CultureError("podcast_failed", "The show was made but could not be read back.", 502);
  }
  writeShow(found.file, { ...found.show, ...clean, author: clean.publisher, desk: tenantId });
  return showFor(tenantId, settings, env);
}

/** Bring a show's rules up to the desk's before anything is written for it: a rule added to the desk since applies now. */
export function refreshRules(found, settings) {
  if (found.own) return found;
  const next = withDeskRules(found.show, settings);
  if (JSON.stringify([next.rules, next.disclaimer]) !== JSON.stringify([found.show.rules || [], found.show.disclaimer || ""])) writeShow(found.file, next);
  return { ...found, show: next };
}

/** The show as the page and the tools see it. */
export const showView = (found) =>
  found && {
    id: found.id,
    own: found.own,
    folder: found.folder,
    title: found.show.title,
    publisher: found.show.publisher || found.show.author || "",
    about: found.show.about || "",
    description: found.show.description || "",
    site: found.show.site || "",
    ...Object.fromEntries(DESK_FIELDS.map((key) => [key, found.show[key] ?? (key === "rules" ? [] : "")]))
  };

/** Why a script cannot be written yet ("" when it can). For a desk with no show, why one cannot be set up. */
export function cannotWrite(found, tool) {
  if (!tool.ready) return tool.why;
  if (!tool.state) return TOO_OLD;
  if (!found?.own && !tool.shows) return `The podcast tool in ${tool.repo} only makes DGTL's own show so far. Update that folder, then a brand's show can be set up here.`;
  if (!found?.own && !tool.rules) return "The podcast tool on this Mac does not read a show's own rules yet. Update the DGTL checkout before writing for this brand.";
  return "";
}

// ---------------------------------------------------------------- articles and episodes

/**
 * Put an approved article in the desk's show: <show>/articles/<slug>/article.json.
 * `folder` is what lib/articles.js journalFolder made. Refuses an address another
 * article already has.
 */
export function addArticle(found, folder) {
  if (found.own) throw new CultureError("show_built_in", "This show's articles come from its journal: export the article there, and it can be used once it is published.", 409);
  if (!SLUG.test(folder.slug)) throw new CultureError("invalid_slug", "The article's address cannot be used as a folder name.", 400);
  const dir = path.join(found.folder, "articles", folder.slug);
  const before = readJson(path.join(dir, "article.json"));
  if (before && before.origin?.articleId !== folder.manifest.origin.articleId) throw new CultureError("article_exists", `The show already has a different article called "${before.title}" at that address.`, 409);
  const next = `${dir}.${process.pid}.tmp`;
  rmSync(next, { recursive: true, force: true });
  for (const [name, bytes] of Object.entries(folder.files)) {
    const target = path.resolve(next, name);
    if (!target.startsWith(`${next}${path.sep}`)) throw new CultureError("invalid_path", "Refused a file outside the article's folder.", 400);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  // This folder is only ever written here, so a second add replaces it whole.
  if (before) rmSync(dir, { recursive: true, force: true });
  renameSync(next, dir);
  return dir;
}

/**
 * An article sent back or rejected after it went into the show: its copy stops being
 * published, so the tool neither writes from it nor passes an episode that did, whoever
 * starts it. Adding it again after a new approval brings it back. Nothing is deleted.
 */
export function withdrawArticle(found, article) {
  if (!found || found.own || !SLUG.test(String(article.slug))) return false;
  const file = path.join(found.folder, "articles", article.slug, "article.json");
  const copy = readJson(file);
  if (copy?.origin?.articleId !== article.id || copy.status !== "published") return false;
  writeShow(file, { ...copy, status: "draft" });
  return true;
}

/**
 * Everything the tool knows about a show: { articles: [{ slug, title, usedIn }],
 * episodes, pairs, formats, can }. Read-only. `note` says why when it could not be
 * asked, with the show's articles still read from the folder.
 */
export async function showState(found, { env = process.env } = {}) {
  const tool = podcastTool(env);
  const old = !tool.ready ? tool.why : !tool.state || (!found.own && !tool.shows) ? TOO_OLD : "";
  if (!old) {
    try {
      const { articles, episodes, pairs, formats, can } = JSON.parse(await runTool("podcast.py", [...showArgs(found), "state"], { env }));
      return { articles, episodes: found.own ? episodes : episodes.map((e) => ({ ...e, brandFaults: faultsOnDisk(found, e) })), pairs, formats, can, note: "" };
    } catch (error) {
      return { ...onDisk(found), note: error instanceof CultureError ? error.message : "The podcast tool's answer could not be read." };
    }
  }
  return { ...onDisk(found), note: old };
}

function onDisk(found) {
  let names = [];
  try {
    names = readdirSync(path.join(found.folder, "articles")).filter((name) => SLUG.test(name));
  } catch {
    // no articles yet
  }
  const articles = names.map((slug) => readJson(path.join(found.folder, "articles", slug, "article.json"))).filter((a) => a?.status === "published").map((a) => ({ slug: a.slug, title: a.title, usedIn: [] }));
  return { articles, episodes: [], pairs: [], formats: {}, can: {} };
}

const allWords = (value) => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(allWords) : []);

const ADDRESS = /\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|ca|co|tv|fm|media|press|studio|agency)\b/gi;

/**
 * What is open on the brand's side: a web address that is somebody else's, read out in its own episode,
 * and a disclaimer left out. Newer podcast tools check the disclaimer themselves: `faults` is what the
 * tool found, so one missing line is never listed twice.
 */
export function brandFaults(show, script, faults = []) {
  const said = allWords(script?.chapters).map((words) => line(words, 5000));
  const must = line(show.disclaimer, 600);
  const site = String(show.site || "").toLowerCase().replace(/^www\./, "");
  const others = [...new Set(said.flatMap((words) => words.match(ADDRESS) || []).map((a) => a.toLowerCase().replace(/^www\./, "")))].filter((a) => a !== site.split("/")[0]);
  return [
    ...(must && !said.some((words) => words.includes(must)) && !(faults || []).some((f) => /\bdisclaimer\b/.test(f)) ? ["The show's disclaimer is not in the script, word for word."] : []),
    ...others.map((a) => `The script says ${a}, which is not this show's address.`)
  ];
}

function faultsOnDisk(found, { slug, faults }) {
  const script = SLUG.test(String(slug)) ? readJson(path.join(found.folder, "podcast", slug, "episode.json")) : null;
  return script ? brandFaults(found.show, script, faults) : [];
}

/** One episode in full, with what is open on the brand's side. */
export async function episodeState(found, slug, { env = process.env } = {}) {
  if (!SLUG.test(String(slug))) throw new CultureError("invalid_slug", "That is not an episode.", 400);
  const episode = JSON.parse(await runTool("podcast.py", [...showArgs(found), "state", slug], { env }));
  return { ...episode, brandFaults: found.own ? [] : brandFaults(found.show, episode.script, episode.faults) };
}

/** Write a script from the show's articles, then have every line read against them. Minutes, on the owner's Claude sign-in. */
export async function writeScript(found, { slug, from, format, angle }, { signal, say, env = process.env } = {}) {
  await runTool("podcast.py", [...showArgs(found), "draft", slug, "--format", format, `--angle=${angle || ""}`, "--from", ...from], { signal, say, env });
  say?.("Reading every line against its article");
  await runTool("podcast.py", [...showArgs(found), "audit", slug], { signal, say, env });
}

export async function auditScript(found, slug, { signal, say, env = process.env } = {}) {
  await runTool("podcast.py", [...showArgs(found), "audit", slug], { signal, say, env });
}
