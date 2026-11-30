import { type DevCase, similarity } from "../council/DevBrain";
import type { SkillCandidate } from "./SkillDetect";
import { MAX_BODY_CHARS, MAX_RULE_CHARS, MAX_RULES, MAX_SOURCES, SKILL_HEADER, type SkillMeta, unsafeText, validateSkill } from "./SkillValidator";

/**
 * Writes a skill draft out of one cluster of OUR OWN cases with a fixed template (Beceri agent, owner decision 30 Nov
 * 2026: "drafts are written by a free deterministic template — no model at all"). Every sentence in it is a sentence a
 * case already says; the template only chooses, cuts and files them under the headings. Anything the validator would
 * refuse (an address, a command, an approval word…) is left out sentence by sentence, never rewritten; when no usable
 * rule is left there is no draft. Pure: no files, no clock except the `now` handed in.
 */
const SENTENCE_CHARS = 200;
const MIN_RULE_CHARS = 24;
/** Two rules this alike are one (DevBrain.similarity, shared words against the shorter). */
const SAME_RULE = 0.6;
const EMPTY = "- (kaynak vakalarda kayıtlı değil)";

/** A case's sentence made safe for a one-line bullet: one line, no code marks or separators, undefined when still unsafe. */
export function cleanSentence(text: string | undefined, max = SENTENCE_CHARS): string | undefined {
  if (!text) return undefined;
  let t = text.replace(/\s+/g, " ").replace(/[`|<>]/g, "").replace(/^[-*#\s]+/, "").trim();
  if (t.length > max) t = `${t.slice(0, max - 3).replace(/\s+\S*$/, "")}...`;
  if (t.length < 8 || unsafeText(t)) return undefined;
  return t;
}

/** The sentences of a case field (each cleaned; the unsafe ones dropped). */
function sentences(text: string | undefined, max: number): string[] {
  return (text ?? "").split(/(?<=[.!?])\s+/).map((s) => cleanSentence(s, max)).filter((s): s is string => Boolean(s));
}

const bullets = (list: readonly string[]) => (list.length ? list.map((x) => `- ${x}`).join("\n") : EMPTY);

/** Up to `n` distinct short sentences of a field across the cases, newest case first. */
function pick(cases: readonly DevCase[], field: (c: DevCase) => string | undefined, n: number, max = SENTENCE_CHARS, skip: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const c of cases) {
    const first = sentences(field(c), max)[0];
    if (first && !skip.includes(first) && !out.some((o) => similarity(o, first) >= SAME_RULE)) out.push(first);
    if (out.length >= n) break;
  }
  return out;
}

/** The rules: sentences of the cases' "how to catch it" (else "how it was solved"), the ones holding most keywords first. */
export function draftRules(cases: readonly DevCase[], kume: readonly string[]): string[] {
  const pool: { s: string; hits: number; order: number }[] = [];
  const keys = new Set(kume);
  let order = 0;
  for (const c of cases) {
    for (const field of [c.yakala, c.cozum]) {
      for (const s of sentences(field, MAX_RULE_CHARS)) {
        if (s.length < MIN_RULE_CHARS) continue;
        const hits = [...keys].filter((k) => s.toLowerCase().includes(k)).length;
        pool.push({ s, hits, order: order++ });
      }
    }
  }
  const rules: string[] = [];
  for (const x of pool.sort((a, b) => b.hits - a.hits || a.order - b.order)) {
    if (rules.some((r) => similarity(r, x.s) >= SAME_RULE)) continue;
    rules.push(x.s);
    if (rules.length >= MAX_RULES) break;
  }
  return rules;
}

export interface SkillDraftResult {
  readonly skillMd: string;
  readonly meta: SkillMeta;
  /** The validator's findings (empty: it may wait for the owner). */
  readonly sorunlar: string[];
}

/** Whether a cluster yields a draft: undefined when no case sentence is usable as a rule or too few triggers remain. */
export function buildDraft(c: SkillCandidate, now = new Date()): SkillDraftResult | undefined {
  const cases = [...c.vakalar].sort((a, b) => b.tarih.localeCompare(a.tarih)).slice(0, MAX_SOURCES);
  const kurallar = draftRules(cases, c.kume);
  const tetikler = c.tetikler.filter((w) => !unsafeText(w));
  if (!kurallar.length || tetikler.length < 2) return undefined;
  const konu = cleanSentence(c.konu, 80) ?? tetikler.slice(0, 4).join(" ");
  const kaynaklar = cases.map((x) => ({ id: x.id, tarih: x.tarih, kaynak: x.kaynak, konu: cleanSentence(x.konu, 100) ?? "-", ...(x.commit ? { commit: x.commit.slice(0, 40) } : {}) }));
  const meta: SkillMeta = { id: c.id, konu, tetikler, beyinler: [...c.beyinler], kurallar, kume: [...c.kume], kaynaklar, olusturma: now.toISOString() };
  const day = (d: string) => d.slice(0, 10);
  const when = `Bu konu ${c.vakalar.length} vakada, ${c.commits} ayrı commit'te, ${c.gunler} günde göründü (${day(c.vakalar[0]!.tarih)} – ${day(c.son)}).`;
  const description = (cleanSentence(`${konu}: ${kurallar[0]}`, 190) ?? konu).replace(/^[^\p{L}\p{N}]+/u, "");
  // The body must fit MAX_BODY_CHARS: the case sentences are cut tighter step by step until it does (the rules never change).
  let skillMd = "";
  for (const [n, max] of [[3, SENTENCE_CHARS], [2, 140], [1, 100]] as const) {
    const caught = pick(cases, (x) => x.yakala, Math.min(n, 2), max, kurallar);
    const body = [
      SKILL_HEADER,
      "",
      "## Ne zaman",
      `Bir iş ya da hata şu sözcüklerle ilgiliyse: ${tetikler.join(", ")}.`,
      when,
      "",
      "## Belirti",
      bullets(pick(cases, (x) => x.belirti, n, max)),
      "",
      "## Neden",
      bullets(pick(cases, (x) => x.neden, n, max)),
      "",
      "## Ne yapılır",
      bullets(kurallar),
      "",
      "## Nasıl kanıtlanır",
      bullets(pick(cases, (x) => x.kanit, Math.min(n, 2), max)),
      "",
      "## Nasıl yakalanır",
      caught.length ? bullets(caught) : "- Yukarıdaki kurallar, kaynak vakaların \"nasıl yakalanır\" alanından alındı.",
      "",
      "## Kaynak vakalar",
      ...kaynaklar.map((x) => `- ${x.id} (${day(x.tarih)}, ${x.kaynak}): ${x.konu.slice(0, max === SENTENCE_CHARS ? 100 : 50)}`),
    ].join("\n");
    skillMd = `---\nname: ${c.id}\ndescription: ${description}\ntetikler: ${tetikler.join(" ")}\n---\n${body}\n`;
    if (body.length <= MAX_BODY_CHARS - 100) break;
  }
  return { skillMd, meta, sorunlar: validateSkill(skillMd, meta) };
}
