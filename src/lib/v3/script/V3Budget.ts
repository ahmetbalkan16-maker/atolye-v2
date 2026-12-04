import { estimateTokenCallCeiling, estimateTokenCost } from "../../ai/AiPricing";
import type { AIProvider, AIProviderGenerateOptions, AIProviderOutput, AIProviderResult, AIProviderUsage } from "../../ai/providers/AIProvider";

/**
 * Usage with the part of the prompt OpenAI read from its prompt cache (`prompt_tokens_details.cached_tokens`, reported
 * by OpenAIText). The apprentice's writing rounds send the same long head every round; OpenAI caches a repeated prefix
 * of 1 024+ tokens by itself and bills it at a quarter of the input price for gpt-4.1. Booked at full price, the $1 a
 * day of writing exams bought fewer exams than it paid for (9 Nov 2026).
 */
export interface CachedUsage extends AIProviderUsage {
  readonly cachedPromptTokens?: number;
}

/** The cached prompt tokens a provider's result reported (0 when none). */
export function cachedTokensOf(result: Pick<AIProviderResult, "usage">): number {
  const n = (result.usage as CachedUsage | undefined)?.cachedPromptTokens;
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : 0;
}

/**
 * Per-episode spend guard for V3. Every paid call is priced at its worst case (prompt + the full output budget)
 * from Atölye's single price table and checked against the video's cap before it goes out; a call that would cross
 * the cap is never made — it falls back to the free local model, or stops when there is none. The owner's rule: one
 * video costs at most $1 (a long one $4).
 *
 * The check is V3's own (`checkpoint` below, the same decisions and reason codes as Stage 15K's production cost
 * governor in src/lib/production): that governor is closed as a standalone governance component that nothing in the
 * application calls yet (Stage 15R: "not wired"), which its EVAL-pinned suite smoke-ayas-production-cost-governor
 * holds by searching the code for its name — V3 importing it broke that suite (21 Oct 2026 scan).
 */
const SHORT_VIDEO_CAP_USD = 1;

type CheckpointReason = "FREE_CALL" | "WITHIN_RESERVED_CAP" | "PROJECTED_ABOVE_RESERVED_CAP" | "INPUT_INVALID";

/** Continue, pause before a billable call that would cross the cap, or block on invalid input. */
function checkpoint(spentUsd: number, nextCallUsd: number, capUsd: number): { decision: "CONTINUE" | "PAUSE_BEFORE_BILLABLE_CALL" | "BLOCK"; reason: CheckpointReason; projectedUsd: number } {
  const money = (v: number) => Number.isFinite(v) && v >= 0;
  if (!money(spentUsd) || !money(nextCallUsd) || !money(capUsd)) return { decision: "BLOCK", reason: "INPUT_INVALID", projectedUsd: 0 };
  const projectedUsd = Math.round((spentUsd + nextCallUsd) * 1e6) / 1e6;
  if (nextCallUsd === 0) return { decision: "CONTINUE", reason: "FREE_CALL", projectedUsd };
  return projectedUsd > capUsd ? { decision: "PAUSE_BEFORE_BILLABLE_CALL", reason: "PROJECTED_ABOVE_RESERVED_CAP", projectedUsd } : { decision: "CONTINUE", reason: "WITHIN_RESERVED_CAP", projectedUsd };
}
export interface V3ModelChoice {
  /** `ollama` and `mock` are free; `openai` is billed. */
  readonly provider: "openai" | "ollama" | "mock";
  /** OpenAI model id; ignored by free providers (except the humour critic's own local model, `humourModel`). */
  readonly model?: string;
}

/**
 * The humour critic's own local model (Mizah beyni's proposal, approved 4 Dec 2026: a model tuned for satire, such as
 * SatireLM-4B, writes sharper gags than a general model): `ATOLYE_V3_MIZAH_MODEL` names its Ollama tag, pulled into
 * Ollama by hand. Unset: the council's usual critic, as before.
 */
