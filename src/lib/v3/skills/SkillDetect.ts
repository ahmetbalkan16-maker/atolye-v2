import { caseScore, type DevCase, similarity, taskWords } from "../council/DevBrain";
import { unsafeText } from "./SkillValidator";

/**
 * Finds what the studio keeps running into (Beceri agent, owner-approved design 30 Nov 2026): clusters of OUR OWN cases —
 * the case library written from commits' `Vaka` blocks, by hand, or derived from fix commits — that say nearly the same
 * thing again and again. Pure and free: word overlap through DevBrain.caseScore, no model, no web or research text.
 */
/** Two cases this alike (either way round) are in one cluster (single link). */
export const LINK_SCORE = 0.25;
/** A cluster becomes a candidate with this much weight (a derived case counts DERIVED_WEIGHT), commits, days. */
export const MIN_WEIGHT = 3;
export const MIN_COMMITS = 2;
export const MIN_DAYS = 2;
/** The newest case of a candidate must lie within this many days. */
export const RECENT_DAYS = 90;
export const DERIVED_WEIGHT = 0.5;
/** A cluster this much like an existing skill (its words) is already covered. */
export const COVERED_AT = 0.35;
export const MAX_PENDING = 3;
export const DRAFTS_PER_CYCLE = 1;
/** The most source cases one skill carries; a bigger cluster is split tighter or cut to its most central cases. */
export const MAX_CLUSTER = 12;
export const KEYWORDS = 12;
const DAY_MS = 86_400_000;

/** The words a case is compared by (the same fields DevBrain.caseScore reads). */
export const caseText = (c: DevCase): string => [c.konu, c.belirti, c.neden, c.yakala, c.cozum].filter(Boolean).join(" ");

/** How alike two cases are, whichever way round (caseScore is a little lower toward a derived case). */
export const pairScore = (a: DevCase, b: DevCase): number => Math.max(caseScore(caseText(a), b), caseScore(caseText(b), a));

/** The commit a case came from (a hand case has none). */
export const caseCommit = (c: DevCase): string | undefined => c.commit ?? (c.kaynak === "el" ? undefined : c.id.split("#")[0]);

export interface SkillCandidate {
  /** The id a draft would get. */
  readonly id: string;
  readonly konu: string;
  readonly kume: readonly string[];
  readonly tetikler: readonly string[];
  readonly vakalar: readonly DevCase[];
  readonly agirlik: number;
  readonly commits: number;
  readonly gunler: number;
  /** Date of the newest case. */
  readonly son: string;
  readonly beyinler: readonly string[];
}

/** Single-link clusters of cases whose pair score reaches `min`. */
export function clusterCases(cases: readonly DevCase[], min = LINK_SCORE): DevCase[][] {
  const parent = cases.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < cases.length; i++) for (let j = i + 1; j < cases.length; j++) if (find(i) !== find(j) && pairScore(cases[i]!, cases[j]!) >= min) parent[find(i)] = find(j);
  const groups = new Map<number, DevCase[]>();
  cases.forEach((c, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), c]));
  return [...groups.values()];
}

/** A cluster of more than MAX_CLUSTER cases is a blob: clustered again tighter, and cut to its most central cases at the end. */
function tighten(group: DevCase[], min: number): DevCase[][] {
  if (group.length <= MAX_CLUSTER) return [group];
  if (min >= 0.8) {
    const degree = (c: DevCase) => group.reduce((n, o) => n + (o !== c ? pairScore(c, o) : 0), 0);
    return [[...group].sort((a, b) => degree(b) - degree(a) || a.id.localeCompare(b.id)).slice(0, MAX_CLUSTER)];
  }
  return clusterCases(group, min + 0.05).flatMap((g) => tighten(g, min + 0.05));
}

