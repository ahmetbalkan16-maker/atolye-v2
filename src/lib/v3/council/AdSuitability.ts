import { readFileSync } from "node:fs";
import path from "node:path";
import type { Episode, EpisodeScene, SceneLine } from "../episode/EpisodeTypes";
import type { GateCheck } from "./QualityGate";

/**
 * The advertiser-friendly check of the Video Quality Gate (owner, 30 Nov 2026: "para kazanmayı engelleyecek paylaşımlar
 * yapılmayacak; ben söylersem bile AYAS bunu açıkça bana bildirecek ... Shorts hazırlarken buradaki kurallara mutlaka
 * uyulacak"). From what the production already has — the narration, the scene plan, the picture prompts and cards, the
 * title and cover — it finds what YouTube's advertiser-friendly guidelines would limit or demonetise: an execution or
 * torture SHOWN on screen (told by the narrator is fine), blood, gore or wounded bodies on screen, a gory cover, a joke
 * aimed at real victims, and financial, medical or legal advice in the narrator's voice.
 *
 * Every finding is a "monetization" blocker: the video is not "ready", and PublishApproval refuses it even when the owner
 * says "yine de yükle". The word lists are data (`content/v3/ad-suitability.json`, English and Turkish), so a false alarm
 * or a missed phrase is fixed there. Pure over the episode and the rules (the live server may import it), apart from
 * `loadAdRules`, which reads the one JSON file.
 */

/** Where a rule looks: what is shown on the screen, the cover and its title, or what the narrator says. */
export type AdSurface = "screen" | "cover" | "narrator";

export interface AdRule {
  readonly id: string;
  /** The owner-facing name (Turkish), shown in the gate row. */
  readonly label: string;
  readonly surfaces: readonly AdSurface[];
  readonly patterns: readonly RegExp[];
}

export interface AdVictimJoke {
  readonly id: string;
  readonly label: string;
  /** How many lines away a victim word still counts as near the humour line. */
  readonly neighbours: number;
  readonly comicSfx: ReadonlySet<string>;
  readonly humourPatterns: readonly RegExp[];
  readonly victimPatterns: readonly RegExp[];
}

export interface AdRules {
  readonly rules: readonly AdRule[];
  readonly victimJoke: AdVictimJoke;
}

/** Folded like SlopCheck/StoryRules: ı→i, İ→I, no marks, lower case, one kind of apostrophe. */
export const adFold = (text: string): string =>
  text
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'");

const SURFACES: readonly AdSurface[] = ["screen", "cover", "narrator"];

function compile(source: unknown, where: string): RegExp {
  if (typeof source !== "string" || !source) throw new Error(`V3_AD_RULES_INVALID: ${where} must be a regular expression string`);
  try {
    return new RegExp(source, "u");
  } catch (e) {
    throw new Error(`V3_AD_RULES_INVALID: ${where} does not compile (${source}): ${(e as Error).message}`);
  }
}

/** Compiles the rules JSON; a malformed file is an error, never "no rules". */
export function parseAdRules(json: unknown): AdRules {
  const j = json as { rules?: unknown; victimJoke?: Record<string, unknown> };
  if (!j || !Array.isArray(j.rules) || !j.victimJoke) throw new Error("V3_AD_RULES_INVALID: a 'rules' list and a 'victimJoke' section are required");
  const list = (v: unknown, where: string): RegExp[] => {
    if (!Array.isArray(v) || !v.length) throw new Error(`V3_AD_RULES_INVALID: ${where} must not be empty`);
    return v.map((x, i) => compile(x, `${where}[${i}]`));
  };
  const rules = (j.rules as { id?: unknown; label?: unknown; surfaces?: unknown; patterns?: unknown }[]).map((r, i): AdRule => {
    if (typeof r.id !== "string" || typeof r.label !== "string") throw new Error(`V3_AD_RULES_INVALID: rules[${i}] needs an id and a label`);
    const surfaces = (Array.isArray(r.surfaces) ? r.surfaces : []).filter((y): y is AdSurface => SURFACES.includes(y as AdSurface));
    if (!surfaces.length) throw new Error(`V3_AD_RULES_INVALID: ${r.id} needs surfaces (screen, cover, narrator)`);
    return { id: r.id, label: r.label, surfaces, patterns: list(r.patterns, `${r.id}.patterns`) };
  });
  const k = j.victimJoke;
  if (typeof k.id !== "string" || typeof k.label !== "string") throw new Error("V3_AD_RULES_INVALID: victimJoke needs an id and a label");
  return {
    rules,
    victimJoke: {
      id: k.id,
      label: k.label,
      neighbours: typeof k.neighbours === "number" && k.neighbours >= 0 ? Math.floor(k.neighbours) : 1,
      comicSfx: new Set(Array.isArray(k.comicSfx) ? (k.comicSfx as unknown[]).filter((x): x is string => typeof x === "string") : []),
      humourPatterns: list(k.humourPatterns, "victimJoke.humourPatterns"),
      victimPatterns: list(k.victimPatterns, "victimJoke.victimPatterns"),
    },
  };
}

