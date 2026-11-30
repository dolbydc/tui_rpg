// Pictures drawn as the player goes: of each place the first time they arrive somewhere that has none of its own,
// and a portrait of each person the first time they see them. The language model turns what the player can see
// (a place's description, a person's appearance) into a prompt for an image model, and a Painter (ComfyUI)
// draws it. Each is drawn once and kept, so going back, or carrying on another day, shows it straight away.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LocationDef, NpcDef, WorldDefinition } from "../domain/types.js";
import type { LlmProvider } from "../llm/provider.js";
import type { Painter, Shape } from "./comfy.js";

/** For campaigns that don't say how their pictures should look (`art_style` in world.md). */
const DEFAULT_STYLE = "atmospheric digital concept art, cinematic lighting, rich detail";

/**
 * What a picture is of: a place, a person (an NPC), or the player's own character (their avatar), drawn from how
 * the player said they look: `id` is the description's hash, so a new description is a new picture.
 */
export type Subject = { kind: "place" | "person"; id: string } | { kind: "player"; id: string; pronouns: string; appearance: string };

/** The player's portrait, if they've said how their character looks. */
export function avatarOf(character: { pronouns: string; appearance?: string }): Subject | undefined {
  if (!character.appearance) return undefined;
  const id = createHash("sha256").update(`${character.pronouns}\n${character.appearance}`).digest("hex").slice(0, 16);
  return { kind: "player", id, pronouns: character.pronouns, appearance: character.appearance };
}

export interface IllustratorOptions {
  painter: Painter;
  /** Writes the image model's prompt from what's to be drawn. */
  llm: LlmProvider;
  /**
   * Where pictures are kept: <dir>/<campaign>/<location>.png, <dir>/<campaign>/people/<npc>.png and the player's
   * own at <dir>/<campaign>/players/<hash>.png (in each campaign's style).
   */
  dir: string;
  /** A picture is ready. */
  onReady?: (campaignId: string, subject: Subject, file: string) => void;
  /** Drawing failed (ComfyUI isn't running, say). Told once: after that no more are drawn. */
  onError?: (err: Error) => void;
}

interface Job {
  campaignId: string;
  world: WorldDefinition;
  subject: Subject;
}

export class Illustrator {
  /** Waiting to be drawn, by file, oldest first. */
  private readonly queue = new Map<string, Job>();
  private drawing?: string;
  private failed = false;
  private readonly stopped = new AbortController();

  constructor(private readonly options: IllustratorOptions) {}

  /** Where a picture is kept. */
  file(campaignId: string, { kind, id }: Subject): string {
    if (kind === "place") return path.join(this.options.dir, campaignId, `${id}.png`);
    return path.join(this.options.dir, campaignId, kind === "person" ? "people" : "players", `${id}.png`);
  }

  /** The picture, if it's been drawn (nothing more). */
  drawn(campaignId: string, subject: Subject): string | undefined {
    const file = this.file(campaignId, subject);
    return existsSync(file) ? file : undefined;
  }

  /** The picture, if it's been drawn; if not, it's drawn (in the background) and onReady says when. */
  picture(campaignId: string, world: WorldDefinition, subject: Subject): string | undefined {
    const file = this.file(campaignId, subject);
    if (existsSync(file)) return file;
    const known = subject.kind === "place" ? world.locations.has(subject.id) : subject.kind === "person" ? world.npcs.has(subject.id) : true;
    if (!known || this.failed || this.stopped.signal.aborted || this.drawing === file) return undefined;
    this.queue.delete(file); // to the back: the latest asked for is drawn first
    this.queue.set(file, { campaignId, world, subject });
    if (!this.drawing) void this.work();
    return undefined;
  }

  /** Whether a picture is being drawn, or waiting to be. */
  pending(campaignId: string, subject: Subject): boolean {
    const file = this.file(campaignId, subject);
    return this.drawing === file || this.queue.has(file);
  }

  /** Stops drawing; what's being drawn is abandoned. */
  close(): void {
    this.stopped.abort();
    this.queue.clear();
  }

  /** Next to draw: the place asked for most recently, then the people (the player's own portrait among them); where the player is matters most. */
  private next(): [string, Job] {
    const waiting = [...this.queue];
    return waiting.findLast(([, job]) => job.subject.kind === "place") ?? waiting.at(-1)!;
  }

  private async work(): Promise<void> {
    while (this.queue.size && !this.failed && !this.stopped.signal.aborted) {
      const [file, job] = this.next();
      this.queue.delete(file);
      this.drawing = file;
      let failure: unknown;
      try {
        await this.draw(file, job);
      } catch (err) {
        failure = err ?? new Error("drawing failed");
      }
      // Done with it before anyone's told, so they see it as drawn, or as not on its way any more.
      this.drawing = undefined;
      if (this.stopped.signal.aborted) break;
      if (failure === undefined) {
        this.options.onReady?.(job.campaignId, job.subject, file);
        continue;
      }
      this.failed = true;
      this.queue.clear();
      this.options.onError?.(failure instanceof Error ? failure : new Error(String(failure)));
    }
  }

