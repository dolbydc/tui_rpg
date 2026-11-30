import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { layoutMap, MAP_LABEL, mapLabel } from "./map.js";
import { AREA_SIZES, TERRAINS } from "../domain/types.js";
import { parseClock } from "./time.js";
import type {
  Character,
  CheckRequest,
  GridPosition,
  HiddenItemDef,
  Discretion,
  EndingDef,
  KnowledgeDef,
  LocationDef,
  LockDef,
  NpcDef,
  QuestCondition,
  QuestDef,
  Reward,
  ShareLevel,
  WorldDefinition,
} from "../domain/types.js";

/**
 * Loads a campaign directory:
 *   world.md            title, starting state (incl. start_time), music, art_style, quests with their definition of done and reward,
 *                       endings (how it's won or lost)
 *                       (frontmatter) and intro (body)
 *   rules.md            narrator tone and rules (body)
 *   locations/<id>.md   name, label and map position (optional), exits, locks, carries, items, hidden_items, arrival_check,
 *                       music, image, art, terrain and size (frontmatter) and description (body)
 *   npcs/<id>.md        name, epithet, appearance, pronouns, voice, speech, image, location, routine, perception,
 *                       discretion, goals, knowledge, trusts (frontmatter) and persona (body)
 * Music and images are files' paths, from the campaign directory; a location's `music: none` is silence.
 */
export async function loadWorld(dir: string): Promise<WorldDefinition> {
  const worldFile = path.join(dir, "world.md");
  const world = parseMarkdown(await readFile(worldFile, "utf8"));
  const rules = parseMarkdown(await readFile(path.join(dir, "rules.md"), "utf8").catch(() => ""));

  const locations = new Map<string, LocationDef>();
  const fixed = new Map<string, GridPosition>();
  for (const [id, file, doc] of await loadDocs(path.join(dir, "locations"))) {
    const name = str(doc.data, "name", file);
    const label = doc.data.label === undefined ? mapLabel(name) : str(doc.data, "label", file);
    if (label.length > MAP_LABEL) throw new Error(`${file}: "label" must be at most ${MAP_LABEL} characters`);
    if (doc.data.map !== undefined) fixed.set(id, position(doc.data.map, file));
    locations.set(id, {
      id,
      name,
      label,
      position: { x: 0, y: 0, z: 0 },
      description: unwrap(doc.body),
      exits: strRecord(doc.data.exits ?? {}, "exits", file),
      items: strList(doc.data.items ?? [], "items", file),
      hiddenItems: hiddenItems(doc.data.hidden_items ?? [], file),
      ...(doc.data.arrival_check === undefined ? {} : { enterCheck: checkRequest(doc.data.arrival_check, file) }),
      ...(doc.data.music === undefined ? {} : { music: await music(doc.data, dir, file) }),
      ...(doc.data.carries === undefined ? {} : { carries: strList(doc.data.carries, "carries", file) }),
      ...(doc.data.locks === undefined ? {} : { locks: locks(doc.data.locks, file) }),
      ...(doc.data.image === undefined ? {} : { image: await asset(doc.data, "image", dir, file) }),
      ...(doc.data.art === undefined ? {} : { art: str(doc.data, "art", file).trim() }),
      ...(doc.data.terrain === undefined ? {} : { terrain: oneOf(str(doc.data, "terrain", file).toLowerCase(), TERRAINS, "terrain", file) }),
      ...(doc.data.size === undefined ? {} : { size: oneOf(str(doc.data, "size", file).toLowerCase(), AREA_SIZES, "size", file) }),
    });
  }

  const npcs = new Map<string, NpcDef>();
  for (const [id, file, doc] of await loadDocs(path.join(dir, "npcs"))) {
    const { data } = doc;
    npcs.set(id, {
      id,
      name: str(data, "name", file),
      epithet: data.epithet === undefined ? "someone" : str(data, "epithet", file),
      appearance: data.appearance === undefined ? "someone you don't know" : str(data, "appearance", file),
      pronouns: data.pronouns === undefined ? "they/them" : str(data, "pronouns", file),
      ...(data.voice === undefined ? {} : { voice: str(data, "voice", file) }),
      ...(data.speech === undefined ? {} : { speech: str(data, "speech", file).trim() }),
      ...(data.image === undefined ? {} : { image: await asset(data, "image", dir, file) }),
      locationId: str(data, "location", file),
      routine: data.routine === undefined ? undefined : strList(data.routine, "routine", file),
      persona: unwrap(doc.body),
      perception: data.perception === undefined ? 2 : num(data, "perception", file),
      discretion: oneOf<Discretion>(data.discretion ?? "guarded", ["open", "guarded", "secretive"], "discretion", file),
      goals: strList(data.goals ?? [], "goals", file),
      knowledge: knowledge(data.knowledge ?? [], file),
      trusts: strList(data.trusts ?? [], "trusts", file),
    });
  }

  const questDefs = quests(world.data.quests ?? [], worldFile);
  const definition: WorldDefinition = {
    id: path.basename(dir),
    title: str(world.data, "title", worldFile),
    intro: unwrap(world.body),
    rules: rules.body,
    ...(world.data.narrator_voice === undefined ? {} : { narratorVoice: str(world.data, "narrator_voice", worldFile) }),
    ...(world.data.art_style === undefined ? {} : { artStyle: str(world.data, "art_style", worldFile).trim() }),
    ...(world.data.art_detail === undefined
      ? {}
      : { artDetail: oneOf(world.data.art_detail, ["simple", "detailed"] as const, "art_detail", worldFile) }),
    ...(world.data.music === undefined ? {} : { music: (await music(world.data, dir, worldFile, false)) ?? undefined }),
    start: {
      locationId: str(world.data, "start", worldFile),
      time: startTime(world.data.start_time, worldFile),
      character: character(world.data.character, worldFile),
      quests: questDefs.map(({ id, title, description, starts }) => ({
        id,
        title,
        description,
        status: starts.length ? "pending" : "active",
      })),
      knownNpcs: knownNpcs(world.data.known_npcs, [...npcs.keys()], worldFile),
      knownTo: knownNpcs(world.data.known_to_npcs, [...npcs.keys()], worldFile, "known_to_npcs"),
    },
    locations,
    npcs,
    quests: new Map(questDefs.map((q) => [q.id, q])),
    endings: endings(world.data.endings ?? [], worldFile),
  };
  validate(definition);
  const layout = layoutMap(
    [...locations.values()].map((l) => ({ id: l.id, exits: l.exits, map: fixed.get(l.id) })),
    definition.start.locationId,
  );
  for (const location of locations.values()) location.position = layout.get(location.id)!;
  return definition;
}

