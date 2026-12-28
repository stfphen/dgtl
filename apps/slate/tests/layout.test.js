// The board's own arrangement: nothing overlaps, nothing moves on its own, and
// it groups what belongs together without being told.

import assert from "node:assert/strict";
import test from "node:test";
import { SMALL, allLinks, boardLayout, dropTarget, flowLayout, groupNames, shortTitle, tidyPositions, versionsOf } from "../lib/shared/layout.js";
import { PROJECT_KINDS, cleanData } from "../lib/shared/model.js";
import { seedFor } from "../lib/templates.js";

let count = 0;
const newId = (prefix = "n") => `${prefix}_${String((count += 1)).padStart(8, "0")}`;
const node = (type, title, data = {}, extra = {}) => ({ id: newId(), type, title, status: "draft", x: 0, y: 0, data: cleanData(type, data, null, newId), ...extra });
const project = (nodes, links = []) => ({ id: "p_0000000000", title: "Test", kind: "blank", nodes, edges: links.map(([from, to]) => ({ id: newId("e"), from: from.id, to: to.id })) });

function seeded(kind) {
  const seed = seedFor(kind);
  const made = new Map(seed.nodes.map((s) => [s.key, node(s.type, s.title, s.data)]));
  return project([...made.values()], seed.edges.map(([a, b]) => [made.get(a), made.get(b)]));
}

/** A big, mixed project: long lists, episodes, versions, a feature-length board. */
function big() {
  const nodes = [node("brief", "Brief"), node("style", "House style")];
  for (let i = 0; i < 17; i += 1) nodes.push(node("character", `Person ${i}`, { role: i < 5 ? "Monster" : `Role ${i}` }));
  nodes.push(node("location", "DGTL Tower"));
  for (const room of ["Lobby", "Level 1", "Level 2", "Rooftop"]) for (const when of ["", ", daytime", ", after hours"]) nodes.push(node("location", `DGTL Tower, ${room}${when}`));
  nodes.push(node("location", "The café"));
  for (let i = 1; i <= 3; i += 1) {
    nodes.push(node("script", `Episode ${i}`, { scenes: [{ heading: "INT. ROOM", body: "" }] }));
    nodes.push(node("storyboard", `Episode ${i}`, { aspect: i === 2 ? "9:16" : "16:9", shots: Array.from({ length: i * 9 }, () => ({ title: "x" })) }));
  }
  for (let i = 0; i < 4; i += 1) nodes.push(node("moodboard", `Board ${i}`), node("note", `Note ${i}`));
  return project(nodes);
}

const cardsOf = (layout) => layout.sections.flatMap((s) => s.groups.filter((g) => !g.collapsed).flatMap((g) => g.cards));
const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
const within = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
function assertApart(boxes, what) {
  for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) assert.ok(apart(boxes[i], boxes[j]), `${what} ${i} and ${j} overlap`);
}

const everyKind = [...PROJECT_KINDS.map((k) => [k.id, seeded(k.id)]), ["big", big()], ["empty", project([])]];

test("the board holds every card once, inside its area, and nothing overlaps", () => {
  for (const [name, p] of everyKind) {
    const layout = boardLayout(p);
    const cards = cardsOf(layout);
    assert.deepEqual(cards.flatMap((c) => c.ids).sort(), p.nodes.map((n) => n.id).sort(), name);
    assertApart(cards, `${name}: cards`);
    assertApart(layout.sections, `${name}: areas`);
    for (const section of layout.sections) {
      assertApart(section.groups, `${name}: groups`);
      for (const group of section.groups) {
        assert.ok(within(group, section), `${name}: ${group.key} spills out`);
        for (const card of group.cards) assert.ok(within(card, group), `${name}: a card spills out of ${group.key}`);
      }
    }
  }
});

test("the same project lays out the same way, wherever its cards were stored", () => {
  const p = big();
  const before = boardLayout(p);
  const moved = structuredClone(p);
  moved.nodes.forEach((n, i) => Object.assign(n, { x: i * 997, y: -i * 31 }));
  assert.deepEqual(boardLayout(moved), before);
});

test("a new card goes to the end of its area: the order of the others holds", () => {
  const p = big();
  const order = (layout) => cardsOf(layout).filter((c) => p.nodes.find((n) => n.id === c.id)?.type === "character").map((c) => c.id);
  const before = order(boardLayout(p));
  p.nodes.push(node("character", "Newcomer"));
  assert.deepEqual(order(boardLayout(p)).filter((id) => before.includes(id)), before);
});

test("a long list is a block, not a strip", () => {
  const p = project(Array.from({ length: 63 }, (_, i) => node("location", `Place number${i}`)));
  const { w, h } = boardLayout(p);
  assert.ok(w / h > 0.8 && w / h < 2.6, `${w} x ${h}`);
});

