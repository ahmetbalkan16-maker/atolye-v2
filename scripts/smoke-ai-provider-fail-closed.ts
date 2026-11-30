/**
 * AI_PROVIDER fails closed (owner, 30 Nov 2026): unset, blank or "mock" is the safe mock default; the known names
 * resolve; anything else (a typo like "opnai") throws AI_PROVIDER_UNKNOWN instead of falling silently to mock, and the
 * router refuses an unknown name. Run: npx tsx scripts/smoke-ai-provider-fail-closed.ts
 */
import assert from "node:assert/strict";
import { AiProviderConfigError, aiProviderConfig, resolveAiProviderName, tryResolveAiProviderName } from "../src/lib/ai/AIProviderConfig";
import { AIRouter, type ProviderName } from "../src/lib/ai/router/AIRouter";

let scenarios = 0;
function scenario(name: string, fn: () => void) {
  fn();
  scenarios++;
  console.log(`ok - ${name}`);
}

const env = (value: string | undefined): NodeJS.ProcessEnv => (value === undefined ? {} : { AI_PROVIDER: value }) as NodeJS.ProcessEnv;

scenario("unset, blank and mock resolve to the mock default", () => {
  for (const v of [undefined, "", "   ", "mock", "MOCK", " Mock "]) assert.equal(resolveAiProviderName(env(v)), "mock", String(v));
});

scenario("known providers resolve, case and spaces forgiven", () => {
  assert.equal(resolveAiProviderName(env("openai")), "openai", "assert.equal(resolveAiProviderName(env(\"openai\")), \"openai\")");
  assert.equal(resolveAiProviderName(env(" Ollama ")), "ollama", "assert.equal(resolveAiProviderName(env(\" Ollama \")), \"ollama\")");
  assert.equal(resolveAiProviderName(env("openrouter")), "openrouter", "assert.equal(resolveAiProviderName(env(\"openrouter\")), \"openrouter\")");
});

scenario("an unknown or misspelled name throws AI_PROVIDER_UNKNOWN, never a silent mock", () => {
  for (const v of ["opnai", "hostile-ai", "banana", "gpt"]) {
    assert.throws(() => resolveAiProviderName(env(v)), (e: unknown) => e instanceof AiProviderConfigError && e.code === "AI_PROVIDER_UNKNOWN" && e.message.includes(v));
    assert.equal(tryResolveAiProviderName(env(v)), undefined, "the reporting reader gets undefined");
  }
  assert.equal(tryResolveAiProviderName(env("ollama")), "ollama", "assert.equal(tryResolveAiProviderName(env(\"ollama\")), \"ollama\")");
});

scenario("the live getter and the router read the process value and fail closed too", () => {
  const before = process.env.AI_PROVIDER;
  try {
    process.env.AI_PROVIDER = "opnai";
    assert.throws(() => aiProviderConfig.provider, /AI_PROVIDER_UNKNOWN/);
    assert.throws(() => new AIRouter().getProvider(), /AI_PROVIDER_UNKNOWN/);
    process.env.AI_PROVIDER = "mock";
    assert.ok(new AIRouter().getProvider(), "assert.ok(new AIRouter().getProvider())");
    assert.throws(() => new AIRouter().getProvider("nonsense" as ProviderName), /AI_PROVIDER_UNKNOWN/);
  } finally {
    if (before === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = before;
  }
});

console.log(`PASS (${scenarios} scenarios)`);