export function humourModel(env: Readonly<Record<string, string | undefined>> = process.env): V3ModelChoice | undefined {
  const tag = env.ATOLYE_V3_MIZAH_MODEL?.trim();
  return tag ? { provider: "ollama", model: tag } : undefined;
}

export interface V3SpendEntry {
  readonly step: string;
  readonly provider: string;
  readonly model: string;
  /** Worst-case estimate the checkpoint saw. */
  readonly ceilingUsd: number;
  /** Priced from the reported usage; the ceiling when the provider reported none. */
  readonly costUsd: number;
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  /** Prompt tokens OpenAI read from its cache (priced at the cached-input rate). */
  readonly cachedTokens?: number;
  /** Set when the planned paid call was replaced by the free fallback. */
  readonly fellBackFrom?: string;
  readonly reason: string;
}

/**
 * The fact-check calls the cap sent to the free local model instead of the paid checker (`fellBackFrom`), split into
 * the script's history gate (`dogrulama`, its second looks, the order and support checks, a long video's chapters) and
 * the rest (the retouch's rewrite check, `dogrulama-rotus`). Until 13 Nov 2026 nobody read `fellBackFrom`: near the cap
 * the history gate quietly ran on gemma4 and the video was delivered as checked.
 */
export function fellBackChecks(ledger: readonly Partial<V3SpendEntry>[]): { readonly gate: V3SpendEntry[]; readonly other: V3SpendEntry[] } {
  const fell = ledger.filter((e): e is V3SpendEntry => typeof e.step === "string" && /^dogrulama(?:-|$)/.test(e.step) && typeof e.fellBackFrom === "string" && e.fellBackFrom !== "");
  return { gate: fell.filter((e) => e.step !== "dogrulama-rotus"), other: fell.filter((e) => e.step === "dogrulama-rotus") };
}

export class V3BudgetError extends Error {
  constructor(readonly code: "V3_BUDGET_EXCEEDED" | "V3_BUDGET_UNKNOWN_PRICE" | "V3_BUDGET_INPUT", message: string) {
    super(`${code}: ${message}`);
    // Without it `name` stayed "Error": AYAS's generated contract smoke for this class failed every 5 min (293× in the
    // observer log by 14 Nov 2026) and the micro-batch candidate was regenerated each tick.
    this.name = "V3BudgetError";
  }
}

/** Turkish tokenises denser than English; inflate the char count before the price table's chars/4 rule. */
const TURKISH_CHAR_FACTOR = 1.4;

/** Videos longer than this are long form: written chapter by chapter, with their own spending cap. */
export const LONG_FORM_MIN_S = 300;
/** Owner, 21 Oct 2026: a 15–20 minute video may spend up to $4 on OpenAI (a short one stays at the policy's $1). */
export const LONG_FORM_CAP_USD = 4;
/**
 * The most the owner's one-video extra (ek-tavan.json in the video's folder) adds to its ceiling (owner, 23 Oct 2026, the
 * Kosovo 1389 short: "only this one may spend again, but not more than $1").
 */
export const EXTRA_CAP_MAX_USD = 1;

/** The paid-call ceiling of a whole video of `seconds` (script, costumes, YouTube package together). */
export function videoCapUsd(seconds: number): number {
  return seconds > LONG_FORM_MIN_S ? LONG_FORM_CAP_USD : SHORT_VIDEO_CAP_USD;
}

export interface V3BudgetOptions {
  readonly capUsd?: number;
  /** Providers by name; tests inject fakes. */
  readonly providers: Readonly<Partial<Record<V3ModelChoice["provider"], AIProvider>>>;
  /** Free provider used when a paid call would cross the cap; none = stop instead. */
  readonly fallback?: V3ModelChoice;
}

/**
 * The share of the input price OpenAI bills for prompt tokens read from its cache (its price list: gpt-4.1 family a
 * quarter, gpt-4o family a half). A model not listed gets no discount — it is booked at full price, never too cheap.
 */