/** The words that mark a cluster: frequent inside it, rare in the whole library. */
export function clusterKeywords(group: readonly DevCase[], all: readonly DevCase[], n = KEYWORDS): string[] {
  const docs = (list: readonly DevCase[]) => {
    const df = new Map<string, number>();
    for (const c of list) for (const w of taskWords(caseText(c))) df.set(w, (df.get(w) ?? 0) + 1);
    return df;
  };
  const inside = docs(group), outside = docs(all);
  return [...inside.entries()]
    // A word the validator would refuse (an approval word, a command) never becomes a keyword, a trigger or part of an id.
    .filter(([w, d]) => d >= Math.min(2, group.length) && !unsafeText(w))
    .map(([w, d]) => ({ w, s: d * Math.log(1 + all.length / (outside.get(w) ?? 1)) }))
    .sort((a, b) => b.s - a.s || a.w.localeCompare(b.w))
    .slice(0, n)
    .map((x) => x.w);
}

const weightOf = (c: DevCase) => (c.kaynak === "turetilmis" ? DERIVED_WEIGHT : 1);

/** A deterministic short id for a cluster: its top words and a hash of its case ids. */
function candidateId(kume: readonly string[], group: readonly DevCase[]): string {
  let h = 5381;
  for (const ch of group.map((c) => c.id).sort().join("|")) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `${kume.slice(0, 3).join("-") || "konu"}-${h.toString(36).slice(0, 4)}`.slice(0, 60);
}

/** The brains most of a cluster's cases concern (at least two cases, or a third of them). */
function clusterBrains(group: readonly DevCase[]): string[] {
  const count = new Map<string, number>();
  for (const c of group) for (const b of new Set(c.beyinler)) count.set(b, (count.get(b) ?? 0) + 1);
  const keep = [...count.entries()].filter(([, n]) => n >= Math.min(2, group.length) && n >= group.length / 3).map(([b]) => b).sort();
  return keep.length ? keep : ["gelistirici"];
}

/** A cluster as a candidate, with the numbers the thresholds look at. */
export function describeCluster(group: readonly DevCase[], all: readonly DevCase[]): SkillCandidate {
  const kume = clusterKeywords(group, all);
  const central = [...group].sort((a, b) => group.reduce((n, o) => n + (o !== b ? pairScore(b, o) : 0), 0) - group.reduce((n, o) => n + (o !== a ? pairScore(a, o) : 0), 0) || a.id.localeCompare(b.id))[0]!;
  return {
    id: candidateId(kume, group),
    konu: central.konu.slice(0, 80),
    kume,
    tetikler: kume.slice(0, 10),
    vakalar: [...group].sort((a, b) => a.tarih.localeCompare(b.tarih)),
    agirlik: group.reduce((n, c) => n + weightOf(c), 0),
    commits: new Set(group.map(caseCommit).filter(Boolean)).size,
    gunler: new Set(group.map((c) => c.tarih.slice(0, 10))).size,
    son: group.map((c) => c.tarih).sort().at(-1) ?? "",
    beyinler: clusterBrains(group),
  };
}

/** Whether a cluster is worth a skill: enough weight, commits and days, and not all of it old. */
export function isRecurring(c: SkillCandidate, now = new Date()): boolean {
  return c.agirlik >= MIN_WEIGHT && c.commits >= MIN_COMMITS && c.gunler >= MIN_DAYS && Date.parse(c.son) >= now.getTime() - RECENT_DAYS * DAY_MS;
}

/** A skill (a repo one, an active one, a pending draft, a rejected one) as the words a cluster is compared to. */
export interface KnownSkill {
  readonly id: string;
  readonly metin: string;
}

/** The known skill a cluster's keywords are mostly the same as, if any. */
export function coveredBy(kume: readonly string[], known: readonly KnownSkill[], min = COVERED_AT): KnownSkill | undefined {
  const words = kume.join(" ");
  return known.find((k) => similarity(words, k.metin) >= min);
}

export interface DetectedCandidate {
  readonly aday: SkillCandidate;
  /** yeni: may be drafted; the others say why not. */
  readonly durum: "yeni" | "kapsanmis" | "reddedilmis" | "bekleyen_siniri" | "sira_bekliyor";
  readonly neden?: string;
}

/**
 * The candidates of a library and what becomes of each: covered by an existing skill (repo, active or pending) → none; the
 * topic of a rejected or rolled-back skill → never drafted again; at most MAX_PENDING drafts wait and DRAFTS_PER_CYCLE is
 * new per cycle (the strongest first, the newest on a tie).
 */
