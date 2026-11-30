import assert from "node:assert/strict";
import { test } from "node:test";
import { ModelGate } from "./gate.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("background calls run one at a time, in order", async () => {
  const gate = new ModelGate();
  const log: string[] = [];
  const call = (name: string) => async () => {
    log.push(`${name} start`);
    await tick();
    log.push(`${name} end`);
    return name;
  };
  const results = await Promise.all([gate.background(call("a")), gate.background(call("b"))]);
  assert.deepEqual(results, ["a", "b"]);
  assert.deepEqual(log, ["a start", "a end", "b start", "b end"]);
});

test("a background call waits while the player is waiting on the model", async () => {
  const gate = new ModelGate();
  const log: string[] = [];
  let finish!: () => void;
  const player = gate.foreground(() => new Promise<void>((resolve) => (finish = resolve)).then(() => void log.push("player done")));
  const npc = gate.background(async () => void log.push("npc runs"));
  await tick();
  assert.deepEqual(log, [], "the NPC holds off");
  finish();
  await Promise.all([player, npc]);
  assert.deepEqual(log, ["player done", "npc runs"]);
});

test("the player's call cancels a background call under way, which goes again once they're done", async () => {
  const gate = new ModelGate();
  let attempts = 0;
  const npc = gate.background(async (signal) => {
    attempts++;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, attempts === 1 ? 1000 : 1);
      signal.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)), { once: true });
    });
    return attempts;
  });
  await tick();
  await gate.foreground(async () => "player");
  assert.equal(await npc, 2, "cancelled once, then done");
});

test("giving up on a background call stops it, waiting or running", async () => {
  const gate = new ModelGate();
  const stop = new AbortController();
  let release!: () => void;
  const player = gate.foreground(() => new Promise<void>((resolve) => (release = resolve)));
  const npc = gate.background(async () => "never", stop.signal);
  stop.abort(new Error("turn over"));
  await assert.rejects(npc, /turn over/);
  release();
  await player;
});
