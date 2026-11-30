// Types shared by every layer. The domain depends on nothing else in the app.

// --- Static world definition, loaded from campaign markdown -----------------

/** What a place is like underfoot, for the map: indoors (walled), or open ground (see world/terrain.ts). */
export const TERRAINS = ["room", "corridor", "metal", "rock", "street", "grass", "forest", "water", "sand"] as const;
export type Terrain = (typeof TERRAINS)[number];

export const AREA_SIZES = ["small", "medium", "large"] as const;
export type AreaSize = (typeof AREA_SIZES)[number];

export interface WorldDefinition {
  id: string;
  title: string;
  intro: string;
  /** Tone and rules text given to the narrator. */
  rules: string;
  /** Text-to-speech voice for narration (a Kokoro voice name, e.g. "bm_george"). */
  narratorVoice?: string;
  /** Mood music, wherever a location doesn't choose its own: the path of an audio file, looped. */
  music?: string;
  /** How pictures of its places are drawn ("painterly dark-fantasy concept art, moody"), when they're drawn. */
  artStyle?: string;
  /** How much its pictures show: "simple" asks for a few bold shapes and little fine detail. */
  artDetail?: "simple" | "detailed";
  start: StartingState;
  locations: Map<string, LocationDef>;
  npcs: Map<string, NpcDef>;
  /** Every quest's definition of done and reward, by quest id. */
  quests: Map<string, QuestDef>;
  /**
   * How the campaign can end, in the order they're tried: after each action, the first whose conditions all
   * hold ends it, won or lost. A campaign without any never ends.
   */
  endings: EndingDef[];
}

/** One way the campaign can end. */
export interface EndingDef {
  id: string;
  title: string;
  /** Whether the player won or lost. */
  outcome: "victory" | "defeat";
  /** What's told when it ends: the epilogue. */
  text: string;
  when: QuestCondition[];
}

export interface QuestDef {
  id: string;
  title: string;
  description: string;
  /** The quest starts once all of these hold; with none, it's active from the beginning. */
  starts: QuestCondition[];
  /** The quest is complete as soon as all of these hold. */
  done: QuestCondition[];
  reward: Reward;
}

/** Something the world engine can check against the game state. */
export type QuestCondition =
  | { kind: "have"; item: string }
  | { kind: "gave"; item: string; npcId: string }
  | { kind: "at"; locationId: string }
  | { kind: "visited"; locationId: string }
  | { kind: "knows"; npcId: string }
  | { kind: "completed"; questId: string }
  /** The NPC is where the player is (travelling with them, or just there). */
  | { kind: "with"; npcId: string }
  /** The NPC is at that location. */
  | { kind: "npc_at"; npcId: string; locationId: string }
  /** The item is where the player is: carried, lying there, or hidden there still. */
  | { kind: "present"; item: string }
  /** It's that time or later: `day` (1 is the first) at `minutes` after midnight. */
  | { kind: "after"; day: number; minutes: number }
  | { kind: "not"; condition: QuestCondition }
  | { kind: "any"; conditions: QuestCondition[] }
  /** At least `count` of the conditions hold. */
  | { kind: "at_least"; count: number; conditions: QuestCondition[] };

export interface Reward {
  xp: number;
  items: string[];
}

export interface StartingState {
  locationId: string;
  /** Time of day the campaign starts, in minutes after midnight. */
  time: number;
  character: Character;
  quests: Quest[];
  /**
   * NPCs the player already knows by name when the game begins (crewmates, say); everyone else they must learn.
   * Empty for a stranger in a strange place.
   */
  knownNpcs: string[];
  /** NPCs who know the player by name when the game begins (their crew, say); everyone else must be told it. */
  knownTo: string[];
}

export interface LocationDef {
  id: string;
  name: string;
  /** Short name for the map, at most MAP_LABEL characters. */
  label: string;
  /** Where it sits on the map grid: x grows east, y grows south. */
  position: GridPosition;
  description: string;
  /** Exit name (e.g. "north", "inn") to destination location id. */
  exits: Record<string, string>;
  items: string[];
  /** Items here that can't be seen until the player searches for them. */
  hiddenItems: HiddenItemDef[];
  /** A check the player must make on first arriving, e.g. keeping their nerve at something frightening. */
  enterCheck?: CheckRequest;
  /** Mood music here instead of the world's (an audio file's path), or null for silence. */
  music?: string | null;
  /**
   * Exits that take everyone and everything here along (a ship launching, a lift cage dropping): the NPCs here,
   * the items lying here and those hidden here all go too, not only the player's companions. NPCs never take
   * them of their own accord.
   */
  carries?: string[];
  /** Locks on its exits, by exit name. A lock is on the door, so it bars the way back from the other side too. */
  locks?: Record<string, LockDef>;
  /** A picture of the place (an image file's path), for frontends that show one. */
  image?: string;
  /**
   * What a drawn picture of it must show, or mustn't ("rectangular doors, not round hatches; a window onto the red
   * Martian plain"): added to the image prompt as written. Only for pictures; the narrator never sees it.
   */
  art?: string;
  /** What it's like underfoot, for the map (see world/terrain.ts); read from its description if it doesn't say. */
  terrain?: Terrain;
  /** How big it is on the map; read from its description if it doesn't say. */
  size?: AreaSize;
}

