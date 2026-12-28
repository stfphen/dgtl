// Where things go. The board arranges itself from what the cards are: nobody,
// person or agent, has to give a card a position for it to land somewhere that
// makes sense. Pure: the same project always lays out the same way.
//
//   boardLayout   the default view: areas (Idea, Story, Look, Cast, Places), and
//                 named groups inside them
//   flowLayout    the tree: what feeds what, left to right
//   tidyPositions stored x/y for the freeform view, on its 340 x 190 grid
//
// Three things a person (or a tool) can decide are stored on a node, all optional:
//   group   the name of its group. "" means deliberately in none; absent means
//           "work it out" (see groupNames)
//   order   its place among its neighbours, set by dragging
//   cover   which picture its card shows, and which part of it

import { COLUMN_WIDTH, NODE_TYPES, ROW_HEIGHT, derivedEdges } from "./model.js";

export const SECTIONS = [
  { id: "idea", label: "Idea", blurb: "What it is, and the plan for it", types: ["brief", "strategy", "note"] },
  { id: "story", label: "Story", blurb: "Treatments, and each script beside its storyboard", types: ["treatment", "script", "storyboard"] },
  { id: "look", label: "Look", blurb: "The visual style and the pictures behind it", types: ["style", "moodboard"] },
  { id: "cast", label: "Cast", blurb: "Who is in it", types: ["character"] },
  { id: "places", label: "Places", blurb: "Where it happens", types: ["location"] }
];
export const sectionOf = (type) => SECTIONS.find((s) => s.types.includes(type)) || SECTIONS[0];

/** The small card the flow and freeform views use: every type, one footprint, on the stored grid. */
export const SMALL = { w: 280, h: 158 };

const SIZES = {
  brief: { w: 340, h: 270 },
  strategy: { w: 290, h: 270 },
  note: { w: 220, h: 220 },
  treatment: { w: 300, h: 290 },
  script: { w: 290, h: 290 },
  character: { w: 184, h: 278 },
  location: { w: 292, h: 222 },
  style: { w: 292, h: 222 },
  moodboard: { w: 350, h: 278 }
};

