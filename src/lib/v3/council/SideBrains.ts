import { promises as fs } from "node:fs";
import path from "node:path";
import { improvementDir } from "./SelfImprovement";

/**
 * Side brains for the developer brain (owner standing order, 8 Dec 2026: "yan beyinlere görev paylaşımı yap"): a
 * development job is tried on the free zero-retention model (OpenCode) first, then on Antigravity, and Claude only
 * after them — never the other way round. An engine whose usage limit is reached waits until its reset (kept on disk)
 * while the next one takes over; when none is left the job waits for the earliest reset like Claude's own limit did.
 * Claude still checks every engine's build the same way (Developer.develop) and the owner's "ONAYLA VE UYGULA" is
 * still the only way into the studio. Pure decisions here, one small state file, no process and no network.
 */
export type SideBrain = "ucretsiz" | "antigravity" | "claude";

/** The default order: free first, then Antigravity, then Claude. */
export const SIDE_BRAINS: readonly SideBrain[] = ["ucretsiz", "antigravity", "claude"];

/** How long an engine whose limit was not given a reset time is left out (OpenCode and Antigravity name none). */
export const SIDE_RECHECK_MS = 60 * 60_000;

/** The `sorunlar` line when every engine of the chain is waiting for its reset. */
export const SIDE_LIMIT_PROBLEM = "yan beyinlerin hepsi sınırda (ücretsiz, Antigravity, Claude)";

/** The persisted wait of every engine: `{ ucretsiz: { bekle: ISO } }`. */
export type SideState = Partial<Record<SideBrain, { readonly bekle: string }>>;

/** The state file under the improvement folder (next to the proposals and the developer brain's records). */
export const sideStateFile = (workRoot: string): string => path.join(improvementDir(workRoot), "yan-beyinler.json");

const isSideBrain = (s: string): s is SideBrain => (SIDE_BRAINS as readonly string[]).includes(s);

/**
 * The engine order for a job's scope. `ATOLYE_V3_YAN_BEYINLER` sets it: "0" or "off" keeps Claude only; a comma list
 * picks and orders engines (unknown names are ignored, so a typo never adds a brain). A main-AYAS job ("ayas") never
 * gets Antigravity: Google may use and read what it is given (its terms read 8 Dec 2026), and AYAS's own code is not
 * harmless to expose. An empty result is Claude, so a job is never left without an engine.
 */
export function sideChain(kapsam: "v3" | "ayas", env: Readonly<Record<string, string | undefined>> = process.env): SideBrain[] {
  const raw = env.ATOLYE_V3_YAN_BEYINLER?.trim();
  let chain: SideBrain[];
  if (raw === "0" || raw?.toLowerCase() === "off") chain = ["claude"];
  else if (raw) chain = raw.split(",").map((s) => s.trim().toLowerCase()).filter(isSideBrain);
  else chain = [...SIDE_BRAINS];
  if (kapsam === "ayas") chain = chain.filter((engine) => engine !== "antigravity");
  return chain.length ? chain : ["claude"];
}

/**
 * The recorded waits. A missing file is an empty state; any other failure (an unreadable or corrupt state file) is an
 * Error the caller must see — a silently forgotten wait would send the next job straight into a reached limit.
 */
export async function readSideState(workRoot: string): Promise<SideState> {
  const file = sideStateFile(workRoot);
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`yan-beyinler.json okunamadı (${file}): ${(e as Error).message}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new Error(`yan-beyinler.json bozuk (${file}): ${(e as Error).message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`yan-beyinler.json bozuk (${file}): bir nesne değil`);
  return parsed as SideState;
}

/** Records that one engine is at its limit until `until` (atomic: `<file>.tmp` then rename). */
export async function markSideWaiting(workRoot: string, engine: SideBrain, until: string): Promise<void> {
  const file = sideStateFile(workRoot);
  const state = await readSideState(workRoot);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify({ ...state, [engine]: { bekle: until } }, null, 2)}\n`, "utf8");
  await fs.rename(tmp, file);
}

const waiting = (state: SideState, engine: SideBrain, now: number): boolean => {
  const until = state[engine]?.bekle;
  return !!until && Date.parse(until) > now;
};

/**
 * The engines that may run now, in order. Engines whose reset is still ahead are left out. Attempt 1 keeps the chain
 * as given; attempt >= 2 (the first build was thrown away) starts from the LAST engine (Claude) and then the rest —
 * the owner's rule of 3 Dec 2026: "when the free model fails twice, Claude does it".
 */
export function availableChain(chain: readonly SideBrain[], state: SideState, attempt: number, now = Date.now()): SideBrain[] {
  const ordered = attempt >= 2 && chain.length > 1 ? [chain[chain.length - 1]!, ...chain.slice(0, -1)] : [...chain];
  return ordered.filter((engine) => !waiting(state, engine, now));
}

/** The earliest reset (ISO) only when EVERY engine of the chain is waiting for one, else undefined. */
export function earliestReset(chain: readonly SideBrain[], state: SideState, now = Date.now()): string | undefined {
  if (!chain.length) return undefined;
  const untils = chain.map((engine) => (waiting(state, engine, now) ? state[engine]!.bekle : undefined));
  if (untils.some((until) => until === undefined)) return undefined;
  return untils.reduce((a, b) => (Date.parse(a!) <= Date.parse(b!) ? a : b))!;
}

const SIDE_LIMIT = /free usage limit reached|usage limit reached|rate limit|quota|resource.?exhausted|too many requests|\b429\b/i;

/**
 * When a free or Antigravity run met its usage limit. Neither CLI names its reset time, so the engine is left out for
 * `SIDE_RECHECK_MS`; Claude's own text still goes through `usageLimitUntil` (DevQueue), which reads a real reset.
 */
export function sideLimitUntil(engine: SideBrain, output: string, now = new Date()): string | undefined {
  if (engine === "claude") return undefined;
  return SIDE_LIMIT.test(output) ? new Date(now.getTime() + SIDE_RECHECK_MS).toISOString() : undefined;
}
