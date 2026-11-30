import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { DEFAULT_CAMPAIGN_DIR } from "../config.js";
import type { Activity, GameState } from "../domain/types.js";
import { MockProvider, type MockResponder } from "../llm/mock.js";
import { describeScene } from "../narrative/describe.js";
import { NarrativeEngine } from "../narrative/engine.js";
import { InMemoryStore } from "../storage/memory.js";
import { WorldEngine } from "../world/engine.js";
import { loadWorld } from "../world/loader.js";
import { fixedDice as dice } from "../world/checks.js";
import { SessionController } from "./session.js";

const world = new WorldEngine(await loadWorld(DEFAULT_CAMPAIGN_DIR));
// The cellar's lock is tested on its own (world/locks.test.ts); here the cellar is open, as it used to be.
delete world.location("hollow-lantern-inn").locks;
/** The cellar's pile of crates, as the content has it ("6 crates"). */
const CRATES = world.location("inn-cellar").items[0];

function setup(respond?: MockResponder, store = new InMemoryStore(), rng?: () => number) {
  const llm = new MockProvider(respond);
  const session = new SessionController({
    world: rng ? new WorldEngine(world.world, rng) : world,
    narrative: new NarrativeEngine(llm, world.world.rules),
    store,
    campaignId: "test",
  });
  return { session, llm, store };
}

test("slash commands run without the LLM", async () => {
  const { session, llm } = setup();
  await session.start();

  const moved = await session.submit("/go inn");
  assert.match(moved.lines[0].text, /^The Hollow Lantern/);
  assert.equal(session.scene.location.id, "hollow-lantern-inn");

  await session.submit("/take cup");
  assert.ok(session.scene.character.inventory.includes("tin cup"));
  assert.equal(llm.requests.length, 0);
});

test("free text is interpreted, resolved, then narrated", async () => {
  const { session, llm } = setup((req) => (req.json ? '{"kind":"move","direction":"east"}' : "Brambles scratch at you."));
  await session.start();

  const result = await session.submit("I head toward the woods");
  assert.deepEqual(result.lines, [
    { kind: "narration", text: "Brambles scratch at you." },
    { kind: "system", text: "— Turn 2 —" },
  ]);
  assert.equal(session.scene.location.id, "forest-edge");
  assert.equal(session.status.actionsLeft, 3, "leaving ends the turn: a fresh one starts on arrival");
  // The narrator is told the authoritative outcome.
  assert.match(llm.requests[1].messages[1].content, /moved to Edge of the Thornwood/);
});

test("talk intents get an in-character NPC reply", async () => {
  const { session } = setup((req) => (req.json ? '{"kind":"talk","npc":"the old man","message":"hello"}' : "Eh? Speak up!"));
  await session.start();

  const result = await session.submit("say hello to the old man");
  assert.deepEqual(result.lines, [{ kind: "npc", speaker: "The old man", npcId: "old-pell", text: "Eh? Speak up!" }]);
});

test("an impossible intent is reported and not persisted", async () => {
  const { session, store } = setup();
  await session.start();

  const result = await session.submit("/go up");
  assert.equal(result.lines[0].kind, "system");
  assert.equal((await store.load("test"))?.state.actionsLeft, 3, "it costs no action");
  assert.equal((await store.load("test"))?.recent.length, 1, "only the opening is recorded");
});

test("LLM failures surface as errors without changing state", async () => {
  const { session } = setup(() => {
    throw new Error("connection refused");
  });
  await session.start();

  const result = await session.submit("look around");
  assert.equal(result.lines[0].kind, "error");
  assert.equal(session.scene.location.id, "village-square");
});

test("resumes a saved campaign from the store", async () => {
  const store = new InMemoryStore();
  const first = setup(undefined, store).session;
  await first.start();
  await first.submit("/go east");
  await first.submit("/take glass");

  const resumed = setup(undefined, store).session;
  const lines = await resumed.start();
  assert.equal(resumed.scene.location.id, "forest-edge");
  assert.ok(resumed.scene.character.inventory.includes("shard of lantern glass"));
  assert.match(lines.at(-1)!.text, /Resumed at turn 2/);
  assert.deepEqual(resumed.status, { turn: 2, actionsLeft: 2, actionsPerTurn: 3, nextLevelXp: 100, drive: 2, drivePerQuest: 2, time: { day: 1, minutes: 1210, phase: "night" } });
  assert.deepEqual(resumed.map.cells.map((c) => c.id), ["village-square", "forest-edge"]);
});

test("NPCs remember what they saw, and the memories survive a restart", async () => {
  const store = new InMemoryStore();
  const first = setup(undefined, store).session;
  await first.start();
  await first.submit("/go east");

  const resumed = setup(undefined, store).session;
  await resumed.start();
  const recall = await resumed.submit("/memories pell");
  assert.match(recall.lines[1].text, /witnessed \[public\]: The stranger left Brackenford Square, heading east/);
});