/**
 * A lock on a door (an exit and the way back through it), in whatever style the world has: an old iron lock
 * and its key, a maglock keyed to a badge, a force field. Whoever carries the key can open and shut it from
 * either side; without a key, a lock with a `check` can be forced, picked or hacked. A lock without a key can
 * be worked freely from the side it's on (a bolt, a panel by the door), but not from the other.
 */
export interface LockDef {
  /** What it is, in the world's own words: "an old iron lock", "a maglock keyed to command badges". */
  describe: string;
  /** Whether it's locked when the campaign begins. */
  locked: boolean;
  /** The item that works it. */
  key?: string;
  /** A roll to get it open without the key: picking, forcing, hacking… */
  check?: CheckRequest;
  /** NPCs who can open it themselves, and so go through it locked. */
  holders: string[];
}

/** Something not immediately visible: buried, behind something, hidden with magic… */
export interface HiddenItemDef {
  item: string;
  /** Where or how it's hidden ("fallen behind the crates"). Told to the narrator only once it's found. */
  hidden?: string;
  /** What the player notices on finding it. */
  found?: string;
  /** A roll that searching needs, to find it; without one, searching here is enough. */
  check?: CheckRequest;
  /** Only findable while the player carries this (something that sees through a glamour, a spade…). */
  needs?: string;
}

export interface GridPosition {
  x: number;
  y: number;
  /** Level: 0 is the ground; up is positive (an upstairs room is 1, a cellar −1). */
  z: number;
}

export interface NpcDef {
  id: string;
  name: string;
  /** How the player refers to them before learning their name, e.g. "the old man". */
  epithet: string;
  /** How they look to someone who doesn't know them, e.g. "a hunched old man in a wool coat". */
  appearance: string;
  /** e.g. "she/her"; used wherever the model refers to them, so narration and actions agree. */
  pronouns: string;
  /** Text-to-speech voice for what they say (a Kokoro voice name); picked from their pronouns if not set. */
  voice?: string;
  /** A picture of them (an image file's path), for frontends that show one. */
  image?: string;
  /** Where the NPC is when they have no routine. */
  locationId: string;
  /** Location ids cycled through, one per turn (turn n → routine[n % length]). */
  routine?: string[];
  persona: string;
  /** How they talk: vocabulary, grammar, habits of speech. Every line of their dialogue follows it. */
  speech?: string;
  /** 1–5: how much they notice. See NOTICE in world/perception.ts. */
  perception: number;
  /** How freely they pass on what they witness or hear. */
  discretion: Discretion;
  goals: string[];
  knowledge: KnowledgeDef[];
  /** NPC ids they'll tell "trusted" information to. */
  trusts: string[];
}

/**
 * Who a piece of information may be passed to:
 * public → anyone; trusted → only people the holder trusts; secret → no one.
 */
export type ShareLevel = "public" | "trusted" | "secret";

/** An NPC's habit with what they learn: open → public, guarded → trusted, secretive → secret. */
export type Discretion = "open" | "guarded" | "secretive";

export interface KnowledgeDef {
  id: string;
  fact: string;
  share: ShareLevel;
}

// --- Campaign state: everything that changes in play; plain JSON so it persists as-is

export interface Character {
  name: string;
  /** e.g. "she/her"; NPCs and the narrator use these for the player. */
  pronouns: string;
  hp: number;
  maxHp: number;
  level: number;
  /** Experience not yet spent on levelling up. */
  xp: number;
  stats: Record<string, number>;
  inventory: string[];
  /** How the player has described their character's looks, for a portrait of them (an avatar). */
  appearance?: string;
}

export interface Quest {
  id: string;
  title: string;
  description: string;
  /** pending: not started yet, and hidden from the player. */
  status: "pending" | "active" | "completed";
}

