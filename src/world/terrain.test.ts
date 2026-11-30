import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { DEFAULT_CONTENT_DIR } from "../config.js";
import { loadWorld } from "./loader.js";
import { isOpen, terrainOf } from "./terrain.js";

test("a place's terrain and size are read from its name, then its description", () => {
  assert.deepEqual(terrainOf({ name: "Brackenford Square", description: "A muddy square ringed by houses." }), { terrain: "street", size: "large" });
  assert.deepEqual(terrainOf({ name: "The Old Mill", description: "A cramped room of sacks and dust." }), { terrain: "room", size: "small" });
  assert.deepEqual(terrainOf({ name: "Lantern Woods", description: "Oaks." }).terrain, "forest");
  assert.deepEqual(terrainOf({ name: "Somewhere", description: "A long corridor of deck plate." }).terrain, "corridor");
  assert.deepEqual(terrainOf({ name: "Somewhere", description: "Nothing much." }), { terrain: "room", size: "medium" }, "a room, by default");
  // What the place says goes.
  assert.deepEqual(terrainOf({ name: "The Square", description: "", terrain: "grass", size: "small" }), { terrain: "grass", size: "small" });
  assert.equal(isOpen("sand"), true);
  assert.equal(isOpen("metal"), false);
});

test("the campaigns say what each of their places is like, and the map is told", async () => {
  const mars = await loadWorld(path.join(DEFAULT_CONTENT_DIR, "mars-awakening"));
  assert.equal(mars.locations.get("surface")?.terrain, "sand");
  assert.equal(mars.locations.get("lava-tube")?.terrain, "rock");
  assert.equal(mars.locations.get("central-hab")?.terrain, "metal");
});

test("a terrain or size the map doesn't know is refused, naming the file", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "tui-rpg-terrain-"));
  try {
    await mkdir(path.join(dir, "locations"));
    await writeFile(path.join(dir, "world.md"), "---\ntitle: T\nstart:\n  location: a\n---\nIntro.\n");
    await writeFile(path.join(dir, "locations", "a.md"), "---\nname: A\nterrain: lava\n---\nA place.\n");
    await assert.rejects(loadWorld(dir), /a\.md: "terrain" must be one of room, corridor/);
  } finally {
    await rm(dir, { recursive: true });
  }
});
