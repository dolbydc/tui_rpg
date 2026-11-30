import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Activity } from "../domain/types.js";
import type { LlmProvider } from "../llm/provider.js";
import { NarrativeEngine } from "../narrative/engine.js";
import type { CampaignStore, SaveSummary } from "../storage/store.js";
import { WorldEngine } from "../world/engine.js";
import { loadWorld, parseMarkdown } from "../world/loader.js";
import { SessionController } from "./session.js";

/** A campaign in the content directory: a folder with a world.md. Its id is the folder's name, and its save's. */
export interface CampaignInfo {
  id: string;
  title: string;
  /** One line for the menu (`tagline` in world.md). */
  tagline?: string;
  dir: string;
}

/** Saves from before there was a choice of campaign were all of The Hollow Lantern, under this id. */
export const LEGACY_SAVE = { id: "default", campaign: "hollow-lantern" };

/** Every campaign under `contentDir`, by title. */
export async function listCampaigns(contentDir: string): Promise<CampaignInfo[]> {
  const entries = await readdir(contentDir, { withFileTypes: true });
  const campaigns = await Promise.all(
    entries
      .filter((e) => e.isDirectory())
      .map(async (e): Promise<CampaignInfo | undefined> => {
        const dir = path.join(contentDir, e.name);
        const text = await readFile(path.join(dir, "world.md"), "utf8").catch(() => undefined);
        if (text === undefined) return undefined;
        const { title, tagline } = parseMarkdown(text).data;
        return {
          id: e.name,
          title: typeof title === "string" ? title : e.name,
          ...(typeof tagline === "string" && { tagline }),
          dir,
        };
      }),
  );
  return campaigns.filter((c) => c !== undefined).sort((a, b) => a.title.localeCompare(b.title));
}

export interface LibraryOptions {
  /** NPCs decide for themselves (see SessionDeps). */
  npcAgents?: boolean;
  /** How many NPCs decide each turn, at most (see SessionDeps). */
  npcDecisions?: number;
  /** Hears the game's minds at work: model calls, and what passes between them. */
  onActivity?: (activity: Activity) => void;
}

/** One campaign, ready to play. */
export interface OpenCampaign {
  info: CampaignInfo;
  world: WorldEngine;
  session: SessionController;
}

/**
 * The campaigns on offer and their saved games. A campaign is loaded the first time it's opened, and kept:
 * going back to the menu and choosing it again carries on with the same session, unless its files have been
 * edited since, when it's loaded afresh (and carries on from its save, where everything already is).
 */
export class CampaignLibrary {
  private readonly open = new Map<string, OpenCampaign & { edited: number }>();

  constructor(
    readonly campaigns: CampaignInfo[],
    private readonly store: CampaignStore,
    private readonly llm: LlmProvider,
    private readonly options: LibraryOptions = {},
  ) {}

  static async load(
    contentDir: string,
    store: CampaignStore,
    llm: LlmProvider,
    options: LibraryOptions = {},
  ): Promise<CampaignLibrary> {
    const campaigns = await listCampaigns(contentDir);
    if (!campaigns.length) throw new Error(`No campaigns in ${contentDir}: each needs a folder with a world.md`);
    if (campaigns.some((c) => c.id === LEGACY_SAVE.campaign)) await store.rename(LEGACY_SAVE.id, LEGACY_SAVE.campaign);
    return new CampaignLibrary(campaigns, store, llm, options);
  }

  /** Saved games of campaigns that are still here, most recently played first. */
  async saves(): Promise<SaveSummary[]> {
    return (await this.store.saves()).filter((s) => this.campaigns.some((c) => c.id === s.campaignId));
  }

  async get(id: string): Promise<OpenCampaign> {
    const info = this.campaigns.find((c) => c.id === id);
    if (!info) throw new Error(`No campaign "${id}"`);
    const edited = await lastEdited(info.dir);
    const already = this.open.get(id);
    if (already && already.edited >= edited) return already;
    const world = new WorldEngine(await loadWorld(info.dir));
    const session = new SessionController({
      world,
      narrative: new NarrativeEngine(this.llm, world.world.rules, this.options.onActivity),
      store: this.store,
      campaignId: info.id,
      npcAgents: this.options.npcAgents,
      npcDecisions: this.options.npcDecisions,
      onActivity: this.options.onActivity,
    });
    const opened = { info, world, session, edited };
    this.open.set(id, opened);
    return opened;
  }
}

/** When anything in a campaign's folder was last changed (ms since the epoch). */
async function lastEdited(dir: string): Promise<number> {
  let latest = 0;
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const { mtimeMs } = await stat(path.join(entry.parentPath, entry.name));
    latest = Math.max(latest, mtimeMs);
  }
  return latest;
}