export const CACHED_INPUT_SHARE: Readonly<Record<string, number>> = { "gpt-4.1": 0.25, "gpt-4.1-mini": 0.25, "gpt-4.1-nano": 0.25, "gpt-4o": 0.5, "gpt-4o-mini": 0.5 };

/** What `cached` prompt tokens cost less than at the full input price (dated snapshots priced as their model). */
export function cachedDiscountUsd(provider: string, model: string, cached: number): number {
  const base = model.replace(/-\d{4}-\d{2}-\d{2}$/, "");
  const share = CACHED_INPUT_SHARE[base];
  if (share === undefined || cached <= 0) return 0;
  const full = estimateTokenCost({ provider, model: base, promptTokens: cached, completionTokens: 0 });
  return full.status === "known" ? full.costUsd * (1 - share) : 0;
}

function asResult(out: AIProviderOutput): AIProviderResult {
  return typeof out === "string" ? { content: out, finishReason: "unknown", refused: false, complete: true, truncated: false } : out;
}

export class V3Budget {
  readonly capUsd: number;
  private readonly entries: V3SpendEntry[] = [];

  constructor(private readonly options: V3BudgetOptions) {
    this.capUsd = options.capUsd ?? SHORT_VIDEO_CAP_USD;
  }

  get spentUsd(): number {
    return Math.round(this.entries.reduce((sum, e) => sum + e.costUsd, 0) * 1e6) / 1e6;
  }

  get ledger(): readonly V3SpendEntry[] {
    return this.entries;
  }

  /**
   * The worst case of one call, without making it — for a step that must know it can finish before it pays its first
   * call (writeScript, owner 21 Nov 2026: "boşu boşuna harcanan birşey istemiyorum"). Free or unpriced models count 0
   * (an unpriced one is refused by `generate` anyway).
   */
  ceilingUsd(choice: V3ModelChoice, prompt: string, maxTokens: number): number {
    const model = choice.provider === "openai" ? (choice.model ?? "") : choice.provider;
    const c = estimateTokenCallCeiling({ provider: choice.provider, model, promptChars: Math.ceil(prompt.length * TURKISH_CHAR_FACTOR), maxTokens });
    return c.status === "unknown" ? 0 : c.costUsd;
  }

  /**
   * `noFallback`: this call stops at the cap instead of going to the free local model. The script writer asks it: a
   * 12B local model rewriting a whole map-heavy script near the cap wrote no usable draft and only heated the card to
   * the in-call stop four times (Lake Trasimene Short, 21 Nov 2026) — like writerBudget's code writer.
   */
  async generate(step: string, choice: V3ModelChoice, prompt: string, options: AIProviderGenerateOptions & { readonly maxTokens: number; readonly noFallback?: boolean }): Promise<{ result: AIProviderResult; used: V3ModelChoice }> {
    const { noFallback, ...opts } = options;
    const model = choice.provider === "openai" ? (choice.model ?? "") : choice.provider;
    const ceiling = estimateTokenCallCeiling({ provider: choice.provider, model, promptChars: Math.ceil(prompt.length * TURKISH_CHAR_FACTOR), maxTokens: opts.maxTokens });
    if (ceiling.status === "unknown") throw new V3BudgetError("V3_BUDGET_UNKNOWN_PRICE", `${choice.provider}/${model} fiyat tablosunda yok; çağrı yapılmadı`);
    const decision = checkpoint(this.spentUsd, ceiling.costUsd, this.capUsd);
    if (decision.decision === "BLOCK") throw new V3BudgetError("V3_BUDGET_INPUT", `${step}: ${decision.reason}`);
    if (decision.decision === "PAUSE_BEFORE_BILLABLE_CALL") {
      const fb = noFallback ? undefined : this.options.fallback;
      if (!fb || fb.provider === "openai") {
        throw new V3BudgetError("V3_BUDGET_EXCEEDED", `${step}: tahmini toplam $${decision.projectedUsd.toFixed(4)} > tavan $${this.capUsd.toFixed(2)}; çağrı yapılmadı`);
      }
      const out = await this.call(fb, prompt, opts);
      this.entries.push({ step, provider: fb.provider, model: fb.provider, ceilingUsd: 0, costUsd: 0, fellBackFrom: `${choice.provider}/${model}`, reason: decision.reason });
      return { result: out, used: fb };
    }
    const out = await this.call(choice, prompt, opts);
    const actual = estimateTokenCost({ provider: choice.provider, model, promptTokens: out.usage?.promptTokens, completionTokens: out.usage?.completionTokens });
    // The prompt part OpenAI read from its cache is billed cheaper (a provider that reports it: OpenAIText).
    const cached = Math.min(cachedTokensOf(out), out.usage?.promptTokens ?? 0);
    const discount = actual.status === "known" && cached ? cachedDiscountUsd(choice.provider, model, cached) : 0;
    this.entries.push({
      step,
      provider: choice.provider,
      model,
      ceilingUsd: ceiling.costUsd,
      // Missing usage cannot be priced, so the worst case is booked rather than zero.
      costUsd: actual.status === "known" ? Math.max(0, Math.round((actual.costUsd - discount) * 1e6) / 1e6) : actual.status === "free" ? actual.costUsd : ceiling.costUsd,
      ...(out.usage?.promptTokens !== undefined ? { promptTokens: out.usage.promptTokens } : {}),
      ...(out.usage?.completionTokens !== undefined ? { completionTokens: out.usage.completionTokens } : {}),
      ...(cached ? { cachedTokens: cached } : {}),
      reason: decision.reason,
    });
    return { result: out, used: choice };
  }

