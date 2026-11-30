import type { Character, CheckResult, Intent, LocationDef, Quest, LogLine, NpcDef, NpcMovement, Resolved, SceneView, WorldEvent } from "../domain/types.js";
import { DRIVE_PER_QUEST } from "../world/checks.js";
import { clock, describeSpan, describeTime } from "../world/time.js";
import { bareItem, escapeRegExp, nameForms, withArticle } from "../world/engine.js";

/** How the player refers to an NPC: by name once they know it, otherwise by epithet ("the old man"). */
export function npcLabel(npc: NpcDef, known: readonly string[]): string {
  return known.includes(npc.id) ? npc.name : npc.epithet;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Puts LLM output into the player's terms: NPC lines are attributed by label, and names the player
 * hasn't learned are replaced with epithets everywhere except in what NPCs say aloud (which is how
 * the player learns them).
 */
export function presentToPlayer(lines: LogLine[], npcs: readonly NpcDef[], known: readonly string[]): LogLine[] {
  const mask = (text: string) => maskNames(text, npcs, known);
  return lines.map((line) => {
    if (line.kind === "narration") return { ...line, text: mask(line.text) };
    if (line.kind !== "npc") return line;
    const npc = npcs.find((n) => n.id === line.npcId);
    return {
      ...line,
      speaker: npc ? capitalize(npcLabel(npc, known)) : line.speaker,
      // Only *actions* are masked; speech stays as said.
      text: line.text.replace(/\*[^*]*\*/g, mask),
    };
  });
}

/**
 * Replaces the name of each NPC the player doesn't know (in full, or any part of it) with their epithet,
 * capitalized at a sentence start. Every name is matched at once, longest first, so a full name is taken
 * whole before its parts: "Tam Brennick", known, stays as it is even while Nell Brennick, unknown, is
 * masked. A part shared with someone the player knows (their family name, say) is left alone.
 */
function maskNames(text: string, npcs: readonly NpcDef[], known: readonly string[]): string {
  const replacement = new Map<string, string | undefined>();
  for (const npc of npcs) {
    const masked = known.includes(npc.id) ? undefined : npc.epithet;
    for (const form of nameForms(npc)) {
      if (!replacement.has(form) || masked === undefined) replacement.set(form, masked);
    }
  }
  if (![...replacement.values()].some((epithet) => epithet !== undefined)) return text;
  const forms = [...replacement.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`\\b(?:${forms.map(escapeRegExp).join("|")})\\b`, "g");
  return text.replace(pattern, (match: string, offset: number, whole: string) => {
    const epithet = replacement.get(match);
    if (epithet === undefined) return match;
    return /(^|[.!?*]\s*|^\s*)$/.test(whole.slice(0, offset)) ? capitalize(epithet) : epithet;
  });
}

/**
 * Plain-text scene description, for the player or (`forModel`) as LLM context, which also gives each
 * person's pronouns so narration doesn't guess them.
 */
export function describeScene(scene: SceneView, { forModel = false } = {}): string {
  const lines = [scene.location.name, scene.location.description];
  // The model must know the time, or it guesses (dusk the morning after a night's sleep).
  if (forModel) lines.push(`Time: ${describeTime(scene.time)}. Keep light, weather and what people say consistent with it.`);
  if (scene.exits.length) {
    lines.push(`Exits: ${scene.exits.map(exitLabel).join(", ")}`);
  }
  if (scene.npcs.length) {
    const people = scene.npcs.map((n) => {
      const who = scene.knownNpcs.includes(n.id) ? n.name : n.appearance;
      const along = scene.companions.includes(n.id);
      if (forModel) return `${who} (${n.pronouns}${along ? ", travelling with the player" : ""})`;
      return along ? `${who} (with you)` : who;
    });
    lines.push(`People here: ${people.join("; ")}`);
  }
  if (scene.items.length) lines.push(`You see: ${scene.items.join(", ")}`);
  if (scene.notes.length) lines.push(`Changed: ${scene.notes.join(" ")}`);
  return lines.join("\n");
}

/**
 * What's different about a place the player is back at, as plain statements (empty if nothing is): what
 * happened to it, things gone or new, who's come or gone, and the time of day if that's turned.
 */
