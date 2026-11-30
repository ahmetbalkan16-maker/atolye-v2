import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { listCases } from "../council/DevBrain";
import { listSkills } from "../council/DevSkills";
import { type DevProposal, listProposals, proposalDir, updateProposal } from "../council/SelfImprovement";
import { applySkill, memoryBrains, rollbackSkill } from "./SkillApply";
import { type DetectedCandidate, detectSkills, type KnownSkill, trialVerdict } from "./SkillDetect";
import { buildDraft } from "./SkillDraft";
import { isSkillProposal, skillIdOf, skillProposal } from "./SkillProposal";
import { appendLog, approveDraft, listDrafts, readActive, readLog, retireSkill, skillStates, writeDraft } from "./SkillStore";
import type { SkillMeta } from "./SkillValidator";

/**
 * One turn of the Beceri agent (the idle cycle's task `beceri`, `scripts/v3/beceri.ts calistir`): first it settles the
 * 14-day trials that are over, then it looks for a topic of our own cases that keeps coming back and writes at most one
 * draft — and files that draft as an "AYAS ÖNERİYOR · Beceri ajanı" card in Gelişim Merkezi. It activates nothing by
 * itself: only the owner does, by the card's ONAYLA (carried out by `syncSkillDecisions` on the next idle cycle) or by
 * `beceri.ts onayla`; both end in the same state. Process side (activation and rollback write the brains' memory), so the
 * live server never imports this file. A dry run (`kuru`) writes nothing and lists the candidates.
 */
export interface SkillCycleReport {
  readonly satirlar: string[];
  /** Whether anything was written (a draft, a card, a trial verdict). */
  readonly degisti: boolean;
  readonly adaylar: DetectedCandidate[];
}

const words = (konu: string, kume: readonly string[]) => `${konu} ${kume.join(" ")}`;

/** Writes a card atomically in the proposals folder (like the channel analyst's). */
async function writeCard(workRoot: string, p: DevProposal): Promise<void> {
  const file = path.join(proposalDir(workRoot), `${p.id}.json`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, `${JSON.stringify(p, null, 2)}\n`);
  await fs.rename(`${file}.tmp`, file);
}

/**
 * Files the card of a draft unless one for that draft id exists in ANY state (so a decided card is never filed again,
 * and a rejected topic never comes back as a card). Returns the id of the new card.
 */
export async function fileSkillCard(workRoot: string, meta: SkillMeta, now = new Date()): Promise<string | undefined> {
  const all = (await listProposals(workRoot)).map((x) => x.proposal);
  if (all.some((p) => skillIdOf(p) === meta.id)) return undefined;
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "");
  const card = skillProposal(meta, `${stamp}-beceri-${all.length + 1}`, now, memoryBrains(meta)[0] ?? "sef");
  await writeCard(workRoot, card);
  return card.id;
}

/** Closes the card of a skill (whichever state it is in) with the owner-facing note; nothing when there is none. */
async function closeCard(workRoot: string, id: string, durum: DevProposal["durum"], not: string, now: Date): Promise<boolean> {
  const hit = (await listProposals(workRoot)).find((x) => skillIdOf(x.proposal) === id);
  if (!hit) return false;
  await updateProposal(workRoot, hit.proposal.id, (p) => ({ ...p, durum, karar: { tarih: now.toISOString(), not: not.slice(0, 300) } }));
  return true;
}

/**
 * The owner's approval of a draft (the CLI's `onayla`, or the card's ONAYLA through syncSkillDecisions): the validator
 * checks it against the case library, its files are hashed and moved to `aktif`, the 14-day trial starts, and its rules go
 * into the brains' memory. A failure while writing the memory takes the skill out again and is thrown. The card closes `yapildi`.
 */
