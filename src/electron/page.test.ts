import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_CONTENT_DIR } from "../config.js";
import type { MapCell, MapView } from "../engine/api.js";
import { createGame } from "../engine/create.js";
import { mapShapes, pageOf } from "./page.js";

test("the page shows the character, turn, things and quests as the panels need them", async () => {
  const game = await createGame({ contentDir: DEFAULT_CONTENT_DIR, storage: "memory", sqliteFile: "", llm: "mock", ollamaUrl: "", ollamaModel: "" });
  await game.open("hollow-lantern", "new");
  for (const answer of ["Ash", "they", "skip", "3 3 2 2"]) await game.submit(answer);
  assert.deepEqual(pageOf((await game.submit("3 3 2 2")).view), { title: "The Hollow Lantern" }, "no panels while making a character");
  const page = pageOf((await game.submit("yes")).view);
  await game.close();

  const player = page.player!;
  assert.deepEqual(player.place, { name: "Brackenford Square" });
  assert.deepEqual(player.people, [{ label: "The old man", appearance: "a hunched old man in a sodden wool coat" }]);
  assert.deepEqual(player.character.stats, [
    { name: "charisma", value: 2, bonus: "±0" },
    { name: "grace", value: 2, bonus: "±0" },
    { name: "might", value: 3, bonus: "+1" },
    { name: "wits", value: 3, bonus: "+1" },
  ]);
  assert.equal(player.character.canLevelUp, false);
  assert.deepEqual(player.time, { day: "Day 1 · night", clock: "20:00" });
  assert.deepEqual(player.turn, { number: 1, actionsLeft: 3, actionsPerTurn: 3, drive: 2, drivePerQuest: 2 });
  assert.deepEqual(player.inventory, ["traveler's cloak", "3 copper coins"]);
  assert.deepEqual(player.quests.map((q) => q.done), [false, false]);

  const [square] = player.map.places;
  assert.equal(square.label, "Square");
  assert.deepEqual(square.people, ["@", "?"], "you, and someone you haven't met");
  assert.equal(square.terrain, "street", "a muddy square, read from its description");
  assert.ok(player.map.unknowns.length > 0, "exits lead off to places not yet seen");
});

test("pictures become file URLs, and one on its way says so", () => {
  const view = {
    title: "T",
    player: {
      place: { id: "a", name: "A", drawing: true },
      people: [{ id: "p", label: "the smith", appearance: "a big woman", known: false, image: "/art/smith one.png" }],
      character: { name: "Ash", pronouns: "they/them", hp: 3, maxHp: 10, level: 1, xp: 120, stats: {}, inventory: [] },
      quests: [],
      map: { level: -1, cells: [], links: [] },
      status: { turn: 1, actionsLeft: 1, actionsPerTurn: 3, nextLevelXp: 100, drive: 0, drivePerQuest: 2, time: { day: 2, minutes: 7 * 60 + 5, phase: "morning" as const } },
    },
  };
  const player = pageOf(view as never).player!;
  assert.deepEqual(player.place, { name: "A", drawing: true });
  assert.deepEqual(player.people, [{ label: "The smith", appearance: "a big woman", url: "file:///art/smith%20one.png" }]);
  assert.equal(player.character.canLevelUp, true);
  assert.deepEqual(player.time, { day: "Day 2 · morning", clock: "07:05" });
  assert.equal(player.map.level, "1 below ground");
});

const cell = (x: number, y: number, here = false, terrain: MapCell["terrain"] = "room", size: MapCell["size"] = "medium"): MapCell => ({
  id: `${x},${y}`, label: `${x},${y}`, position: { x, y, z: 0 }, here, people: [], items: 0, stairs: { up: false, down: false }, terrain, size,
});

test("a big map is shown round the player, three places each way, and all of it opened full-size", () => {
  const row = [0, 1, 2, 3, 4, 5].map((x) => cell(x, 0, x === 4));
  const map: MapView = { level: 0, cells: row, links: [] };
  // Blocks of 8 squares of 18, and two squares of margin. Three places across, centred on the fifth but not past the last.
  assert.equal(mapShapes(map).viewBox, "396 -36 504 216", "kept inside the map's right edge");
  assert.equal(mapShapes(map, false).viewBox, "-36 -36 936 216", "opened full-size, all of it");
  assert.equal(mapShapes({ level: 0, cells: [cell(0, 0, true), cell(1, 0)], links: [] }).viewBox, "-36 -36 360 216", "a small map is shown whole");
});