export function revisitChanges(scene: SceneView, { forModel = false } = {}): string[] {
  const since = scene.since;
  if (!since) return [];
  const who = (n: NpcDef) => (scene.knownNpcs.includes(n.id) ? n.name : forModel ? n.appearance : n.epithet);
  const list = (items: string[]) => items.map((i) => withArticle(bareItem(i))).join(", ");
  return [
    ...since.changes,
    ...(since.itemsGone.length ? [`Gone: ${list(since.itemsGone)}.`] : []),
    ...(since.itemsNew.length ? [`New here: ${list(since.itemsNew)}.`] : []),
    ...(since.arrived.length ? [`Here now who weren't before: ${since.arrived.map(who).join("; ")}.`] : []),
    ...(since.gone.length ? [`No longer here: ${since.gone.map(who).join("; ")}.`] : []),
    ...(since.then !== scene.time.phase ? [`It was ${since.then} when ${forModel ? "the player was" : "you were"} last here; now it's ${scene.time.phase}.`] : []),
  ];
}

/** For the narrator, on coming back somewhere: the place is known, so tell only what's different. */
export function revisitOutcome(scene: SceneView): string {
  const since = scene.since!;
  const changes = revisitChanges(scene, { forModel: true });
  const known = `The player has been at ${scene.location.name} before, ${describeSpan(since.ago)} ago, and knows it: don't describe the place again, beyond a few words to set the scene.`;
  return changes.length
    ? `${known} Tell what's different since they were last here, and who is here now: ${changes.join(" ")}`
    : `${known} Nothing about it has changed since; say so in a sentence, and say who is here now, if anyone.`;
}

/** A place the player is back at, without the LLM (for /go): its name, what's changed, who and what's here, the way out. */
export function describeRevisit(scene: SceneView): string {
  const changes = revisitChanges(scene);
  const lines = [scene.location.name, changes.length ? `Since you were last here: ${changes.join(" ")}` : "Just as you left it."];
  if (scene.npcs.length) {
    const people = scene.npcs.map((n) => {
      const who = scene.knownNpcs.includes(n.id) ? n.name : n.appearance;
      return scene.companions.includes(n.id) ? `${who} (with you)` : who;
    });
    lines.push(`People here: ${people.join("; ")}`);
  }
  if (scene.items.length) lines.push(`You see: ${scene.items.join(", ")}`);
  if (scene.exits.length) lines.push(`Exits: ${scene.exits.map(exitLabel).join(", ")}`);
  return lines.join("\n");
}

/** "north (The Cellar)", or "north (The Cellar, locked: an old iron lock)". */
function exitLabel(exit: SceneView["exits"][number]): string {
  return `${exit.direction} (${exit.name}${exit.locked ? `, locked: ${exit.locked}` : ""})`;
}

/** "The player made their way from The Hollow Lantern by way of Brackenford Square to Edge of the Thornwood." */
function journey(moves: WorldEvent[], scene: SceneView): string {
  const name = (id: string) => (id === scene.location.id ? scene.location.name : scene.knownPlaces.find((p) => p.id === id)?.name ?? id);
  const stops = moves.flatMap((m) => (m.type === "moved" ? [m.to] : []));
  const from = moves[0].type === "moved" ? name(moves[0].from) : "";
  const via = stops.slice(0, -1).map(name);
  return `The player made their way from ${from}${via.length ? ` by way of ${via.join(", then ")}` : ""} to ${name(stops.at(-1)!)}, a familiar path.`;
}

