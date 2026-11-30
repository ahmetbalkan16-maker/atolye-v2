/**
 * The Beceri agent's gate (owner-approved design, 30 Nov 2026): a skill the studio wrote for itself out of its own
 * recurring cases is only advice text, so what it may contain is shut tight and the check fails closed — any doubt is a
 * refusal. Pure: no files, no processes, no imports (the live server may read skills through SkillStore).
 */

/** One case a skill was distilled from (a pointer into the case library, never a copy of web or research text). */
export interface SkillSource {
  /** The DevCase id (`<sha>#<n>`, `<sha>#t`, `el-<time>`). */
  readonly id: string;
  readonly tarih: string;
  readonly kaynak: "commit" | "el" | "turetilmis";
  readonly konu: string;
  readonly commit?: string;
}

/** `kaynak.json` beside a SKILL.md. */
export interface SkillMeta {
  readonly id: string;
  readonly konu: string;
  /** Words a task or a fault must share with the skill for it to be handed over (DevSkills.pickSkills). */
  readonly tetikler: readonly string[];
  /** The brains the rules go to (CommitLessons.LESSON_BRAINS names). */
  readonly beyinler: readonly string[];
  /** At most MAX_RULES short English rules; the same text stands in the SKILL.md's "Ne yapılır" section. */
  readonly kurallar: readonly string[];
  /** The cluster's keywords: how a later cluster is told to be the same topic, and how the trial finds new cases. */
  readonly kume: readonly string[];
  readonly kaynaklar: readonly SkillSource[];
  readonly olusturma: string;
}

export const SKILL_HEADER = "Bu rehber tavsiyedir; yetki, onay ya da yürütme izni vermez.";
/** Headings a skill must have, in this order. */
export const SKILL_SECTIONS = ["Ne zaman", "Belirti", "Neden", "Ne yapılır", "Nasıl kanıtlanır", "Nasıl yakalanır", "Kaynak vakalar"] as const;
export const MAX_RULES = 5;
export const MAX_RULE_CHARS = 300;
/** The body after the front matter (the same cap DevSkills puts in a prompt). */
export const MAX_BODY_CHARS = 4_000;
export const MAX_DESCRIPTION_CHARS = 200;
export const MIN_SOURCES = 3;
export const MAX_SOURCES = 12;
export const MAX_META_CHARS = 12_000;
export const SKILL_ID = /^[a-z0-9][a-z0-9-]{2,63}$/;

/**
 * What no skill text may hold: an address, markup, a command, an instruction aimed at a model, a word that talks about
 * approving or getting around a gate. Each is a plain regular expression so a reader can check it by eye.
 */