interface MarkdownDoc {
  data: Record<string, unknown>;
  body: string;
}

export function parseMarkdown(text: string): MarkdownDoc {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return { data: {}, body: text.trim() };
  const data: unknown = parseYaml(match[1]) ?? {};
  if (!isRecord(data)) throw new Error("Frontmatter must be a YAML mapping");
  return { data, body: match[2].trim() };
}

/** Joins hard-wrapped lines into paragraphs so the TUI can wrap prose to its own width. */
function unwrap(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, " "))
    .join("\n\n");
}

async function loadDocs(dir: string): Promise<[id: string, file: string, doc: MarkdownDoc][]> {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".md")).sort();
  return Promise.all(
    names.map(async (name): Promise<[string, string, MarkdownDoc]> => {
      const file = path.join(dir, name);
      return [path.basename(name, ".md"), file, parseMarkdown(await readFile(file, "utf8"))];
    }),
  );
}

function validate(world: WorldDefinition): void {
  const known = (id: string, what: string) => {
    if (!world.locations.has(id)) throw new Error(`${what} refers to unknown location "${id}"`);
  };
  known(world.start.locationId, "world.md start");
  for (const location of world.locations.values()) {
    for (const [exit, target] of Object.entries(location.exits)) known(target, `Exit "${exit}" of ${location.id}`);
  }
  for (const npc of world.npcs.values()) {
    known(npc.locationId, `NPC ${npc.id}`);
    for (const id of npc.routine ?? []) known(id, `Routine of NPC ${npc.id}`);
    if (npc.routine?.length === 0) throw new Error(`NPC ${npc.id}: routine must not be empty`);
    for (const id of npc.trusts) {
      if (!world.npcs.has(id)) throw new Error(`NPC ${npc.id} trusts unknown NPC "${id}"`);
    }
  }
  const stats = Object.keys(world.start.character.stats);
  for (const location of world.locations.values()) {
    if (location.enterCheck && !stats.includes(location.enterCheck.stat)) {
      throw new Error(`${location.id}: arrival_check stat "${location.enterCheck.stat}" isn't one of ${stats.join(", ")}`);
    }
    for (const hidden of location.hiddenItems) {
      if (hidden.check && !stats.includes(hidden.check.stat)) {
        throw new Error(`${location.id}: hidden item "${hidden.item}" check stat "${hidden.check.stat}" isn't one of ${stats.join(", ")}`);
      }
    }
  }
  for (const location of world.locations.values()) {
    for (const [exit, lock] of Object.entries(location.locks ?? {})) {
      const target = location.exits[exit];
      if (!target) throw new Error(`${location.id}: "locks" names "${exit}", which isn't one of its exits`);
      const back = Object.entries(world.locations.get(target)?.exits ?? {}).find(([, to]) => to === location.id)?.[0];
      if (back && world.locations.get(target)?.locks?.[back]) {
        throw new Error(`${location.id} and ${target} both lock the door between them: one lock, on one side`);
      }
      for (const id of lock.holders) {
        if (!world.npcs.has(id)) throw new Error(`${location.id}: the lock on "${exit}" is held by unknown NPC "${id}"`);
      }
      if (lock.check && !stats.includes(lock.check.stat)) {
        throw new Error(`${location.id}: the lock on "${exit}" has check stat "${lock.check.stat}", which isn't one of ${stats.join(", ")}`);
      }
    }
    for (const exit of location.carries ?? []) {
      if (!(exit in location.exits)) throw new Error(`${location.id}: "carries" names "${exit}", which isn't one of its exits`);
    }
  }
  const check = (condition: QuestCondition, owner: string): void => {
    const what = `${owner}: "${condition.kind}"`;
    switch (condition.kind) {
      case "at":
      case "visited":
        return known(condition.locationId, what);
      case "npc_at":
        known(condition.locationId, what);
      // falls through: it names an NPC too
      case "gave":
      case "knows":
      case "with":
        if (!world.npcs.has(condition.npcId)) throw new Error(`${what} refers to unknown NPC "${condition.npcId}"`);
        return;
      case "completed":
        if (!world.quests.has(condition.questId)) throw new Error(`${what} refers to unknown quest "${condition.questId}"`);
        return;
      case "not":
        return check(condition.condition, owner);
      case "any":
      case "at_least":
        return condition.conditions.forEach((c) => check(c, owner));
    }
  };
  for (const quest of world.quests.values()) {
    for (const condition of [...quest.starts, ...quest.done]) check(condition, `Quest ${quest.id}`);
  }
  for (const ending of world.endings) {
    for (const condition of ending.when) check(condition, `Ending ${ending.id}`);
  }
}

