import type { CompletionRequest, LlmProvider } from "./provider.js";

/**
 * The context window asked for, in tokens. Ollama's own default (4096) is smaller than an NPC's dialogue prompt,
 * and what doesn't fit is silently dropped: the NPC loses who they are and what was just said, and repeats
 * themselves, or their reply is cut off mid-sentence.
 */
export const DEFAULT_CONTEXT = 16384;

export interface OllamaOptions {
  baseUrl: string;
  model: string;
  timeoutMs?: number;
  /** The context window (num_ctx), in tokens; every request asks for the same, so the model isn't reloaded. */
  contextTokens?: number;
}

/** Chat completions from a local Ollama server (https://github.com/ollama/ollama/blob/main/docs/api.md). */
export class OllamaProvider implements LlmProvider {
  readonly name: string;
  private readonly options: OllamaOptions;

  constructor(options: OllamaOptions) {
    this.options = options;
    this.name = `ollama:${options.model}`;
  }

  async complete({ messages, json, temperature, signal }: CompletionRequest): Promise<string> {
    const body = await this.post<{ message?: { content?: string } }>(
      "/api/chat",
      {
        messages,
        stream: false,
        // Thinking models (gemma4, qwen3) are much slower with reasoning on; turns don't need it.
        think: false,
        // Ollama takes "json" for any object, or a JSON schema for structured output.
        format: json === true ? "json" : json || undefined,
        options: { num_ctx: this.options.contextTokens ?? DEFAULT_CONTEXT, ...(temperature !== undefined && { temperature }) },
      },
      signal,
    );
    return body.message?.content ?? "";
  }

  /** A request with no prompt just loads the model; a cold load of a large model can take minutes. */
  async warmUp(): Promise<void> {
    await this.post("/api/generate", { options: { num_ctx: this.options.contextTokens ?? DEFAULT_CONTEXT } });
  }

  private async post<T>(endpoint: string, payload: object, signal?: AbortSignal): Promise<T> {
    const timeout = AbortSignal.timeout(this.options.timeoutMs ?? 300_000);
    const response = await fetch(`${this.options.baseUrl}${endpoint}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Keep the model in memory between turns instead of Ollama's default 5 minutes.
      body: JSON.stringify({ model: this.options.model, keep_alive: "30m", ...payload }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
      throw new Error(`Ollama ${response.status}: ${await response.text()}`);
    }
    return (await response.json()) as T;
  }
}