test("cards that name themselves alike are grouped, and a stored group wins", () => {
  const p = big();
  const names = groupNames(p);
  const at = (title) => names.get(p.nodes.find((n) => n.title === title).id);
  assert.equal(at("DGTL Tower, Lobby"), "DGTL Tower");
  assert.equal(at("DGTL Tower"), "DGTL Tower", "the place itself sits with its rooms");
  assert.equal(at("The café"), "");
  assert.equal(at("Person 0"), "Monster", "five characters with one role");
  assert.equal(at("Person 9"), "");
  p.nodes.find((n) => n.title === "The café").group = "Toronto";
  p.nodes.find((n) => n.title === "Person 0").group = "";
  const again = groupNames(p);
  assert.equal(again.get(p.nodes.find((n) => n.title === "The café").id), "Toronto");
  assert.equal(again.get(p.nodes.find((n) => n.title === "Person 0").id), "", "an empty group means none");
  assert.equal(groupNames(project([node("location", "Hotel, lobby"), node("location", "Hotel, bar")])).size, 2);
});

test("styles that hang off one parent style are grouped under it", () => {
  const parent = node("style", "Studio at night");
  const layers = ["Palette", "Light", "Lens"].map((t, i) => node("style", `Layer ${i + 1} · ${t}`));
  const names = groupNames(project([parent, ...layers], layers.map((l) => [parent, l])));
  for (const n of [parent, ...layers]) assert.equal(names.get(n.id), "Studio at night");
});

test("times of day fold into one card; other names do not", () => {
  const p = big();
  const versions = versionsOf(p);
  const lobby = p.nodes.find((n) => n.title === "DGTL Tower, Lobby");
  assert.deepEqual(versions.get(lobby.id).map((v) => v.label), ["Main", "Daytime", "After hours"]);
  assert.equal(versions.has(p.nodes.find((n) => n.title === "DGTL Tower").id), false, "the lobby is a room, not a version of the tower");
  assert.equal(versionsOf(project([node("location", "Bar, daytime")])).size, 0, "a version with no main card stands on its own");
});

test("a grouped card drops the part of its name the group already says", () => {
  assert.equal(shortTitle("DGTL Tower, Lobby", "DGTL Tower"), "Lobby");
  assert.equal(shortTitle("DGTL Studios, the arcade", "DGTL Studios"), "The arcade");
  assert.equal(shortTitle("DGTL Tower", "DGTL Tower"), "DGTL Tower");
  assert.equal(shortTitle("DGTL Towering", "DGTL Tower"), "DGTL Towering");
  assert.equal(shortTitle("The café", ""), "The café");
});

test("a script sits beside its own storyboard", () => {
  const layout = boardLayout(big());
  const story = layout.sections.find((s) => s.id === "story").groups[0].cards;
  for (let i = 0; i < story.length; i += 2) assert.equal(story[i].y, story[i + 1].y);
});

test("a collapsed group is one stack and keeps its count", () => {
  const p = big();
  const layout = boardLayout(p, { collapsed: new Set(["places:DGTL Tower"]) });
  const group = layout.sections.flatMap((s) => s.groups).find((g) => g.key === "places:DGTL Tower");
  assert.equal(group.collapsed, true);
  assert.equal(group.count, 13);
  assertApart(layout.sections, "areas");
});

test("a dropped card lands where it was dropped, and never in another kind's area", () => {
  const p = project([node("character", "A"), node("character", "B"), node("character", "C"), node("location", "D")]);
  const layout = boardLayout(p);
  const [a, b, c] = p.nodes;
  const card = (id) => cardsOf(layout).find((x) => x.id === id);
  const target = dropTarget(layout, "cast", c.id, card(a.id).x + 4, card(a.id).y + 20);
  assert.deepEqual(target.ids, [c.id, a.id, b.id]);
  assert.deepEqual(dropTarget(layout, "cast", a.id, card(c.id).x + card(c.id).w - 4, card(c.id).y + 20).ids, [b.id, c.id, a.id]);
  const places = card(p.nodes[3].id);
  assert.equal(dropTarget(layout, "cast", a.id, places.x + 5, places.y + 5), null);
});

test("a drop past the end of a row stays on that row, and one between rows takes the nearest", () => {
  const p = project(Array.from({ length: 14 }, (_, i) => node("location", `Place ${i}`)));
  const layout = boardLayout(p);
  const all = cardsOf(layout);
  const rows = [...new Set(all.map((c) => c.y))];
  assert.ok(rows.length > 1);
  const first = all.filter((c) => c.y === rows[0]);
  const moved = all[all.length - 1];
  const end = first[first.length - 1];
  const beside = dropTarget(layout, "places", moved.id, end.x + end.w + 8, end.y + 60);
  assert.equal(beside.ids[first.length], moved.id);
  assert.ok(beside.mark.x > end.x + end.w, "the line stands at the end of that row");
  assert.equal(dropTarget(layout, "places", moved.id, first[1].x + 5, first[1].y + first[1].h + 6).ids[1], moved.id);
});

test("moving a card leaves the areas where they are", () => {
  const p = big();
  const before = boardLayout(p);
  const styled = { ...p, nodes: p.nodes.map((n) => (n.title === "The café" ? { ...n, group: "DGTL Tower" } : n)) };
  const after = boardLayout(styled, { shape: before.shape });
  assert.equal(after.shape, before.shape);
  assert.deepEqual(after.sections.map((s) => [s.id, s.x, s.y]), before.sections.map((s) => [s.id, s.x, s.y]));
});