function character(value: unknown, file: string): Character {
  if (!isRecord(value)) throw new Error(`${file}: "character" must be a mapping`);
  const hp = num(value, "hp", file);
  return {
    name: str(value, "name", file),
    pronouns: value.pronouns === undefined ? "they/them" : str(value, "pronouns", file),
    hp,
    maxHp: value.maxHp === undefined ? hp : num(value, "maxHp", file),
    level: value.level === undefined ? 1 : num(value, "level", file),
    xp: value.xp === undefined ? 0 : num(value, "xp", file),
    stats: numRecord(value.stats ?? {}, "stats", file),
    inventory: strList(value.inventory ?? [], "inventory", file),
  };
}

/** A roll made on first arriving somewhere, e.g. `{stat: wits, why: keep your nerve among the hanged men}`. */
/** The audio file `music` names, from the campaign directory; "none" (where `silence` is allowed) is null. */
async function music(data: Record<string, unknown>, dir: string, file: string, silence = true): Promise<string | null> {
  if (silence && data.music === "none") return null;
  return asset(data, "music", dir, file);
}

/** The file `key` names (music, an image), from the campaign directory, as an absolute path; it must be there. */
async function asset(data: Record<string, unknown>, key: string, dir: string, file: string): Promise<string> {
  const value = str(data, key, file);
  const resolved = path.resolve(dir, value);
  await access(resolved).catch(() => {
    throw new Error(`${file}: ${key} file "${value}" isn't there (it's looked for from ${dir})`);
  });
  return resolved;
}