  private async draw(file: string, { campaignId, world, subject }: Job): Promise<void> {
    const signal = this.stopped.signal;
    const [prompt, shape]: [string, Shape] =
      subject.kind === "place"
        ? [await imagePrompt(this.options.llm, world, world.locations.get(subject.id)!, signal), "landscape"]
        : [await portraitPrompt(this.options.llm, world, subject.kind === "player" ? subject : world.npcs.get(subject.id)!, signal), "portrait"];
    const key = subject.kind === "place" ? `${campaignId}/${subject.id}` : `${campaignId}/${subject.kind === "person" ? "people" : "players"}/${subject.id}`;
    const png = await this.options.painter.draw(prompt, seedOf(key), { signal, shape });
    signal.throwIfAborted(); // closed while it was drawn: nothing is written after that
    await mkdir(path.dirname(file), { recursive: true });
    // The prompt is kept beside the picture, to see why it looks the way it does (delete both to redraw).
    await writeFile(file.replace(/\.png$/, ".prompt.txt"), prompt + "\n");
    // Written whole and then moved into place, so a half-written picture is never shown.
    await writeFile(`${file}.part`, png);
    await rename(`${file}.part`, file);
  }
}

/**
 * The image model's prompt for a place: what can be seen there, from back to front, its light and mood, then
 * the campaign's art style. No people (the place is drawn once, and who's there changes), no lettering, and
 * nothing the description doesn't show (hidden items stay hidden: they're never in it).
 */
export function imagePrompt(llm: LlmProvider, world: WorldDefinition, location: LocationDef, signal?: AbortSignal): Promise<string> {
  return writePrompt(
    llm,
    world,
    "You write prompts for a text-to-image model that illustrates places in a text adventure.\n" +
      (world.artDetail === "simple"
        ? "The prompt is one short paragraph of 25-45 words in plain visual language: the setting, its two or three " +
          "biggest shapes, the main light and the mood. Keep it simple and uncluttered: broad shapes, no small objects, " +
          "no fine texture or intricate detail. "
        : "The prompt is one paragraph of 60-110 words in plain visual language: the setting; what is in the foreground, " +
          "middle and background; the light sources and their colour; the time of day and the weather; the mood. ") +
      "Describe only what can be seen there. No people or creatures, no names, no story, no text, signs or lettering.",
    `The place: ${location.name}\n${anonymous(location.description)}${location.art ? `\nThe picture must show, whatever else is left out: ${location.art}` : ""}`,
    `${location.name}. ${anonymous(location.description)}`,
    signal,
    // The campaign's own notes go in as written, and first, where the image model weighs them most: a prompt
    // writer can't be trusted not to drop them (in simple detail it's told to leave small things out).
    location.art,
  );
}

/**
 * The image model's prompt for a portrait of someone, an NPC or the player's character, from how they look to
 * someone who doesn't know them. An NPC's persona, knowledge and name never go in, so nothing they keep to
 * themselves can show in the picture.
 */
export function portraitPrompt(llm: LlmProvider, world: WorldDefinition, npc: Pick<NpcDef, "pronouns" | "appearance">, signal?: AbortSignal): Promise<string> {
  return writePrompt(
    llm,
    world,
    "You write prompts for a text-to-image model that paints character portraits for a text adventure.\n" +
      (world.artDetail === "simple"
        ? "The prompt is one short paragraph of 20-40 words in plain visual language: a head-and-shoulders portrait of one " +
          "person facing the viewer; their age, face, hair, expression and the main colours of their clothes; a plain, empty, " +
          "flat grey background. Keep it simple: bold shapes, no fine texture or intricate detail. "
        : "The prompt is one paragraph of 50-90 words in plain visual language: a head-and-shoulders portrait of one person " +
          "facing the viewer; their age, build, face, hair, expression and clothes; soft, even light on them; a plain, " +
          "empty, flat grey background. ") +
      // They're cut out and shown over wherever they are now, which a room or landscape behind them would contradict.
      "Nothing behind them: no room, no scenery, no props. Only what can be seen: no names, no story, no other people, " +
      "no text or lettering.",
    `The person (${npc.pronouns}): ${npc.appearance}`,
    `Head-and-shoulders portrait of ${npc.appearance}, facing the viewer, plain empty grey background`,
    signal,
  );
}

async function writePrompt(
  llm: LlmProvider,
  world: WorldDefinition,
  system: string,
  subject: string,
  fallback: string,
  signal?: AbortSignal,
  notes?: string,
): Promise<string> {
  const reply = await llm.complete({
    json: { type: "object", properties: { prompt: { type: "string" } }, required: ["prompt"] },
    temperature: 0.6,
    signal,
    messages: [
      { role: "system", content: `${system}\nReply as JSON: {"prompt": "..."}.` },
      { role: "user", content: `The campaign's tone:\n${world.rules.slice(0, 600)}\n\n${subject}` },
    ],
  });
  let prompt = "";
  try {
    const parsed = JSON.parse(reply) as { prompt?: unknown };
    if (typeof parsed.prompt === "string") prompt = parsed.prompt.trim();
  } catch {
    // fall back to what was given
  }
  if (prompt.split(/\s+/).length < 12) prompt = fallback;
  const style = world.artStyle ?? DEFAULT_STYLE;
  return [notes, prompt, style].filter(Boolean).map((part) => part!.replace(/[.\s]+$/, "")).join(". ") + (style.endsWith(".") ? "." : "");
}

/** A description without its name placeholders: a place is drawn once, whoever's playing. */
function anonymous(text: string): string {
  return text.replace(/\{(name|surname)\}/gi, "someone");
}

/** The same seed for the same picture every time, so redrawing it gives the same picture. */
function seedOf(key: string): number {
  return createHash("sha256").update(key).digest().readUIntBE(0, 6);
}