test("an area keeps its row when a drag makes another one wider", () => {
  const styles = Array.from({ length: 7 }, (_, i) => node("style", `Layer ${i}`, {}, { group: "Visual style" }));
  const board = node("moodboard", "Moodboard", {}, { group: "Visual style" });
  const p = project([node("brief", "Brief"), node("strategy", "Plan"), node("note", "Questions"), node("note", "Sources"), node("treatment", "Treatment"), node("script", "Script"), node("storyboard", "Board", { shots: Array.from({ length: 9 }, () => ({ title: "x" })) }), ...styles, board, ...["A", "B", "C"].map((t) => node("character", t)), node("location", "Room")]);
  const rows = (l) => [...new Set(l.sections.map((s) => s.y))].map((y) => l.sections.filter((s) => s.y === y).map((s) => s.id));
  const before = boardLayout(p);
  const out = { ...p, nodes: p.nodes.map((n) => (n === board ? { ...n, group: "" } : n)) };
  const after = boardLayout(out, { shape: before.shape });
  assert.ok(after.sections[2].w > before.sections[2].w);
  assert.deepEqual(rows(after), rows(before));
  // A shape from another project, or a damaged one, is only a suggestion.
  for (const shape of ["", "nonsense", "6x3040:", "6x3040:gone+idea/places", null]) assertApart(boardLayout(p, { shape }).sections, String(shape));
});

test("a storyboard moves with its script, and a drop that changes nothing says so", () => {
  const nodes = [node("treatment", "Treatment")];
  for (const t of ["One", "Two", "Three"]) nodes.push(node("script", t), node("storyboard", t, { shots: [{ title: "x" }] }));
  const p = project(nodes);
  const [, s1, b1, s2, b2, s3, b3] = nodes.map((n) => n.id);
  const layout = boardLayout(p);
  const at = (id) => cardsOf(layout).find((c) => c.id === id);
  const up = dropTarget(layout, "story", b3, at(b1).x + 40, at(b1).y + 8);
  assert.deepEqual(up.ids, [nodes[0].id, s3, b3, s1, b1, s2, b2]);
  assert.deepEqual(up.moved, [s3, b3]);
  // Written as the board writes it, it is what the board then shows.
  const order = new Map(up.ids.map((id, i) => [id, i]));
  const next = boardLayout({ ...p, nodes: p.nodes.map((n) => ({ ...n, order: order.get(n.id) })) });
  assert.deepEqual(cardsOf(next).map((c) => c.id), up.ids);
  const still = dropTarget(layout, "story", b2, at(b2).x + 40, at(b2).y + 60);
  assert.equal(still.same, true);
  assert.equal(still.mark, null);
  assert.equal(dropTarget(layout, "story", nodes[0].id, at(b3).x + 5, at(b3).y + 5).same, true, "a treatment stays ahead of the scripts");
});

test("the flow runs left to right and shares one box between cards with the same links", () => {
  const brief = node("brief", "Brief");
  const treatment = node("treatment", "Treatment");
  const cast = ["A", "B", "C"].map((t) => node("character", t));
  const board = node("storyboard", "Board");
  const alone = node("note", "Unlinked");
  const p = project([brief, treatment, ...cast, board, alone], [[brief, treatment], [brief, board], ...cast.flatMap((c) => [[treatment, c], [c, board]])]);
  const flow = flowLayout(p);
  assert.equal(flow.units.length, 4);
  assert.equal(flow.loose, 1);
  assert.deepEqual(flow.ends, [board.id]);
  assert.equal(flow.links.length, 3, "brief to board is already said by the longer path");
  const at = new Map(flow.units.map((u) => [u.id, u]));
  for (const link of flow.links) assert.ok(at.get(link.from).x + at.get(link.from).w < at.get(link.to).x, "every line runs forwards");
  assertApart(flow.units, "boxes");
  assertApart(flow.units.flatMap((u) => u.cards), "cards");
  assert.deepEqual(flowLayout(p, cast[0].id).units.flatMap((u) => u.ids).sort(), [brief.id, treatment.id, cast[0].id, board.id].sort());
});

test("the flow survives loops, every template and an empty project", () => {
  const [a, b, c] = ["A", "B", "C"].map((t) => node("note", t));
  assert.equal(flowLayout(project([a, b, c], [[a, b], [b, c], [c, a]])).units.flatMap((u) => u.ids).length, 3);
  for (const [name, p] of everyKind) {
    const flow = flowLayout(p);
    assertApart(flow.units, `${name}: boxes`);
    assert.equal(flow.units.flatMap((u) => u.ids).length + flow.loose, p.nodes.length, name);
    assert.ok(allLinks(p).length >= flow.links.length);
  }
});

test("freeform tidy never overlaps two cards", () => {
  for (const [name, p] of everyKind) assertApart([...tidyPositions(p).values()].map((s) => ({ ...s, ...SMALL })), name);
});
