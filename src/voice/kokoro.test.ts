import assert from "node:assert/strict";
import { test } from "node:test";
import { sentences, spokenTitles } from "./kokoro.js";

test("a title's full stop doesn't end the sentence: it's said in full", () => {
  assert.equal(spokenTitles("Dr. Tanaka and Mrs. Vell met Capt. Reyes."), "Doctor Tanaka and Missus Vell met Captain Reyes.");
  // Only before a name: a sentence that ends in the letters is left alone.
  assert.equal(spokenTitles("He went to see the Dr. after."), "He went to see the Dr. after.");
  const spoken = sentences({ text: "Dr. Okonkwo is in the cave. Go now.", voice: "bm_daniel" }).map((u) => u.text);
  assert.deepEqual(spoken, ["Doctor Okonkwo is in the cave.", "Go now."]);
});