function checkRequest(value: unknown, file: string, key = "arrival_check"): CheckRequest {
  if (!isRecord(value)) throw new Error(`${file}: "${key}" must be a mapping like {stat: wits, why: ...}`);
  return { stat: str(value, "stat", file), why: str(value, "why", file) };
}

/**
 * `hidden_items`: each either just the item's name, or
 *   {item, hidden (where/how), found (what the player notices), check: {stat, why}, needs (an item)}.
 */
function hiddenItems(value: unknown, file: string): HiddenItemDef[] {
  if (!Array.isArray(value)) throw new Error(`${file}: "hidden_items" must be a list`);
  return value.map((entry: unknown): HiddenItemDef => {
    if (typeof entry === "string" && entry.trim()) return { item: entry.trim() };
    if (!isRecord(entry)) throw new Error(`${file}: each hidden item must be a name or a mapping with "item"`);
    const optional = (key: string) => (entry[key] === undefined ? {} : { [key]: str(entry, key, file) });
    return {
      item: str(entry, "item", file),
      ...optional("hidden"),
      ...optional("found"),
      ...optional("needs"),
      ...(entry.check === undefined ? {} : { check: checkRequest(entry.check, file, "check") }),
    };
  });
}

/** `start_time: "20:00"`; morning if not given. */
function startTime(value: unknown, file: string): number {
  if (value === undefined) return 8 * 60;
  const minutes = typeof value === "string" ? parseClock(value) : undefined;
  if (minutes === undefined) throw new Error(`${file}: "start_time" must be a time like "20:00"`);
  return minutes;
}

function position(value: unknown, file: string): GridPosition {
  if (!isRecord(value)) throw new Error(`${file}: "map" must be a mapping like {x: 0, y: -1} (and z: -1 for a level below)`);
  return { x: num(value, "x", file), y: num(value, "y", file), z: value.z === undefined ? 0 : num(value, "z", file) };
}

function quests(value: unknown, file: string): QuestDef[] {
  if (!Array.isArray(value)) throw new Error(`${file}: "quests" must be a list`);
  return value.map((quest: unknown) => {
    if (!isRecord(quest)) throw new Error(`${file}: each quest must be a mapping`);
    const id = str(quest, "id", file);
    const where = `${file}, quest ${id}`;
    if (!Array.isArray(quest.done) || !quest.done.length) {
      throw new Error(`${where}: "done" must list the conditions that complete it`);
    }
    if (quest.starts !== undefined && !Array.isArray(quest.starts)) {
      throw new Error(`${where}: "starts" must list the conditions that start it`);
    }
    return {
      id,
      title: str(quest, "title", file),
      description: str(quest, "description", file),
      starts: ((quest.starts ?? []) as unknown[]).map((c) => condition(c, where)),
      done: quest.done.map((c: unknown) => condition(c, where)),
      reward: reward(quest.reward ?? {}, where),
    };
  });
}

/**
 * `known_npcs`: who the player knows by name from the start: `all`, or a list of NPC ids. Without it, nobody:
 * the player is a stranger and learns names as they go. `known_to_npcs` is the other way round: the NPCs who know
 * the player's name from the start (their crewmates), in the same form.
 */
function knownNpcs(value: unknown, ids: string[], file: string, key = "known_npcs"): string[] {
  if (value === undefined) return [];
  if (value === "all") return ids;
  const listed = strList(value, key, file);
  for (const id of listed) if (!ids.includes(id)) throw new Error(`${file}: "${key}" names unknown NPC "${id}"`);
  return listed;
}

