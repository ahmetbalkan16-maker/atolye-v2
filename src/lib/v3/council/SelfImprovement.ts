import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { type BrainId, type CouncilMember, type Finding, isBrainId, MEMBER_NAMES } from "./Council";
import type { DevJob } from "./DevQueue";
import { STUDY_CATEGORY_ORDER, type StudyCategory } from "./ReferenceStore";
import { overlap } from "./TextOverlap";

/**
 * The brains' self-improvement while no video is being made (owner approval, 2 Nov 2026): they study the videos the
 * owner linked and videos similar to the studio's own, compare their own delivered videos with those references and
 * write lessons, sit their exams, and change their own prompt additions and settings — a change is kept only when the
 * exam measures it better, otherwise it is taken back and never tried again. A change to code is never made here: it
 * becomes a proposal in the Gelişim Merkezi, and only the owner's approval puts it in the development queue (DevQueue),
 * where the studio's developer builds it in a worktree of its own (Developer). The developer brain (DevBrain) researches
 * the queue by day and learns from every build and every new V3 commit (DevResearch).
 * Everything lives under `<workRoot>/_kutuphane/gelisim/`.
 */
export function improvementDir(workRoot: string): string {
  return path.join(workRoot, "_kutuphane", "gelisim");
}

/** The idle loop's tasks, in the order a cycle runs them. */
export const CYCLE_TASKS = ["istekler", "karsilastir", "oneriler", "benzer", "pekistir", "sinav", "ayar", "ogren", "beceri", "arastir", "policyWatch", "nicheScout", "brainStudy", "gelistir"] as const;
export type CycleTask = (typeof CYCLE_TASKS)[number];

export const TASK_NAMES: Readonly<Record<CycleTask, string>> = {
  istekler: "owner'ın verdiği videoları inceleme",
  karsilastir: "kendi videolarını referanslarla karşılaştırma",
  oneriler: "kod önerilerini Gelişim Merkezi'ne toplama",
  benzer: "ilgili videoları kendi arayıp inceleme",
  pekistir: "öğrenilenleri pekiştirme",
  sinav: "kalite beyninin sınavı",
  ayar: "istem eki ve ayar denemesi",
  ogren: "geliştirici beyni: yeni commit'lerden öğrenme",
  beceri: "beceri ajanı: tekrar eden vakalardan beceri taslağı, deneme ölçümü",
  arastir: "geliştirici beyni: kuyruktaki işleri araştırma",
  policyWatch: "YouTube para kazanma politika sayfalarını haftalık okuma (değişirse öneri)",
  nicheScout: "Niş analisti: günlük trend raporu ve konu önerileri",
  brainStudy: "beyinlerin kendi alanında internetten öğrenmesi",
  gelistir: "onaylanan bir öneriyi geliştirme (kuyruk)",
};

/**
 * How often a task may run (hours). The search runs every cycle (owner, 2 Nov 2026: "don't wait for my links — study
 * related videos on the internet by yourself"); the exam and the tuning use the GPU for minutes, so once a day.
 */
export const TASK_EVERY_H: Readonly<Record<CycleTask, number>> = { istekler: 0, karsilastir: 0, oneriler: 0, benzer: 0, pekistir: 24, sinav: 24, ayar: 24, ogren: 0, beceri: 24, arastir: 0, policyWatch: 168, nicheScout: 20, brainStudy: 0, gelistir: 0 };

/** The pause between two full cycles of the idle loop (owner, 2 Nov 2026: "4 hours"; `ATOLYE_V3_GELISIM_ARALIK_SA` overrides). */
export const CYCLE_EVERY_H = 4;

/** The owner's new unattended learning cadence: one category video per hour, in a durable round-robin. */
export const CATEGORY_STUDY_EVERY_H = 1;
export interface CategoryStudySchedule {
  readonly nextIndex: number;
  readonly lastAttemptAt?: string;
  readonly lastAttemptCategory?: StudyCategory;
  readonly lastSuccessAt?: string;
  readonly lastVideoId?: string;
  readonly lastError?: string;
}

const safeCategoryIndex = (state: unknown): number => {
  if (!state || typeof state !== "object" || Array.isArray(state)) return 0;
  const nextIndex = (state as Partial<CategoryStudySchedule>).nextIndex;
  return Number.isInteger(nextIndex) && (nextIndex as number) >= 0 ? (nextIndex as number) % STUDY_CATEGORY_ORDER.length : 0;
};
export function nextStudyCategory(state: CategoryStudySchedule): StudyCategory {
  return STUDY_CATEGORY_ORDER[safeCategoryIndex(state)]!;
}
export function categoryStudyDue(state: CategoryStudySchedule, now = Date.now()): boolean {
  if (!state.lastAttemptAt) return true;
  const last = Date.parse(state.lastAttemptAt);
  return !Number.isFinite(last) || now - last >= CATEGORY_STUDY_EVERY_H * 3_600_000;
}
export function beginCategoryStudy(state: CategoryStudySchedule, now = Date.now()): CategoryStudySchedule {
  return { ...state, lastAttemptAt: new Date(now).toISOString(), lastAttemptCategory: nextStudyCategory(state) };
}
export function settleCategoryStudy(state: CategoryStudySchedule, result: { readonly success: boolean; readonly videoId?: string; readonly error?: string; readonly now?: number }): CategoryStudySchedule {
  if (!result.success) return { ...state, ...(result.error ? { lastError: result.error.slice(0, 240) } : {}) };
  const nextIndex = (safeCategoryIndex(state) + 1) % STUDY_CATEGORY_ORDER.length;
  return { nextIndex, lastAttemptAt: state.lastAttemptAt, lastAttemptCategory: state.lastAttemptCategory, lastSuccessAt: new Date(result.now ?? Date.now()).toISOString(), ...(result.videoId ? { lastVideoId: result.videoId } : {}) };
}

