import path from "node:path";
import { COMFY_MODELS, type ComfyModel } from "./art/comfy.js";
import { DEFAULT_CUTOUT_MODEL } from "./art/cutout.js";
import { DEFAULT_CONTEXT } from "./llm/ollama.js";
import { PLAYERS, type PlayerName } from "./voice/players.js";

/** Where campaigns live, one folder each. */
export const DEFAULT_CONTENT_DIR = path.resolve(import.meta.dirname, "../content");
/** The Hollow Lantern, which the tests play. */
export const DEFAULT_CAMPAIGN_DIR = path.join(DEFAULT_CONTENT_DIR, "hollow-lantern");
export const DEFAULT_SQLITE_FILE = path.resolve(import.meta.dirname, "../data/tui_rpg.db");
/** Pictures drawn of places, one folder per campaign. */
export const DEFAULT_ART_DIR = path.resolve(import.meta.dirname, "../data/art");

export interface Config {
  /** The folder of campaigns offered at the start menu. */
  contentDir: string;
  storage: "sqlite" | "memory";
  /** The SQLite database file. */
  sqliteFile: string;
  llm: "ollama" | "mock";
  ollamaUrl: string;
  ollamaModel: string;
  /**
   * The model's context window, in tokens (Ollama's num_ctx). Ollama's own default (4096) is smaller than an NPC's
   * dialogue prompt, and it silently drops what doesn't fit (their persona, how they speak, what was just said).
   */
  ollamaContext: number;
  /** Read narration and dialogue aloud (local Kokoro text-to-speech). */
  voice: "on" | "off";
  /** What plays the audio, when the one picked for this system isn't wanted. */
  player?: PlayerName;
  /** Play each campaign's mood music. */
  music: "on" | "off";
  /** Music volume, 0–1. */
  musicVolume: number;
  /** A ComfyUI server to draw pictures of places with; without one, places go without. */
  comfyUrl?: string;
  /** What ComfyUI draws with. */
  comfyModel: ComfyModel;
  /** Where drawn pictures are kept. */
  artDir: string;
  /** NPCs decide what to do each turn with the language model ("on"), or only follow their routines ("off"). */
  npcAgents: "on" | "off";
  /** How many NPCs decide what to do each turn, at most; the rest keep to their routines. */
  npcDecisions: number;
  /** The background-removal model portraits are cut out with (a Hugging Face id), or "off". */
  cutoutModel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    contentDir: env.TUI_RPG_CONTENT_DIR ?? DEFAULT_CONTENT_DIR,
    storage: oneOf(env.TUI_RPG_STORAGE, ["sqlite", "memory"], "TUI_RPG_STORAGE"),
    sqliteFile: env.TUI_RPG_DB ?? DEFAULT_SQLITE_FILE,
    llm: oneOf(env.TUI_RPG_LLM, ["ollama", "mock"], "TUI_RPG_LLM"),
    ollamaUrl: env.OLLAMA_URL ?? "http://localhost:11434",
    ollamaModel: env.OLLAMA_MODEL ?? "gemma4:12b",
    ollamaContext: count(env.OLLAMA_NUM_CTX, DEFAULT_CONTEXT, "OLLAMA_NUM_CTX") || DEFAULT_CONTEXT,
    voice: oneOf(env.TUI_RPG_VOICE, ["on", "off"], "TUI_RPG_VOICE"),
    player: env.TUI_RPG_PLAYER === undefined ? undefined : oneOf(env.TUI_RPG_PLAYER, PLAYERS, "TUI_RPG_PLAYER"),
    music: oneOf(env.TUI_RPG_MUSIC, ["on", "off"], "TUI_RPG_MUSIC"),
    musicVolume: volume(env.TUI_RPG_MUSIC_VOLUME),
    ...(env.TUI_RPG_COMFY_URL && { comfyUrl: env.TUI_RPG_COMFY_URL }),
    comfyModel: oneOf(env.TUI_RPG_COMFY_MODEL, COMFY_MODELS, "TUI_RPG_COMFY_MODEL"),
    artDir: env.TUI_RPG_ART_DIR ?? DEFAULT_ART_DIR,
    npcAgents: oneOf(env.TUI_RPG_NPC_AGENTS, ["on", "off"], "TUI_RPG_NPC_AGENTS"),
    npcDecisions: count(env.TUI_RPG_NPC_DECISIONS, 2, "TUI_RPG_NPC_DECISIONS"),
    cutoutModel: env.TUI_RPG_CUTOUT_MODEL || DEFAULT_CUTOUT_MODEL,
  };
}

/** A whole number, 0 or more. */
function count(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a whole number, 0 or more (got "${value}")`);
  return n;
}

function volume(value: string | undefined): number {
  if (value === undefined) return 0.4;
  const n = Number(value);
  if (!(n >= 0 && n <= 1)) throw new Error(`TUI_RPG_MUSIC_VOLUME must be from 0 to 1 (got "${value}")`);
  return n;
}

/** The first option is the default. */
function oneOf<T extends string>(value: string | undefined, options: readonly [T, ...T[]], name: string): T {
  if (value === undefined) return options[0];
  if (!(options as readonly string[]).includes(value)) {
    throw new Error(`${name} must be one of ${options.join(", ")} (got "${value}")`);
  }
  return value as T;
}