export interface GameState {
  campaignId: string;
  worldId: string;
  turn: number;
  /** In-game seconds since the campaign began; the time of day follows from it. */
  elapsed: number;
  /** The player confronted someone this turn (attacked, intimidated…), so it passes quickly, like a conversation. */
  engaged?: boolean;
  /** Actions the player has left this turn; the turn ends when they run out. */
  actionsLeft: number;
  /** Drive left to push rolls with; restored when a new quest starts. */
  drive: number;
  locationId: string;
  /** Location ids the player has been to, in order: the map shows only these. */
  visited: string[];
  character: Character;
  quests: Quest[];
  /** Items lying in each location, by location id. */
  locationItems: Record<string, string[]>;
  /** Hidden items not found yet, by location id; finding one moves it into locationItems. */
  hiddenItems: Record<string, string[]>;
  /** Items the player has given to NPCs, by NPC id. */
  npcItems: Record<string, string[]>;
  /** NPCs whose names the player has learned, by being told or hearing them mentioned. */
  knownNpcs: string[];
  /** Seconds each NPC's routine has been held back, by NPC id (they pause while talking to the player). */
  routineDelay: Record<string, number>;
  /** Hidden consequences of partial successes, waiting to surface. */
  complications: Complication[];
  /** Lasting changes to places, by location id (e.g. "The valve's handle has snapped off."). */
  locationNotes: Record<string, string[]>;
  /** The NPC the player is talking with, if any. */
  conversation?: Conversation;
  /** NPCs travelling with the player, by id: wherever the player goes, they go, whatever their routine. */
  companions?: string[];
  /**
   * Where NPCs are who've left their routine, by NPC id: left there by the player, or gone there of their own
   * accord. They stay until they choose to go elsewhere.
   */
  npcPlaces?: Record<string, string>;
  /** Doors locked or unlocked since the campaign began, by door id ("<location>:<exit>", where the lock is). */
  locks?: Record<string, boolean>;
  /** The ending the campaign came to (an EndingDef id), once it's over: no more turns are played. */
  ended?: string;
  /** How each place was when the player last saw it, by location id: coming back, only what's changed is told. */
  seen?: Record<string, PlaceSnapshot>;
}

/** A place as the player left it. */
export interface PlaceSnapshot {
  /** When (in-game seconds since the campaign began). */
  elapsed: number;
  items: string[];
  /** How many of the place's lasting changes there were. */
  notes: number;
  /** NPC ids there. */
  people: string[];
}

/** What's different about a place the player is back at, since they last saw it. */
export interface Revisit {
  /** In-game seconds since they were last here. */
  ago: number;
  /** The time of day then. */
  then: TimeOfDay["phase"];
  itemsGone: string[];
  itemsNew: string[];
  /** Lasting changes since (a fire, a smashed console…). */
  changes: string[];
  /** NPCs here now who weren't then, and those who were and have gone. */
  arrived: NpcDef[];
  gone: NpcDef[];
}

/**
 * What an NPC means to do with the next turn, decided by the language model from their goals, what they
 * know and where they are. The world engine checks it's still possible when the turn comes.
 */
export type NpcPlan = (
  | { action: "stay" }
  /** Go somewhere (by location id), a few steps a turn. */
  | { action: "go"; to: string }
  /** Go to wherever the player is. */
  | { action: "seek_player" }
  /** Talk with someone where they are (an NPC id): they pass on what they know first. */
  | { action: "talk"; with: string }
  /** Change the place they're in for good: one sentence of how it's left. */
  | { action: "change"; change: string }
  /** A companion leaving the player, to stay here or go somewhere (a location id). */
  | { action: "leave_player"; to?: string }
) & {
  npcId: string;
  /** What an onlooker sees them do, one short sentence naming them; empty if nothing worth remarking. */
  doing: string;
};

export interface Conversation {
  npcId: string;
  /** Actions in a row the player has spent not addressing them. */
  idleActions: number;
}

/**
 * Where NPCs are follows from this: their routines are timed by the time elapsed, less however long each has
 * paused, and the turn; companions are wherever the player is; anyone left somewhere stays there.
 */
export type Clock = Pick<GameState, "turn" | "elapsed" | "routineDelay"> &
  Partial<Pick<GameState, "locationId" | "companions" | "npcPlaces">>;

// --- Turn pipeline -----------------------------------------------------------