/** Describes an outcome without the LLM, for explicit slash commands. */
export function describeOutcome(intent: Intent, resolution: Resolved, scene: SceneView): LogLine[] {
  const [event] = resolution.events;
  if (event?.type === "item_taken") return [{ kind: "narration", text: `You take the ${bareItem(event.item)}.` }];
  if (event?.type === "item_given" && resolution.npc) {
    return [{ kind: "narration", text: `You give ${npcLabel(resolution.npc, scene.knownNpcs)} ${withArticle(event.item)}.` }];
  }
  if ((event?.type === "joined" || event?.type === "parted") && resolution.npc) {
    const who = capitalize(npcLabel(resolution.npc, scene.knownNpcs));
    if (event.type === "joined") return [{ kind: "narration", text: `${who} comes with you.` }];
    return [{ kind: "narration", text: event.locationId === scene.location.id ? `${who} stays here.` : `${who} sets off on their own.` }];
  }
  if (event?.type === "item_dropped") {
    return [{ kind: "narration", text: `You put down ${withArticle(bareItem(event.item))}.` }];
  }
  if (intent.kind === "unlock" || intent.kind === "lock") {
    const door = resolution.events.find((e) => e.type === "door");
    if (!door) return [{ kind: "narration", text: "You work at the lock, but it won't give." }];
    return [{ kind: "narration", text: `You ${intent.kind} the way ${intent.exit}.` }];
  }
  if (intent.kind === "wait") return [{ kind: "narration", text: "You wait a while." }];
  const moves = resolution.events.filter((e) => e.type === "moved");
  if (moves.length > 1) {
    const via = moves.slice(0, -1).flatMap((m) => (m.type === "moved" ? [scene.knownPlaces.find((p) => p.id === m.to)?.name ?? m.to] : []));
    return [
      { kind: "narration", text: `You make your way there by way of ${via.join(", then ")}.` },
      { kind: "narration", text: scene.since ? describeRevisit(scene) : describeScene(scene) },
    ];
  }
  if (intent.kind === "move" && moves.length && scene.since) return [{ kind: "narration", text: describeRevisit(scene) }];
  if (intent.kind === "search") {
    const found = resolution.events.flatMap((e) => (e.type === "item_found" ? [withArticle(bareItem(e.item))] : []));
    return [{ kind: "narration", text: found.length ? `You search, and find ${found.join(" and ")}.` : "You search, but find nothing." }];
  }
  if (intent.kind === "sleep") {
    return [{ kind: "narration", text: `You sleep through the night, and wake at ${clock(scene.time.minutes)}.` }];
  }
  return [{ kind: "narration", text: describeScene(scene) }];
}

/** States what the world engine decided, as authoritative input for the narrator. */
export function describeEvents(events: WorldEvent[], scene: SceneView, npc?: NpcDef): string[] {
  const moves = events.filter((e) => e.type === "moved");
  return events.flatMap((event) => {
    switch (event.type) {
      case "moved":
        if (moves.length === 1) return `The player moved to ${scene.location.name}, one step, and is there now.`;
        // A journey along known paths: told once, at its first step.
        return event === moves[0] ? `${journey(moves, scene)} They are at ${scene.location.name} now.` : [];
      case "item_taken":
        return `The player picked up the ${bareItem(event.item)}; it is now in their inventory.`;
      case "item_dropped":
        return `The player put down ${withArticle(bareItem(event.item))}; it now lies here, out of their inventory.`;
      case "item_found": {
        const hidden = scene.location.hiddenItems.find((h) => h.item === event.item);
        const where = hidden?.hidden ? ` (it was ${hidden.hidden})` : "";
        const notice = hidden?.found ? ` On finding it, the player notices: ${hidden.found}` : "";
        return `Searching, the player finds ${withArticle(bareItem(event.item))}${where}. It now lies in plain sight; they haven't picked it up.${notice}`;
      }
      case "item_given":
        return `The player gave ${npc ? npcLabel(npc, scene.knownNpcs) : "someone"} ${withArticle(event.item)}; it is now theirs.`;
      case "joined":
        return `${capitalize(npc ? npcLabel(npc, scene.knownNpcs) : "Someone")} agrees to come along: from now on they go wherever the player goes.`;
      case "door": {
        const [where, exit] = [event.door.slice(0, event.door.lastIndexOf(":")), event.door.slice(event.door.lastIndexOf(":") + 1)];
        const way = where === scene.location.id ? `the way ${exit}` : "the door";
        return event.locked ? `The player locked ${way}; it's locked now.` : `The player got ${way} unlocked; it's open now.`;
      }
      case "carried": {
        const who = scene.npcs.filter((n) => event.npcIds.includes(n.id)).map((n) => npcLabel(n, scene.knownNpcs));
        const list = who.length > 1 ? `${who.slice(0, -1).join(", ")} and ${who.at(-1)}` : who[0];
        return list ? `${capitalize(list)} came along too, and everything that was there.` : "Everything that was there came along too.";
      }
      case "parted": {
        const who = capitalize(npc ? npcLabel(npc, scene.knownNpcs) : "Someone");
        return event.locationId === scene.location.id
          ? `${who} parts from the player and stays here; they no longer follow.`
          : `${who} parts from the player and sets off on their own; they no longer follow.`;
      }
      case "quest_completed": {
        const title = scene.quests.find((q) => q.id === event.questId)?.title ?? event.questId;
        return `This completes the player's quest "${title}".`;
      }
      case "levelled_up":
        return `The player has grown more capable (${event.stat} improved).`;
      case "checked":
        return checkOutcome(event.check);
      // Hidden from the narrator until they surface; quests starting are announced to the player directly.
      case "quest_started":
      case "complication_pending":
      case "complication_resolved":
        return [];
    }
  });
}