const categoryStudyFile = (workRoot: string) => path.join(improvementDir(workRoot), "category-study.json");
export async function readCategoryStudySchedule(workRoot: string): Promise<CategoryStudySchedule> {
  const file = categoryStudyFile(workRoot);
  if (!existsSync(file)) return { nextIndex: 0 };
  try {
    const state: unknown = JSON.parse(await fs.readFile(file, "utf8"));
    if (!state || typeof state !== "object" || Array.isArray(state)) return { nextIndex: 0 };
    return { ...(state as CategoryStudySchedule), nextIndex: safeCategoryIndex(state) };
  } catch {
    return { nextIndex: 0 };
  }
}
export async function writeCategoryStudySchedule(workRoot: string, state: CategoryStudySchedule): Promise<void> {
  const file = categoryStudyFile(workRoot);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, JSON.stringify(state, null, 2));
  await fs.rename(`${file}.tmp`, file);
}
export async function categoryStudyIsDue(workRoot: string, now = Date.now()): Promise<boolean> {
  return categoryStudyDue(await readCategoryStudySchedule(workRoot), now);
}

export interface TaskResult {
  readonly gorev: CycleTask;
  readonly sonuc: "tamam" | "atlandi" | "hata";
  /** Turkish, for the owner's report. */
  readonly ayrinti: string;
  readonly bitis: string;
}

export interface CycleRecord {
  readonly basla: string;
  readonly bitis: string;
  readonly gorevler: readonly TaskResult[];
  /** Why the cycle stopped early (an order came in). */
  readonly durdu?: string;
  readonly maliyetUsd: number;
}

const readLines = async <T>(file: string): Promise<T[]> =>
  existsSync(file)
    ? (await fs.readFile(file, "utf8")).split(/\r?\n/).filter(Boolean).flatMap((l) => {
        try {
          return [JSON.parse(l) as T];
        } catch {
          return [];
        }
      })
    : [];

export async function recordCycle(workRoot: string, c: CycleRecord): Promise<void> {
  const dir = improvementDir(workRoot);
  await fs.mkdir(dir, { recursive: true });
  await fs.appendFile(path.join(dir, "donguler.jsonl"), `${JSON.stringify(c)}\n`);
}

export async function listCycles(workRoot: string): Promise<CycleRecord[]> {
  return readLines<CycleRecord>(path.join(improvementDir(workRoot), "donguler.jsonl"));
}

/** When a task last finished "tamam" (an "atlandi" pass does not count: nothing was done). */
export function lastDone(cycles: readonly CycleRecord[], task: CycleTask): number | undefined {
  let last: number | undefined;
  for (const c of cycles) for (const t of c.gorevler) if (t.gorev === task && t.sonuc === "tamam") last = Math.max(last ?? 0, Date.parse(t.bitis));
  return last;
}

export function taskDue(cycles: readonly CycleRecord[], task: CycleTask, now = Date.now()): boolean {
  const last = lastDone(cycles, task);
  return last === undefined || now - last >= TASK_EVERY_H[task] * 3_600_000;
}

/** Whether the idle loop should run a cycle now: the pause since the last one is over, or a study request waits. */
export function cycleDue(cycles: readonly CycleRecord[], opts: { readonly everyH?: number; readonly requestsWaiting?: boolean; readonly now?: number } = {}): boolean {
  if (opts.requestsWaiting) return true;
  // The hourly brain study and the daily niche report record cycles of their own (owner, 3 and 4 Dec 2026); they must not push the full cycle's pause back.
  const last = cycles.filter((c) => !(c.gorevler.length > 0 && c.gorevler.every((t) => t.gorev === "brainStudy" || t.gorev === "nicheScout"))).at(-1);
  return !last || (opts.now ?? Date.now()) - Date.parse(last.bitis) >= (opts.everyH ?? CYCLE_EVERY_H) * 3_600_000;
}

/**
 * A development proposal for the owner (Gelişim Merkezi): something only a code change can fix. The brains only ever
 * write it; the owner approves or rejects it, and an approved one waits in the development queue for the developer.
 */
export interface DevProposal {
  readonly id: string;
  readonly tarih: string;
  /** A production brain, or the developer brain: it studies the web like the others and may raise a proposal too. */
  readonly beyin: CouncilMember;
  readonly baslik: string;
  readonly neden: string;
  /** The productions that raised it (an order id or an episode title). */
  readonly kaynaklar: readonly string[];
  /** How many times it was raised. */
  readonly sayi: number;
  /**
   * olcum: a brain measured a fault only code can fix (a whine in the mix); fikir: the manager's idea for a development.
   * The first Caesar harvest (2 Nov 2026) gave 19 proposals, most of them generic ideas, one for a composer the studio
   * already has: an idea asks for the owner only once it comes back from another production.
   */
  readonly kaynakTuru?: "olcum" | "fikir" | "istek";
  /**
   * v3 (default): only the V3 studio's files; ayas: a main-AYAS job inside the code lane's limits (owner decision
   * 2026-11-09, DevQueue.scopeOf). An owner's own request ("istek") is an ayas job.
   */
  readonly kapsam?: "v3" | "ayas";
  /**
   * A proposal another AYAS brain raised and an AYAS review/evidence gate surfaced to the owner (owner 2026-11-26).
   * `kaynak` must distinguish a deterministic evidence filter from a substantive AYAS review. `otomatikOnay` is either
   * `kapalı` or an explicit grace deadline for callers that have owner authorization for that behavior.
   */
  readonly ayasOneriyor?: { readonly kaynak: string; readonly yarar: string; readonly zarar: string; readonly otomatikOnay: string };
  /**
   * onaylandi: in the development queue (DevQueue); yapiliyor: the developer is building it; hazir: built and checked on
   * its own branch, waiting to be applied; yapilamadi: the build was thrown away (why in `is`); yapildi: in the studio;
   * birlesti: the same want in other words as an earlier proposal, counted there (`birlesti` says which).
   */
  durum: "bekliyor" | "onaylandi" | "reddedildi" | "yapiliyor" | "hazir" | "yapilamadi" | "yapildi" | "birlesti";
  karar?: { readonly tarih: string; readonly not?: string };
  /** The developer's work on it. */
  is?: DevJob;
  /** Where a paraphrase went (ProposalMerge): the proposal it was counted on and how alike their meanings were. */
  birlesti?: { readonly hedef: string; readonly benzerlik: number; readonly tarih: string };
}