export async function approveSkill(workRoot: string, id: string, now = new Date()): Promise<{ readonly dersler: number; readonly meta: SkillMeta }> {
  const known = new Set((await listCases(workRoot)).map((c) => c.id));
  const { skill } = await approveDraft(workRoot, id, { knownCaseIds: known, now });
  let dersler: number;
  try {
    dersler = await applySkill(workRoot, skill.meta);
  } catch (e) {
    await rollbackSkill(workRoot, skill.meta).catch(() => 0);
    await retireSkill(workRoot, id, "aktif", "geri_alindi", { neden: `beyinlere uygulanamadı: ${(e as Error).message}` }, now);
    throw new Error(`${id}: beyinlere uygulanamadı (${(e as Error).message.slice(0, 160)})`);
  }
  await closeCard(workRoot, id, "yapildi", `Beceri etkinleştirildi: ${dersler} ders beyinlere yazıldı, 14 günlük deneme başladı.`, now);
  return { dersler, meta: skill.meta };
}

/** The owner turns a draft down: it moves to `emekli`, its topic is blocked for good, its card closes `reddedildi`. */
export async function rejectSkill(workRoot: string, id: string, neden: string | undefined, now = new Date()): Promise<void> {
  await retireSkill(workRoot, id, "taslak", "reddedildi", { neden: neden?.trim() || "sahip reddetti" }, now);
  await closeCard(workRoot, id, "reddedildi", `Beceri taslağı reddedildi${neden?.trim() ? `: ${neden.trim()}` : ""}`, now);
}

/** The owner takes an active skill back: its lessons leave every brain, it moves to `emekli`. Returns how many lessons went. */
export async function rollbackActiveSkill(workRoot: string, id: string, neden: string | undefined, now = new Date()): Promise<number> {
  const n = await rollbackSkill(workRoot, { id });
  await retireSkill(workRoot, id, "aktif", "geri_alindi", { neden: neden?.trim() || "sahip geri aldı" }, now);
  return n;
}

/**
 * Carries out the owner's decisions on the cards (every idle cycle, and `beceri.ts uygula`; model-free, cheap, idempotent):
 * an `onaylandi` card activates its draft and becomes `yapildi`; a `reddedildi` card turns its draft down; a draft that
 * is tampered with or fails the validator is not activated and its card becomes `yapilamadi` with the reason (the card's
 * `karar.not`). A draft without a card (a crash between the two writes) gets its card. One bad skill never stops the rest.
 */
export async function syncSkillDecisions(workRoot: string, now = new Date()): Promise<string[]> {
  const out: string[] = [];
  const states = skillStates(await readLog(workRoot));
  for (const { proposal } of await listProposals(workRoot)) {
    const id = skillIdOf(proposal);
    if (!id || !isSkillProposal(proposal)) continue;
    const state = states.get(id)?.durum;
    if (proposal.durum === "onaylandi") {
      if (state === "deneme" || state === "kalici" || state === "onaylandi") {
        await closeCard(workRoot, id, "yapildi", "Beceri zaten etkin.", now);
        out.push(`${id}: kart kapandı (zaten etkin)`);
      } else if (state === "taslak") {
        try {
          const r = await approveSkill(workRoot, id, now);
          out.push(`${id}: etkinleştirildi (${r.dersler} ders)`);
        } catch (e) {
          await closeCard(workRoot, id, "yapilamadi", `Beceri etkinleştirilemedi: ${(e as Error).message}`, now);
          out.push(`${id}: etkinleştirilemedi — ${(e as Error).message.slice(0, 200)}`);
        }
      } else {
        await closeCard(workRoot, id, "yapilamadi", `Beceri taslağı artık yok (durum: ${state ?? "kayıt yok"}).`, now);
        out.push(`${id}: taslak yok (${state ?? "kayıt yok"})`);
      }
    } else if (proposal.durum === "reddedildi" && state === "taslak") {
      await rejectSkill(workRoot, id, proposal.karar?.not, now);
      out.push(`${id}: taslak reddedildi, konu bir daha önerilmez`);
    }
  }
  const { taslaklar } = await listDrafts(workRoot);
  for (const t of taslaklar) {
    if (skillStates(await readLog(workRoot)).get(t.id)?.durum !== "taslak") continue;
    const filed = await fileSkillCard(workRoot, t.meta, now);
    if (filed) out.push(`${t.id}: kart açıldı (${filed})`);
  }
  return out;
}

