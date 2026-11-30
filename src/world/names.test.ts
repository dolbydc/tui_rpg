import assert from "node:assert/strict";
import { test } from "node:test";
import { surnameOf, withNames } from "./names.js";

test("a campaign's text names the player as they are: in full, by surname, in capitals", () => {
  assert.equal(surnameOf("Dr. Jordan Vale"), "Vale");
  assert.equal(surnameOf("Ash"), "Ash");
  assert.equal(surnameOf("Mary-Kate O'Neill"), "O'Neill");
  const board = "OKONKWO / REYES, and underneath, in fresh marker, {SURNAME} TO JOIN. Welcome, {name}; {surname} is late.";
  assert.equal(withNames(board, "Ash Morrow"), "OKONKWO / REYES, and underneath, in fresh marker, MORROW TO JOIN. Welcome, Ash Morrow; Morrow is late.");
  assert.equal(withNames("No one in particular.", "Ash"), "No one in particular.");
});

test("in Mars Awakening the crew know the player by name from the start; in the Hollow Lantern nobody does", async () => {
  const { loadWorld } = await import("./loader.js");
  const { knowsPlayerName } = await import("./memory.js");
  const { DEFAULT_CAMPAIGN_DIR, DEFAULT_CONTENT_DIR } = await import("../config.js");
  const path = await import("node:path");
  const mars = await loadWorld(path.join(DEFAULT_CONTENT_DIR, "mars-awakening"));
  assert.deepEqual([...mars.start.knownTo].sort(), [...mars.npcs.keys()].sort());
  assert.equal(knowsPlayerName("okonkwo", [], mars.start.knownTo), true);
  const lantern = await loadWorld(DEFAULT_CAMPAIGN_DIR);
  assert.deepEqual(lantern.start.knownTo, []);
  assert.equal(knowsPlayerName("old-pell", [], lantern.start.knownTo), false);
});