/** Reads and compiles `content/v3/ad-suitability.json`. */
export function loadAdRules(contentRoot: string): AdRules {
  const file = path.join(contentRoot, "ad-suitability.json");
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (e) {
    throw new Error(`V3_AD_RULES_MISSING: could not read ${file}: ${(e as Error).message}`);
  }
  return parseAdRules(JSON.parse(raw));
}

/** A piece of text and where it stands (scene and line, for the owner's report). */
export interface AdText {
  readonly place: string;
  readonly text: string;
}

/** The title and cover texts the package carries (the same fields as YoutubePackage). */
export interface AdPackage {
  readonly basliklar?: readonly string[];
  readonly kapakBasliklari?: readonly string[];
}

const clean = (...parts: readonly (string | undefined)[]): string[] => parts.flatMap((p) => (p && p.trim() ? [p.trim()] : []));

/** The narrator ids: the cast members that are heard and never drawn (plus the conventional "anlatici"). */
const narratorIds = (episode: Episode): ReadonlySet<string> => new Set(["anlatici", ...episode.oyuncu_kadrosu.filter((c) => !c.gorunur).map((c) => c.id)]);

function sceneScreenTexts(scene: EpisodeScene): AdText[] {
  const q = scene.arka_plan_sorgusu;
  const out: AdText[] = clean(q.tr, q.en, q.tasarim, q.an).map((text) => ({ place: `${scene.id} sahne resmi`, text }));
  for (const [i, g] of (scene.gorseller ?? []).entries()) for (const text of clean(g.en, g.an, ...(g.ara ?? []))) out.push({ place: `${scene.id} görsel ${i + 1}`, text });
  for (const c of scene.yazi_karti ?? []) for (const text of clean(c.metin, c.alt_metin)) out.push({ place: `${scene.id} yazı kartı`, text });
  for (const c of scene.bilgi_kartlari ?? []) {
    for (const text of clean(c.baslik, c.etiket, ...(c.maddeler ?? []).map((m) => m.metin), ...(c.dugumler ?? []).map((d) => d.ad))) out.push({ place: `${scene.id} bilgi kartı`, text });
  }
  for (const [i, l] of scene.satirlar.entries()) for (const text of clean(l.balon, l.serit)) out.push({ place: `${scene.id} ${i + 1}. satır (ekran yazısı)`, text });
  return out;
}

/** The sets the cover is drawn on: where each lead speaks, alone or together (ThumbnailDesigner.thumbnailPlans' choice). */
function coverSceneIndices(episode: Episode): number[] {
  const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur).map((c) => c.id));
  const spoken = new Map<string, number>();
  for (const s of episode.sahneler) for (const l of s.satirlar) if (visible.has(l.karakter)) spoken.set(l.karakter, (spoken.get(l.karakter) ?? 0) + 1);
  const [a, b] = [...spoken.entries()].sort((x, y) => y[1] - x[1]).map(([id]) => id);
  if (!a) return [0];
  const sceneOf = (ids: readonly string[]) => Math.max(0, episode.sahneler.findIndex((s) => ids.every((id) => s.satirlar.some((l) => l.karakter === id))));
  return [...new Set([sceneOf([a]), ...(b ? [sceneOf([a, b]), sceneOf([b])] : [])])];
}

/**
 * The three surfaces the rules look at: what is shown (picture prompts, cards, speech bubbles, headline strips), the
 * cover (package titles, cover headlines, the prompts of the sets the cover is drawn on) and the narrator's own lines.
 * What the narrator tells and the characters say is not a screen text: an execution may be told, never shown.
 */
export function adSurfaces(episode: Episode, pkg: AdPackage = {}): Readonly<Record<AdSurface, readonly AdText[]>> {
  const narrators = narratorIds(episode);
  const screen = episode.sahneler.flatMap(sceneScreenTexts);
  const cover: AdText[] = [
    ...clean(...(pkg.basliklar ?? [])).map((text) => ({ place: "YouTube başlığı", text })),
    ...clean(...(pkg.kapakBasliklari ?? [])).map((text) => ({ place: "kapak yazısı", text })),
    ...coverSceneIndices(episode).flatMap((i) => {
      const sc = episode.sahneler[i];
      const q = sc?.arka_plan_sorgusu;
      return sc && q ? clean(q.en, q.tasarim, q.an).map((text) => ({ place: `kapağın dayandığı ${sc.id} resmi`, text })) : [];
    }),
  ];
  const narration = episode.sahneler.flatMap((s) => s.satirlar.flatMap((l, i): AdText[] => (narrators.has(l.karakter) && l.metin.trim() ? [{ place: `${s.id} ${i + 1}. satır`, text: l.metin }] : [])));
  return { screen, cover, narrator: narration };
}

export interface AdFinding {
  readonly rule: string;
  readonly place: string;
  /** The words that matched with a little around them, for the owner's report. */
  readonly phrase: string;
}

