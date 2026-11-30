import type { ProviderName } from "./router/AIRouter";

export type AIProviderConfig = {
  provider: ProviderName;
  openai: {
    model: string;
    maxTokens: number;
    temperature: number;
  };
};

/**
 * The configured text-AI provider. `AI_PROVIDER` selects it:
 *  - `openai`     — OpenAI chat completions (needs `OPENAI_API_KEY`)
 *  - `ollama`     — local Ollama server, $0 (see `OllamaConfig`)
 *  - `openrouter` — reserved
 *  - `mock`, or unset / blank → `mock` (the safe default)
 *  - anything else → throws `AI_PROVIDER_UNKNOWN` (owner, 30 Nov 2026: a typo such as
 *    `opnai` used to fall silently to mock; misconfigured provider names fail closed)
 *
 * Read at call time (not import time) so a process that sets `AI_PROVIDER`
 * after this module is first imported — a CLI with `--env-file`, a test
 * harness, `withCanonicalSmokeRuntime` — still switches provider.
 */
export function resolveAiProviderName(
  env: NodeJS.ProcessEnv = process.env,
): ProviderName {
  const value = env.AI_PROVIDER?.trim().toLowerCase();
  if (!value || value === "mock") return "mock";
  if (value === "openai" || value === "ollama" || value === "openrouter") return value;
  throw new AiProviderConfigError(env.AI_PROVIDER!.trim());
}

/** AI_PROVIDER names a provider this router does not have (fail closed, never a silent mock). */
export class AiProviderConfigError extends Error {
  readonly code = "AI_PROVIDER_UNKNOWN";
  constructor(readonly value: string) {
    super(`AI_PROVIDER_UNKNOWN: AI_PROVIDER="${value.slice(0, 40)}" is not a known text-AI provider (mock, openai, ollama, openrouter)`);
    this.name = "AiProviderConfigError";
  }
}

/** resolveAiProviderName, or undefined when AI_PROVIDER is unknown — for readers that report instead of throw. */
export function tryResolveAiProviderName(env: NodeJS.ProcessEnv = process.env): ProviderName | undefined {
  try {
    return resolveAiProviderName(env);
  } catch (error) {
    if (error instanceof AiProviderConfigError) return undefined;
    throw error;
  }
}

export const aiProviderConfig: AIProviderConfig = {
  // Live getter — see resolveAiProviderName's note on call-time resolution.
  get provider(): ProviderName {
    return resolveAiProviderName();
  },
  openai: {
    get model() {
      return process.env.OPENAI_MODEL || "gpt-4.1-mini";
    },
    get maxTokens() {
      return Number.parseInt(process.env.OPENAI_MAX_TOKENS || "1200", 10);
    },
    get temperature() {
      return Number.parseFloat(process.env.OPENAI_TEMPERATURE || "0.4");
    },
  },
};