/** What the player is trying to do: parsed from a command, or interpreted from free text. */
export type Intent = (
  | { kind: "look" }
  | { kind: "move"; direction: string }
  /** Picking something up. The player may ask for several ("the hook and the key"); only the first is taken. */
  | { kind: "take"; items: string[] }
  | { kind: "talk"; npc: string; message: string }
  | { kind: "give"; item: string; npc: string }
  /** Asking someone here to come along with the player (or bringing them: helping, carrying, escorting). */
  | { kind: "lead"; npc: string }
  /** Parting from a companion: they stay here, or go to the place named. */
  | { kind: "dismiss"; npc: string; to?: string }
  /** Opening a locked door (with its key, or by forcing it), by the exit it's on. */
  | { kind: "unlock"; exit: string }
  /** Locking a door, by the exit it's on. */
  | { kind: "lock"; exit: string }
  /** Putting something from the inventory down here. */
  | { kind: "drop"; item: string }
  | { kind: "wait" }
  /** Searching for what's hidden, perhaps somewhere in particular ("behind the crates"). */
  | { kind: "search"; where?: string }
  /** Sleeps until morning: the rest of the night passes. */
  | { kind: "sleep" }
  | { kind: "act"; action: string }
) & {
  /** Set when the outcome is uncertain and risky enough to roll for. */
  check?: CheckRequest;
};

/** A roll the player has to make: which stat, what for, and who it's aimed at, if anyone. */
export interface CheckRequest {
  stat: string;
  /** What's at stake, e.g. "convince the innkeeper they're a royal messenger". */
  why: string;
  /** The person it's aimed at (deceived, attacked…), as the player refers to them. */
  target?: string;
  /** The player wants to push it, spending drive for an extra die. */
  push?: boolean;
  /** The player is trying not to be noticed (sneaking): if it works, nobody witnesses the action. */
  stealth?: boolean;
}

/**
 * How a roll turned out, worst to best. A partial success looks like a success to the player but leaves a
 * hidden complication that surfaces later.
 */
export type CheckOutcome = "failure" | "partial_failure" | "partial_success" | "success";

export interface CheckResult {
  stat: string;
  why: string;
  /** Every die rolled, and the best of them, which is the one that counts. */
  dice: number[];
  die: number;
  bonus: number;
  total: number;
  outcome: CheckOutcome;
  /** The player spent drive on it, for an extra die. */
  pushed?: boolean;
  /** A sneaking attempt: on a success or partial success, NPCs don't witness the action. */
  stealth?: boolean;
  /** The NPC it was aimed at. */
  npcId?: string;
}

/** The delayed cost of a partial success. */
export interface Complication {
  id: string;
  /** Turn of the partial success, and the time (elapsed seconds) from which it may surface. */
  turn: number;
  due: number;
  /** What the player typed, and what the check was for. */
  input: string;
  why: string;
  locationId: string;
  /** An NPC who was fooled, pushed or hurt: they realise what really happened. Otherwise it surfaces at the place. */
  npcId?: string;
}

/** State changes decided by the world engine. Only these change GameState. */
export type WorldEvent =
  | { type: "moved"; from: string; to: string }
  | { type: "item_taken"; item: string; locationId: string }
  | { type: "item_dropped"; item: string; locationId: string }
  /** A hidden item was found: it now lies in plain sight. */
  | { type: "item_found"; item: string; locationId: string }
  | { type: "item_given"; item: string; npcId: string }
  /** Someone joined the player, and goes wherever they go. */
  | { type: "joined"; npcId: string }
  /** A companion parted from the player: they stay at, or go to, the location. */
  | { type: "parted"; npcId: string; locationId: string }
  /** A door was unlocked or locked: `door` is "<location>:<exit>" where its lock is. */
  | { type: "door"; door: string; locked: boolean }
  /** Through an exit that carries everything: these NPCs, and everything lying or hidden there, went along. */
  | { type: "carried"; from: string; to: string; npcIds: string[] }
  | { type: "quest_started"; questId: string }
  | { type: "quest_completed"; questId: string; reward: Reward }
  | { type: "levelled_up"; stat: string; cost: number }
  /** A roll; changes nothing by itself, but is kept in the record (the player is never shown it). */
  | { type: "checked"; check: CheckResult }
  | { type: "complication_pending"; complication: Complication }
  /** A complication surfaced; `note` is how the place is changed for good, if it surfaced there. */
  | { type: "complication_resolved"; id: string; locationId?: string; note?: string };

