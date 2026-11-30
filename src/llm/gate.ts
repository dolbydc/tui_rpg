// Who gets the language model first. A local model answers one call at a time and makes the whole machine work
// for each, so the player's calls (reading what they meant, narrating, replies) always come first; the NPCs'
// own thinking happens in the background, one call at a time, and only while the player isn't waiting on one.
// A player's call that arrives while an NPC is thinking cancels that NPC's call, which is tried again later.

/** The reason a background call was cancelled to make way for the player. */
const PREEMPTED = "pre-empted by the player";

export class ModelGate {
  /** Player's calls under way. */
  private active = 0;
  private waiting: (() => void)[] = [];
  /** Background calls, one after another. */
  private queue: Promise<unknown> = Promise.resolve();
  /** The background call under way, to cancel when the player needs the model. */
  private current?: AbortController;

  /** Runs a call the player is waiting on: at once, cancelling any background call that's running. */
  async foreground<T>(call: () => Promise<T>): Promise<T> {
    this.active++;
    this.current?.abort(new Error(PREEMPTED));
    try {
      return await call();
    } finally {
      if (--this.active === 0) for (const wake of this.waiting.splice(0)) wake();
    }
  }

  /**
   * Runs a call nobody is waiting on, after the background calls before it, once the player isn't waiting on
   * the model. Cancelled to make way for the player, it starts again once they're done; `signal` gives up on it.
   */
  background<T>(call: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    const run = async (): Promise<T> => {
      for (;;) {
        await this.idle(signal);
        signal?.throwIfAborted();
        const controller = new AbortController();
        this.current = controller;
        try {
          return await call(signal ? AbortSignal.any([signal, controller.signal]) : controller.signal);
        } catch (err) {
          // Made way for the player: wait for them, then go again.
          if (controller.signal.aborted && !signal?.aborted) continue;
          throw err;
        } finally {
          if (this.current === controller) this.current = undefined;
        }
      }
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => {});
    return result;
  }

  /** Resolves when no player's call is under way (or `signal` gives up). */
  private idle(signal?: AbortSignal): Promise<void> {
    if (!this.active || signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      this.waiting.push(resolve);
      signal?.addEventListener("abort", () => resolve(), { once: true });
    });
  }
}
