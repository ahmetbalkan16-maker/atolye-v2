/**
 * Whether the observer runs the update executor once more in the same tick (owner, 7 Dec 2026: "onayladıklarımı daha
 * hızlı nasıl yapabiliriz çok vakit kaybı oluyor" → "hangisi hızlandıracak ve sisteme zarar vermeyecekse onu yap").
 *
 * The executor carries out at most one item per run and the observer ran it once per tick (5 min sleep plus discovery),
 * so four ready developer builds waited about an hour in line while each apply took 5–9 minutes. After a run that
 * finished one code-lane item, the observer now asks the executor again at once, until it reports anything else or the
 * bound below is reached. Nothing about one run changes: every run takes the executor's own lock and repeats every gate
 * (clean tree, owner seals, grace wait, V3 orders, owner chat, lane refusals, checks); a dependency update, a model job,
 * a live publish or a failure ends the drain and waits for the next tick as before.
 */

/** Extra executor runs one tick may make after the first. */
export const AYAS_EXECUTOR_DRAIN_MAX_EXTRA_RUNS = 6;
/** No extra run starts once this much time has passed since the first run began. */
export const AYAS_EXECUTOR_DRAIN_BUDGET_MS = 45 * 60_000;

/** The executor's report (its last stdout line, `{"status":…}`), or undefined when it is not one. */
export function ayasExecutorReport(summary: string): { readonly status: string; readonly kind?: string } | undefined {
  try {
    const parsed = JSON.parse(summary) as { readonly status?: unknown; readonly kind?: unknown };
    if (typeof parsed.status !== "string") return undefined;
    return { status: parsed.status, ...(typeof parsed.kind === "string" ? { kind: parsed.kind } : {}) };
  } catch {
    return undefined;
  }
}

/** A run that finished one code-lane item (applied, found stale or refused) — the next ready one may follow at once. */
export function ayasExecutorMayDrain(summary: string): boolean {
  const report = ayasExecutorReport(summary);
  if (!report) return false;
  if (/^CODE_APPLY_(?:COMPLETED|STALE|REFUSED)$/.test(report.status)) return true;
  return report.status === "GRACE_APPROVED" && report.kind === "code";
}

/** Whether the observer starts one more executor run now. */
export function ayasExecutorDrainNext(input: { readonly ok: boolean; readonly summary: string; readonly extraRuns: number; readonly elapsedMs: number; readonly repoClean: boolean }): boolean {
  return input.ok && input.repoClean && input.extraRuns < AYAS_EXECUTOR_DRAIN_MAX_EXTRA_RUNS && input.elapsedMs < AYAS_EXECUTOR_DRAIN_BUDGET_MS && ayasExecutorMayDrain(input.summary);
}
