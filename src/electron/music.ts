// Mood music in the window: the page plays it (soundtrack.js), looping it without a gap and cross-fading from
// one place's track to the next, rather than this system's audio players, which can only stop one track and
// start another.
import { pathToFileURL } from "node:url";
import type { Music } from "../voice/music.js";

/** What the page should be playing: a track's file URL (none is silence), whether music is on, how loud. */
export interface MusicState {
  url?: string;
  on: boolean;
  /** 0–1. */
  volume: number;
}

/** The music as the game drives it (/music, moving about), told to the page whenever it changes. */
export class PageMusic implements Music {
  private track?: string;
  private on: boolean;
  private readonly volume: number;

  constructor(
    private readonly tell: (state: MusicState) => void,
    options: { enabled?: boolean; volume?: number } = {},
  ) {
    this.on = options.enabled ?? true;
    this.volume = options.volume ?? 0.4;
  }

  get enabled(): boolean {
    return this.on;
  }

  /** The track's file, if there's one playing. */
  get file(): string | undefined {
    return this.track;
  }

  get state(): MusicState {
    return { ...(this.track && { url: pathToFileURL(this.track).href }), on: this.on, volume: this.volume };
  }

  play(track: string | undefined): void {
    if (track === this.track) return;
    this.track = track;
    this.tell(this.state);
  }

  setEnabled(on: boolean): boolean {
    if (on !== this.on) {
      this.on = on;
      this.tell(this.state);
    }
    return on;
  }

  close(): void {
    this.play(undefined);
  }
}