/** Rewrites one proposal (the developer's progress, a closing note); the change is atomic like every proposal write. */
export async function updateProposal(workRoot: string, id: string, change: (p: DevProposal) => DevProposal): Promise<DevProposal> {
  const hit = (await listProposals(workRoot)).find((x) => x.proposal.id === id);
  if (!hit) throw new Error(`V3_PROPOSAL_NOT_FOUND: ${id}`);
  const next = change(hit.proposal);
  await writeProposal(hit.file, next);
  return next;
}

/** An idea needs the owner once this many productions raised it; a measured fault at once. */
export const IDEA_REPEATS = 2;

/** Whether a waiting proposal is put before the owner (the rest wait as ideas until they come back). */
export function needsOwner(p: Pick<DevProposal, "durum" | "kaynakTuru" | "sayi">): boolean {
  return p.durum === "bekliyor" && (p.kaynakTuru === "olcum" || p.sayi >= IDEA_REPEATS);
}

export function proposalDir(workRoot: string): string {
  return path.join(improvementDir(workRoot), "oneriler");
}

export async function listProposals(workRoot: string): Promise<{ file: string; proposal: DevProposal }[]> {
  const dir = proposalDir(workRoot);
  if (!existsSync(dir)) return [];
  const out: { file: string; proposal: DevProposal }[] = [];
  for (const n of (await fs.readdir(dir)).filter((x) => x.endsWith(".json")).sort()) {
    try {
      out.push({ file: path.join(dir, n), proposal: JSON.parse(await fs.readFile(path.join(dir, n), "utf8")) as DevProposal });
    } catch {
      // Read next time.
    }
  }
  return out;
}

async function writeProposal(file: string, p: DevProposal): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, `${JSON.stringify(p, null, 2)}\n`);
  await fs.rename(`${file}.tmp`, file);
}

/** A proposal counts as the same one when its title shares this much with an earlier one of the same brain. */
export const SAME_PROPOSAL = 0.45;

/**
 * A single AYAS pre-review for code-only brain proposals. Measured findings
 * can be surfaced immediately; unmeasured ideas need to recur from a second
 * source. This creates an owner-review card only: auto-approval stays off.
 */
function ayasEvidenceGateForDevelopment(p: { readonly beyin: CouncilMember; readonly baslik: string; readonly neden: string; readonly kaynakTuru?: DevProposal["kaynakTuru"] }, occurrences: number, sourceCount: number): DevProposal["ayasOneriyor"] | undefined {
  if (p.kaynakTuru === "istek") return undefined;
  const measured = p.kaynakTuru === "olcum";
  const recurringIdea = (p.kaynakTuru ?? "fikir") === "fikir" && occurrences >= 2 && sourceCount >= 2;
  if ((!measured && !recurringIdea) || p.baslik.trim().length < 12 || p.neden.trim().length < 20) return undefined;
  const title = p.baslik.replace(/\s+/g, " ").trim().slice(0, 150);
  const reason = p.neden.replace(/\s+/g, " ").trim().slice(0, 260);
  return {
    kaynak: `AYAS kanıt filtresi · ${MEMBER_NAMES[p.beyin] ?? p.beyin}`,
    yarar: `${measured ? "Ölçülmüş kod bulgusu" : "En az iki ayrı kaynaktan tekrarlanan fikir"}: ${title}. Dayanak: ${reason}`.slice(0, 600),
    zarar: "Bu otomatik filtre değişikliğin gerçek etkisini veya tüm yan etkilerini değerlendirmez. Kod yazımı için owner onayı, ardından diff/test/geri alma incelemesi gerekir; otomatik onay kapalıdır.",
    otomatikOnay: "kapalı",
  };
}

/**
 * Adds a proposal, or counts it again on the one it repeats (same brain, similar title): the owner sees how often a
 * want came back instead of the same thing ten times. A rejected want is counted, never reopened.
 */