const snippet = (text: string, at: number, len: number) => text.slice(Math.max(0, at - 20), at + len + 20).replace(/\s+/g, " ").trim();

/**
 * A picture prompt names what must NOT appear as often as what does ("no blood, no gore": the set designer's
 * `tasarim` says what to leave out), so a match the text itself rules out a few words before is not a finding.
 */
const NEGATED_BEFORE = /\b(?:no|not|never|without|avoid|avoiding|nor|free of|zero|nothing)\b[^.;:!?]{0,24}$/;

function patternFindings(rule: AdRule, texts: readonly AdText[], surface: AdSurface): AdFinding[] {
  const out: AdFinding[] = [];
  for (const t of texts) {
    const folded = adFold(t.text);
    const hit = rule.patterns
      .flatMap((re) => [...folded.matchAll(new RegExp(re.source, "gu"))])
      .filter((m) => surface === "narrator" || !NEGATED_BEFORE.test(folded.slice(Math.max(0, m.index - 30), m.index)))
      .sort((x, y) => x.index - y.index)[0];
    if (hit) out.push({ rule: rule.id, place: t.place, phrase: snippet(folded, hit.index, hit[0].length) });
  }
  return out;
}

const lineText = (l: SceneLine) => adFold(`${l.metin} ${l.balon ?? ""}`);

/**
 * The jokes aimed at real victims: a humour line (a comic sound effect, a joke word, or a joke's speech bubble in a
 * "komik" scene) with a victim word in its own text or in a neighbouring line of the same scene.
 */
export function victimJokeFindings(joke: AdVictimJoke, episode: Episode): AdFinding[] {
  const out: AdFinding[] = [];
  for (const scene of episode.sahneler) {
    const texts = scene.satirlar.map(lineText);
    const victim = texts.map((t) => joke.victimPatterns.some((re) => re.test(t)));
    for (const [i, line] of scene.satirlar.entries()) {
      const humour = Boolean(line.sfx && joke.comicSfx.has(line.sfx)) || joke.humourPatterns.some((re) => re.test(texts[i]!)) || (scene.duygu === "komik" && Boolean(line.balon));
      if (!humour) continue;
      const near = victim.findIndex((v, j) => v && Math.abs(j - i) <= joke.neighbours);
      if (near < 0) continue;
      const word = joke.victimPatterns.map((re) => re.exec(texts[near]!)).find(Boolean);
      out.push({ rule: joke.id, place: `${scene.id} ${i + 1}. satır`, phrase: `mizah satırı, ${near === i ? "aynı satırda" : `${near + 1}. satırda`} "${word ? word[0] : "kurban"}"` });
    }
  }
  return out;
}

/**
 * The advertiser-friendliness findings of loose text that is SHOWN to viewers outside the video itself: a package's
 * titles, tags, hashtags and description lines (owner, 3 Dec 2026: nothing in the YouTube text may hurt ads). The same word
 * lists as the gate: the rules that look at the screen or the cover (an execution or gore word in a title is a shown
 * word; the narrator-only advice rule is left out). One finding per rule and text.
 */
export function adTextFindings(rules: AdRules, texts: readonly AdText[]): AdFinding[] {
  return rules.rules.filter((r) => r.surfaces.includes("cover") || r.surfaces.includes("screen")).flatMap((r) => patternFindings(r, texts, "cover"));
}

/** Every advertiser-friendliness finding of an episode (and its package). */
export function adFindings(rules: AdRules, episode: Episode, pkg: AdPackage = {}): AdFinding[] {
  const surfaces = adSurfaces(episode, pkg);
  return [...rules.rules.flatMap((r) => r.surfaces.flatMap((y) => patternFindings(r, surfaces[y], y))), ...victimJokeFindings(rules.victimJoke, episode)];
}

/** Points a failed advertiser check costs the final-quality area (the blocker stops the video whatever the score). */
export const AD_CHECK_WEIGHT = 3;

/**
 * One gate check per rule, all "monetization" blockers (the "final" area, export stage): a hit names the scene and line.
 * A clean production gives every check ok, which costs no point (the scores of clean content do not move).
 */
export function adChecks(rules: AdRules, episode: Episode, pkg: AdPackage = {}): GateCheck[] {
  const findings = adFindings(rules, episode, pkg);
  const row = (id: string, label: string): GateCheck => {
    const mine = findings.filter((f) => f.rule === id);
    return {
      stage: "export",
      area: "final",
      ok: mine.length === 0,
      weight: AD_CHECK_WEIGHT,
      block: "monetization",
      text: `Reklam uygunluğu — ${label}: ${mine.length ? `${mine.length} bulgu, para kazanmayı engeller — ${mine.slice(0, 3).map((f) => `${f.place} ("${f.phrase.slice(0, 60)}")`).join("; ")}` : "yok"}`,
    };
  };
  return [...rules.rules.map((r) => row(r.id, r.label)), row(rules.victimJoke.id, rules.victimJoke.label)];
}
