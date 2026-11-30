import { createHash } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { SKILL_ID, type SkillMeta, splitSkill, validateSkill } from "./SkillValidator";

/**
 * Where the Beceri agent's skills live and how they are read back (owner-approved design, 30 Nov 2026). Only
 * `node:fs`, `node:path` and `node:crypto` are imported, on purpose: the live server may one day read skills, and the
 * action firewall keeps processes, the network and the brains' memory out of this file (the writing of lessons into the
 * brains is SkillApply's, in the watcher's process).
 *
 *   <workRoot>/_kutuphane/beceri/taslak/<id>/{SKILL.md,kaynak.json}   drafts waiting for the owner
 *   <workRoot>/_kutuphane/beceri/aktif/<id>/…                         approved, in trial or kept
 *   <workRoot>/_kutuphane/beceri/emekli/<id>/…                        rejected or rolled back
 *   <workRoot>/_kutuphane/beceri/kayit.jsonl                          the append-only state log
 *
 * Never inside the repository. A skill counts as active only while its files still hash to what the owner approved:
 * a SKILL.md or kaynak.json changed afterwards by anyone is skipped, never read.
 */
export type SkillDurum = "taslak" | "onaylandi" | "reddedildi" | "deneme" | "kalici" | "geri_alindi";
export type SkillKlasor = "taslak" | "aktif" | "emekli";

export interface SkillLogEntry {
  readonly tarih: string;
  readonly id: string;
  readonly durum: SkillDurum;
  readonly neden?: string;
  /** sha256 of the SKILL.md and kaynak.json the owner approved (on `onaylandi`). */
  readonly onayHash?: string;
  /** On `taslak`: the topic, its keywords and the case ids it came from (how a later cluster is told to be the same). */
  readonly konu?: string;
  readonly kume?: readonly string[];
  readonly vakalar?: readonly string[];
  /** On `kalici` / `geri_alindi` decided by the trial: the counts the decision stood on. */
  readonly olcum?: { readonly once: number; readonly sonra: number; readonly gun: number };
}

export interface StoredSkill {
  readonly id: string;
  readonly klasor: SkillKlasor;
  readonly skillMd: string;
  readonly meta: SkillMeta;
  readonly hash: string;
}

/** An approved skill that still hashes to what the owner approved. */
export interface ActiveSkill extends StoredSkill {
  readonly durum: "deneme" | "kalici";
  /** When the trial began (the `deneme` entry). */
  readonly deneme: string;
}

export const beceriDir = (workRoot: string): string => path.join(workRoot, "_kutuphane", "beceri");
const logFile = (workRoot: string) => path.join(beceriDir(workRoot), "kayit.jsonl");

/** A skill's folder; the id is checked so a crafted id can never leave the skills folder. */
export function skillDir(workRoot: string, klasor: SkillKlasor, id: string): string {
  if (!SKILL_ID.test(id)) throw new Error(`geçersiz beceri kimliği: "${id.slice(0, 60)}" (küçük harf, rakam ve tire)`);
  return path.join(beceriDir(workRoot), klasor, id);
}

export const contentHash = (skillMd: string, metaJson: string): string => createHash("sha256").update(skillMd).update("\n--kaynak.json--\n").update(metaJson).digest("hex");

async function writeAtomic(file: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, text);
  await fs.rename(`${file}.tmp`, file);
}

/** The state log in order (a corrupt line is skipped: the log is only ever appended to). */
export async function readLog(workRoot: string): Promise<SkillLogEntry[]> {
  if (!existsSync(logFile(workRoot))) return [];
  return (await fs.readFile(logFile(workRoot), "utf8")).split(/\r?\n/).filter(Boolean).flatMap((l) => {
    try {
      const e = JSON.parse(l) as SkillLogEntry;
      return e && typeof e.id === "string" && typeof e.durum === "string" ? [e] : [];
    } catch {
      return [];
    }
  });
}

export async function appendLog(workRoot: string, e: Omit<SkillLogEntry, "tarih">, now = new Date()): Promise<void> {
  await fs.mkdir(beceriDir(workRoot), { recursive: true });
  await fs.appendFile(logFile(workRoot), `${JSON.stringify({ tarih: now.toISOString(), ...e })}\n`);
}

/** Where each skill stands: its latest state, plus the `taslak` entry that named its topic. */
export function skillStates(log: readonly SkillLogEntry[]): Map<string, { readonly durum: SkillDurum; readonly son: SkillLogEntry; readonly taslak?: SkillLogEntry }> {
  const out = new Map<string, { durum: SkillDurum; son: SkillLogEntry; taslak?: SkillLogEntry }>();
  for (const e of log) {
    const cur = out.get(e.id);
    out.set(e.id, { durum: e.durum, son: e, ...(e.durum === "taslak" ? { taslak: e } : cur?.taslak ? { taslak: cur.taslak } : {}) });
  }
  return out;
}