export async function proposeDevelopment(workRoot: string, p: { readonly beyin: CouncilMember; readonly baslik: string; readonly neden: string; readonly kaynak: string; readonly kaynakTuru?: DevProposal["kaynakTuru"]; readonly kapsam?: DevProposal["kapsam"]; readonly ayasOneriyor?: DevProposal["ayasOneriyor"] }, now = new Date()): Promise<"yeni" | "tekrar"> {
  const all = await listProposals(workRoot);
  const same = all.find((x) => x.proposal.beyin === p.beyin && overlap(x.proposal.baslik, p.baslik) >= SAME_PROPOSAL);
  if (same) {
    const q = same.proposal;
    // Raised again by the same production counts nothing; by another, once more. A measured repeat makes it measured.
    const again = !q.kaynaklar.includes(p.kaynak);
    const sayi = q.sayi + (again ? 1 : 0);
    const kaynaklar = [...new Set([...q.kaynaklar, p.kaynak])].slice(-10);
    const measured = p.kaynakTuru === "olcum" || q.kaynakTuru === "olcum";
    const reviewInput = { beyin: q.beyin, baslik: q.baslik, neden: p.neden.trim().length >= 20 ? p.neden : q.neden, kaynakTuru: measured ? "olcum" as const : p.kaynakTuru ?? q.kaynakTuru };
    const ayasOneriyor = q.ayasOneriyor ?? p.ayasOneriyor ?? ayasEvidenceGateForDevelopment(reviewInput, sayi, kaynaklar.length);
    await writeProposal(same.file, { ...q, sayi, kaynaklar, ...(p.kaynakTuru === "olcum" ? { kaynakTuru: "olcum" as const } : {}), ...(ayasOneriyor ? { ayasOneriyor } : {}) });
    return "tekrar";
  }
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "");
  const id = `${stamp}-${p.beyin}-${all.length + 1}`;
  const ayasOneriyor = p.ayasOneriyor ?? ayasEvidenceGateForDevelopment(p, 1, 1);
  await writeProposal(path.join(proposalDir(workRoot), `${id}.json`), { id, tarih: now.toISOString(), beyin: p.beyin, baslik: p.baslik.slice(0, 200), neden: p.neden.slice(0, 600), kaynaklar: [p.kaynak], sayi: 1, kaynakTuru: p.kaynakTuru ?? "fikir", durum: "bekliyor", ...(p.kapsam ? { kapsam: p.kapsam } : {}), ...(ayasOneriyor ? { ayasOneriyor } : {}) });
  return "yeni";
}

/**
 * A waiting proposal counted on an earlier one that asks the same in other words (ProposalMerge finds them by meaning):
 * the earlier one — or the one it was itself counted on — gains the productions it had not been raised by, and a
 * measured fault keeps it measured; the paraphrase leaves the owner's list as "birlesti", pointing there. Counted on a
 * decided proposal (built, rejected), the want is simply answered: nothing reopens.
 */
export async function absorbProposal(workRoot: string, id: string, hedef: string, benzerlik: number, now = new Date()): Promise<DevProposal> {
  const all = await listProposals(workRoot);
  const byId = new Map(all.map((x) => [x.proposal.id, x]));
  const from = byId.get(id);
  if (!from) throw new Error(`V3_PROPOSAL_NOT_FOUND: ${id}`);
  if (from.proposal.durum !== "bekliyor") throw new Error(`V3_PROPOSAL_DECIDED: ${id} zaten "${from.proposal.durum}"`);
  let root = byId.get(hedef);
  for (let hops = 0; root?.proposal.durum === "birlesti" && root.proposal.birlesti && hops < 20; hops++) root = byId.get(root.proposal.birlesti.hedef);
  if (!root || root.proposal.id === id) throw new Error(`V3_PROPOSAL_NOT_FOUND: ${hedef}`);
  const q = root.proposal;
  const fresh = from.proposal.kaynaklar.filter((k) => !q.kaynaklar.includes(k));
  const sayi = q.sayi + fresh.length;
  const kaynaklar = [...new Set([...q.kaynaklar, ...fresh])].slice(-10);
  const measured = from.proposal.kaynakTuru === "olcum" || q.kaynakTuru === "olcum";
  // A paraphrase counted here is a second source like any repeat: it passes the same AYAS evidence gate, so a merged
  // want reaches AYAS ÖNERİYOR exactly as an identical repeat would (it used to show only "N ÜRETİMDE").
  const reviewInput = { beyin: q.beyin, baslik: q.baslik, neden: q.neden.trim().length >= 20 ? q.neden : from.proposal.neden, kaynakTuru: measured ? "olcum" as const : q.kaynakTuru };
  const ayasOneriyor = q.ayasOneriyor ?? ayasEvidenceGateForDevelopment(reviewInput, sayi, kaynaklar.length);
  await writeProposal(root.file, { ...q, sayi, kaynaklar, ...(measured ? { kaynakTuru: "olcum" as const } : {}), ...(ayasOneriyor ? { ayasOneriyor } : {}) });
  const merged: DevProposal = { ...from.proposal, durum: "birlesti", birlesti: { hedef: q.id, benzerlik: Math.round(benzerlik * 1000) / 1000, tarih: now.toISOString() } };
  await writeProposal(from.file, merged);
  return merged;
}

/** The owner's decision on a proposal (the Gelişim Merkezi's buttons or `gelisim.ts onayla|reddet`). Nothing is built here. */
export async function decideProposal(workRoot: string, id: string, durum: "onaylandi" | "reddedildi", not?: string, now = new Date()): Promise<DevProposal> {
  const hit = (await listProposals(workRoot)).find((x) => x.proposal.id === id);
  if (!hit) throw new Error(`V3_PROPOSAL_NOT_FOUND: ${id}`);
  if (hit.proposal.durum !== "bekliyor") throw new Error(`V3_PROPOSAL_DECIDED: ${id} zaten "${hit.proposal.durum}"`);
  const next: DevProposal = { ...hit.proposal, durum, karar: { tarih: now.toISOString(), ...(not?.trim() ? { not: not.trim().slice(0, 300) } : {}) } };
  await writeProposal(hit.file, next);
  return next;
}

/** The evidence gate's source label (ayasEvidenceGateForDevelopment): "AYAS kanıt filtresi · <brain>". */
export const BRAIN_PROPOSAL_SOURCE_PREFIX = "AYAS kanıt filtresi";