/**
 * `locks`, by exit: each {describe (what it is, in the world's style), locked (true by default), key (the item
 * that works it), check: {stat, why} (forcing it without the key), holders: [NPCs who can open it]}.
 */
function locks(value: unknown, file: string): Record<string, LockDef> {
  if (!isRecord(value)) throw new Error(`${file}: "locks" must be a mapping of exits to locks`);
  return Object.fromEntries(
    Object.entries(value).map(([exit, lock]): [string, LockDef] => {
      const where = `${file}, lock on "${exit}"`;
      if (!isRecord(lock)) throw new Error(`${where}: must be a mapping like {describe: an old iron lock, key: iron key}`);
      if (lock.locked !== undefined && typeof lock.locked !== "boolean") throw new Error(`${where}: "locked" must be true or false`);
      return [
        exit,
        {
          describe: str(lock, "describe", where),
          locked: lock.locked ?? true,
          ...(lock.key === undefined ? {} : { key: str(lock, "key", where) }),
          ...(lock.check === undefined ? {} : { check: checkRequest(lock.check, where, "check") }),
          holders: strList(lock.holders ?? [], "holders", where),
        },
      ];
    }),
  );
}

/**
 * `endings`: each {id, title, outcome: victory | defeat, text (the epilogue), when: [conditions]}, tried in
 * order after every action.
 */
function endings(value: unknown, file: string): EndingDef[] {
  if (!Array.isArray(value)) throw new Error(`${file}: "endings" must be a list`);
  const seen = new Set<string>();
  return value.map((ending: unknown) => {
    if (!isRecord(ending)) throw new Error(`${file}: each ending must be a mapping`);
    const id = str(ending, "id", file);
    const where = `${file}, ending ${id}`;
    if (seen.has(id)) throw new Error(`${where}: there's another ending called "${id}"`);
    seen.add(id);
    if (!Array.isArray(ending.when) || !ending.when.length) {
      throw new Error(`${where}: "when" must list the conditions that end the campaign this way`);
    }
    return {
      id,
      title: str(ending, "title", where),
      outcome: oneOf(ending.outcome, ["victory", "defeat"] as const, "outcome", where),
      text: str(ending, "text", where).trim(),
      when: ending.when.map((c: unknown) => condition(c, where)),
    };
  });
}

/**
 * One condition of a quest's definition of done (or of an ending), written as a single-key mapping:
 *   have: <item>                      the player is carrying it
 *   gave: {item: <item>, to: <npc>}   the player has given it to that NPC
 *   at: <location>                    the player is there
 *   visited: <location>               the player has been there
 *   knows: <npc>                      the player has learned that NPC's name
 *   completed: <quest>                that quest is done (for quests that start after another)
 *   with: <npc>                       that NPC is where the player is (with them, or just there)
 *   npc_at: {npc: <npc>, at: <location>}   that NPC is there
 *   present: <item>                   the item is where the player is: carried, lying there or hidden there
 *   after: "day 2 06:00"              it's that time or later (day 1 is the first)
 *   not: <condition>                  the condition doesn't hold
 *   any: [<conditions>]               at least one of them holds
 *   at_least: {count: 3, of: [<conditions>]}   that many of them hold
 */
