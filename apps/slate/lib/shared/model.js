// Slate's data model: the stages, node types and project kinds, and the rules
// that make whatever the page or the chat sends into a well-formed node.
// Pure (no Node, no DOM): the server, the chat tools and the page all use it.

export const PROJECT_VERSION = 1;

/** The canvas's columns, left to right: an idea moves through them. */
export const STAGES = [
  { id: "plan", label: "Plan", blurb: "Briefs, strategy and notes" },
  { id: "write", label: "Write", blurb: "Treatments and scripts" },
  { id: "bible", label: "Bible", blurb: "Characters, locations and style" },
  { id: "board", label: "Board", blurb: "Moodboards and storyboards" }
];

/**
 * Every kind of node. `doc` types are one Markdown body. `bible` types carry a
 * `look`: the one description of how the thing appears, reused in every prompt.
 */
export const NODE_TYPES = {
  brief: { stage: "plan", label: "Brief", doc: true, hint: "The brain dump: what this is, who it's for, what it has to do." },
  strategy: { stage: "plan", label: "Strategy", doc: true, hint: "The plan: audience, pillars, channels, rollout." },
  note: { stage: "plan", label: "Note", doc: true, hint: "Anything worth keeping beside the plan." },
  treatment: { stage: "write", label: "Treatment", doc: true, hint: "The concept told start to finish: logline, story, look, key moments." },
  script: { stage: "write", label: "Script", hint: "Scenes in order, each with its action and dialogue." },
  character: { stage: "bible", label: "Character", bible: true, hint: "Who they are and exactly how they look." },
  location: { stage: "bible", label: "Location", bible: true, hint: "A set or place, and exactly how it looks." },
  style: { stage: "bible", label: "Style", bible: true, hint: "The visual language: medium, palette, light, lens." },
  moodboard: { stage: "board", label: "Moodboard", hint: "Reference images side by side." },
  storyboard: { stage: "board", label: "Storyboard", hint: "Shots in order, each with a frame." }
};

export const STATUSES = ["idea", "draft", "review", "locked"];
export const ASPECTS = ["16:9", "9:16", "1:1", "4:5", "2.39:1"];

/** What a new project starts from. Each kind seeds a starter graph (lib/templates.js). */
export const PROJECT_KINDS = [
  { id: "campaign", label: "Content campaign", blurb: "A brand or release campaign: strategy, content plan, references." },
  { id: "proposal", label: "Project proposal", blurb: "A pitch for a client or partner: the idea, the scope, the look." },
  { id: "creator", label: "Creator / artist strategy", blurb: "An influencer, creator or artist's content direction and pillars." },
  { id: "music-video", label: "Music video", blurb: "Treatment, cast, sets and a shot-by-shot board." },
  { id: "series", label: "Film / series", blurb: "A story bible, scripts, recurring cast and episodes on the board." },
  { id: "blank", label: "Blank", blurb: "One brief. Build the rest as you go." }
];

export const LIMITS = {
  title: 160,
  logline: 600,
  body: 200_000,
  field: 6_000,
  nodes: 600,
  edges: 3_000,
  scenes: 400,
  shots: 600,
  refs: 60,
  board: 400,
  minShotSeconds: 0.5,
  maxShotSeconds: 600,
  defaultShotSeconds: 3,
  group: 80
};

// ---------------------------------------------------------------------------
// Cleaning
// ---------------------------------------------------------------------------

const ID = /^[a-z0-9_]{4,40}$/;
export const isId = (value) => typeof value === "string" && ID.test(value);
const HASH = /^[a-f0-9]{64}$/;
export const isAssetId = (value) => typeof value === "string" && HASH.test(value);

export const text = (value, max) =>
  String(value ?? "")
    .replace(/\r\n?/g, "\n")
    // Control characters other than tab and newline never belong in a draft.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .slice(0, max);
export const line = (value, max) => text(value, max).replace(/\s+/g, " ").trim();

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const idList = (value, test, max) => (Array.isArray(value) ? [...new Set(value.filter(test))].slice(0, max) : []);

/** Fields each type holds: [name, kind]. Lists are handled below. */
const FIELDS = {
  brief: [["body", "body"]],
  strategy: [["body", "body"]],
  note: [["body", "body"]],
  treatment: [["body", "body"]],
  script: [["body", "body"]],
  character: [["role", "line"], ["description", "field"], ["look", "field"], ["wardrobe", "field"], ["voice", "field"]],
  location: [["description", "field"], ["look", "field"]],
  style: [["description", "field"], ["look", "field"], ["negative", "field"]],
  moodboard: [["note", "field"]],
  storyboard: [["note", "field"]]
};

function cleanScene(scene, newId) {
  const s = scene && typeof scene === "object" ? scene : {};
  return { id: isId(s.id) ? s.id : newId("sc"), heading: line(s.heading, LIMITS.title), body: text(s.body, LIMITS.body) };
}