/** Grace period: the same switch and default as the Gelişim Merkezi's (AYAS_GRACE_AUTO_APPROVE[_MS], min 60 s). */
export function brainProposalGraceMs(env: Readonly<Record<string, string | undefined>>): number | null {
  if (env.AYAS_GRACE_AUTO_APPROVE === "0") return null;
  const raw = Number(env.AYAS_GRACE_AUTO_APPROVE_MS ?? 300_000);
  return Math.max(60_000, Number.isFinite(raw) ? raw : 300_000);
}

/** At most this many brain proposals approved in one pass (the developer builds one at a time anyway). */
export const MAX_BRAIN_GRACE_APPROVALS = 3;

const BRAIN_GRACE_HARM =
  "Bu otomatik filtre değişikliğin gerçek etkisini veya tüm yan etkilerini değerlendirmez. Onaydan sonra geliştirici onu ayrı bir kopyada yapar; diff, testler ve kod hattının yasakları geçmeden uygulanmaz, uygulama da ayrıca 5 dakika bekler ve reddedilebilir.";

/** Whether a waiting proposal is one of the Atölye brains' own (not Bekçi's, the technology watch's, a skill or the channel analyst's, which keep their own rules). */
function isBrainProposal(p: DevProposal): boolean {
  if (!needsOwner(p) || p.kaynakTuru === "istek") return false;
  return !p.ayasOneriyor || p.ayasOneriyor.kaynak.startsWith(BRAIN_PROPOSAL_SOURCE_PREFIX);
}

/**
 * The Atölye brains' proposals get the same grace as AYAS ÖNERİYOR (owner, 4 Dec 2026: "atölye beyinlerine ... orayada
 * otomatik onay verelim Ayas öneriyordaki gibi"). A proposal put before the owner first gets its deadline (now + grace,
 * shown on the card: "Reddetmezsen … kendiliğinden onaylanır"), so turning this on gives every card its full wait; once
 * the deadline passes with no REDDET (a rejection changes the state, so it is never overridden) it is approved into the
 * development queue. Nothing is built or applied here: the developer, the code lane's refusals and tests, and the
 * build's own 5-minute grace still follow. Off (AYAS_GRACE_AUTO_APPROVE=0): the deadlines go back to "kapalı".
 */
export async function graceApproveBrainProposals(workRoot: string, env: Readonly<Record<string, string | undefined>>, now = new Date()): Promise<{ readonly approved: readonly string[]; readonly scheduled: readonly string[] }> {
  const grace = brainProposalGraceMs(env);
  const approved: string[] = [];
  const scheduled: string[] = [];
  for (const { file, proposal: p } of await listProposals(workRoot)) {
    if (p.durum !== "bekliyor" || !isBrainProposal(p)) continue;
    const deadline = Date.parse(p.ayasOneriyor?.otomatikOnay ?? "");
    if (grace === null) {
      if (Number.isFinite(deadline)) await writeProposal(file, { ...p, ayasOneriyor: { ...p.ayasOneriyor!, otomatikOnay: "kapalı" } });
      continue;
    }
    if (!Number.isFinite(deadline)) {
      const base = p.ayasOneriyor ?? {
        kaynak: `${BRAIN_PROPOSAL_SOURCE_PREFIX} · ${MEMBER_NAMES[p.beyin] ?? p.beyin}`,
        yarar: `${p.kaynakTuru === "olcum" ? "Ölçülmüş bulgu" : `${p.sayi} üretimde tekrarlanan fikir`}: ${p.baslik.replace(/\s+/g, " ").trim().slice(0, 150)}`.slice(0, 600),
      };
      await writeProposal(file, { ...p, ayasOneriyor: { ...base, zarar: BRAIN_GRACE_HARM, otomatikOnay: new Date(now.getTime() + grace).toISOString() } });
      scheduled.push(p.id);
      continue;
    }
    if (now.getTime() < deadline || approved.length >= MAX_BRAIN_GRACE_APPROVALS) continue;
    await decideProposal(workRoot, p.id, "onaylandi", `Atölye beyni önerisi; AYAS önerdi, sahip ${Math.round(grace / 60_000)} dakikada itiraz etmedi`, now);
    approved.push(p.id);
  }
  return { approved, scheduled };
}

/** Open owner requests at most (queued or being built), so a slip of the hand cannot fill the evening. */
export const MAX_OPEN_REQUESTS = 5;

/**
 * The owner's own development request (Gelişim Merkezi, owner decision 2026-11-09: "ayas tamamen otomatik çalışacak"):
 * a main-AYAS job straight into the development queue, already approved since the owner wrote it. The developer builds
 * it in the evening like any approved job; the finished change still waits for the owner's "ONAYLA VE UYGULA".
 */
export async function requestDevelopment(workRoot: string, metin: string, now = new Date()): Promise<DevProposal> {
  const text = String(metin ?? "").replace(/\r\n/g, "\n").trim();
  if (text.length < 10) throw new Error("V3_REQUEST_TOO_SHORT");
  const all = await listProposals(workRoot);
  if (all.filter((x) => x.proposal.kaynakTuru === "istek" && (x.proposal.durum === "onaylandi" || x.proposal.durum === "yapiliyor")).length >= MAX_OPEN_REQUESTS) throw new Error("V3_REQUEST_LIMIT");
  const firstLine = text.split("\n")[0]!.trim();
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "");
  const id = `${stamp}-istek-${all.length + 1}`;
  const p: DevProposal = {
    id, tarih: now.toISOString(), beyin: "sef", baslik: firstLine.length > 120 ? `${firstLine.slice(0, 117)}…` : firstLine, neden: text.slice(0, 2_000),
    kaynaklar: ["owner isteği"], sayi: 1, kaynakTuru: "istek", kapsam: "ayas", durum: "onaylandi", karar: { tarih: now.toISOString(), not: "owner'ın kendi isteği" },
  };
  await writeProposal(path.join(proposalDir(workRoot), `${id}.json`), p);
  return p;
}

