import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * The shared temp folder's sweep (owner, 7 Dec 2026: "bu otomatik silmeyi bu temp içinde yapsak"). D:\ÜRETİM\private\temp
 * had 37,150 entries: smoke suites' `mkdtemp` folders (`ayas-proposal-approval-x1Y2z3`, `v-beceri-…`, Chrome test
 * profiles) that no suite removes. Listing it took minutes on the HDD and the phone access check waited behind it.
 * Only names of that shape, older than TEMP_SWEEP_DAYS, are removed; hand-named work files, AYAS's registered patch
 * sandboxes (git worktrees) and live-publish staging (pruned by ayas-publish-live.ps1) are never touched.
 */
export const TEMP_SWEEP_DAYS = 3;
/** A suite's mkdtemp folder: a known prefix and a random tail of 6 letters or digits. */
export const SWEEP_NAME = /^(ayas-|v-|v3-|puppeteer_dev_chrome_profile-)[A-Za-z0-9_.-]*[-_.]?[0-9A-Za-z]{6}$/;
/** Never swept: AYAS's patch sandboxes are registered git worktrees (removing the folder leaves a broken registration). */
export const SWEEP_NEVER = /^ayas-patch-sandbox-/;
/** One run stops after this long, so the idle cycle is never held up; the rest goes in the next cycle. */
export const SWEEP_MAX_MS = 10 * 60_000;

/** The names a sweep removes, oldest first: the right shape and last changed before the cut-off. */
export function sweepCandidates(entries: readonly { readonly name: string; readonly mtimeMs: number }[], now: number, days = TEMP_SWEEP_DAYS): string[] {
  const cutoff = now - days * 24 * 3_600_000;
  return entries
    .filter((e) => SWEEP_NAME.test(e.name) && !SWEEP_NEVER.test(e.name) && e.mtimeMs < cutoff)
    .sort((a, b) => a.mtimeMs - b.mtimeMs)
    .map((e) => e.name);
}

/** The production's shared temp folder (AGENTS.md: TEMP/TMP of every local run): `<production>\private\temp`. */
export const sharedTempDir = (repoRoot: string): string => path.join(path.dirname(path.dirname(path.resolve(repoRoot))), "private", "temp");

export interface SweepResult { readonly silinen: number; readonly kalan: number; readonly hata: number; readonly yarim: boolean; readonly ozet: string }

/**
 * Removes the old mkdtemp folders under `dir`. `fs.rm` does not follow links, so a junction inside a test folder is
 * unlinked, never its target. A folder that cannot be removed (open in a running test) is counted and left.
 */
export async function sweepTemp(dir: string, opts: { readonly now?: number; readonly days?: number; readonly maxMs?: number } = {}): Promise<SweepResult> {
  const now = opts.now ?? Date.now();
  const names = await fs.readdir(dir);
  const entries: { name: string; mtimeMs: number }[] = [];
  for (const name of names) {
    if (!SWEEP_NAME.test(name) || SWEEP_NEVER.test(name)) continue;
    const st = await fs.lstat(path.join(dir, name)).catch(() => undefined);
    if (st) entries.push({ name, mtimeMs: st.mtimeMs });
  }
  const pick = sweepCandidates(entries, now, opts.days);
  const deadline = Date.now() + (opts.maxMs ?? SWEEP_MAX_MS);
  let silinen = 0;
  let hata = 0;
  let yarim = false;
  for (const name of pick) {
    if (Date.now() > deadline) {
      yarim = true;
      break;
    }
    try {
      await fs.rm(path.join(dir, name), { recursive: true, force: true, maxRetries: 2 });
      silinen++;
    } catch {
      // In use (a running suite's folder): left for the next sweep, counted below.
      hata++;
    }
  }
  const kalan = names.length - silinen;
  const ozet = `temp temizliği: ${silinen} eski test klasörü silindi${hata ? `, ${hata} silinemedi (kullanımda)` : ""}${yarim ? ", süre doldu (kalanı sonraki döngüde)" : ""}; klasörde ${kalan} öğe`;
  return { silinen, kalan, hata, yarim, ozet };
}
