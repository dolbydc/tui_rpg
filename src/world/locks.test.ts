import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { DEFAULT_CAMPAIGN_DIR, DEFAULT_CONTENT_DIR } from "../config.js";
import type { GameState, Intent } from "../domain/types.js";
import { fixedDice } from "./checks.js";
import { WorldEngine } from "./engine.js";
import { loadWorld } from "./loader.js";

const lantern = new WorldEngine(await loadWorld(DEFAULT_CAMPAIGN_DIR));
const mars = new WorldEngine(await loadWorld(path.join(DEFAULT_CONTENT_DIR, "mars-awakening")));
const CELLAR = "hollow-lantern-inn:down";

function inInn(inventory: string[] = []): GameState {
  const state = lantern.newGame("t");
  return { ...state, locationId: "hollow-lantern-inn", visited: ["village-square", "hollow-lantern-inn"], character: { ...state.character, inventory } };
}

/** Resolves, rolls and applies an intent, as a turn does. */
function play(engine: WorldEngine, state: GameState, intent: Intent) {
  const resolution = engine.resolve(intent, state);
  if (!resolution.ok) return { reason: resolution.reason, state };
  const events = [...resolution.events, ...engine.check(intent, resolution, state, "")];
  return { events, state: engine.act(state, intent, { ...resolution, events }) };
}

test("a locked way is shown as locked, in the world's own words, to the player, the map and the narrator", () => {
  const down = lantern.scene(inInn()).exits.find((e) => e.direction === "down");
  assert.equal(down?.locked, "a heavy oak trapdoor shut with an old iron lock");
  // On the map: the sealed quarantine cell's door, beside the medbay on the same level.
  const start = mars.newGame("t");
  const medbay: GameState = { ...start, locationId: "medbay", visited: ["medbay", "quarantine-cell"] };
  const cellDoor = (state: GameState) => mars.mapView(state).links.find((l) => l.to.y === -2 || l.from.y === -2);
  assert.equal(cellDoor(medbay)?.locked, undefined);
  assert.equal(cellDoor({ ...medbay, locks: { "medbay:cell": true } })?.locked, true);
});

test("without the key the way is barred, and costs nothing to try", () => {
  const tried = play(lantern, inInn(), { kind: "move", direction: "down" });
  assert.match(tried.reason ?? "", /locked: a heavy oak trapdoor shut with an old iron lock\. It needs its key, or forcing\./);
});

test("carrying the key, the door opens on the way through, and stays open", () => {
  const { state, events } = play(lantern, inInn(["iron cellar key"]), { kind: "move", direction: "down" });
  assert.deepEqual(events?.slice(0, 2), [
    { type: "door", door: CELLAR, locked: false },
    { type: "moved", from: "hollow-lantern-inn", to: "inn-cellar" },
  ]);
  assert.equal(state.locks?.[CELLAR], false);
  // From below, the key locks it again (the same door), and then the way up is barred to someone without it.
  const locked = play(lantern, state, { kind: "lock", exit: "up" });
  assert.equal(locked.state.locks?.[CELLAR], true);
  const keyless = { ...locked.state, character: { ...locked.state.character, inventory: [] } };
  assert.match(play(lantern, keyless, { kind: "move", direction: "up" }).reason ?? "", /locked/);
});

test("without the key, a lock with a check can be forced: a good roll opens it, a bad one doesn't", () => {
  const strong = new WorldEngine(lantern.world, fixedDice(6, 6));
  const forced = play(strong, inInn(), { kind: "unlock", exit: "down" });
  assert.ok(forced.events?.some((e) => e.type === "checked" && e.check.stat === "might"));
  assert.equal(forced.state.locks?.[CELLAR], false);

  const weak = new WorldEngine(lantern.world, fixedDice(1, 1));
  const failed = play(weak, inInn(), { kind: "unlock", exit: "down" });
  assert.equal(failed.state.locks?.[CELLAR], undefined, "still locked as it began");
  assert.equal(failed.state.actionsLeft, inInn().actionsLeft - 1, "trying cost an action");
});

test("travel along known paths goes round a locked door, or through it with the key", () => {
  const been = { ...inInn(), locationId: "village-square", visited: ["village-square", "hollow-lantern-inn", "inn-cellar"] };
  assert.match(play(lantern, been, { kind: "move", direction: "cellar" }).reason ?? "", /can't go "cellar"/);
  const keyed = { ...been, character: { ...been.character, inventory: ["iron cellar key"] } };
  assert.equal(play(lantern, keyed, { kind: "move", direction: "cellar" }).state.locationId, "inn-cellar");
});

test("NPCs go round doors locked to them; whoever holds the lock goes through", () => {
  const state = inInn();
  assert.deepEqual(lantern.path("hollow-lantern-inn", "inn-cellar", { npc: lantern.npc("old-pell"), state }), []);
  assert.deepEqual(lantern.path("hollow-lantern-inn", "inn-cellar", { npc: lantern.npc("marta"), state }), ["inn-cellar"]);
  // Given the key, anyone can.
  const given = { ...state, npcItems: { "old-pell": ["iron cellar key"] } };
  assert.deepEqual(lantern.path("hollow-lantern-inn", "inn-cellar", { npc: lantern.npc("old-pell"), state: given }), ["inn-cellar"]);
});

test("a keyless seal works from its own side only: Elias, sealed in quarantine, stays there", () => {
  const start = mars.newGame("t");
  const medbay: GameState = { ...start, locationId: "medbay", visited: ["medbay"], npcPlaces: { okonkwo: "quarantine-cell" } };
  // It starts open; from the medbay it seals with no key at all.
  assert.equal(mars.scene(medbay).exits.find((e) => e.direction === "cell")?.locked, undefined);
  const sealed = play(mars, medbay, { kind: "lock", exit: "cell" }).state;
  assert.equal(sealed.locks?.["medbay:cell"], true);
  assert.deepEqual(mars.path("quarantine-cell", "docking-ring", { npc: mars.npc("okonkwo"), state: sealed }), []);
  assert.deepEqual(mars.path("medbay", "quarantine-cell", { npc: mars.npc("brennan"), state: sealed }), ["quarantine-cell"]);
  // Shut in with him, the player can't open it from inside either.
  const inside = { ...sealed, locationId: "quarantine-cell" };
  assert.match(play(mars, inside, { kind: "unlock", exit: "out" }).reason ?? "", /can't be opened from this side/);
  // From the medbay, it opens again.
  assert.equal(play(mars, sealed, { kind: "unlock", exit: "cell" }).state.locks?.["medbay:cell"], false);
});

test("locking what's already locked, or what has no lock, is refused", () => {
  assert.match(play(lantern, inInn(["iron cellar key"]), { kind: "lock", exit: "down" }).reason ?? "", /already locked/);
  assert.match(play(lantern, inInn(), { kind: "lock", exit: "out" }).reason ?? "", /nothing to lock/);
});

test("Those Dark Places keeps administration behind a Combine maglock", async () => {
  const dark = new WorldEngine(await loadWorld(path.join(DEFAULT_CONTENT_DIR, "those-dark-places")));
  const lock = dark.location("concourse").locks?.up;
  assert.equal(lock?.key, "management keycard");
  assert.deepEqual(lock?.holders, ["hask"]);
  assert.ok(dark.location("canteen").hiddenItems.some((h) => h.item === "management keycard"));
});