/** The owner's REDDET on a ready build: the job closes, its branch stays for a look. Nothing is applied. */
export async function rejectBuild(workRoot: string, id: string, now = new Date()): Promise<DevProposal> {
  const hit = (await listProposals(workRoot)).find((x) => x.proposal.id === id);
  if (!hit) throw new Error(`V3_PROPOSAL_NOT_FOUND: ${id}`);
  if (hit.proposal.durum !== "hazir") throw new Error(`V3_BUILD_NOT_READY: ${id} "${hit.proposal.durum}"`);
  if (hit.proposal.is?.uygulama?.durum === "sirada" || hit.proposal.is?.uygulama?.durum === "uygulaniyor") throw new Error(`V3_BUILD_APPLYING: ${id}`);
  const tarih = now.toISOString();
  const next: DevProposal = { ...hit.proposal, durum: "reddedildi", karar: { ...(hit.proposal.karar ?? {}), tarih }, ...(hit.proposal.is ? { is: { ...hit.proposal.is, uygulama: { durum: "reddedildi", tarih } } } : {}) };
  await writeProposal(hit.file, next);
  return next;
}

/** The executor's outcome of an "ONAYLA VE UYGULA" (AyasCodeChangeApplyRunner), as the code lane names it. */
export interface CodeApplyOutcome {
  readonly status: "QUEUED" | "RUNNING" | "COMPLETED" | "STALE" | "REFUSED" | "FAILED" | "ROLLED_BACK" | "RECOVERY_REQUIRED" | "ABANDONED";
  readonly commitSha?: string;
  readonly reasons: readonly string[];
}

/**
 * Writes what the owner's click did into the job: applied → yapildi; stale (the code moved under the build) → back in
 * the queue to be built again on the new code; refused (the build was not what the owner approved) → yapilamadi; a
 * failed or interrupted apply leaves it hazir with the reason, so the owner may click again.
 */
export async function recordCodeApply(workRoot: string, id: string, outcome: CodeApplyOutcome, now = new Date()): Promise<DevProposal> {
  return updateProposal(workRoot, id, (p) => {
    const tarih = now.toISOString();
    const neden = outcome.reasons.join(" | ").slice(0, 400) || undefined;
    const job = p.is ?? { deneme: 0, baslangic: tarih };
    const mark = (durum: NonNullable<DevJob["uygulama"]>["durum"]) => ({ ...job, uygulama: { durum, tarih, ...(outcome.commitSha ? { commit: outcome.commitSha } : {}), ...(neden ? { neden } : {}) } });
    // A job decided elsewhere meanwhile (a development session applied or closed it) keeps its state; only the note changes.
    const ready = p.durum === "hazir";
    switch (outcome.status) {
      case "QUEUED": return { ...p, is: mark("sirada") };
      case "RUNNING": return { ...p, is: mark("uygulaniyor") };
      case "COMPLETED": return ready ? { ...p, durum: "yapildi", is: mark("uygulandi") } : { ...p, is: mark("uygulandi") };
      case "STALE": return ready ? { ...p, durum: "onaylandi", is: { ...mark("bayat"), sorunlar: [`kod yapıdan sonra değişti, yeniden yapılacak: ${neden ?? ""}`.slice(0, 400)] } } : { ...p, is: mark("bayat") };
      case "REFUSED": return ready ? { ...p, durum: "yapilamadi", is: { ...mark("basarisiz"), sorunlar: [`uygulanmadı: ${neden ?? ""}`.slice(0, 400)], bitis: tarih } } : { ...p, is: mark("basarisiz") };
      case "RECOVERY_REQUIRED": return { ...p, is: mark("kurtarma") };
      default: return { ...p, is: mark("basarisiz") };
    }
  });
}

/**
 * The code wants of one production's report: the manager's development proposals and the findings that only code
 * can fix ("kod"); a finding about one repair the repair brain made up itself is left out (it is not a want).
 */
export function wantsOf(report: { readonly sef?: { readonly gelistirmeler?: readonly { readonly baslik?: string; readonly neden?: string; readonly beyin?: BrainId }[] } | null; readonly bulgular?: readonly Finding[] }): { beyin: BrainId; baslik: string; neden: string; kaynakTuru: "olcum" | "fikir" }[] {
  // A chief idea without a reason still says what it wants: its title stands in, so the evidence gate can surface it
  // once it recurs (an empty reason used to keep it out of AYAS ÖNERİYOR for good).
  const chief = (report.sef?.gelistirmeler ?? []).flatMap((g) => (g?.baslik ? [{ beyin: isBrainId(g.beyin) ? g.beyin : ("sef" as BrainId), baslik: g.baslik, neden: g.neden?.trim() || `Yapım şefinin üretim raporundaki önerisi: ${g.baslik}`, kaynakTuru: "fikir" as const }] : []));
  const code = (report.bulgular ?? []).filter((f) => f.tur === "kod" && f.beyin !== "onarim").map((f) => ({ beyin: f.beyin, baslik: f.baslik, neden: `${f.ayrinti}${f.oneri ? ` → ${f.oneri}` : ""}`, kaynakTuru: "olcum" as const }));
  // A quality-gate area under target is one video's data; the same area under target in two productions is a want
  // only code can meet. Counted as an idea under a score-free title, the evidence gate surfaces it at the second one.
  const gateAreas = (report.bulgular ?? []).flatMap((f) => {
    const m = f.tur === "veri" && f.yer === "kalite kapısı" ? /^kalite kapısı: (.+?) \d+(?:\.\d+)?\/10/.exec(f.baslik) : null;
    return m ? [{ beyin: f.beyin, baslik: `Kalite kapısında ${m[1]} alanı hedefin altında kalıyor`, neden: `Kalite kapısı ölçümü: ${f.baslik}. ${f.ayrinti}`.slice(0, 600), kaynakTuru: "fikir" as const }] : [];
  });
  return [...chief, ...code, ...gateAreas];
}