export function cleanShot(shot, newId, previous = {}) {
  const s = shot && typeof shot === "object" ? shot : {};
  const pick = (key, fallback) => (has(s, key) ? s[key] : previous[key] ?? fallback);
  const seconds = Number(pick("durationSec", LIMITS.defaultShotSeconds));
  return {
    id: isId(s.id) ? s.id : isId(previous.id) ? previous.id : newId("sh"),
    title: line(pick("title", ""), LIMITS.title),
    action: text(pick("action", ""), LIMITS.field),
    camera: text(pick("camera", ""), LIMITS.field),
    durationSec: Number.isFinite(seconds) ? Math.round(clamp(seconds, LIMITS.minShotSeconds, LIMITS.maxShotSeconds) * 10) / 10 : LIMITS.defaultShotSeconds,
    characterIds: idList(pick("characterIds", []), isId, 20),
    locationId: isId(pick("locationId", null)) ? pick("locationId", null) : null,
    sceneId: isId(pick("sceneId", null)) ? pick("sceneId", null) : null,
    frameAssetId: isAssetId(pick("frameAssetId", null)) ? pick("frameAssetId", null) : null
  };
}

/**
 * A node's data, cleaned. `input` is a patch: only the keys it has replace
 * what `previous` holds, so the page can save one field without resending the rest.
 */
export function cleanData(type, input, previous, newId) {
  if (!NODE_TYPES[type]) throw new Error(`Unknown node type: ${type}`);
  const patch = input && typeof input === "object" ? input : {};
  const before = previous && typeof previous === "object" ? previous : {};
  const data = {};
  for (const [name, kind] of FIELDS[type]) {
    const value = has(patch, name) ? patch[name] : before[name];
    data[name] = kind === "body" ? text(value, LIMITS.body) : kind === "line" ? line(value, LIMITS.title) : text(value, LIMITS.field);
  }
  const list = (name) => (has(patch, name) ? patch[name] : before[name]);
  if (type === "script") data.scenes = (Array.isArray(list("scenes")) ? list("scenes") : []).slice(0, LIMITS.scenes).map((s) => cleanScene(s, newId));
  if (NODE_TYPES[type].bible) data.refAssetIds = idList(list("refAssetIds"), isAssetId, LIMITS.refs);
  if (type === "moodboard") data.assetIds = idList(list("assetIds"), isAssetId, LIMITS.board);
  if (type === "storyboard") {
    const aspect = list("aspect");
    data.aspect = ASPECTS.includes(aspect) ? aspect : "16:9";
    data.styleId = isId(list("styleId")) ? list("styleId") : null;
    // A shot sent back with the same id is a patch to that shot: a save from the
    // page that leaves `frameAssetId` out keeps the frame a drop just put there.
    const stored = new Map((Array.isArray(before.shots) ? before.shots : []).map((s) => [s.id, s]));
    data.shots = (Array.isArray(list("shots")) ? list("shots") : []).slice(0, LIMITS.shots).map((s) => cleanShot(s, newId, stored.get(s?.id) || {}));
  }
  return data;
}

/** Which picture a card shows and which part of it: x, y and w are fractions of the picture. Null if it is not one. */
export function cleanCover(cover) {
  if (!cover || typeof cover !== "object" || !isAssetId(cover.assetId)) return null;
  const part = (value, min, fallback) => (Number.isFinite(Number(value ?? NaN)) ? Math.round(clamp(Number(value), min, 1) * 1000) / 1000 : fallback);
  return { assetId: cover.assetId, x: part(cover.x, 0, 0), y: part(cover.y, 0, 0), w: part(cover.w, 0.05, 1) };
}

/**
 * Drop references to things that are not there: a shot's character that was
 * deleted, a frame whose image left the library. Returns true if it changed anything.
 */
export function pruneReferences(project, assetIds) {
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const isType = (id, type) => byId.get(id)?.type === type;
  const hasAsset = (id) => !assetIds || assetIds.has(id);
  let changed = false;
  const keep = (listRef, test) => {
    const next = listRef.filter(test);
    if (next.length !== listRef.length) changed = true;
    return next;
  };
  for (const node of project.nodes) {
    const d = node.data;
    if (node.cover && !hasAsset(node.cover.assetId)) {
      delete node.cover;
      changed = true;
    }
    if (d.refAssetIds) d.refAssetIds = keep(d.refAssetIds, hasAsset);
    if (d.assetIds) d.assetIds = keep(d.assetIds, hasAsset);
    if (node.type !== "storyboard") continue;
    if (d.styleId && !isType(d.styleId, "style")) {
      d.styleId = null;
      changed = true;
    }
    const sceneIds = new Set(project.nodes.filter((n) => n.type === "script").flatMap((n) => n.data.scenes.map((s) => s.id)));
    for (const shot of d.shots) {
      shot.characterIds = keep(shot.characterIds, (id) => isType(id, "character"));
      if (shot.locationId && !isType(shot.locationId, "location")) {
        shot.locationId = null;
        changed = true;
      }
      if (shot.sceneId && !sceneIds.has(shot.sceneId)) {
        shot.sceneId = null;
        changed = true;
      }
      if (shot.frameAssetId && !hasAsset(shot.frameAssetId)) {
        shot.frameAssetId = null;
        changed = true;
      }
    }
  }
  const before = project.edges.length;
  project.edges = project.edges.filter((e) => byId.has(e.from) && byId.has(e.to));
  return changed || project.edges.length !== before;
}