export async function runSkillCycle(input: { readonly workRoot: string; readonly repoRoot: string; readonly kuru?: boolean; readonly now?: Date }): Promise<SkillCycleReport> {
  const now = input.now ?? new Date();
  const satirlar: string[] = [];
  let degisti = false;
  const cases = await listCases(input.workRoot);
  const { aktif, atlanan } = await readActive(input.workRoot);
  for (const a of atlanan) satirlar.push(`atlandı: ${a.id} — ${a.neden}`);

  // 1. The trials: a verdict only once the 14 days are over.
  for (const a of aktif) {
    if (a.durum !== "deneme") continue;
    const v = trialVerdict({ sources: cases.filter((c) => a.meta.kaynaklar.some((s) => s.id === c.id)), cases, start: new Date(a.deneme), now });
    if (v.karar === "bekle") {
      satirlar.push(`deneme sürüyor: ${a.id} (${a.deneme.slice(0, 10)}'den beri)`);
      continue;
    }
    satirlar.push(`deneme bitti: ${a.id} → ${v.karar} (${v.neden})`);
    if (input.kuru) continue;
    const olcum = { once: v.once, sonra: v.sonra, gun: 14 };
    if (v.karar === "kalici") await appendLog(input.workRoot, { id: a.id, durum: "kalici", neden: v.neden, olcum }, now);
    else {
      await rollbackSkill(input.workRoot, a.meta);
      await retireSkill(input.workRoot, a.id, "aktif", "geri_alindi", { neden: v.neden, olcum }, now);
    }
    degisti = true;
  }

  // 2. The search for a topic that keeps coming back.
  const states = skillStates(await readLog(input.workRoot));
  const { taslaklar } = await listDrafts(input.workRoot);
  const repo = existsSync(path.join(input.repoRoot, ".claude", "skills")) ? (await listSkills(input.repoRoot)).map((s): KnownSkill => ({ id: s.id, metin: `${s.ad} ${s.aciklama}` })) : [];
  const mine = [...aktif.map((a) => a.meta), ...taslaklar.map((t) => t.meta)].map((m): KnownSkill => ({ id: m.id, metin: words(m.konu, m.kume) }));
  const blocked = [...states.values()].filter((s) => (s.durum === "reddedildi" || s.durum === "geri_alindi") && s.taslak).map((s): KnownSkill => ({ id: s.taslak!.id, metin: words(s.taslak!.konu ?? "", s.taslak!.kume ?? []) }));
  const found = detectSkills({ cases, existing: [...repo, ...mine], blocked, pending: taslaklar.length, now });
  for (const x of found.adaylar) satirlar.push(`aday ${x.aday.id}: "${x.aday.konu}" — ${x.aday.vakalar.length} vaka, ${x.aday.commits} commit, ${x.aday.gunler} gün, son ${x.aday.son.slice(0, 10)}, beyinler ${x.aday.beyinler.join("+")} → ${x.durum}${x.neden ? ` (${x.neden})` : ""}`);
  if (!found.adaylar.length) satirlar.push(`aday yok (${cases.length} vaka tarandı)`);

  // 3. The draft and its card (never in a dry run).
  for (const c of found.yeni) {
    const draft = buildDraft(c, now);
    if (!draft) {
      satirlar.push(`taslak yazılamadı: ${c.id} — vakalardan kullanılabilir kural çıkmadı`);
      continue;
    }
    const problems = draft.sorunlar.concat(draft.meta.kaynaklar.filter((s) => !cases.some((k) => k.id === s.id)).map((s) => `kaynak vaka yok: ${s.id}`));
    if (problems.length) {
      satirlar.push(`taslak doğrulayıcıya takıldı: ${c.id} — ${problems.slice(0, 3).join("; ")}`);
      continue;
    }
    if (input.kuru) {
      satirlar.push(`(kuru) taslak yazılırdı: ${c.id} — ${draft.meta.kurallar.length} kural`);
      continue;
    }
    await writeDraft(input.workRoot, draft.skillMd, draft.meta, { vakalar: draft.meta.kaynaklar.map((s) => s.id) }, now);
    const card = await fileSkillCard(input.workRoot, draft.meta, now);
    satirlar.push(`taslak yazıldı: ${c.id} — Gelişim Merkezi'nde "AYAS ÖNERİYOR · Beceri ajanı" kartı${card ? ` (${card})` : ""}; ya da: beceri.ts goster ${c.id}`);
    degisti = true;
  }
  return { satirlar, degisti, adaylar: found.adaylar };
}