/**
 * Turns one production report's code wants into proposals, once per report (the production does it as it delivers;
 * the idle loop catches reports delivered before). Returns how many were new and how many repeated an earlier want.
 */
export async function harvestReport(workRoot: string, reportFile: string, kaynak: string): Promise<{ yeni: number; tekrar: number } | undefined> {
  const seenFile = path.join(improvementDir(workRoot), "toplanan-raporlar.json");
  const seen: string[] = existsSync(seenFile) ? (JSON.parse(await fs.readFile(seenFile, "utf8")) as string[]) : [];
  // (Never lower-cased: "İ" in D:\ÜRETİM lower-cases to two characters.)
  const key = path.resolve(reportFile);
  if (seen.includes(key) || !existsSync(reportFile)) return undefined;
  const wants = wantsOf(JSON.parse(await fs.readFile(reportFile, "utf8")) as Parameters<typeof wantsOf>[0]);
  let yeni = 0, tekrar = 0;
  for (const w of wants) {
    if ((await proposeDevelopment(workRoot, { ...w, kaynak })) === "yeni") yeni++;
    else tekrar++;
  }
  await fs.mkdir(improvementDir(workRoot), { recursive: true });
  await fs.writeFile(`${seenFile}.tmp`, JSON.stringify([...seen, key].slice(-500)));
  await fs.rename(`${seenFile}.tmp`, seenFile);
  return { yeni, tekrar };
}

/**
 * A brain's own prompt additions and settings, each tried before it is kept: "deneniyor" while its exam runs,
 * "kalici" when the exam measured it better, "geri_alindi" when not (never tried again).
 */
export interface PromptAddition {
  readonly metin: string;
  readonly tarih: string;
  durum: "deneniyor" | "kalici" | "geri_alindi";
  /** The exam's balanced accuracy (%) without and with it. */
  olcumOnce?: number;
  olcumSonra?: number;
  readonly neden?: string;
}

export interface BrainTuning {
  readonly ekler: Partial<Record<BrainId, PromptAddition[]>>;
  /** Settings the brain chose by measure (only the allowed keys of TUNABLE_SETTINGS). */
  readonly ayarlar: Partial<Record<BrainId, Record<string, boolean>>>;
  readonly ayarGecmisi: readonly { readonly tarih: string; readonly beyin: BrainId; readonly anahtar: string; readonly deger: boolean; readonly once: number; readonly sonra: number; readonly kalici: boolean }[];
}

/** What a brain may change of itself; anything else is a code proposal. */
export const TUNABLE_SETTINGS: Readonly<Partial<Record<BrainId, readonly string[]>>> = { kalite: ["ornekler", "sabit"] };

/** How many exam runs each side of the steady-judge trial gets, and how often that trial is repeated. */
export const STEADY_TRIAL_RUNS = 3;
export const STEADY_TRIAL_EVERY_DAYS = 7;

/**
 * The steady judge's trial (owner's rule, 2 Nov 2026: "kept if accuracy does not drop, taken back if it does"): three
 * runs each way; kept when its mean is not below the noisy judge's mean. Its own runs should agree (it has no chance);
 * when they do not, the seed is not honoured and it is not kept.
 */
export function steadyVerdict(base: readonly number[], steady: readonly number[]): { readonly once: number; readonly sonra: number; readonly kalici: boolean; readonly tutarli: boolean } {
  const mean = (xs: readonly number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length));
  const tutarli = steady.length > 0 && Math.max(...steady) - Math.min(...steady) === 0;
  const once = mean(base), sonra = mean(steady);
  return { once, sonra, tutarli, kalici: base.length >= STEADY_TRIAL_RUNS && steady.length >= STEADY_TRIAL_RUNS && tutarli && sonra >= once };
}

/** Whether a setting was tried within the last `days` (its trial is not repeated sooner). */
export function settingTriedWithin(t: BrainTuning, beyin: BrainId, key: string, days: number, now = Date.now()): boolean {
  return t.ayarGecmisi.some((h) => h.beyin === beyin && h.anahtar === key && now - Date.parse(h.tarih) < days * 86_400_000);
}

/**
 * How often the quality brain's "show example frames" setting is tried again. Until 11 Nov 2026 every tuning cycle
 * flipped it and measured a whole exam: four trials in nine days, each %63 against a base of %69–90, each taken back —
 * an exam's worth of GPU a cycle for an answer already known. A month on, the model or the exam may have changed.
 */
export const EXAMPLES_TRIAL_EVERY_DAYS = 30;

/** Whether the examples setting is due for a trial (never tried, or not within EXAMPLES_TRIAL_EVERY_DAYS). */
export function examplesTrialDue(t: BrainTuning, now = Date.now()): boolean {
  return !settingTriedWithin(t, "kalite", "ornekler", EXAMPLES_TRIAL_EVERY_DAYS, now);
}

/** At most this many kept prompt additions per brain (the oldest goes when a new one is kept). */
export const MAX_ADDITIONS = 5;
/** An addition or setting is kept only when it raises the exam's balanced accuracy by at least this many points. */
export const MIN_GAIN = 5;

const tuningFile = (workRoot: string) => path.join(improvementDir(workRoot), "beyin-ayarlari.json");