/** Reads one skill's files; undefined when the folder is absent, an Error when the files are unreadable. */
export async function readStored(workRoot: string, klasor: SkillKlasor, id: string): Promise<StoredSkill | undefined> {
  const dir = skillDir(workRoot, klasor, id);
  if (!existsSync(path.join(dir, "SKILL.md")) || !existsSync(path.join(dir, "kaynak.json"))) return undefined;
  const skillMd = await fs.readFile(path.join(dir, "SKILL.md"), "utf8");
  const metaJson = await fs.readFile(path.join(dir, "kaynak.json"), "utf8");
  let meta: SkillMeta;
  try {
    meta = JSON.parse(metaJson) as SkillMeta;
  } catch (e) {
    throw new Error(`${id}: kaynak.json okunamadı (${(e as Error).message.slice(0, 80)})`);
  }
  if (meta.id !== id) throw new Error(`${id}: kaynak.json başka bir beceriyi gösteriyor`);
  return { id, klasor, skillMd, meta, hash: contentHash(skillMd, metaJson) };
}

async function ids(workRoot: string, klasor: SkillKlasor): Promise<string[]> {
  const dir = path.join(beceriDir(workRoot), klasor);
  if (!existsSync(dir)) return [];
  return (await fs.readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && SKILL_ID.test(e.name)).map((e) => e.name).sort();
}

/** The drafts waiting for the owner (an unreadable one is named in `bozuk`, not hidden). */
export async function listDrafts(workRoot: string): Promise<{ readonly taslaklar: StoredSkill[]; readonly bozuk: string[] }> {
  const taslaklar: StoredSkill[] = [];
  const bozuk: string[] = [];
  for (const id of await ids(workRoot, "taslak")) {
    try {
      const s = await readStored(workRoot, "taslak", id);
      if (s) taslaklar.push(s);
    } catch (e) {
      bozuk.push((e as Error).message);
    }
  }
  return { taslaklar, bozuk };
}

/**
 * The approved skills that may be used: state `deneme` or `kalici`, files still hashing to the owner's `onayHash`, and
 * still passing the validator. Anything else (a changed file, no approval entry, a failed check) goes to `atlanan` with
 * its reason and is never read further.
 */
export async function readActive(workRoot: string): Promise<{ readonly aktif: ActiveSkill[]; readonly atlanan: { readonly id: string; readonly neden: string }[] }> {
  const log = await readLog(workRoot);
  const states = skillStates(log);
  const aktif: ActiveSkill[] = [];
  const atlanan: { id: string; neden: string }[] = [];
  for (const id of await ids(workRoot, "aktif")) {
    const st = states.get(id);
    if (!st || (st.durum !== "deneme" && st.durum !== "kalici")) {
      atlanan.push({ id, neden: `kayıtta etkin değil (${st?.durum ?? "kayıt yok"})` });
      continue;
    }
    const approved = [...log].reverse().find((e) => e.id === id && e.durum === "onaylandi");
    const started = [...log].reverse().find((e) => e.id === id && e.durum === "deneme");
    try {
      const s = await readStored(workRoot, "aktif", id);
      if (!s) atlanan.push({ id, neden: "dosyalar eksik" });
      else if (!approved?.onayHash || approved.onayHash !== s.hash) atlanan.push({ id, neden: "onaylanan özetle uyuşmuyor (dosya değiştirilmiş)" });
      else {
        const problems = validateSkill(s.skillMd, s.meta);
        if (problems.length) atlanan.push({ id, neden: `doğrulayıcı reddetti: ${problems[0]}` });
        else aktif.push({ ...s, durum: st.durum, deneme: started?.tarih ?? approved.tarih });
      }
    } catch (e) {
      atlanan.push({ id, neden: (e as Error).message.slice(0, 160) });
    }
  }
  return { aktif, atlanan };
}

/** Writes a new draft and its `taslak` log entry; never over an id that exists in any folder or in the log. */
export async function writeDraft(workRoot: string, skillMd: string, meta: SkillMeta, extra: { readonly vakalar: readonly string[] }, now = new Date()): Promise<void> {
  const taken = (await readLog(workRoot)).some((e) => e.id === meta.id) || (["taslak", "aktif", "emekli"] as const).some((k) => existsSync(skillDir(workRoot, k, meta.id)));
  if (taken) throw new Error(`${meta.id}: bu kimlik zaten var`);
  const dir = skillDir(workRoot, "taslak", meta.id);
  await writeAtomic(path.join(dir, "SKILL.md"), skillMd);
  await writeAtomic(path.join(dir, "kaynak.json"), `${JSON.stringify(meta, null, 2)}\n`);
  await appendLog(workRoot, { id: meta.id, durum: "taslak", konu: meta.konu, kume: meta.kume, vakalar: extra.vakalar }, now);
}

