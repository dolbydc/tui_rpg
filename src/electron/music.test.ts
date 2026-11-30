import assert from "node:assert/strict";
import { test } from "node:test";
import { PageMusic, type MusicState } from "./music.js";

test("the page is told what to play only when it changes", () => {
  const told: MusicState[] = [];
  const music = new PageMusic((state) => told.push(state), { volume: 0.3 });
  music.play("/campaign/music/hab.wav");
  music.play("/campaign/music/hab.wav");
  music.play("/campaign/music/caves.wav");
  assert.equal(music.setEnabled(false), false);
  music.setEnabled(false);
  music.play(undefined);
  assert.deepEqual(told, [
    { url: "file:///campaign/music/hab.wav", on: true, volume: 0.3 },
    { url: "file:///campaign/music/caves.wav", on: true, volume: 0.3 },
    { url: "file:///campaign/music/caves.wav", on: false, volume: 0.3 },
    { on: false, volume: 0.3 },
  ]);
});