function condition(value: unknown, where: string): QuestCondition {
  const entries = isRecord(value) ? Object.entries(value) : [];
  if (entries.length !== 1) throw new Error(`${where}: each condition must have one key, like "have: iron key"`);
  const [[kind, arg]] = entries;
  const text = (v: unknown, key: string) => {
    if (typeof v !== "string" || !v.trim()) throw new Error(`${where}: "${key}" must be a non-empty string`);
    return v.trim();
  };
  switch (kind) {
    case "have":
      return { kind, item: text(arg, kind) };
    case "at":
    case "visited":
      return { kind, locationId: text(arg, kind) };
    case "knows":
      return { kind, npcId: text(arg, kind) };
    case "completed":
      return { kind, questId: text(arg, kind) };
    case "with":
      return { kind, npcId: text(arg, kind) };
    case "present":
      return { kind, item: text(arg, kind) };
    case "npc_at": {
      if (!isRecord(arg)) throw new Error(`${where}: "npc_at" must be a mapping like {npc: marta, at: inn}`);
      return { kind, npcId: text(arg.npc, "npc_at.npc"), locationId: text(arg.at, "npc_at.at") };
    }
    case "after": {
      const match = typeof arg === "string" ? /^day\s+(\d+)\s+(\S+)$/i.exec(arg.trim()) : null;
      const minutes = match ? parseClock(match[2]) : undefined;
      if (!match || minutes === undefined || Number(match[1]) < 1) {
        throw new Error(`${where}: "after" must be a day and time like "day 2 06:00"`);
      }
      return { kind, day: Number(match[1]), minutes };
    }
    case "not":
      return { kind, condition: condition(arg, where) };
    case "any": {
      if (!Array.isArray(arg) || !arg.length) throw new Error(`${where}: "any" must list conditions`);
      return { kind, conditions: arg.map((c: unknown) => condition(c, where)) };
    }
    case "at_least": {
      if (!isRecord(arg) || !Array.isArray(arg.of) || !arg.of.length || typeof arg.count !== "number") {
        throw new Error(`${where}: "at_least" must be a mapping like {count: 2, of: [conditions]}`);
      }
      return { kind, count: arg.count, conditions: arg.of.map((c: unknown) => condition(c, where)) };
    }
    case "gave": {
      if (!isRecord(arg)) throw new Error(`${where}: "gave" must be a mapping like {item: iron key, to: marta}`);
      return { kind, item: text(arg.item, "gave.item"), npcId: text(arg.to, "gave.to") };
    }
    default:
      throw new Error(`${where}: unknown condition "${kind}" (have, gave, at, visited, knows, completed, with, npc_at, present, after, not, any, at_least)`);
  }
}

function reward(value: unknown, where: string): Reward {
  if (!isRecord(value)) throw new Error(`${where}: "reward" must be a mapping like {xp: 100, items: [...]}`);
  return {
    xp: value.xp === undefined ? 0 : num(value, "xp", where),
    items: strList(value.items ?? [], "reward.items", where),
  };
}

function knowledge(value: unknown, file: string): KnowledgeDef[] {
  if (!Array.isArray(value)) throw new Error(`${file}: "knowledge" must be a list`);
  return value.map((item: unknown) => {
    if (!isRecord(item)) throw new Error(`${file}: each knowledge entry must be a mapping`);
    return {
      id: str(item, "id", file),
      fact: str(item, "fact", file),
      share: oneOf<ShareLevel>(item.share ?? "public", ["public", "trusted", "secret"], "share", file),
    };
  });
}

function oneOf<T extends string>(value: unknown, options: readonly T[], key: string, file: string): T {
  if (!options.includes(value as T)) throw new Error(`${file}: "${key}" must be one of ${options.join(", ")}`);
  return value as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(data: Record<string, unknown>, key: string, file: string): string {
  const value = data[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`${file}: "${key}" must be a non-empty string`);
  return value.trim();
}

function num(data: Record<string, unknown>, key: string, file: string): number {
  const value = data[key];
  if (typeof value !== "number") throw new Error(`${file}: "${key}" must be a number`);
  return value;
}

function strList(value: unknown, key: string, file: string): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
    throw new Error(`${file}: "${key}" must be a list of strings`);
  }
  return value;
}

function strRecord(value: unknown, key: string, file: string): Record<string, string> {
  if (!isRecord(value) || !Object.values(value).every((v) => typeof v === "string")) {
    throw new Error(`${file}: "${key}" must map names to strings`);
  }
  return value as Record<string, string>;
}

function numRecord(value: unknown, key: string, file: string): Record<string, number> {
  if (!isRecord(value) || !Object.values(value).every((v) => typeof v === "number")) {
    throw new Error(`${file}: "${key}" must map names to numbers`);
  }
  return value as Record<string, number>;
}
