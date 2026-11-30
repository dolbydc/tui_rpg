import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { DEFAULT_CAMPAIGN_DIR } from "../config.js";
import type { GameState, QuestCondition } from "../domain/types.js";
import { WorldEngine } from "./engine.js";
import { loadWorld } from "./loader.js";

const mars = new WorldEngine(await loadWorld(path.join(path.dirname(DEFAULT_CAMPAIGN_DIR), "mars-awakening")));

/** Everyone the Kestrel could take off Mars, as `with` conditions name them. */
const CREW = ["raman", "hale", "tanaka", "reyes"];

/** The player somewhere, with these NPCs left there (npcPlaces), at a time of day 1. */
function at(locationId: string, people: string[] = [], minutes = 8 * 60): GameState {
  const state = mars.newGame("t");
  const elapsed = (minutes - mars.world.start.time) * 60;
  return { ...state, locationId, elapsed, npcPlaces: Object.fromEntries(people.map((id) => [id, locationId])) };
}

/** Moves the player through an exit, as the turn would. */
function go(state: GameState, direction: string): GameState {
  const resolution = mars.resolve({ kind: "move", direction }, state);
  assert.ok(resolution.ok, `can't go ${direction} from ${state.locationId}`);
  return mars.apply(state, resolution.events);
}

test("loads Mars Awakening: seven NPCs, its music, and its endings", () => {
  assert.equal(mars.world.title, "Mars Awakening");
  assert.deepEqual([...mars.world.npcs.keys()].sort(), ["brennan", "hale", "okonkwo", "raman", "reyes", "sokolova", "tanaka"]);
  assert.match(mars.world.music ?? "", /hab\.wav$/);
  assert.match(mars.location("bloom-chamber").music ?? "", /void\.wav$/);
  assert.deepEqual(mars.location("kestrel-cabin").carries, ["launch"]);
  assert.deepEqual(
    mars.world.endings.map((e) => [e.id, e.outcome]),
    [
      ["it-rides-home", "defeat"],
      ["the-base-goes-quiet", "defeat"],
      ["ares-gate-goes-quiet", "victory"],
      ["clean-burn", "victory"],
      ["some-came-home", "victory"],
      ["alone", "victory"],
    ],
  );
});

test("launching carries everyone aboard, and everything stowed, even what's still hidden", () => {
  const aboard = { ...at("kestrel-cabin", ["okonkwo"]), companions: ["tanaka"] };
  const resolution = mars.resolve({ kind: "move", direction: "launch" }, aboard);
  assert.ok(resolution.ok);
  assert.deepEqual(resolution.events, [
    { type: "moved", from: "kestrel-cabin", to: "ship-docked" },
    { type: "carried", from: "kestrel-cabin", to: "ship-docked", npcIds: ["okonkwo"] },
  ]);
  const up = mars.apply(aboard, resolution.events);
  assert.deepEqual(mars.npcsAt("ship-docked", up).map((n) => n.id).sort(), ["okonkwo", "tanaka"]);
  assert.deepEqual(up.hiddenItems["ship-docked"], ["specimen canister"]);
  assert.deepEqual(up.hiddenItems["kestrel-cabin"], []);
  // And it can be found up there, as it could have been on the pad.
  const search = mars.resolve({ kind: "search" }, up);
  assert.ok(search.ok);
  assert.equal(search.search?.items[0].item, "specimen canister");
});

test("an ordinary exit doesn't carry anyone who isn't a companion", () => {
  const resolution = mars.resolve({ kind: "move", direction: "out" }, at("kestrel-cabin", ["okonkwo"]));
  assert.ok(resolution.ok);
  assert.deepEqual(resolution.events, [{ type: "moved", from: "kestrel-cabin", to: "launch-pad" }]);
});

test("NPCs can't take an exit that carries everything: only the player launches", () => {
  assert.deepEqual(mars.path("launch-pad", "kestrel-cabin"), ["kestrel-cabin"]);
  assert.deepEqual(mars.path("kestrel-cabin", "docking-ring"), []);
});