export async function readTuning(workRoot: string): Promise<BrainTuning> {
  try {
    const t = JSON.parse(await fs.readFile(tuningFile(workRoot), "utf8")) as Partial<BrainTuning>;
    return { ekler: t.ekler ?? {}, ayarlar: t.ayarlar ?? {}, ayarGecmisi: t.ayarGecmisi ?? [] };
  } catch {
    return { ekler: {}, ayarlar: {}, ayarGecmisi: [] };
  }
}

export async function writeTuning(workRoot: string, t: BrainTuning): Promise<void> {
  await fs.mkdir(improvementDir(workRoot), { recursive: true });
  await fs.writeFile(`${tuningFile(workRoot)}.tmp`, `${JSON.stringify(t, null, 2)}\n`);
  await fs.rename(`${tuningFile(workRoot)}.tmp`, tuningFile(workRoot));
}

/** A brain's kept prompt additions (production and exam read them with the owner's rules). */
export async function activeAdditions(workRoot: string, beyin: BrainId): Promise<string[]> {
  return ((await readTuning(workRoot)).ekler[beyin] ?? []).filter((a) => a.durum === "kalici").map((a) => a.metin);
}

/** A setting the brain chose by measure, if any (the environment still overrides it where the code reads both). */
export async function tunedSetting(workRoot: string, beyin: BrainId, key: string): Promise<boolean | undefined> {
  return (await readTuning(workRoot)).ayarlar[beyin]?.[key];
}

/** Whether an addition was already tried (kept or taken back): the same text is never tried twice. */
export function triedBefore(t: BrainTuning, beyin: BrainId, metin: string): boolean {
  return (t.ekler[beyin] ?? []).some((a) => overlap(a.metin, metin) >= 0.7);
}

/**
 * Whether a change measured better beyond the exam's own noise: the same quality exam gave 90 % and 73 % a few
 * minutes apart (2 Nov 2026; one of its 8 answers moves the balanced score by ~12 points). With one run each a change
 * is kept on no evidence; a promising change is measured twice, and kept only when both of its runs beat both runs
 * without it and the means differ by MIN_GAIN.
 */
export function confirmedGain(base: readonly number[], cand: readonly number[]): { readonly once: number; readonly sonra: number; readonly kalici: boolean } {
  const mean = (xs: readonly number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length));
  const once = mean(base), sonra = mean(cand);
  return { once, sonra, kalici: base.length >= 2 && cand.length >= 2 && sonra - once >= MIN_GAIN && Math.min(...cand) > Math.max(...base) };
}

/** The exam's verdict on a tried addition: kept with at least MIN_GAIN points more (or as `keep` says), taken back otherwise. */
export function settleAddition(t: BrainTuning, beyin: BrainId, add: Omit<PromptAddition, "durum" | "olcumOnce" | "olcumSonra">, once: number, sonra: number, keep = sonra - once >= MIN_GAIN): BrainTuning {
  const tried: PromptAddition = { ...add, durum: keep ? "kalici" : "geri_alindi", olcumOnce: once, olcumSonra: sonra };
  const list = [...(t.ekler[beyin] ?? []), tried];
  const kept = list.filter((a) => a.durum === "kalici");
  // Too many kept: the oldest kept one is taken back (its text stays in the list, so it is not tried again).
  const trimmed = kept.length > MAX_ADDITIONS ? list.map((a) => (a === kept[0] ? { ...a, durum: "geri_alindi" as const } : a)) : list;
  return { ...t, ekler: { ...t.ekler, [beyin]: trimmed } };
}

export function settleSetting(t: BrainTuning, beyin: BrainId, key: string, value: boolean, once: number, sonra: number, now = new Date(), keep = sonra - once >= MIN_GAIN): BrainTuning {
  if (!TUNABLE_SETTINGS[beyin]?.includes(key)) throw new Error(`V3_SETTING_NOT_TUNABLE: ${beyin}.${key}`);
  return {
    ...t,
    ayarlar: keep ? { ...t.ayarlar, [beyin]: { ...(t.ayarlar[beyin] ?? {}), [key]: value } } : t.ayarlar,
    ayarGecmisi: [...t.ayarGecmisi, { tarih: now.toISOString(), beyin, anahtar: key, deger: value, once, sonra, kalici: keep }].slice(-50),
  };
}

/** The tuner's prompt: one short rule for the quality judge from the exam's wrong answers. */
export function additionPrompt(wrong: readonly { readonly tur: string; readonly kusurlu: boolean; readonly beklenen: string; readonly cevap: string }[], current: readonly string[], tried: readonly string[]): string {
  return `You tune the instructions of a vision model that checks frames of animated history videos for faults. In its exam it judged these frames wrongly:
${wrong.map((w) => `- a ${w.tur} frame that is ${w.kusurlu ? `FAULTY (${w.beklenen})` : `CLEAN (${w.beklenen})`}; the model said: ${w.cevap}`).join("\n")}
Its current extra rules: ${current.length ? current.map((r) => `"${r}"`).join("; ") : "none"}.
Rules tried before that did not help (do not repeat them): ${tried.length ? tried.map((r) => `"${r}"`).join("; ") : "none"}.
Write ONE new short rule (at most 200 characters, English) that would help the model judge such frames correctly, general enough for any video (never name a person, place or episode). Return ONLY JSON: {"kural": "...", "neden": "<one Turkish sentence>"}`;
}

/** The cycle as a Turkish summary line (AYAS's inbox, the Gelişim Merkezi). */
export function cycleLine(c: CycleRecord): string {
  const done = c.gorevler.filter((t) => t.sonuc !== "atlandi");
  return `${done.length ? done.map((t) => `${TASK_NAMES[t.gorev]}: ${t.ayrinti}`).join(" · ") : "yapılacak iş yoktu"}${c.durdu ? ` (durdu: ${c.durdu})` : ""}`;
}