test("NPCs who meet relay what they know, and it shapes what they later tell the player", async () => {
  const onlooker = "Marta and Old Pell trade low words by the fire.";
  const { session, llm, store } = setup((req) => {
    if (req.messages[0].content.startsWith("Two characters")) {
      // Everyone tells everything they're allowed to; ids beyond what was offered are ignored.
      const ids = (label: string) => Array.from({ length: 8 }, (_, i) => `${label}${i + 1}`);
      return JSON.stringify({ a_tells_b: ids("A"), b_tells_a: ids("B"), summary: onlooker });
    }
    return "Hm.";
  });
  await session.start();
  await session.submit("/go east"); // turn 1 ends as Wren leaves: Pell, in the square, sees them head east
  await session.submit("/go west"); // turn 2 ends; as turn 3 begins Pell heads to the inn for his supper
  // Wren follows them into the inn, where Pell has told Marta what he saw.
  const arrived = await session.submit("/go inn");
  assert.match(arrived.lines[0].text, /People here: .*old man/);

  const { memories } = (await store.load("test"))!;
  const heard = (npcId: string) => memories.filter((m) => m.npcId === npcId && m.kind === "heard");
  assert.ok(heard("marta").some((m) => /heading east toward Edge of the Thornwood/.test(m.text)));
  assert.ok(heard("marta").some((m) => /small figure/.test(m.text)));
  assert.ok(heard("old-pell").some((m) => /grandmother/.test(m.text)), "Marta trusts Pell with her worry");
  assert.ok(!memories.some((m) => /key|ale money/.test(m.text)), "secrets stay secret");

  // Talking to Marta afterwards, she draws on what Pell told her.
  await session.submit("/talk innkeeper Have you seen anything strange?");
  const dialogue = llm.requests.at(-1)!.messages[0].content;
  assert.match(dialogue, /heard from Old Pell\) The stranger left Brackenford Square, heading east/);
});

test("two NPCs meeting where the player is talk in front of them, shown by the names the player knows", async () => {
  const { session } = setup((req) =>
    req.messages[0].content.startsWith("Two characters")
      ? JSON.stringify({ a_tells_b: [], b_tells_a: [], summary: "Marta and Old Pell trade low words by the fire." })
      : "Hm.",
  );
  await session.start();
  await session.submit("/wait");
  // Wren goes into the inn as turn 2 ends; Pell heads there for his supper as turn 3 begins.
  const meeting = await session.submit("/go inn");
  assert.deepEqual(
    meeting.lines.slice(1).map((l) => l.text),
    // Names the player hasn't learned are shown as epithets, even if the model uses them.
    ["The old man follows you from Brackenford Square.", "The innkeeper and the old man trade low words by the fire.", "— Turn 3 —"],
  );
});