test("conditions: with, npc_at, present, after, not, any and at_least", () => {
  const holds = (c: QuestCondition, s: GameState) => mars.holds(c, s);
  const cabin = at("kestrel-cabin", ["hale"], 22 * 60);
  assert.ok(holds({ kind: "with", npcId: "hale" }, cabin));
  assert.ok(!holds({ kind: "with", npcId: "raman" }, cabin));
  assert.ok(holds({ kind: "npc_at", npcId: "okonkwo", locationId: "bloom-chamber" }, cabin));
  // Hidden here still counts as present; carried counts anywhere.
  assert.ok(holds({ kind: "present", item: "specimen canister" }, cabin));
  assert.ok(!holds({ kind: "present", item: "sample bag" }, cabin));
  assert.ok(holds({ kind: "present", item: "sample bag" }, at("bloom-chamber")));
  const carrying = { ...cabin, character: { ...cabin.character, inventory: ["2 sample bags"] } };
  assert.ok(holds({ kind: "present", item: "sample bag" }, carrying));
  assert.ok(holds({ kind: "after", day: 1, minutes: 21 * 60 }, cabin));
  assert.ok(!holds({ kind: "after", day: 1, minutes: 23 * 60 }, cabin));
  assert.ok(!holds({ kind: "after", day: 2, minutes: 0 }, cabin));
  assert.ok(holds({ kind: "not", condition: { kind: "with", npcId: "raman" } }, cabin));
  const crew = CREW.map((npcId): QuestCondition => ({ kind: "with", npcId }));
  assert.ok(holds({ kind: "any", conditions: crew }, cabin));
  assert.ok(holds({ kind: "at_least", count: 1, conditions: crew }, cabin));
  assert.ok(!holds({ kind: "at_least", count: 2, conditions: crew }, cabin));
});

test("the whole crew home, and nothing from the caves: a clean burn", () => {
  let state: GameState = { ...at("kestrel-cabin", CREW), hiddenItems: { ...mars.newGame("t").hiddenItems, "kestrel-cabin": [] } };
  assert.equal(mars.ending(state), undefined);
  state = go(go(state, "launch"), "earth");
  assert.equal(state.locationId, "homeward");
  assert.equal(mars.ending(state)?.id, "clean-burn");
});

test("Hale's canister, left stowed, rides home: a defeat, however many were saved", () => {
  const state = go(go(at("kestrel-cabin", CREW), "launch"), "earth");
  assert.equal(mars.ending(state)?.id, "it-rides-home");
  assert.equal(mars.ending(state)?.outcome, "defeat");
});

test("Elias aboard for the Earth burn is a defeat; left loose at the station, a dark victory", () => {
  const clean = { "kestrel-cabin": [] };
  const aboard = go(go({ ...at("kestrel-cabin", ["okonkwo", "raman"]), hiddenItems: clean }, "launch"), "earth");
  assert.equal(mars.ending(aboard)?.id, "it-rides-home");

  let left = go({ ...at("kestrel-cabin", ["raman"]), companions: ["okonkwo"], hiddenItems: clean }, "launch");
  left = go(left, "out");
  left = mars.apply(left, [{ type: "parted", npcId: "okonkwo", locationId: "docking-ring" }]);
  left = go(go(left, "aboard"), "earth");
  assert.equal(mars.ending(left)?.id, "ares-gate-goes-quiet");
});

test("a few saved, or none", () => {
  const clean = { "kestrel-cabin": [] };
  assert.equal(mars.ending(go(go({ ...at("kestrel-cabin", ["reyes"]), hiddenItems: clean }, "launch"), "earth"))?.id, "some-came-home");
  assert.equal(mars.ending(go(go({ ...at("kestrel-cabin"), hiddenItems: clean }, "launch"), "earth"))?.id, "alone");
});

test("still on Mars at half past eleven, the base is lost", () => {
  assert.equal(mars.ending(at("central-hab", [], 23 * 60))?.id, undefined);
  assert.equal(mars.ending(at("central-hab", [], 23 * 60 + 30))?.id, "the-base-goes-quiet");
  // Already up at Ares Gate, it's too late to matter.
  const up = { ...at("docking-ring", [], 23 * 60 + 45), visited: ["crew-quarters", "ship-docked", "docking-ring"] };
  assert.equal(mars.ending(up), undefined);
});

test("once ended, the ending stays what it was", () => {
  const state = { ...at("central-hab"), ended: "alone" };
  assert.equal(mars.ending(state)?.id, "alone");
});

test("the hab's whiteboard names whoever is playing", () => {
  const state = { ...at("central-hab"), character: { ...mars.newGame("t").character, name: "Ash Morrow" } };
  assert.match(mars.scene(state).location.description, /MORROW TO JOIN/);
  assert.match(mars.scene(at("central-hab")).location.description, /VALE TO JOIN/);
});