/**
 * The owner's approval of a draft: checked by the validator against the case library (`knownCaseIds`), hashed, moved to
 * `aktif`, and logged `onaylandi` then `deneme` (the 14-day trial starts). Throws with every problem when it is refused.
 */
export async function approveDraft(workRoot: string, id: string, opts: { readonly knownCaseIds: ReadonlySet<string>; readonly now?: Date }): Promise<{ readonly hash: string; readonly skill: StoredSkill }> {
  const s = await readStored(workRoot, "taslak", id);
  if (!s) throw new Error(`${id}: taslak yok`);
  const state = skillStates(await readLog(workRoot)).get(id);
  if (state?.durum !== "taslak") throw new Error(`${id}: durumu "${state?.durum ?? "kayıt yok"}", taslak değil`);
  const problems = validateSkill(s.skillMd, s.meta, { knownCaseIds: opts.knownCaseIds });
  if (problems.length) throw new Error(`${id}: doğrulayıcı reddetti — ${problems.join("; ")}`);
  const target = skillDir(workRoot, "aktif", id);
  if (existsSync(target)) throw new Error(`${id}: aktif klasörde zaten var`);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.rename(skillDir(workRoot, "taslak", id), target);
  const now = opts.now ?? new Date();
  await appendLog(workRoot, { id, durum: "onaylandi", onayHash: s.hash }, now);
  await appendLog(workRoot, { id, durum: "deneme", neden: "14 günlük ölçüm başladı" }, now);
  return { hash: s.hash, skill: { ...s, klasor: "aktif" } };
}

/** Moves a skill to `emekli` and logs why (`reddedildi` for a draft, `geri_alindi` for an active one). */
export async function retireSkill(workRoot: string, id: string, from: "taslak" | "aktif", durum: "reddedildi" | "geri_alindi", extra: { readonly neden?: string; readonly olcum?: SkillLogEntry["olcum"] } = {}, now = new Date()): Promise<void> {
  const source = skillDir(workRoot, from, id);
  if (!existsSync(source)) throw new Error(`${id}: ${from} klasöründe yok`);
  let target = skillDir(workRoot, "emekli", id);
  if (existsSync(target)) target = `${target}-${now.toISOString().replace(/\D/g, "").slice(0, 14)}`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.rename(source, target);
  await appendLog(workRoot, { id, durum, ...(extra.neden ? { neden: extra.neden.slice(0, 300) } : {}), ...(extra.olcum ? { olcum: extra.olcum } : {}) }, now);
}

const foldText = (s: string) => s.replace(/ı/g, "i").replace(/İ/g, "I").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** How many of a skill's trigger words a task text contains (Turkish letters folded, whole words). */
export function triggerHits(tetikler: readonly string[], text: string): number {
  const words = new Set(foldText(text).split(/[^a-z0-9]+/).filter(Boolean));
  return [...new Set(tetikler.map(foldText))].filter((t) => words.has(t)).length;
}

/** Hits a task needs before an active skill is handed over (one shared word is chance, two is a topic). */
export const MIN_TRIGGER_HITS = 2;

/** The active skills whose triggers the task text shows, most hits first. */
export function matchActive<T extends { readonly meta: Pick<SkillMeta, "tetikler"> }>(skills: readonly T[], text: string): T[] {
  return skills
    .map((s) => ({ s, n: triggerHits(s.meta.tetikler, text) }))
    .filter((x) => x.n >= Math.min(MIN_TRIGGER_HITS, x.s.meta.tetikler.length))
    .sort((a, b) => b.n - a.n)
    .map((x) => x.s);
}

/** The rules of one active skill as a prompt line (`- [name] rule | rule`). */
export function skillLine(s: Pick<StoredSkill, "meta">): string {
  return `- [${s.meta.konu.slice(0, 80)}] ${s.meta.kurallar.join(" | ")}`;
}

/**
 * The active skills a task text calls for, as bounded prompt lines (a development job's `beceriSection`). A broken
 * skill folder is not an error here: a job must not fail for advice it could not read, so it is skipped
 * (readActive lists those, and the CLI shows them).
 */
export async function activeSkillLines(workRoot: string, text: string, max = 2): Promise<string[]> {
  const { aktif } = await readActive(workRoot);
  return matchActive(aktif, text).slice(0, max).map(skillLine);
}

/** Front matter fields of a stored skill's SKILL.md (for listings). */
export const describeSkill = (s: Pick<StoredSkill, "skillMd">) => splitSkill(s.skillMd);