// ---------------------------------------------------------------------------
// Reading a project
// ---------------------------------------------------------------------------

export const stageOf = (type) => NODE_TYPES[type]?.stage || "plan";
export const stageIndex = (type) => STAGES.findIndex((s) => s.id === stageOf(type));

/** The first line worth showing of a block of Markdown: body text if there is any, else a heading. */
export function firstLine(body, max = 140) {
  const lines = String(body || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  // A marker with nothing after it ("- ", an empty list item in a template) is not a line worth showing.
  const strip = (l) => l.replace(/^(#{1,6}|>|[-*+]|\d+[.)])(\s+|$)/, "").replace(/[*_`]/g, "").trim();
  const found = lines.map((l) => (l.startsWith("#") ? "" : strip(l))).find(Boolean) || lines.map(strip).find(Boolean);
  if (!found) return "";
  return found.length > max ? `${found.slice(0, max - 1)}…` : found;
}

/** A document's sections, in order, and whether anything is written under each: what its card shows. */
export function outline(body) {
  const out = [];
  for (const raw of String(body || "").split("\n")) {
    const text = raw.trim();
    const heading = text.match(/^#{1,6}\s+(.+)$/);
    if (heading) out.push({ title: heading[1].replace(/[*_`]/g, "").trim(), written: false });
    // An empty list marker is a template's, not something someone wrote.
    else if (out.length && text.replace(/^([-*+>]|\d+[.)])(\s+|$)/, "").trim()) out[out.length - 1].written = true;
  }
  return out;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** One line that says what a node holds: the canvas card, the chat digest and exports use it. */
export function summarize(node) {
  const d = node.data || {};
  switch (node.type) {
    case "script":
      return d.scenes?.length ? `${plural(d.scenes.length, "scene")}${d.scenes[0].heading ? ` · opens on ${d.scenes[0].heading}` : ""}` : firstLine(d.body);
    case "character":
      return [d.role, firstLine(d.look || d.description, 110)].filter(Boolean).join(" · ");
    case "location":
    case "style":
      return firstLine(d.look || d.description);
    case "moodboard":
      return d.assetIds?.length ? plural(d.assetIds.length, "image") : firstLine(d.note);
    case "storyboard": {
      if (!d.shots?.length) return firstLine(d.note);
      const framed = d.shots.filter((s) => s.frameAssetId).length;
      return `${plural(d.shots.length, "shot")} · ${framed} framed · ${formatSeconds(runtime(node))}`;
    }
    default:
      return firstLine(d.body);
  }
}

export const runtime = (storyboard) => (storyboard.data?.shots || []).reduce((sum, shot) => sum + (Number(shot.durationSec) || 0), 0);

export function formatSeconds(seconds) {
  const total = Math.round(Number(seconds) || 0);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
}

/** The style a storyboard draws in: the one it names, else the project's first. */
export function styleFor(project, storyboard) {
  const styles = project.nodes.filter((n) => n.type === "style");
  return styles.find((n) => n.id === storyboard?.data?.styleId) || styles[0] || null;
}

/**
 * Every place an image is used, so the library can say where and nothing is
 * tracked twice: this is read off the nodes, not stored on the asset.
 */
export function assetUses(project, assetId) {
  const uses = [];
  for (const node of project.nodes) {
    const d = node.data;
    if (d.refAssetIds?.includes(assetId)) uses.push({ nodeId: node.id, as: "reference" });
    if (d.assetIds?.includes(assetId)) uses.push({ nodeId: node.id, as: "board" });
    for (const shot of d.shots || []) if (shot.frameAssetId === assetId) uses.push({ nodeId: node.id, shotId: shot.id, as: "frame" });
  }
  return uses;
}

/**
 * Edges the canvas draws but nobody stores: a storyboard uses the characters,
 * locations and style its shots name.
 */
export function derivedEdges(project) {
  const out = [];
  for (const board of project.nodes.filter((n) => n.type === "storyboard")) {
    const used = new Set();
    for (const shot of board.data.shots) {
      shot.characterIds.forEach((id) => used.add(id));
      if (shot.locationId) used.add(shot.locationId);
    }
    if (board.data.shots.length) {
      const style = styleFor(project, board);
      if (style) used.add(style.id);
    }
    for (const id of used) out.push({ id: `uses:${id}:${board.id}`, from: id, to: board.id, derived: true });
  }
  return out;
}

/** Where a new node of this type goes: the next free row of its stage column. */
export const COLUMN_WIDTH = 340;
export const ROW_HEIGHT = 190;
export function nextPosition(project, type) {
  const column = stageIndex(type);
  const x = column * COLUMN_WIDTH;
  const taken = project.nodes.filter((n) => Math.abs(n.x - x) < COLUMN_WIDTH / 2).map((n) => n.y);
  return { x, y: taken.length ? Math.max(...taken) + ROW_HEIGHT : 0 };
}