/** The one rule about rolls: the player never learns of them. */
export const NO_DICE = "Never mention dice, rolls, numbers or checks.";

/** How a rolled attempt turned out, for the narrator. A partial success must read as a success. */
export function checkOutcome({ why, outcome }: CheckResult): string {
  switch (outcome) {
    case "success":
      return `The player's attempt to ${why} succeeds cleanly.`;
    case "partial_success":
      return `The player's attempt to ${why} succeeds, as far as anyone can tell. Narrate it as a success; don't hint at any catch.`;
    case "partial_failure":
      return `The player's attempt to ${why} falls short, but not disastrously: they get something out of it (some progress, a clue, a second chance), or it simply doesn't work without making things worse.`;
    case "failure":
      return `The player's attempt to ${why} fails outright and leaves them worse off (noticed, outmanoeuvred, at a disadvantage), though they are not hurt and lose nothing: the world engine hasn't decided that.`;
  }
}

/** How a rolled attempt lands on the NPC it's aimed at, for their reply. A partial success fools them, for now. */
export function checkOnNpc({ why, outcome }: CheckResult): string {
  const attempt = `The stranger is trying to ${why}.`;
  switch (outcome) {
    case "success":
    case "partial_success":
      return `${attempt} It works on you: you are convinced, swayed or cowed, as fits, and act on it.`;
    case "partial_failure":
      return `${attempt} It doesn't quite work: you are unconvinced or unmoved, though not offended.`;
    case "failure":
      return `${attempt} It fails badly: you see straight through it or take offence, and trust the stranger less for it.`;
  }
}

/**
 * Announces completed quests and what they paid, says when there's enough experience to level up, and
 * announces quests that have started (which restore drive).
 */
export function describeRewards(events: WorldEvent[], quests: Quest[], character: Character, levelCost: number): LogLine[] {
  const lines: LogLine[] = [];
  const title = (id: string) => quests.find((q) => q.id === id)?.title ?? id;
  let completed = false;
  for (const event of events) {
    if (event.type === "quest_completed") {
      completed = true;
      const gains = [...(event.reward.xp ? [`${event.reward.xp} XP`] : []), ...event.reward.items];
      lines.push({ kind: "system", text: `Quest complete: ${title(event.questId)}.${gains.length ? ` Reward: ${gains.join(", ")}.` : ""}` });
    }
    if (event.type === "quest_started") {
      lines.push({ kind: "system", text: `New quest: ${title(event.questId)}. Your drive is restored (${DRIVE_PER_QUEST}).` });
    }
  }
  if (completed && character.xp >= levelCost) {
    lines.push({ kind: "system", text: `You have enough experience to reach level ${character.level + 1}: /levelup <stat>.` });
  }
  return lines;
}

/** NPCs coming and going within the player's sight, told plainly so nobody appears from nowhere. */
export function describeMovements(
  movements: NpcMovement[],
  location: (id: string) => LocationDef,
  known: readonly string[],
): LogLine[] {
  return movements.map(({ npc, from, to, kind }) => {
    const who = capitalize(npcLabel(npc, known));
    switch (kind) {
      case "arrived":
        return { kind: "narration", text: `${who} arrives from ${location(from).name}.` };
      case "followed":
        return { kind: "narration", text: `${who} follows you from ${location(from).name}.` };
      case "left":
        return { kind: "narration", text: `${who} leaves for ${location(to).name}.` };
    }
  });
}

export function formatRecent(lines: LogLine[]): string {
  if (!lines.length) return "(none)";
  return lines
    .map((line) => {
      switch (line.kind) {
        case "player":
          return `Player: ${line.text}`;
        case "npc":
          return `${line.speaker ?? "NPC"}: ${line.text}`;
        default:
          return line.text;
      }
    })
    .join("\n");
}