const RATIOS = { "16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1, "4:5": 4 / 5, "2.39:1": 2.39 };
/** How a storyboard's film strip is cut: up to two rows of frames in its own shape. */
export function filmStrip(node) {
  const ratio = RATIOS[node.data?.aspect] || RATIOS["16:9"];
  const h = ratio < 1 ? 140 : 100;
  const w = Math.round(h * ratio);
  const perRow = Math.floor((760 + 6) / (w + 6));
  const total = node.data?.shots?.length || 0;
  const shown = Math.min(total, perRow * 2);
  const rows = Math.max(1, Math.ceil(shown / perRow));
  return { w, h, perRow, rows, shown, total, cols: Math.max(1, Math.min(shown, perRow)) };
}

export function cardSize(node) {
  if (node.type !== "storyboard") return SIZES[node.type] || SMALL;
  const strip = filmStrip(node);
  return { w: Math.max(340, strip.cols * (strip.w + 6) - 6 + 28), h: Math.max(SIZES.script.h, 128 + strip.rows * (strip.h + 6)) };
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

const SEPARATOR = /\s*(?:,|:|·|\||\s[-–—])\s+/;
const prefixOf = (title) => {
  const cut = title.split(SEPARATOR);
  return cut.length > 1 ? cut[0].trim() : "";
};
const AUTO_MIN = 3;
const byOrder = (index) => (a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || SECTION_RANK[a.type] - SECTION_RANK[b.type] || index.get(a.id) - index.get(b.id);
const SECTION_RANK = Object.fromEntries(SECTIONS.flatMap((s) => s.types.map((t, i) => [t, i])));

/**
 * The group each node belongs to, "" for none. A stored group always wins. The
 * rest is read off the project, and only when three or more cards agree:
 *   - places, cast and references that share the start of their name
 *     ("DGTL Tower, Lobby", "DGTL Tower, Rooftop", and "DGTL Tower" itself)
 *   - characters that share a role
 *   - styles fed by one parent style
 */
export function groupNames(project) {
  const out = new Map();
  const open = [];
  for (const node of project.nodes) {
    if (typeof node.group === "string") out.set(node.id, node.group);
    else open.push(node);
  }
  const claim = (nodes, nameOf) => {
    const found = new Map();
    for (const node of nodes) {
      const name = out.has(node.id) ? "" : nameOf(node);
      if (name) found.set(name, [...(found.get(name) || []), node]);
    }
    for (const [name, members] of found) if (members.length >= AUTO_MIN) for (const node of members) out.set(node.id, name);
  };
  for (const types of [["location"], ["character"], ["style", "moodboard"]]) {
    const pool = open.filter((n) => types.includes(n.type));
    const starts = new Set(pool.map((n) => prefixOf(n.title)).filter(Boolean));
    if (types[0] === "style") {
      const byId = new Map(project.nodes.map((n) => [n.id, n]));
      const parent = new Map();
      for (const e of project.edges) if (byId.get(e.from)?.type === "style" && byId.get(e.to)?.type === "style" && !parent.has(e.to)) parent.set(e.to, byId.get(e.from));
      const parents = new Set([...parent.values()].map((n) => n.id));
      claim(pool, (n) => (parents.has(n.id) && !parent.has(n.id) ? n.title : parent.get(n.id)?.title || ""));
    }
    claim(pool, (n) => prefixOf(n.title) || (starts.has(n.title) ? n.title : ""));
    if (types[0] === "character") claim(pool, (n) => n.data.role || "");
  }
  for (const node of project.nodes) if (!out.has(node.id)) out.set(node.id, "");
  return out;
}

/** A card's name inside its group, without repeating the group: "DGTL Tower, Lobby" reads "Lobby" there. */
export function shortTitle(title, group) {
  if (!group || !title.toLowerCase().startsWith(group.toLowerCase())) return title;
  const rest = title.slice(group.length).replace(/^\s*[,:·|–—-]\s*/, "");
  // Only where the name really breaks: "DGTL Towering" is not "ing".
  if (!rest || rest === title.slice(group.length)) return title;
  return rest[0].toUpperCase() + rest.slice(1);
}

const VERSION = /^(day(time|light)?|night(time)?|after hours|dawn|dusk|sunrise|sunset|golden hour|blue hour|morning|afternoon|evening|overcast|rain(y)?|snow(y)?|winter|spring|summer|autumn|fall)$/i;
function versionOf(title) {
  const match = title.match(/^(.*\S)(?:\s*[,:·–—-]\s+|\s*\()([^,:·()]+)\)?$/);
  return match && VERSION.test(match[2].trim()) ? { base: match[1].trim(), label: match[2].trim() } : null;
}

/** The same place at another time of day is one card with a switch: head id -> [{ id, label }], head first. */
export function versionsOf(project, groups = groupNames(project)) {
  const heads = new Map(project.nodes.filter((n) => n.type === "location").map((n) => [n.title.toLowerCase(), n]));
  const out = new Map();
  for (const node of project.nodes) {
    if (node.type !== "location") continue;
    const version = versionOf(node.title);
    const head = version && heads.get(version.base.toLowerCase());
    if (!head || head.id === node.id || groups.get(head.id) !== groups.get(node.id)) continue;
    if (!out.has(head.id)) out.set(head.id, [{ id: head.id, label: "Main" }]);
    out.get(head.id).push({ id: node.id, label: version.label[0].toUpperCase() + version.label.slice(1) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The board
// ---------------------------------------------------------------------------

const GAP = 18;
const PAD = 22;
const SECTION_HEAD = 92;
const GROUP_HEAD = 50;
const SECTION_GAP = 56;
export const STACK = { w: 300, h: 216 };

/** Rows of cards: a new one after `columns` cards, or when the next would pass `width`. */
function grid(cards, columns, width) {
  let x = 0;
  let y = 0;
  let tall = 0;
  let wide = 0;
  let n = 0;
  for (const card of cards) {
    if (n && (n === columns || x + card.w > width)) {
      x = 0;
      y += tall + GAP;
      tall = 0;
      n = 0;
    }
    card.x = x;
    card.y = y;
    x += card.w + GAP;
    wide = Math.max(wide, x - GAP);
    tall = Math.max(tall, card.h);
    n += 1;
  }
  return { w: wide, h: cards.length ? y + tall : 0 };
}

function columnsFor(cards, width, oneRow) {
  const widest = Math.max(...cards.map((c) => c.w));
  const fit = Math.max(1, Math.floor((width + GAP) / (widest + GAP)));
  if (cards.length <= oneRow) return fit;
  // A block about twice as wide as it is tall, whatever the shape of its cards.
  return Math.min(fit, Math.max(Math.min(oneRow, 4), Math.ceil(Math.sqrt((cards.length * 2.4 * cards[0].h) / widest))));
}

/** A script sits beside the storyboard it feeds: by link first, then by the same name, then by the scenes its shots cover. */
function storyRows(nodes, project) {
  const scripts = nodes.filter((n) => n.type === "script");
  const boards = nodes.filter((n) => n.type === "storyboard");
  const other = nodes.filter((n) => n.type === "treatment");
  const taken = new Set();
  const pairs = scripts.map((script) => {
    const scenes = new Set(script.data.scenes.map((s) => s.id));
    const free = boards.filter((b) => !taken.has(b.id));
    const mine = [
      ...free.filter((b) => project.edges.some((e) => e.from === script.id && e.to === b.id)),
      ...free.filter((b) => b.title.toLowerCase() === script.title.toLowerCase()),
      ...free.filter((b) => b.data.shots.some((s) => s.sceneId && scenes.has(s.sceneId)))
    ].slice(0, 1);
    mine.forEach((b) => taken.add(b.id));
    return [script, ...mine];
  });
  for (const board of boards) if (!taken.has(board.id)) pairs.push([board]);
  const place = new Map(nodes.map((n, i) => [n.id, i]));
  pairs.sort((a, b) => place.get(a[0].id) - place.get(b[0].id));
  if (other.length <= 1 && pairs.length <= 1) return [[...other, ...(pairs[0] || [])]].filter((r) => r.length);
  const rows = [];
  for (let i = 0; i < other.length; i += 4) rows.push(other.slice(i, i + 4));
  return [...rows, ...pairs];
}

function layGroup(group, section, project, width, oneRow) {
  if (group.collapsed) return { ...STACK };
  if (section.id === "idea") return grid(group.cards, 6, width);
  if (section.id !== "story") return grid(group.cards, columnsFor(group.cards, width, oneRow), width);
  const byId = new Map(group.cards.map((c) => [c.id, c]));
  const rows = storyRows(group.nodes, project);
  group.cards = rows.flat().map((n) => byId.get(n.id)); // in reading order
  let y = 0;
  let wide = 0;
  for (const row of rows) {
    let x = 0;
    let tall = 0;
    // A script and its storyboard are one thing to move.
    const pair = rows.length > 1 && row[0].type !== "treatment";
    for (const node of row) {
      const card = byId.get(node.id);
      if (pair) card.unit = row.map((n) => n.id);
      card.x = x;
      card.y = y;
      x += card.w + 40; // room for the arrow between a script and its board
      tall = Math.max(tall, card.h);
    }
    wide = Math.max(wide, x - 40);
    y += tall + GAP;
  }
  return { w: wide, h: y - GAP };
}

/**
 * Left to right, then a new shelf. Returns the size it all takes. `starts` are
 * the ids that begin a shelf in an earlier layout: they decide instead of the
 * width, as long as the shelves do not run far past it.
 */
function shelves(blocks, width, gap, starts = null) {
  if (starts) {
    const size = shelvesBy(blocks, gap, (block) => starts.has(block.id));
    if (size.w <= width * 1.25) return size;
  }
  return shelvesBy(blocks, gap, (block, x) => x + block.w > width);
}

function shelvesBy(blocks, gap, turns) {
  let x = 0;
  let y = 0;
  let tall = 0;
  let wide = 0;
  for (const block of blocks) {
    if (x && turns(block, x)) {
      x = 0;
      y += tall + gap;
      tall = 0;
    }
    block.x = x;
    block.y = y;
    x += block.w + gap;
    wide = Math.max(wide, x - gap);
    tall = Math.max(tall, block.h);
  }
  return { w: wide, h: y + tall };
}

function layBoard(sections, project, width, oneRow, starts) {
  for (const section of sections) {
    const inner = (section.id === "idea" ? Math.min(width, 1200) : width) - PAD * 2;
    for (const group of section.groups) {
      const framed = Boolean(group.name);
      const size = layGroup(group, section, project, inner - (framed ? PAD * 2 : 0), oneRow);
      group.top = framed ? GROUP_HEAD : 0;
      group.side = framed ? PAD : 0;
      group.w = size.w + group.side * 2;
      group.h = size.h + group.top + (framed ? PAD : 0);
    }
    const size = shelves(section.groups, inner, 26);
    section.w = Math.max(size.w + PAD * 2, 140 + section.label.length * 20); // room for its name, zoomed out too
    section.h = size.h + SECTION_HEAD + PAD;
  }
  return shelves(sections, width, SECTION_GAP, starts);
}

/**
 * The whole board. `collapsed` holds the keys ("places:DGTL Tower") of groups
 * shown as one stack. `shape` is the one an earlier layout of this project came
 * back with: it is kept until another fits much better, so that moving one card
 * does not rearrange the areas around it. Positions are absolute.
 */
export function boardLayout(project, { collapsed = new Set(), aspect = 1.5, shape = null } = {}) {
  const index = new Map(project.nodes.map((n, i) => [n.id, i]));
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const names = groupNames(project);
  const versions = versionsOf(project, names);
  const folded = new Set([...versions.values()].flatMap((list) => list.slice(1).map((v) => v.id)));
  const build = () =>
    SECTIONS.map((section) => {
      const nodes = project.nodes.filter((n) => section.types.includes(n.type)).sort(byOrder(index));
      const groups = new Map([["", []]]);
      for (const node of nodes) {
        if (folded.has(node.id)) continue;
        const name = names.get(node.id);
        groups.set(name, [...(groups.get(name) || []), node]);
      }
      return {
        id: section.id,
        label: section.label,
        blurb: section.blurb,
        count: nodes.length,
        groups: [...groups].filter(([, list]) => list.length).map(([name, list]) => {
          const key = `${section.id}:${name}`;
          const cards = list.map((node) => ({ id: node.id, type: node.type, ids: (versions.get(node.id) || [{ id: node.id }]).map((v) => v.id), x: 0, y: 0, ...cardSize(node) }));
          return { key, name, sectionId: section.id, nodes: list, cards, count: cards.reduce((n, c) => n + c.ids.length, 0), collapsed: Boolean(name) && collapsed.has(key) };
        })
      };
    }).filter((s) => s.count);

  // One width for the whole board: whichever shows largest in a window of this
  // shape. Never so wide that a big project has to be read sideways as well as down.
  let best = null;
  let kept = null;
  const [keptSize, keptRows = ""] = String(shape || "").split(":");
  // A new area joins the shelf it lands on; the ones that were there keep theirs.
  const starts = new Set(keptRows.split("/").map((row) => row.split("+")[0]));
  for (const oneRow of [6, 4, 3]) {
    for (const width of [1240, 1560, 1900, 2260, 2640, 3040, 3480]) {
      const sections = build();
      const same = keptRows && keptSize === `${oneRow}x${width}`;
      const size = layBoard(sections, project, width, oneRow, same ? starts : null);
      const used = sections.reduce((sum, s) => sum + s.w * s.h, 0) / Math.max(1, size.w * size.h);
      const score = Math.min(aspect / Math.max(1, size.w), 1 / Math.max(1, size.h)) * (1 + 0.2 * used);
      const rows = [...new Set(sections.map((s) => s.y))].map((y) => sections.filter((s) => s.y === y).map((s) => s.id).join("+"));
      const one = { score, sections, ...size, shape: `${oneRow}x${width}:${rows.join("/")}` };
      if (!best || score > best.score * (1 + 1e-9)) best = one;
      if (same) kept = one;
    }
  }
  if (kept && kept.score * 1.35 > best.score) best = kept;

  for (const section of best.sections) {
    for (const group of section.groups) {
      group.x += section.x + PAD;
      group.y += section.y + SECTION_HEAD;
      for (const card of group.cards) {
        card.x += group.x + group.side;
        card.y += group.y + group.top;
        card.short = shortTitle(byId.get(card.id).title, group.name);
      }
      delete group.nodes;
    }
  }
  return { w: best.w, h: best.h, shape: best.shape, sections: best.sections, versions };
}

/**
 * Where a card dropped at x, y would go, or null outside its own area:
 *   group, key   the group it lands in ("" is none)
 *   moved        the cards that go with it: a script takes its storyboard along
 *   ids          that group's cards in their new order
 *   same         nothing would change
 *   mark         the line to draw where it goes in
 */
export function dropTarget(layout, sectionId, cardId, x, y) {
  const section = layout.sections.find((s) => s.id === sectionId);
  if (!section) return null;
  const inside = (box) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  if (!inside(section)) return null;
  const source = section.groups.find((g) => g.cards.some((c) => c.id === cardId));
  const card = source.cards.find((c) => c.id === cardId);
  const moved = card.unit || [cardId];
  const group = section.groups.find((g) => g.name && inside(g)) || section.groups.find((g) => !g.name);
  if (!group) return { group: "", key: `${sectionId}:`, moved, ids: moved, same: !source.name, mark: null };
  const rest = group.cards.filter((c) => !moved.includes(c.id));
  const put = (at, mark) => {
    const ids = rest.map((c) => c.id);
    ids.splice(at, 0, ...moved);
    const same = group === source && ids.join() === group.cards.map((c) => c.id).join();
    return { group: group.name, key: group.key, moved, ids, same, mark: same || group.collapsed ? null : mark };
  };
  const away = (c) => Math.max(c.y - y, y - c.y - c.h, 0);
  const nearest = (cards) => cards.reduce((a, b) => (away(b) < away(a) ? b : a));

  // Treatments come first, and scripts and storyboards go in whole rows, so each moves among its own.
  const row = sectionId === "story" && card.type !== "treatment";
  const among = group.collapsed ? [] : sectionId === "story" ? rest.filter((c) => (c.type !== "treatment") === row) : rest;
  if (!among.length) return put(sectionId === "story" && !row ? 0 : rest.length, null);
  if (row) {
    const near = nearest(among);
    const line = among.filter((c) => (near.unit ? near.unit.includes(c.id) : c.id === near.id));
    const above = y < near.y + near.h / 2;
    const right = Math.max(...line.map((c) => c.x + c.w));
    const mark = { x: line[0].x, y: above ? near.y - 11 : Math.max(...line.map((c) => c.y + c.h)) + 7, w: right - line[0].x, h: 4 };
    return put(above ? rest.indexOf(line[0]) : rest.indexOf(line[line.length - 1]) + 1, mark);
  }
  // The nearest row, then ahead of the first card whose middle is right of the pointer, or at the row's end.
  const near = nearest(among);
  const beside = among.filter((c) => c.y === near.y);
  const before = beside.find((c) => x < c.x + c.w / 2);
  if (before) return put(rest.indexOf(before), { x: before.x - 11, y: before.y, w: 4, h: before.h });
  const last = beside[beside.length - 1];
  return put(rest.indexOf(last) + 1, { x: last.x + last.w + 7, y: last.y, w: 4, h: last.h });
}

// ---------------------------------------------------------------------------
// The flow: what feeds what
// ---------------------------------------------------------------------------

/** Every link worth drawing, stored and read off the shots, once each. */
export function allLinks(project) {
  const seen = new Set();
  return [...project.edges, ...derivedEdges(project)].filter((e) => {
    const key = `${e.from}>${e.to}`;
    if (e.from === e.to || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The nodes that feed into `id`, all the way back (or, with `down`, everything it goes on to feed). */
export function trace(links, id, down = false) {
  const found = new Set([id]);
  const queue = [id];
  while (queue.length) {
    const at = queue.pop();
    for (const link of links) {
      const [here, next] = down ? [link.from, link.to] : [link.to, link.from];
      if (here !== at || found.has(next)) continue;
      found.add(next);
      queue.push(next);
    }
  }
  return found;
}

/** Links that would close a loop are left out of the layering (they are still links). */
function withoutLoops(ids, links) {
  const out = new Map(ids.map((id) => [id, []]));
  for (const link of links) out.get(link.from).push(link);
  const state = new Map();
  const kept = [];
  const visit = (id) => {
    state.set(id, 1);
    for (const link of out.get(id)) {
      if (state.get(link.to) === 1) continue;
      kept.push(link);
      if (!state.has(link.to)) visit(link.to);
    }
    state.set(id, 2);
  };
  for (const id of ids) if (!state.has(id)) visit(id);
  return kept;
}

/** Drop a link when a longer path already says it: brief -> treatment -> script makes brief -> script noise. */
function withoutShortcuts(ids, links) {
  const next = new Map(ids.map((id) => [id, []]));
  for (const link of links) next.get(link.from).push(link.to);
  const reach = new Map();
  const reachOf = (id) => {
    if (reach.has(id)) return reach.get(id);
    const all = new Set();
    for (const to of next.get(id)) {
      all.add(to);
      for (const far of reachOf(to)) all.add(far);
    }
    reach.set(id, all);
    return all;
  };
  return links.filter((link) => !next.get(link.from).some((via) => via !== link.to && reachOf(via).has(link.to)));
}

const FLOW = { column: 150, row: 34, pad: 18, head: 44, gap: 14 };
const plural = { style: "styles", character: "characters", location: "places", note: "notes", moodboard: "moodboards", storyboard: "storyboards", script: "scripts", strategy: "strategies", brief: "briefs", treatment: "treatments" };

/**
 * The tree, left to right. Cards that are fed by the same things and feed the
 * same things share one box, with one line in and one line out. `focus` keeps
 * only what leads to that card and what it leads to.
 */
export function flowLayout(project, focus = null) {
  const every = allLinks(project);
  const known = focus && project.nodes.some((n) => n.id === focus);
  const keep = known ? new Set([...trace(every, focus), ...trace(every, focus, true)]) : new Set(every.flatMap((e) => [e.from, e.to]));
  const nodes = project.nodes.filter((n) => keep.has(n.id));
  const ids = nodes.map((n) => n.id);
  const loose = project.nodes.length - nodes.length;
  // Where the lines end: what a person would ask "what goes into this?" about.
  const feeding = new Set(every.map((e) => e.from));
  const fed = new Set(every.map((e) => e.to));
  const ends = project.nodes.filter((n) => fed.has(n.id) && !feeding.has(n.id)).map((n) => n.id);
  if (!nodes.length) return { units: [], links: [], ends, loose, w: 0, h: 0 };

  const drawn = withoutShortcuts(ids, withoutLoops(ids, every.filter((e) => keep.has(e.from) && keep.has(e.to))));
  const into = new Map(ids.map((id) => [id, []]));
  const outof = new Map(ids.map((id) => [id, []]));
  for (const link of drawn) {
    into.get(link.to).push(link.from);
    outof.get(link.from).push(link.to);
  }

  const units = new Map();
  for (const node of nodes) {
    const key = [node.type, [...into.get(node.id)].sort(), [...outof.get(node.id)].sort()].join("|");
    if (!units.has(key)) units.set(key, { id: `u:${node.id}`, type: node.type, ids: [] });
    units.get(key).ids.push(node.id);
  }
  const list = [...units.values()];
  const unitOf = new Map(list.flatMap((u) => u.ids.map((id) => [id, u])));
  const links = new Map();
  for (const link of drawn) {
    const from = unitOf.get(link.from);
    const to = unitOf.get(link.to);
    const id = `${from.id}>${to.id}`;
    if (!links.has(id)) links.set(id, { id, from, to, derived: true });
    if (!link.derived) links.get(id).derived = false;
  }
  const lines = [...links.values()];

  // Column: one past the furthest thing that feeds it. Things nothing feeds sit just before what they feed.
  const rank = new Map();
  const rankOf = (unit) => {
    if (rank.has(unit)) return rank.get(unit);
    const value = Math.max(-1, ...lines.filter((l) => l.to === unit).map((l) => rankOf(l.from))) + 1;
    rank.set(unit, value);
    return value;
  };
  list.forEach(rankOf);
  for (const unit of list) if (!lines.some((l) => l.to === unit)) rank.set(unit, Math.max(0, Math.min(...lines.filter((l) => l.from === unit).map((l) => rank.get(l.to))) - 1));
  const columns = [];
  for (const unit of list) {
    const many = unit.ids.length > 1;
    const across = unit.ids.length > 12 ? 3 : unit.ids.length > 3 ? 2 : 1;
    const down = Math.ceil(unit.ids.length / across);
    unit.label = many ? `${unit.ids.length} ${plural[unit.type]}` : "";
    unit.w = across * SMALL.w + (across - 1) * FLOW.gap + (many ? FLOW.pad * 2 : 0);
    unit.h = down * SMALL.h + (down - 1) * FLOW.gap + (many ? FLOW.pad + FLOW.head : 0);
    unit.across = across;
    (columns[rank.get(unit)] ||= []).push(unit);
  }
  const filled = columns.filter(Boolean);

  // Fewest crossings: each column ordered by where its neighbours sit, a few times over.
  const spread = () => {
    for (const column of filled) {
      let y = 0;
      for (const unit of column) {
        unit.y = y;
        y += unit.h + FLOW.row;
      }
      const middle = (y - FLOW.row) / 2;
      for (const unit of column) unit.y -= middle;
    }
  };
  const centre = (unit) => unit.y + unit.h / 2;
  const pull = (unit) => {
    const near = lines.filter((l) => l.from === unit || l.to === unit).map((l) => centre(l.from === unit ? l.to : l.from));
    return near.length ? near.reduce((a, b) => a + b, 0) / near.length : centre(unit);
  };
  spread();
  for (let pass = 0; pass < 6; pass += 1) {
    for (const column of pass % 2 ? [...filled].reverse() : filled) {
      const want = new Map(column.map((u) => [u, pull(u)]));
      column.sort((a, b) => want.get(a) - want.get(b));
      // Sit level with the neighbours, pushed apart just enough not to touch.
      let floor = -Infinity;
      for (const unit of column) {
        unit.y = Math.max(want.get(unit) - unit.h / 2, floor);
        floor = unit.y + unit.h + FLOW.row;
      }
      const drift = column.reduce((sum, u) => sum + centre(u) - want.get(u), 0) / column.length;
      for (const unit of column) unit.y -= drift;
    }
  }

  let x = 0;
  for (const column of filled) {
    const wide = Math.max(...column.map((u) => u.w));
    for (const unit of column) unit.x = x + (wide - unit.w) / 2;
    x += wide + FLOW.column;
  }
  const top = Math.min(...list.map((u) => u.y));
  for (const unit of list) {
    unit.x = Math.round(unit.x);
    unit.y = Math.round(unit.y - top);
    const many = unit.ids.length > 1;
    unit.cards = unit.ids.map((id, i) => ({
      id,
      x: unit.x + (many ? FLOW.pad : 0) + (i % unit.across) * (SMALL.w + FLOW.gap),
      y: unit.y + (many ? FLOW.head : 0) + Math.floor(i / unit.across) * (SMALL.h + FLOW.gap),
      ...SMALL
    }));
  }
  return {
    units: list,
    links: lines.map((l) => ({ id: l.id, from: l.from.id, to: l.to.id, derived: l.derived })),
    ends,
    loose,
    w: x - FLOW.column,
    h: Math.max(...list.map((u) => u.y + u.h))
  };
}

// ---------------------------------------------------------------------------
// Freeform
// ---------------------------------------------------------------------------

/**
 * Stored positions for the freeform view: the stage columns, but a column that
 * would run past a screen's height wraps into more columns beside it. Always on
 * the 340 x 190 grid, where nextPosition also puts new cards, so nothing overlaps.
 */
export function tidyPositions(project) {
  const index = new Map(project.nodes.map((n, i) => [n.id, i]));
  const names = groupNames(project);
  const stages = ["plan", "write", "bible", "board"].map((stage) => project.nodes.filter((n) => NODE_TYPES[n.type].stage === stage).sort(byOrder(index)));
  const rows = Math.max(6, ...stages.map((list) => Math.ceil(Math.sqrt(list.length * 2))));
  const spots = new Map();
  let column = 0;
  for (const list of stages) {
    const blocks = new Map();
    for (const node of list) blocks.set(names.get(node.id), [...(blocks.get(names.get(node.id)) || []), node]);
    let row = 0;
    let across = 0;
    for (const node of [...blocks.values()].flat()) {
      if (row === rows) {
        row = 0;
        across += 1;
      }
      spots.set(node.id, { x: (column + across) * COLUMN_WIDTH, y: row * ROW_HEIGHT });
      row += 1;
    }
    column += across + 1;
  }
  return spots;
}