  /**
   * A paid call the token table cannot price alone — OpenAI's web search bills a fee per search and a fixed block of
   * search tokens besides the prompt (owner, 12 Nov 2026: research the open internet, not Wikipedia only). The caller
   * gives the call's worst case, checked against the cap exactly like `generate`'s ceiling; the call returns what it
   * cost, booked as it is (the ceiling when it reports nothing). There is no free fallback: a local model cannot
   * search, so a search that would cross the cap is not made (V3_BUDGET_EXCEEDED).
   */
  async paid<T>(step: string, choice: V3ModelChoice, ceilingUsd: number, run: () => Promise<{ readonly value: T; readonly costUsd?: number; readonly promptTokens?: number; readonly completionTokens?: number }>): Promise<T> {
    const model = choice.provider === "openai" ? (choice.model ?? "") : choice.provider;
    const decision = checkpoint(this.spentUsd, ceilingUsd, this.capUsd);
    if (decision.decision === "BLOCK") throw new V3BudgetError("V3_BUDGET_INPUT", `${step}: ${decision.reason}`);
    if (decision.decision === "PAUSE_BEFORE_BILLABLE_CALL") throw new V3BudgetError("V3_BUDGET_EXCEEDED", `${step}: tahmini toplam $${decision.projectedUsd.toFixed(4)} > tavan $${this.capUsd.toFixed(2)}; çağrı yapılmadı`);
    const out = await run();
    const cost = typeof out.costUsd === "number" && Number.isFinite(out.costUsd) && out.costUsd >= 0 ? out.costUsd : ceilingUsd;
    this.entries.push({
      step,
      provider: choice.provider,
      model,
      ceilingUsd,
      costUsd: Math.round(cost * 1e6) / 1e6,
      ...(out.promptTokens !== undefined ? { promptTokens: out.promptTokens } : {}),
      ...(out.completionTokens !== undefined ? { completionTokens: out.completionTokens } : {}),
      reason: decision.reason,
    });
    return out.value;
  }

  private async call(choice: V3ModelChoice, prompt: string, opts: AIProviderGenerateOptions): Promise<AIProviderResult> {
    const provider = this.options.providers[choice.provider];
    if (!provider) throw new V3BudgetError("V3_BUDGET_INPUT", `sağlayıcı yapılandırılmamış: ${choice.provider}`);
    return asResult(await provider.generate(prompt, { ...opts, ...(choice.model ? { model: choice.model } : {}) }));
  }
}