test("an NPC only uses the player's name after being told it", async () => {
  const { session, llm } = setup(() => "Eh?");
  await session.start();

  await session.submit("/talk man Evening, old timer.");
  const before = llm.requests.at(-1)!.messages.map((m) => m.content).join("\n");
  assert.doesNotMatch(before, /Wren/);
  assert.match(before, /whose name you don't know/);

  await session.submit("/talk man The name's Wren.");
  await session.submit("/talk man So, about that lantern.");
  // (Pell then heads to the inn and gossips with Marta, so pick out his dialogue prompt.)
  const after = llm.requests.findLast((r) => r.messages[0].content.startsWith("You are Old Pell"))!.messages[0].content;
  const pronouns = world.world.start.character.pronouns;
  assert.ok(after.includes(`talking to Wren (${pronouns}), the player character, whom you know by name`));
});

test("a gift is saved, and the NPC knows what they were given", async () => {
  const store = new InMemoryStore();
  const { session, llm } = setup(() => "Bless you.", store);
  await session.start();

  const gave = await session.submit("/give coin to the old man");
  assert.equal(gave.lines[0].text, "You give the old man a copper coin.");
  assert.ok(session.scene.character.inventory.includes("2 copper coins"));
  assert.deepEqual((await store.load("test"))?.state.npcItems, { "old-pell": ["copper coin"] });

  await session.submit("/talk man Spend it on something warm.");
  assert.match(llm.requests.at(-1)!.messages[0].content, /Things the stranger has given you: copper coin/);
});

test("the player doesn't know NPCs' names until they hear them said", async () => {
  let reply = "*Pell scratches his chin.* Cold one tonight.";
  const { session } = setup(() => reply);
  const intro = await session.start();
  assert.match(intro[1].text, /People here: a hunched old man in a sodden wool coat/);
  assert.doesNotMatch(intro.map((l) => l.text).join("\n"), /Pell/);

  // Names aren't usable before they're known.
  assert.match((await session.submit("/talk pell Evening.")).lines[0].text, /nobody called "pell"/);

  // A name in the model's *actions* isn't heard: it's shown as the epithet and not learned.
  const unnamed = await session.submit("/talk man Evening.");
  assert.deepEqual(unnamed.lines, [
    { kind: "npc", speaker: "The old man", npcId: "old-pell", text: "*The old man scratches his chin.* Cold one tonight." },
  ]);

  // Saying it aloud is how the player learns it.
  reply = "*He sniffs.* Folk call me Old Pell.";
  const named = await session.submit("/talk man Who are you?");
  assert.equal(named.lines[0].speaker, "Old Pell");
  assert.equal(named.lines.at(-1)?.text, "(You now know the old man as Old Pell.)");
  assert.match(describeScene(session.scene), /People here: Old Pell/);

  // He waits while they talk (his routine is paused), and now answers to his name.
  assert.doesNotMatch((await session.submit("/look")).lines.map((l) => l.text).join("\n"), /leaves/);
  assert.equal((await session.submit("/talk pell Thanks.")).lines[0].speaker, "Old Pell");
});

test("the player can learn a name from someone else mentioning it", async () => {
  const { session } = setup(() => "Ask Marta at the inn, she'll know.");
  await session.start();
  const result = await session.submit("/talk man Who runs the inn?");
  assert.equal(result.lines.at(-1)?.text, "(You now know the innkeeper as Marta Vell.)");
  await session.submit("/go inn");
  assert.match((await session.submit("/look")).lines[0].text, /People here: Marta Vell/);
});

test("each turn has three actions; looking is free, waiting ends the turn, and NPCs move between turns", async () => {
  const { session } = setup();
  await session.start();
  assert.deepEqual(session.status, { turn: 1, actionsLeft: 3, actionsPerTurn: 3, nextLevelXp: 100, drive: 2, drivePerQuest: 2, time: { day: 1, minutes: 1200, phase: "night" } });

  await session.submit("/look");
  assert.equal(session.status.actionsLeft, 3);
  await session.submit("/take notice");
  await session.submit("do a little dance");
  assert.deepEqual(session.status, { turn: 1, actionsLeft: 1, actionsPerTurn: 3, nextLevelXp: 100, drive: 2, drivePerQuest: 2, time: { day: 1, minutes: 1200, phase: "night" } });

  const last = await session.submit("/go inn");
  assert.equal(last.lines.at(-1)?.text, "— Turn 2 —");
  assert.deepEqual(session.status, { turn: 2, actionsLeft: 3, actionsPerTurn: 3, nextLevelXp: 100, drive: 2, drivePerQuest: 2, time: { day: 1, minutes: 1210, phase: "night" } });

  // Pell stays in the square until turn 3; waiting out turn 2 brings him in for his supper.
  const waited = await session.submit("/wait");
  assert.deepEqual(waited.lines.map((l) => l.text), [
    "You wait a while.",
    "The old man arrives from Brackenford Square.",
    "— Turn 3 —",
  ]);
});

test("the map shows only where the player has been, and who's there with them", async () => {
  const { session } = setup((req) => (req.json ? "{}" : "*He sniffs.* Folk call me Old Pell."));
  await session.start();
  const cell = (id: string) => session.map.cells.find((c) => c.id === id);
  assert.deepEqual(session.map.cells.map((c) => c.id), ["village-square"]);
  assert.deepEqual(cell("village-square")?.people, [undefined], "someone whose name Wren doesn't know");
  // Exits lead off to the inn and the woods, though neither is on the map yet.
  assert.deepEqual(session.map.links.map((l) => l.to), [
    { x: 0, y: -1, z: 0 },
    { x: 1, y: 0, z: 0 },
  ]);

  await session.submit("/talk man Who are you?");
  assert.deepEqual(cell("village-square")?.people, ["P"]);

  await session.submit("/go east");
  assert.deepEqual(session.map.cells.map((c) => [c.id, c.here, c.people]), [
    ["village-square", false, []],
    ["forest-edge", true, []],
  ]);
});

test("going down to the cellar shows only the cellar's level, and coming back up shows the street again", async () => {
  const { session } = setup();
  await session.start();
  await session.submit("/go inn");
  const ids = () => session.map.cells.map((c) => c.id);
  assert.deepEqual(ids(), ["village-square", "hollow-lantern-inn"]);
  assert.deepEqual(session.map.cells[1].stairs, { up: false, down: true });

  await session.submit("/go down");
  assert.equal(session.map.level, -1);
  assert.deepEqual(ids(), ["inn-cellar"]);
  assert.deepEqual(session.map.cells[0].stairs, { up: true, down: false });
  assert.deepEqual(session.map.links, [], "no lines to the level above");

  await session.submit("/go up");
  assert.deepEqual([session.map.level, ids()], [0, ["village-square", "hollow-lantern-inn"]]);
});

test("/new goes to the menu; a new character there restarts the campaign with them", async () => {
  const { session, store } = setup();
  await session.start();
  await session.submit("/go east");

  assert.deepEqual(await session.submit("/new"), { lines: [], menu: true });
  assert.match(session.newCharacter().at(-1)!.text, /name\?/);
  await session.submit("Ash Thorne");
  assert.match((await session.submit("she")).lines[0].text, /How does Ash Thorne look\?/);
  assert.match((await session.submit("x".repeat(301))).lines[0].text, /under 300 characters/);
  await session.submit("a tall woman,   shaved head, a green cloak");
  assert.match((await session.submit("might 6 wits 2 grace 1 charisma 2")).lines[0].text, /That's 11 points/);
  assert.match((await session.submit("7 1 1 1")).lines[0].text, /must be 1–6/);
  assert.match((await session.submit("/look")).lines[0].text, /Finish making your character/);
  const summary = await session.submit("cha 1 might 5 wits 3 grace 1");
  assert.equal(
    summary.lines[0].text,
    "Ash Thorne (she/her): might 5 (+2), wits 3 (+1), grace 1 (−1), charisma 1 (−1). HP 10. Looks: a tall woman, shaved head, a green cloak.",
  );
  assert.equal(session.scene.location.id, "forest-edge", "the old game carries on until the new one starts");

  const begun = await session.submit("yes");
  assert.equal(begun.reset, true);
  assert.equal(session.scene.location.id, "village-square");
  assert.deepEqual(
    [session.scene.character.name, session.scene.character.pronouns, session.scene.character.stats],
    ["Ash Thorne", "she/her", { might: 5, wits: 3, grace: 1, charisma: 1 }],
  );
  assert.equal((await store.load("test"))?.state.character.name, "Ash Thorne");
  assert.equal(session.scene.character.appearance, "a tall woman, shaved head, a green cloak");
});

test("/appearance shows how the character looks, and changes it, saved and taking no time", async () => {
  const { session, store } = setup();
  await session.start();
  assert.match((await session.submit("/appearance")).lines[0].text, /haven't said how .* looks/);
  const before = session.status.actionsLeft;
  assert.match((await session.submit("/appearance a broad man with a red beard")).lines[0].text, /now looks like this: a broad man with a red beard/);
  assert.equal(session.scene.character.appearance, "a broad man with a red beard");
  assert.equal((await store.load("test"))?.state.character.appearance, "a broad man with a red beard");
  assert.equal(session.status.actionsLeft, before, "it takes no action");
  assert.match((await session.submit("/appearance")).lines[0].text, /a broad man with a red beard/);
  await session.submit("/appearance none");
  assert.equal(session.scene.character.appearance, undefined);
});

test("/cancel abandons a new character and keeps the current game", async () => {
  const { session } = setup();
  await session.start();
  await session.submit("/go east");
  session.newCharacter();
  await session.submit("Ash");
  assert.equal((await session.submit("/cancel")).lines[0].text, "Back to your game.");
  assert.equal(session.scene.character.name, "Wren");
  assert.equal(session.scene.location.id, "forest-edge");
});

test("a first character can be made before there's any game; giving up on it goes back to the menu", async () => {
  const { session, store } = setup();
  assert.equal(await session.resume(), undefined);
  assert.equal(session.playing, false);
  session.newCharacter();
  await session.submit("Ash");
  assert.deepEqual(await session.submit("/cancel"), { lines: [], menu: true });
  assert.deepEqual(await session.submit("look around"), { lines: [], menu: true });

  session.newCharacter();
  for (const answer of ["Ash", "they", "skip", "3 3 2 2"]) await session.submit(answer);
  const begun = await session.submit("yes");
  assert.equal(begun.reset, true);
  assert.equal(session.playing, true);
  assert.equal((await store.load("test"))?.state.character.name, "Ash");
});

test("a quest completes when its definition of done holds, and pays out its reward", async () => {
  const { session } = setup(() => "Ah.");
  await session.start();
  const lantern = () => session.scene.quests.find((q) => q.id === "missing-lantern")?.status;

  // The key is buried in the Depths: search, then take it.
  for (const step of ["/go east", "/go east", "/search"]) await session.submit(step);
  for (const step of ["/take key", "/go west", "/go west", "/go inn"]) await session.submit(step);
  assert.equal(lantern(), "active", "followed the trail, but Marta doesn't have her key back yet");

  const gave = await session.submit("/give key to the innkeeper");
  assert.deepEqual(gave.lines.map((l) => l.text), [
    "You give the innkeeper a lantern-key.",
    "Quest complete: The Missing Lantern. Reward: 100 XP, 5 silver pennies.",
    "You have enough experience to reach level 2: /levelup <stat>.",
  ]);
  assert.equal(lantern(), "completed");
  assert.equal(session.scene.character.xp, 100);
  assert.ok(session.scene.character.inventory.includes("5 silver pennies"));
});

test("experience is spent to level up, raising a stat and max HP, without costing an action", async () => {
  const store = new InMemoryStore();
  const { session } = setup(undefined, store);
  await session.start();
  assert.match((await session.submit("/levelup wits")).lines[0].text, /Level 2 needs 100 XP; you have 0/);

  // As if earned from quests.
  const saved = (await store.load("test"))!;
  saved.state.character.xp = 130;
  await store.commitTurn(saved.state, { turn: 1, input: "", events: [], output: [] });
  const resumed = setup(undefined, store).session;
  await resumed.start();

  assert.match((await resumed.submit("/levelup charm")).lines[0].text, /No stat called "charm"/);
  const levelled = await resumed.submit("/levelup wits");
  assert.equal(levelled.lines[0].text, "You reach level 2: wits rises to 4, max HP to 12.");
  const { character } = resumed.scene;
  assert.deepEqual([character.level, character.xp, character.hp, character.maxHp], [2, 30, 12, 12]);
  assert.equal(resumed.status.actionsLeft, 3);
  assert.equal(resumed.status.nextLevelXp, 200);
  assert.equal((await store.load("test"))?.state.character.level, 2, "saved");
});

const lie = JSON.stringify({
  kind: "talk",
  npc: "the old man",
  message: "I'm the magistrate's nephew.",
  check: { stat: "charisma", why: "pass themselves off as the magistrate's nephew" },
});

test("risky attempts are rolled in secret: the narrator learns the outcome, the player only sees the story", async () => {
  const { session, llm } = setup((req) => (req.json ? lie : "*The old man squints.* Never heard of you."), undefined, dice(1, 1));
  await session.start();
  const result = await session.submit("I tell him I'm the magistrate's nephew");
  assert.deepEqual(result.lines.map((l) => l.text), ["*The old man squints.* Never heard of you."]);

  const prompt = llm.requests.at(-1)!.messages.map((m) => m.content).join("\n");
  assert.match(prompt, /trying to pass themselves off as the magistrate's nephew\. It fails badly/);
  assert.match(prompt, /Never mention dice/);
  assert.doesNotMatch(prompt, /total|rolled|\bdie\b/);
});

test("a partial success fools them for now; a few turns later they realise, and remember", async () => {
  const store = new InMemoryStore();
  // A best die of 4, +1 for charisma 3, is a partial success; the complication comes due two turns later.
  const { session, llm } = setup((req) => (req.json ? lie : "Well, well."), store, dice(4, 1));
  await session.start();
  await session.submit("I tell him I'm the magistrate's nephew");
  assert.match(llm.requests.at(-1)!.messages[1].content, /It works on you/);
  assert.equal((await store.load("test"))?.state.complications.length, 1);

  // Twenty minutes later: the first turn is spent still talking (six seconds), the next two ten minutes each.
  const realised = async () =>
    (await store.load("test"))!.memories.filter((m) => m.npcId === "old-pell" && /Realised/.test(m.text));
  await session.submit("/wait");
  await session.submit("/wait");
  assert.equal((await realised()).length, 0, "not yet");
  await session.submit("/wait");
  const [memory] = await realised();
  assert.match(memory.text, /Realised the stranger got the better of them: when the stranger tried to pass themselves off/);
  assert.deepEqual((await store.load("test"))?.state.complications, []);
});

test("a partial success at a place goes wrong there later, and the place stays changed", async () => {
  const fix = JSON.stringify({ kind: "act", action: "wedge the well's broken winch", check: { stat: "wits", why: "jam the well's winch so it holds" } });
  const surfaced = JSON.stringify({ narration: "With a crack, the winch's wedge splits.", lasting: "The well's winch hangs broken." });
  const { session } = setup(
    (req) => (req.json ? (req.messages[1].content.includes("hidden flaw") ? surfaced : fix) : "It holds."),
    undefined,
    dice(4, 1),
  );
  await session.start();
  await session.submit("I jam the winch");
  await session.submit("/go east");
  await session.submit("/wait"); // turn 2
  await session.submit("/wait"); // turn 3: due, but Wren is away
  const back = await session.submit("/go west");
  assert.ok(back.lines.some((l) => l.text === "With a crack, the winch's wedge splits."));
  assert.match(describeScene(session.scene), /Changed: The well's winch hangs broken\./);
});

test("pushing spends a drive for a third die; with none left, the roll goes ahead without it", async () => {
  const store = new InMemoryStore();
  // Three dice per push: 1, 1 and then a 6 that only a pushed roll gets.
  const { session, llm } = setup((req) => (req.json ? lie : "Hm."), store, dice(1, 1, 6, 1, 1, 6, 1, 1, 6));
  await session.start();

  const first = await session.submit("/push I tell him I'm the magistrate's nephew");
  assert.equal(first.lines[0].text, "(You push yourself. Drive left: 1.)");
  assert.match(llm.requests.at(-1)!.messages[1].content, /It works on you/, "the best of 1, 1, 6");
  const record = (await store.load("test"))!.recent.at(-1)!;
  assert.ok(record.events.some((e) => e.type === "checked" && e.check.pushed && e.check.dice.length === 3));

  await session.submit("/push I tell him I'm the magistrate's nephew");
  assert.equal(session.status.drive, 0);
  const third = await session.submit("/push I tell him I'm the magistrate's nephew");
  assert.equal(third.lines[0].text, "(You've no drive left to push with.)");
  assert.match(llm.requests.at(-1)!.messages[1].content, /It fails badly/, "two dice: 1 and 1");
});

test("there's no drive to spend on something that needs no roll", async () => {
  const { session } = setup((req) => (req.json ? '{"kind":"look"}' : "Rain."));
  await session.start();
  const result = await session.submit("/push look around");
  assert.equal(result.lines[0].text, "(Nothing here calls for pushing; you keep your drive.)");
  assert.equal(session.status.drive, 2);
});

test("asking to take several things takes one, and says so", async () => {
  const { session } = setup();
  await session.start();
  await session.submit("/go east");
  await session.submit("/go east");
  await session.submit("/search"); // the key is buried here
  const taken = await session.submit("/take hook and key");
  assert.deepEqual(taken.lines.map((l) => l.text), [
    "You take the hook on a stick.",
    "(You can only pick up one thing at a time. The lantern-key is still here.)",
  ]);
  assert.ok(!session.scene.character.inventory.includes("lantern-key"));
  assert.equal(session.status.actionsLeft, 1, "arrived with three; searching and taking cost one each");
});

test("sleeping passes the night: the player wakes at 07:00, rested, and the world has moved on", async () => {
  const { session, llm } = setup((req) => (req.json ? '{"kind":"sleep"}' : "You sleep."));
  await session.start();
  await session.submit("/go inn");
  await session.submit("/talk innkeeper Good night.");
  const woke = await session.submit("I find a corner and sleep");
  assert.equal(woke.lines.at(-1)?.text, "— Turn 3 —", "going into the inn ended turn 1; sleeping, turn 2");
  assert.deepEqual(session.status.time, { day: 2, minutes: 420, phase: "morning" });
  assert.equal(session.status.actionsLeft, 3);
  assert.match(llm.requests.at(-1)!.messages[1].content, /wakes rested, now: day 2, morning \(07:00\)/);

  // Everyone the player talks to afterwards knows it's morning.
  await session.submit("/talk innkeeper Morning.");
  assert.match(llm.requests.at(-1)!.messages[1].content, /It is now day 2, morning \(07:\d0\)/);
});

test("searching the cellar turns up the ledger, which can then be taken; the narrator never invents a find", async () => {
  const { session, llm } = setup((req) => (req.json ? '{"kind":"search","where":"behind the crates"}' : "Dust."));
  await session.start();
  await session.submit("/go inn");
  await session.submit("/go down");
  assert.ok(!session.scene.items.includes("ledger book"));

  await session.submit("I rummage behind the crates");
  assert.match(llm.requests.at(-1)!.messages[1].content, /finds a ledger book \(it was fallen behind a few of the crates\).*letting the forest return/);
  assert.ok(session.scene.items.includes("ledger book"));
  await session.submit("/take ledger");
  assert.ok(session.scene.character.inventory.includes("ledger book"));

  await session.submit("I search behind the crates again");
  assert.match(llm.requests.at(-1)!.messages[1].content, /finds nothing\. Don't invent anything/);
});

test("an older save gets the hidden items it never had, without hiding what the player has already seen", async () => {
  // A save from before hidden items: no hiddenItems, no cellar, and the key lying in plain sight in the Depths.
  const oldSave = async (visited: string[]) => {
    const store = new InMemoryStore();
    const state = world.newGame("test");
    const { hiddenItems: _, ...old } = state;
    delete old.locationItems["inn-cellar"];
    old.locationItems["forest-depths-1"].push("lantern-key");
    await store.commitTurn({ ...old, visited } as typeof state, { turn: 1, input: "", events: [], output: [] });
    const session = setup(undefined, store).session;
    await session.start();
    await session.submit("/look"); // saves the migrated state
    return { session, saved: async () => (await store.load("test"))!.state };
  };

  const { session: fresh, saved } = await oldSave(["village-square"]);
  const before = await saved();
  await fresh.submit("/go inn");
  await fresh.submit("/go down");
  assert.deepEqual(fresh.scene.items, [CRATES], "the new cellar has its items, the ledger hidden");
  assert.match((await fresh.submit("/search")).lines[0].text, /You search, and find a ledger book/);
  // Wren never went to the Depths, so the key there is hidden again.
  const depths = (state: GameState) => [
    state.locationItems["forest-depths-1"].includes("lantern-key"),
    state.hiddenItems["forest-depths-1"],
  ];
  assert.deepEqual(depths(before), [false, ["lantern-key"]]);

  // Had Wren been there and seen it, it stays in sight.
  const seen = await oldSave(["village-square", "forest-edge", "forest-depths-1"]);
  assert.deepEqual(depths(await seen.saved()), [true, []]);
});

test("putting something down needs no roll: it just leaves the inventory and lies here", async () => {
  const drop = JSON.stringify({ kind: "drop", item: "crates" });
  const { session, llm } = setup((req) => (req.json ? drop : "Done."));
  await session.start();
  for (const step of ["/go inn", "/go down", "/take the crates", "/go up", "/go out"]) await session.submit(step);
  assert.ok(session.scene.character.inventory.includes(CRATES));

  await session.submit("drop the crates to ease my load");
  assert.ok(!session.scene.character.inventory.some((i) => /crate/.test(i)));
  assert.ok(session.scene.items.includes(CRATES));
  const prompt = llm.requests.findLast((r) => r.messages[1]?.content.includes("Outcome decided"))!.messages[1].content;
  assert.ok(prompt.includes(`put down ${CRATES}; it now lies here`));
  assert.doesNotMatch(prompt, /attempt to/);
});

test("a place the player has been can be reached in one go, a turn per step, arriving with a fresh turn", async () => {
  const { session, llm } = setup((req) => (req.json ? '{"kind":"move","direction":"Edge of the Thornwood"}' : "You walk."));
  await session.start();
  for (const step of ["/go inn", "/go down", "/go up", "/go out", "/go east", "/go west"]) await session.submit(step);
  assert.deepEqual([session.status.turn, session.status.actionsLeft], [7, 3], "each place left ended a turn");

  // Back down to the cellar: square → inn → cellar, two steps, two turns.
  const there = await session.submit("/go cellar");
  assert.equal(session.scene.location.id, "inn-cellar");
  assert.equal(there.lines[0].text, "You make your way there by way of The Hollow Lantern.");
  assert.deepEqual([session.status.turn, session.status.actionsLeft], [9, 3]);

  // And by free text, back out to the woods: three steps, three turns.
  await session.submit("head back to the edge of the woods");
  assert.equal(session.scene.location.id, "forest-edge");
  assert.deepEqual([session.status.turn, session.status.actionsLeft], [12, 3]);
  const narration = llm.requests.findLast((r) => r.messages[1]?.content.includes("Outcome decided"))!.messages[1].content;
  assert.match(narration, /made their way from Hollow Lantern Inn's Cellar by way of The Hollow Lantern, then Brackenford Square to Edge of the Thornwood/);
});

test("a place the player has never been can't be travelled to", async () => {
  const { session } = setup();
  await session.start();
  assert.match((await session.submit("/go depths")).lines[0].text, /can't go/);
  assert.match((await session.submit("/go square")).lines[0].text, /already at Brackenford Square/);
});

test("/bring takes someone along: the place lists them as with you wherever you go, until /part", async () => {
  const { session } = setup();
  await session.start();
  assert.deepEqual((await session.submit("/bring old man")).lines.map((l) => l.text).slice(0, 1), ["The old man comes with you."]);
  const arrived = await session.submit("/go east");
  assert.match(arrived.lines[0].text, /People here: a hunched old man.*\(with you\)/);
  assert.doesNotMatch(arrived.lines.map((l) => l.text).join("\n"), /follows you/);

  assert.equal((await session.submit("/part old man")).lines[0].text, "The old man stays here.");
  const back = await session.submit("/go west");
  assert.equal(back.lines[0].text.split("\n")[1], "Just as you left it.", "he left with you; the square didn't lose him");
  assert.doesNotMatch(back.lines[0].text, /old man/);
  assert.deepEqual(session.scene.companions, []);
});

test("asked along, someone reluctant who isn't persuaded stays put; the narrator is told how it went", async () => {
  const lead = '{"kind":"lead","npc":"the old man","check":{"stat":"charisma","why":"talk the old man into coming","target":"the old man"}}';
  const failed = setup((req) => (req.json ? lead : "He waves you off."), undefined, dice(1, 1));
  await failed.session.start();
  await failed.session.submit("Come with me, old man");
  assert.deepEqual(failed.session.scene.companions, []);
  assert.match(failed.llm.requests.at(-1)!.messages.map((m) => m.content).join("\n"), /the old man won't come along/);
  assert.doesNotMatch(failed.llm.requests.at(-1)!.messages.map((m) => m.content).join("\n"), /agrees to come along/);

  const persuaded = setup((req) => (req.json ? lead : "He grumbles, and comes."), undefined, dice(6, 6));
  await persuaded.session.start();
  await persuaded.session.submit("Come with me, old man");
  assert.deepEqual(persuaded.session.scene.companions, ["old-pell"]);
  assert.match(persuaded.llm.requests.at(-1)!.messages.map((m) => m.content).join("\n"), /agrees to come along/);
});

test("a companion is saved with the game", async () => {
  const store = new InMemoryStore();
  const first = setup(undefined, store);
  await first.session.start();
  await first.session.submit("/bring old man");
  await first.session.submit("/go east");

  const again = setup(undefined, store);
  await again.session.resume();
  assert.deepEqual(again.session.scene.npcs.map((n) => n.id), ["old-pell"]);
  assert.deepEqual(again.session.scene.companions, ["old-pell"]);
});

/** The NPCs' turn, decided by the (mock) model: Marta boards up the inn; Pell whittles by the well. */
function agents(req: Parameters<MockResponder>[0]): string | undefined {
  const last = req.messages.at(-1)!.content;
  if (/What does Marta Vell do next\?/.test(last)) {
    return JSON.stringify({ action: "change", change: "The inn's shutters are nailed shut.", doing: "Marta Vell hammers boards across the shutters." });
  }
  if (/What does Old Pell do next\?/.test(last)) return JSON.stringify({ action: "stay", doing: "Old Pell whittles a stick by the well." });
  return undefined;
}

function withAgents(respond: MockResponder = () => "(narration)") {
  const llm = new MockProvider((req) => agents(req) ?? respond(req));
  const session = new SessionController({
    world,
    narrative: new NarrativeEngine(llm, world.world.rules),
    store: new InMemoryStore(),
    campaignId: "test",
    npcAgents: true,
  });
  return { session, llm };
}

test("NPCs decide what to do in the background, do it as the turn ends, and coming back shows only what changed", async () => {
  const { session, llm } = withAgents();
  await session.start();
  // The player takes a moment, as players do; the NPCs decide meanwhile (the turn won't wait for them).
  await new Promise((resolve) => setTimeout(resolve, 20));
  const ended = await session.submit("/wait");
  // Each NPC was asked, once, while the turn was played.
  assert.equal(llm.requests.filter((r) => /do next\?/.test(r.messages.at(-1)!.content)).length >= 2, true);
  // Pell, in the square with the player, is seen at it (as the old man: the player doesn't know his name).
  assert.ok(ended.lines.some((l) => l.text === "The old man whittles a stick by the well."), ended.lines.map((l) => l.text).join("\n"));
  assert.ok(!ended.lines.some((l) => /shutters/.test(l.text)), "Marta's work at the inn happened out of sight");

  // Going in, it's found as it is now; going out and back, only what's changed since is told.
  const into = await session.submit("/go inn");
  assert.match(into.lines[0].text, /\nChanged: The inn's shutters are nailed shut\./);
  await session.submit("/go out");
  const back = await session.submit("/go inn");
  assert.equal(back.lines[0].text.split("\n")[1], "Since you were last here: No longer here: the old man.");
});

test("coming back somewhere, the narrator is told not to describe it again, only what's different", async () => {
  const { session, llm } = setup((req) => (req.json ? '{"kind":"move","direction":"inn"}' : "You're back."));
  await session.start();
  await session.submit("I go into the inn");
  const first = llm.requests.at(-1)!.messages.at(-1)!.content;
  assert.doesNotMatch(first, /has been at/);

  await session.submit("/go out");
  await session.submit("I go back into the inn");
  const again = llm.requests.at(-1)!.messages.at(-1)!.content;
  assert.match(again, /The player has been at The Hollow Lantern before, about 20 minutes ago, and knows it: don't describe the place again/);
  assert.match(again, /Here now who weren't before: a hunched old man/, "Pell came in for his supper meanwhile");
});

test("whoever the player talks with is in the conversation for a few actions; the one who just replied is speaking", async () => {
  const { session } = setup((req) => (req.json ? '{"kind":"talk","npc":"the old man","message":"hello"}' : "Eh? Speak up!"));
  await session.start();
  assert.deepEqual(session.talking, { ids: [] });

  await session.submit("say hello to the old man");
  assert.deepEqual(session.talking, { ids: ["old-pell"], speaking: "old-pell" });

  // Looking about doesn't end it at once; a few actions after, he's no longer in it (and nobody's speaking).
  await session.submit("/look");
  assert.deepEqual(session.talking, { ids: ["old-pell"] });
  await session.submit("/look");
  await session.submit("/look");
  assert.deepEqual(session.talking.ids, [], "three actions on, the conversation has lapsed");
});

test("the game's minds are told of at work: each model call, whose it is, and what passes between them", async () => {
  const activity: Activity[] = [];
  const llm = new MockProvider((req) => (req.json ? '{"kind":"talk","npc":"the old man","message":"hello"}' : "Eh? Speak up!"));
  const onActivity = (a: Activity) => activity.push(a);
  const session = new SessionController({
    world,
    narrative: new NarrativeEngine(llm, world.world.rules, onActivity),
    store: new InMemoryStore(),
    campaignId: "test",
    onActivity,
  });
  await session.start();
  await session.submit("say hello to the old man");

  const calls = activity.filter((a) => a.type === "thinking").map((a) => `${a.agent} ${a.phase}`);
  assert.deepEqual(calls, ["player start", "player end", "old-pell start", "old-pell end"]);
  const messages = activity.filter((a) => a.type === "message").map((a) => `${a.from}→${a.to} ${a.kind}: ${a.text}`);
  assert.deepEqual(messages.slice(0, 2), ["player→old-pell said: hello", "old-pell→player said: Eh? Speak up!"]);

  // He and the player now have to do with each other; Marta, at the inn, is listed wherever she is.
  const minds = session.minds;
  assert.ok(minds.links.some((l) => [l.a, l.b].sort().join() === "old-pell,player" && l.weight > 0));
  assert.deepEqual(
    minds.agents.map((a) => `${a.name} @ ${a.placeName}`),
    ["Marta Vell @ The Hollow Lantern", "Old Pell @ Brackenford Square"],
  );
});

test("an NPC is told what the time of day means, so a morning isn't mistaken for dusk", async () => {
  const { session, llm } = setup((req) => (req.json ? '{"kind":"talk","npc":"the old man","message":"nice day"}' : "Aye."));
  await session.start();
  await session.submit("/sleep");
  await session.submit("tell the old man it's a nice day");
  const [system, user] = llm.requests.at(-1)!.messages;
  assert.match(system.content, /Right now it is day 2, morning \(07:\d0\): the sun is up and the day is still young; it's hours until dark/);
  assert.doesNotMatch(system.content, /"Evening\."/, "the example line doesn't suggest a time of day");
  assert.match(user.content, /may be from another time of day/);
});

test("the campaign ends when an ending holds: the epilogue and verdict are told, and no more turns are played", async () => {
  const mars = new WorldEngine(await loadWorld(path.join(path.dirname(DEFAULT_CAMPAIGN_DIR), "mars-awakening")));
  const store = new InMemoryStore();
  const start = mars.newGame("mars");
  // Aboard the Kestrel with the whole crew, Hale's canister already thrown out.
  const aboard: GameState = {
    ...start,
    locationId: "kestrel-cabin",
    visited: ["crew-quarters", "kestrel-cabin"],
    npcPlaces: { raman: "kestrel-cabin", hale: "kestrel-cabin", tanaka: "kestrel-cabin", reyes: "kestrel-cabin" },
    hiddenItems: { ...start.hiddenItems, "kestrel-cabin": [] },
  };
  await store.commitTurn(aboard, { turn: 1, input: "", events: [], output: [] });
  const llm = new MockProvider();
  const session = new SessionController({ world: mars, narrative: new NarrativeEngine(llm, mars.world.rules), store, campaignId: "mars" });
  await session.start();

  await session.submit("/go launch");
  const ending = () => session.ending;
  assert.equal(ending(), undefined, "in orbit, but not home yet");
  const home = await session.submit("/go earth");
  assert.equal(ending()?.id, "clean-burn");
  assert.equal(ending()?.outcome, "victory");
  assert.match(home.lines.at(-2)!.text, /five of you/);
  assert.match(home.lines.at(-1)!.text, /^★ Victory: Clean Burn\. The story is over/);
  assert.equal((await store.load("mars"))?.state.ended, "clean-burn");

  const after = await session.submit("/look");
  assert.match(after.lines[0].text, /This story is over: Clean Burn/);
  // Coming back to it, it's still over.
  const again = new SessionController({ world: mars, narrative: new NarrativeEngine(llm, mars.world.rules), store, campaignId: "mars" });
  const resumed = await again.start();
  assert.match(resumed.at(-1)!.text, /^★ Victory: Clean Burn/);
});

test("the turn doesn't wait for NPCs still deciding: they carry on as they were", async () => {
  let release!: () => void;
  const stalled = new Promise<void>((resolve) => (release = resolve));
  const llm = new MockProvider(async (req) => {
    if (/do next\?/.test(req.messages.at(-1)!.content)) await stalled;
    return agents(req) ?? "(narration)";
  });
  const session = new SessionController({ world, narrative: new NarrativeEngine(llm, world.world.rules), store: new InMemoryStore(), campaignId: "test", npcAgents: true });
  await session.start();
  await session.submit("/go inn");
  await session.submit("/go out");
  const ended = await session.submit("/wait");
  assert.ok(!ended.lines.some((l) => /whittles/.test(l.text)), "Pell hadn't decided, so he did nothing");
  assert.match(ended.lines.at(-1)!.text, /Turn 4/);
  release();
});

test("only a few NPCs decide each turn: those near the player more often, but everyone in their turn", async () => {
  const llm = new MockProvider((req) => agents(req) ?? "(narration)");
  const session = new SessionController({ world, narrative: new NarrativeEngine(llm, world.world.rules), store: new InMemoryStore(), campaignId: "few", npcAgents: true, npcDecisions: 1 });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  const asked = () => llm.requests.filter((r) => /do next\?/.test(r.messages.at(-1)!.content)).map((r) => (/What does Old Pell do next\?/.test(r.messages.at(-1)!.content) ? "old-pell" : "marta"));
  await session.start();
  await settle();
  assert.deepEqual(asked(), ["old-pell"], "one a turn, and first Pell, in the square with the player");
  for (let turn = 0; turn < 3; turn++) {
    await session.submit("/wait");
    await settle();
  }
  assert.equal(asked().length, 4, "one a turn");
  assert.ok(asked().includes("marta"), "Marta, at the inn, gets her turn too");
  assert.ok(asked().filter((id) => id === "old-pell").length > asked().filter((id) => id === "marta").length, "Pell, nearer, more often");
});