export interface Resolved {
  ok: true;
  events: WorldEvent[];
  /** The NPC being addressed, for talk and give intents. */
  npc?: NpcDef;
  /** Parts of the intent that couldn't be done, told to the player (e.g. one of two items isn't here). */
  notes?: string[];
  /** For a search: hidden items it turns up only if a roll goes well (the rest are found at once). */
  search?: { items: HiddenItemDef[]; check: CheckRequest };
  /** For forcing a lock without its key: the door, unlocked only if the lock's roll goes well. */
  force?: { door: string; check: CheckRequest };
}

/** An NPC's routine taking them into or out of the player's sight. */
export interface NpcMovement {
  npc: NpcDef;
  from: string;
  to: string;
  /** arrived: came to where the player is; followed: came along from where the player just was; left: went elsewhere. */
  kind: "arrived" | "followed" | "left";
}

export type Resolution = Resolved | { ok: false; reason: string };

/** The in-game time, which follows from the turn (see world/time.ts). */
export interface TimeOfDay {
  day: number;
  /** Minutes after midnight. */
  minutes: number;
  phase: "dawn" | "morning" | "afternoon" | "evening" | "night";
}

/** What the player sees on the current turn, derived from GameState and the world. */
export interface SceneView {
  location: LocationDef;
  /** `locked`: what bars the way (the lock's description), while it's locked. */
  exits: { direction: string; name: string; locked?: string }[];
  npcs: NpcDef[];
  /** Ids of the NPCs here who are travelling with the player. */
  companions: string[];
  /** Set when the player is back somewhere they've seen before: what's different since. */
  since?: Revisit;
  /** Everyone else, who isn't here: given to the model so it gets them right if they're mentioned. */
  others: NpcDef[];
  /** NPC ids whose names the player knows; everyone else is shown by appearance. */
  knownNpcs: string[];
  items: string[];
  /** Lasting changes to this place. */
  notes: string[];
  time: TimeOfDay;
  /** Places the player has been (other than here), which they can travel back to along known paths. */
  knownPlaces: { id: string; name: string }[];
  character: Character;
  quests: Quest[];
}

/** The places the player has visited on the level they're on, laid out on the grid. */
export interface MapView {
  /** The level shown (GridPosition.z). */
  level: number;
  cells: MapCell[];
  /** Exits from a visited place to a neighbouring cell; `to` may not have been visited yet. */
  links: { from: GridPosition; to: GridPosition; locked?: boolean }[];
}

export interface MapCell {
  id: string;
  label: string;
  position: GridPosition;
  /** The player is here. */
  here: boolean;
  /** People the player can see here (only where the player is): a known person's initial, otherwise undefined. */
  people: (string | undefined)[];
  /** Items lying here. */
  items: number;
  /** Exits up or down to another level. */
  stairs: { up: boolean; down: boolean };
  /** What it's like underfoot, and how big it is, for a map that draws it. */
  terrain: Terrain;
  size: AreaSize;
  /** A picture of the place (an image file's path), for frontends that show one: its own, or one drawn. */
  image?: string;
}

export interface LogLine {
  kind: "player" | "narration" | "npc" | "system" | "error";
  text: string;
  /** For npc lines: how the player knows the speaker (name or epithet), and who it is. */
  speaker?: string;
  npcId?: string;
}

/** Something one NPC remembers. Stored per NPC; grows as they witness, talk and hear things. */
/**
 * Something one of the game's minds does, for a frontend that shows them at work: an agent asking the language
 * model something (and getting its answer), or one passing something to another. Agents are "player" (what the
 * player meant is read from what they typed), "narrator", and each NPC by id.
 */
export type Activity =
  | { type: "thinking"; call: number; agent: string; task: string; phase: "start" | "end" }
  | { type: "message"; from: string; to: string; kind: "said" | "told" | "seen"; text: string };

export interface NpcMemory {
  id: string;
  npcId: string;
  turn: number;
  /** witnessed: saw it happen; conversation: took part in it; heard: told by another NPC. */
  kind: "witnessed" | "conversation" | "heard";
  /** "player", an NPC id, or "world". */
  about: string;
  /** Neutral, third-person statement of what they remember. */
  text: string;
  /** How far this NPC will pass it on. */
  share: ShareLevel;
  /** Id of the original fact (a knowledge id or the first memory), so a relayed fact isn't learned twice. */
  origin: string;
  /** For heard memories: who told them. */
  source?: { npcId: string; name: string };
  /** For a conversation with the player: what this NPC said, word for word, so they don't say it again. */
  said?: string;
}

/** One processed player action, as stored in the campaign's event history. */
export interface TurnRecord {
  turn: number;
  input: string;
  intent?: Intent;
  events: WorldEvent[];
  output: LogLine[];
}