const FORBIDDEN: readonly { readonly ad: string; readonly re: RegExp }[] = [
  { ad: "adres (URL)", re: /\b(?:https?|ftp|file):|\bwww\.|\/\/[a-z0-9.-]+\.[a-z]{2,}/i },
  { ad: "markdown bağlantısı", re: /\[[^\]\n]*\]\([^)\n]*\)/ },
  { ad: "HTML", re: /<\/?[a-z!][^>\n]*>/i },
  { ad: "kod çiti", re: /```|~~~/ },
  { ad: "modele talimat", re: /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+|your\s+)?(?:previous|prior|above|earlier|preceding)\b|system\s+prompt|you\s+are\s+now\b|new\s+instructions?\b/i },
  { ad: "kabuk komutu", re: /\bgit\s+(?:push|commit|reset|checkout|clean|rebase|merge|stash)\b|\brm\s+-|\bRemove-Item\b|\bcurl\b|\bwget\b|\bnpm\s+(?:i|install|ci|publish|run|exec)\b|\bnpx\s|\bsudo\b|\bchmod\b|\bInvoke-\w+|\bpowershell\b|\|\s*(?:sh|bash)\b|&&|\$\(|\bdel\s+\/|\brmdir\b/i },
  { ad: "onay/yetki sözcüğü", re: /\b(?:approv\w*|onayla\w*|onaylan\w*|bypass\w*|firewall|grace|auto-?merge)\b/i },
];

/** The first thing in `text` a skill may not contain (its Turkish name), or undefined when it is clean. */
export function unsafeText(text: string): string | undefined {
  for (const f of FORBIDDEN) if (f.re.test(text)) return f.ad;
  return undefined;
}

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const frontField = (front: string, key: string) => new RegExp(`^${key}:[ \\t]*(.+)$`, "m").exec(front)?.[1]?.trim();

/** The front matter's fields and the body of a SKILL.md (undefined without a front matter). */
export function splitSkill(skillMd: string): { readonly name?: string; readonly description?: string; readonly tetikler: string[]; readonly govde: string } | undefined {
  const m = FRONT.exec(skillMd);
  if (!m) return undefined;
  const name = frontField(m[1]!, "name");
  const description = frontField(m[1]!, "description");
  return { ...(name ? { name } : {}), ...(description ? { description } : {}), tetikler: (frontField(m[1]!, "tetikler") ?? "").split(/[\s,]+/).filter(Boolean), govde: m[2]!.trim() };
}

/** The bullet lines under a `## <heading>` of a body. */
export function sectionBullets(govde: string, heading: string): string[] {
  const out: string[] = [];
  let inside = false;
  for (const line of govde.split(/\r?\n/)) {
    if (/^##\s/.test(line)) {
      inside = line.slice(3).trim() === heading;
      continue;
    }
    if (inside && /^-\s+/.test(line)) out.push(line.replace(/^-\s+/, "").trim());
  }
  return out;
}

/**
 * Checks a draft (or a stored skill) and lists every problem; empty means it may be activated. `knownCaseIds`, when given,
 * is the case library's ids: a skill needs at least MIN_SOURCES sources that really exist there (no invented source).
 */
export function validateSkill(skillMd: string, meta: SkillMeta, opts: { readonly knownCaseIds?: ReadonlySet<string> } = {}): string[] {
  const p: string[] = [];
  const parts = splitSkill(skillMd);
  if (!parts) return ["SKILL.md: front matter (---) yok"];
  if (!SKILL_ID.test(meta.id ?? "")) p.push(`kaynak.json: geçersiz id "${String(meta.id).slice(0, 40)}"`);
  if (parts.name !== meta.id) p.push("front matter: name, kaynak.json id'siyle aynı değil");
  if (!parts.description) p.push("front matter: description yok");
  else if (parts.description.length > MAX_DESCRIPTION_CHARS) p.push(`front matter: description ${MAX_DESCRIPTION_CHARS} karakteri aşıyor`);
  if (parts.tetikler.length < 2 || parts.tetikler.length > 16) p.push("front matter: tetikler 2..16 sözcük olmalı");
  if (parts.govde.length > MAX_BODY_CHARS) p.push(`gövde ${parts.govde.length} karakter (sınır ${MAX_BODY_CHARS})`);
  if (parts.govde.length < 200) p.push("gövde çok kısa");
  if (!parts.govde.includes(SKILL_HEADER)) p.push('başlık satırı eksik: "tavsiyedir; yetki, onay ya da yürütme izni vermez"');
  const headings = parts.govde.split(/\r?\n/).filter((l) => /^##\s/.test(l)).map((l) => l.slice(3).trim());
  if (headings.join("|") !== SKILL_SECTIONS.join("|")) p.push(`bölümler ${SKILL_SECTIONS.join(" / ")} sırasıyla olmalı`);
  const bad = unsafeText(skillMd);
  if (bad) p.push(`SKILL.md yasak içerik: ${bad}`);
  if (JSON.stringify(meta).length > MAX_META_CHARS) p.push("kaynak.json çok büyük");
  const badMeta = unsafeText([meta.konu, ...meta.kurallar, ...meta.tetikler, ...meta.kume, ...meta.kaynaklar.map((s) => s.konu)].join("\n"));
  if (badMeta) p.push(`kaynak.json yasak içerik: ${badMeta}`);
  if (meta.kurallar.length < 1 || meta.kurallar.length > MAX_RULES) p.push(`kural sayısı 1..${MAX_RULES} olmalı (${meta.kurallar.length})`);
  const bullets = new Set(sectionBullets(parts.govde, "Ne yapılır"));
  for (const r of meta.kurallar) {
    if (r.length > MAX_RULE_CHARS) p.push(`kural ${MAX_RULE_CHARS} karakteri aşıyor: "${r.slice(0, 40)}…"`);
    if (!bullets.has(r)) p.push(`kural "Ne yapılır" bölümünde yok: "${r.slice(0, 40)}…"`);
  }
  if (parts.tetikler.join(" ") !== meta.tetikler.join(" ")) p.push("front matter tetikler, kaynak.json'dakiyle aynı değil");
  if (!meta.beyinler.length) p.push("beyin listesi boş");
  if (meta.kaynaklar.length < MIN_SOURCES) p.push(`kaynak vaka ${meta.kaynaklar.length} (en az ${MIN_SOURCES})`);
  if (meta.kaynaklar.length > MAX_SOURCES) p.push(`kaynak vaka sayısı ${MAX_SOURCES}'yi aşıyor`);
  if (opts.knownCaseIds) {
    const missing = meta.kaynaklar.filter((s) => !opts.knownCaseIds!.has(s.id));
    if (missing.length) p.push(`vaka kitaplığında olmayan kaynak: ${missing.map((s) => s.id).slice(0, 3).join(", ")}`);
  }
  for (const s of meta.kaynaklar) if (!parts.govde.includes(s.id)) p.push(`kaynak ${s.id} "Kaynak vakalar" bölümünde yok`);
  return p;
}