test("on the grid map a room is a walled floor sized to it, open ground fills its block, a corridor runs to its ways out", () => {
  const room = cell(0, 0, true, "room", "small");
  const square = cell(1, 0, false, "street", "large");
  const hall = cell(0, 1, false, "corridor");
  const shapes = mapShapes({
    level: 0,
    cells: [room, square, hall],
    links: [
      { from: room.position, to: square.position },
      { from: room.position, to: hall.position, locked: true },
      { from: square.position, to: { x: 2, y: 0, z: 0 } },
    ],
  });
  const t = 18;
  // The small room: four squares, two in from its block's edge; the square fills its block.
  assert.deepEqual(shapes.floors[0], { x: 2 * t, y: 2 * t, w: 4 * t, h: 4 * t, terrain: "room", walled: true });
  assert.deepEqual(shapes.floors[1], { x: 8 * t, y: 0, w: 8 * t, h: 8 * t, terrain: "street", walled: false });
  // The room stands on the square's cobbles, so the way between needs no passage of its own; it has a door.
  assert.deepEqual(shapes.grounds, [{ x: 0, y: 0, w: 8 * t, h: 8 * t, terrain: "street" }]);
  assert.ok(shapes.doors.some((d) => d.x === 6 * t && d.y === 4 * t && d.across === "v" && !d.locked));
  // The corridor below has one way out (north), so it runs straight through, north to south.
  const corridor = shapes.floors.filter((f) => f.terrain === "corridor" && f.x === 3 * t && f.y >= 8 * t);
  assert.deepEqual(corridor.map((f) => [f.y / t, f.h / t]), [[11, 2], [8, 3], [13, 3]]);
  // The way from the room down to it: a walled passage from the room's floor to the corridor's, through a locked door.
  assert.ok(shapes.floors.some((f) => f.terrain === "corridor" && f.y === 6 * t && f.h === 2 * t && f.walled));
  assert.ok(shapes.doors.some((d) => d.locked && d.across === "h" && d.y === 6 * t));
  // The way east off the square leads into the unknown.
  assert.deepEqual(shapes.unknowns, [{ x: 16 * t + 1.5 * t, y: 4 * t }]);
});

test("a lock between two stretches of open ground, with no wall for a door, is a padlock on the boundary", () => {
  const a = cell(0, 0, true, "grass");
  const b = cell(1, 0, false, "forest");
  const shapes = mapShapes({ level: 0, cells: [a, b], links: [{ from: a.position, to: b.position, locked: true }] });
  assert.deepEqual(shapes.doors, []);
  assert.deepEqual(shapes.gates, [{ x: 144, y: 72 }]);
});

test("the minds, when the engine sends them: the player and narrator first, each NPC where they are", () => {
  const view = {
    title: "T",
    player: {
      place: { id: "a", name: "A" },
      people: [{ id: "p", label: "the smith", appearance: "a big woman", known: false, talking: true, speaking: true }],
      character: { name: "Ash", pronouns: "they/them", hp: 3, maxHp: 10, level: 1, xp: 0, stats: {}, inventory: [] },
      quests: [],
      map: { level: 0, cells: [], links: [] },
      status: { turn: 1, actionsLeft: 1, actionsPerTurn: 3, nextLevelXp: 100, drive: 0, drivePerQuest: 2, time: { day: 1, minutes: 0, phase: "night" as const } },
    },
    minds: {
      agents: [
        { id: "p", name: "Bryn", placeId: "a", placeName: "A", companion: false, image: "/art/bryn.png" },
        { id: "q", name: "Cole", placeId: "b", placeName: "B", companion: false },
      ],
      links: [{ a: "p", b: "player", weight: 2 }],
    },
  };
  const player = pageOf(view as never).player!;
  assert.deepEqual(player.people[0], { label: "The smith", appearance: "a big woman", talking: true, speaking: true });
  assert.deepEqual(
    player.minds!.agents.map((a) => [a.id, a.role, a.place, a.withPlayer, a.url]),
    [
      ["player", "player", "A", true, undefined],
      ["narrator", "narrator", undefined, false, undefined],
      ["p", "npc", "A", true, "file:///art/bryn.png"],
      ["q", "npc", "B", false, undefined],
    ],
  );
  assert.deepEqual(player.minds!.links, view.minds.links);
  assert.equal(pageOf({ ...view, minds: undefined } as never).player!.minds, undefined, "none unless the engine sends them");
});