export function detectSkills(input: { readonly cases: readonly DevCase[]; readonly existing: readonly KnownSkill[]; readonly blocked: readonly KnownSkill[]; readonly pending: number; readonly now?: Date }): { readonly adaylar: DetectedCandidate[]; readonly yeni: SkillCandidate[] } {
  const now = input.now ?? new Date();
  const groups = clusterCases(input.cases).flatMap((g) => tighten(g, LINK_SCORE));
  const sorted = groups.map((g) => describeCluster(g, input.cases)).filter((c) => isRecurring(c, now)).sort((a, b) => b.agirlik - a.agirlik || b.son.localeCompare(a.son) || a.id.localeCompare(b.id));
  const room = Math.max(0, Math.min(DRAFTS_PER_CYCLE, MAX_PENDING - input.pending));
  const yeni: SkillCandidate[] = [];
  const adaylar = sorted.map((aday): DetectedCandidate => {
    const covered = coveredBy(aday.kume, input.existing);
    if (covered) return { aday, durum: "kapsanmis", neden: `zaten kapsanıyor: ${covered.id}` };
    const blocked = coveredBy(aday.kume, input.blocked);
    if (blocked) return { aday, durum: "reddedilmis", neden: `reddedilen/geri alınan konu: ${blocked.id}` };
    if (input.pending >= MAX_PENDING) return { aday, durum: "bekleyen_siniri", neden: `${MAX_PENDING} taslak onay bekliyor` };
    if (yeni.length >= room) return { aday, durum: "sira_bekliyor", neden: "bu döngüde en fazla 1 yeni taslak" };
    yeni.push(aday);
    return { aday, durum: "yeni" };
  });
  return { adaylar, yeni };
}

export const TRIAL_DAYS = 14;
/** Cases this alike (to any source case) are "the same problem again". */
export const TRIAL_SCORE = 0.25;
/** New similar cases in the trial that make it count as "the problem keeps coming". */
export const TRIAL_MIN_NEW = 2;

export interface TrialVerdict {
  readonly karar: "bekle" | "kalici" | "geri_alindi";
  readonly once: number;
  readonly sonra: number;
  readonly neden: string;
}

/**
 * The 14-day trial's verdict (owner-approved design): the cases like the skill's sources dated in the 14 days after it
 * went active against the same span before. Two or more new ones and no drop → the advice did not help, it is rolled back
 * (that only removes advice text); fewer, or a drop → it stays (`kalici`). Before the 14 days are over: `bekle`.
 */
export function trialVerdict(input: { readonly sources: readonly DevCase[]; readonly cases: readonly DevCase[]; readonly start: Date; readonly now?: Date; readonly days?: number }): TrialVerdict {
  const days = input.days ?? TRIAL_DAYS;
  const now = (input.now ?? new Date()).getTime();
  const start = input.start.getTime();
  if (now < start + days * DAY_MS) return { karar: "bekle", once: 0, sonra: 0, neden: `deneme ${days} gün sürer` };
  const ids = new Set(input.sources.map((c) => c.id));
  const like = (c: DevCase) => input.sources.some((s) => caseScore(caseText(s), c) >= TRIAL_SCORE || caseScore(caseText(c), s) >= TRIAL_SCORE);
  const at = (c: DevCase) => Date.parse(c.tarih);
  const sonra = input.cases.filter((c) => !ids.has(c.id) && at(c) > start && at(c) <= start + days * DAY_MS && like(c)).length;
  const once = input.cases.filter((c) => at(c) >= start - days * DAY_MS && at(c) < start && (ids.has(c.id) || like(c))).length;
  if (sonra >= TRIAL_MIN_NEW && sonra >= once) return { karar: "geri_alindi", once, sonra, neden: `deneme süresinde ${sonra} benzer yeni vaka (öncesi ${once}): rehber işe yaramadı` };
  return { karar: "kalici", once, sonra, neden: sonra < TRIAL_MIN_NEW ? `deneme süresinde yalnız ${sonra} benzer yeni vaka (öncesi ${once})` : `benzer vaka düştü: ${once} → ${sonra}` };
}
