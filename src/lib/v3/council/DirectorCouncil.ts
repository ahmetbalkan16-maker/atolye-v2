import type { V3Landscape } from "../render/RenderPlanTypes";
import { EFFECTS, EMOTIONS, type Episode, type EpisodeScene, GESTURES, LANDSCAPES, type LineAct, type SceneLine, SFX_IDS, SFX_NOTES, type SfxId } from "../episode/EpisodeTypes";
import type { SourceBank } from "../script/ScriptPrompts";
import { humourModel, type V3Budget, type V3ModelChoice } from "../script/V3Budget";
import { BRAIN_NAMES, type DebateEntry, readJsonAnswer } from "./Council";

/**
 * AYAS as the director (owner approval, 2 Nov 2026: "after the first cut the brains — script writer, historian,
 * humourist, quality — debate and report to AYAS; AYAS decides fixes from a fixed list: rewrite lines, add stage
 * action, change a set; rounds and cost stay bounded; the best version is delivered"). Each critic scores the cut from
 * its own discipline and writes at most MAX_NOTES notes; each then supports or objects to the others' notes; AYAS reads
 * the notes and the objections and orders at most MAX_EDITS fixes from the menu, which the production applies in its
 * next retouch round (the same MAX_RETOUCH_ROUNDS as the likeness and set retouch). Nothing here changes code; a note
 * no menu item can fix stays a finding for the report.
 */
export const COUNCIL_CRITICS = ["kurgu", "arastirma", "mizah", "kalite"] as const;
export type Critic = (typeof COUNCIL_CRITICS)[number];

export const CRITIC_ROLES: Readonly<Record<Critic, string>> = {
  kurgu: "the script writer (the hook, the structure, the pace, how dialogue carries the story)",
  arastirma: "the historian (whether what is said is true to the period and clear: names, dates, stakes, cause and effect)",
  mizah: "the humour writer (whether the jokes land, their timing, character comedy, where a gag is missing or falls flat)",
  kalite: "the picture critic (whether the screen shows what is being told: who acts on the stage, whether the set fits the moment)",
};

/**
 * What each critic asks itself, and which measures it is shown. On the Caesar Short (2 Nov 2026) every critic was
 * shown the quality brain's frame findings and all four wrote the same five "not shown on screen" notes; the humourist
 * and the historian now read the script for their own faults, and only the picture critic gets the frame findings.
 */
export const CRITIC_FOCUS: Readonly<Record<Critic, string>> = {
  kurgu: "Does the first line hook within seconds? Is the story clear from line to line, does each scene turn, does the dialogue carry it instead of the narrator? Which line is flat, too long or redundant?",
  arastirma: "Is any line wrong for the period (a fact, a name, a date, a word or object that did not exist yet)? Is anything important left unclear — who, when, why it mattered? Is a legend told as fact without saying so?",
  mizah: "Which joke falls flat, and why (no setup, a weak punchline, said by the wrong character, explained)? Where is a gag missing that the moment begs for? Is a joke stepping on a serious beat?",
  kalite: "While each line is said, does the stage show it — do the characters on stage act out what the narrator tells? Does each stage scene's set fit what happens there?",
};

export const CRITIC_SEES: Readonly<Record<Critic, readonly ("tempo" | "qc" | "bulgular")[]>> = {
  kurgu: ["tempo", "qc"],
  arastirma: ["qc"],
  mizah: [],
  kalite: ["tempo", "bulgular"],
};

/** A council mean under this asks AYAS for a revision (the owner's "worst acceptable 8/10" of the likeness, 20 Oct 2026). */
export const DIRECTOR_BAR = 8;
export const MAX_NOTES = 5;
export const MAX_EDITS = 8;
export const MAX_CUTS_PER_ROUND = 2;
export const LOW_RETENTION_GAP_S = 4.5;

/**
 * A council round's spend ceiling (inside the video's own cap): four critics and their replies on gpt-4.1-mini, AYAS
 * and the rewrite on gpt-4.1 — about 2 cents for a Short's script, about 8 for a 25-minute one.
 */
export const councilCapUsd = (targetS: number): number => (targetS >= 300 ? 0.3 : 0.1);

export type EditKind = "satir" | "oyun" | "set" | "kes";

export interface CriticNote {
  readonly id: string;
  readonly beyin: Critic;
  readonly sahne: string;
  readonly satir?: number;
  /** In Turkish, for the owner's report and AYAS. */
  readonly sorun: string;
  readonly oneri: string;
  /** Which menu item would fix it; "yok": none of them (it stays a finding). */
  readonly eylem: EditKind | "yok";
}

export interface CriticReport {
  readonly beyin: Critic;
  /** 1..10 from the critic's discipline (8 = good enough to publish). */
  readonly puan: number;
  readonly notlar: readonly CriticNote[];
}

export interface CriticReply {
  readonly beyin: Critic;
  readonly destek: readonly string[];
  readonly itiraz: readonly { readonly id: string; readonly neden: string }[];
}

export type DirectorEdit =
  | { readonly tur: "satir"; readonly sahne: string; readonly satir: number; readonly talimat: string; readonly neden: string }
  | { readonly tur: "oyun"; readonly sahne: string; readonly satir: number; readonly oyun: readonly LineAct[]; readonly sfx?: SfxId; readonly neden: string }
  | { readonly tur: "set"; readonly sahne: string; readonly manzara?: V3Landscape; readonly tasarim?: string; readonly neden: string }
  | { readonly tur: "kes"; readonly sahne: string; readonly satir: number; readonly neden: string };

/** A line the script writer rewrote on AYAS's order. */
export interface LineRewrite {
  readonly sahne: string;
  readonly satir: number;
  readonly eski: string;
  readonly metin: string;
  readonly balon?: string;
}

export interface DirectorDecision {
  /** Turkish: AYAS's verdict and what it changes. */
  readonly ozet: string;
  readonly duzeltmeler: readonly DirectorEdit[];
  readonly yeniden: readonly LineRewrite[];
  /** AYAS's fixes that broke the menu's rules (an unknown scene, an actor off stage, a set on a map) and were dropped. */
  readonly elenen?: number;
  /**
   * AYAS's line fixes the retouch guard refused (retouchGuard): an order to blur a sourced number or to take the humour
   * out of a humorous video, and rewrites that dropped a sourced number. Turkish `neden`, English `ders` for the brains.
   */
  readonly reddedilen?: readonly RefusedFix[];
}

export interface RefusedFix {
  readonly sahne: string;
  readonly satir: number;
  /** AYAS's instruction, or the rewrite that was refused. */
  readonly talimat: string;
  readonly neden: string;
  readonly ders: string;
}

/** One round's council: the critics' reports and replies, the mean, AYAS's decision (when it was asked). */
export interface CouncilSession {
  readonly tur: number;
  readonly puan: number;
  readonly raporlar: readonly CriticReport[];
  readonly yanitlar: readonly CriticReply[];
  readonly karar?: DirectorDecision;
  /** Why AYAS was not asked (the cut passed the bar, no round left…). */
  readonly kararYok?: string;
  /** Answers that could not be read even when asked again (the start of each, to see why). */
  readonly okunamayan?: readonly { readonly beyin: Critic; readonly ham: string }[];
  readonly maliyetUsd: number;
}

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");
const isStage = (sc: EpisodeScene) => !sc.harita?.merkez && sc.kip !== "fotograf";

/**
 * The scene a model's answer means: its exact id, else the one scene whose id starts with it (the Caesar Short's critics,
 * 2 Nov 2026, wrote "s1" for "s1-capture" and every note was lost).
 */
export function findScene(episode: Pick<Episode, "sahneler">, id: unknown): EpisodeScene | undefined {
  const want = String(id ?? "").trim();
  if (!want) return undefined;
  const exact = episode.sahneler.find((s) => s.id === want);
  if (exact) return exact;
  const prefixed = episode.sahneler.filter((s) => s.id.startsWith(`${want}-`));
  return prefixed.length === 1 ? prefixed[0] : undefined;
}

/** A line number as a model writes it (3, "3", "#3", "s1-capture#3"), if the scene has that line. */
export function lineIndex(sc: Pick<EpisodeScene, "satirlar">, v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && /^(?:.*#)?\s*\d+\s*$/.test(v) ? Number(/(\d+)\s*$/.exec(v)![1]) : NaN;
  return Number.isInteger(n) && n >= 0 && n < sc.satirlar.length ? n : undefined;
}

/** A real scene id for the prompts' JSON examples, so the model copies the id's whole form. */
const exampleScene = (episode: Pick<Episode, "sahneler">) => (episode.sahneler.find(isStage) ?? episode.sahneler[0])?.id ?? "s1";

/** Who stands on a scene's stage (only they can act out a line). */
export function onStage(sc: EpisodeScene): Set<string> {
  return new Set(isStage(sc) ? (sc.sahne_duzeni ?? []).map((b) => b.karakter) : []);
}

export interface LowRetentionChunk {
  readonly sahne: string;
  readonly satir: number;
  readonly fromS: number;
  readonly toS: number;
  readonly gapS: number;
  readonly cuttable: boolean;
}

export interface ScriptTimes {
  readonly scenes: readonly { readonly start: number; readonly end: number }[];
  /** Low-retention stretches identified on the cut (`lowRetentionChunks`), so the council can cut or tighten them. */
  readonly lowRetention?: readonly LowRetentionChunk[];
}

/**
 * Sounds that tell the viewer something else than the line shows. On the Alexander Short (27 Nov 2026) Darius fled
 * to a `dusus` thud — heard as a fall, not as a getaway — and the humourist's fix (light quick footsteps) could not be
 * ordered, since a line's own sound was never replaced. A misfit sound is now marked in the council's script and may
 * be swapped; `yerine` is the sound that fits.
 */
export const SFX_MISFITS: readonly { readonly sfx: SfxId; readonly yerine: SfxId; readonly neden: string; readonly when: (l: SceneLine) => boolean }[] = [
  {
    sfx: "dusus",
    yerine: "adim",
    neden: "a fall's thud on a getaway reads as a fall",
    when: (l) => (l.hareket === "kos" || /\b(flee|fled|flees|fleeing|run(?:s|ning)? away|ran away|escape[sd]?|escaping|bolt(?:s|ed)?|retreat(?:s|ed|ing)?|scurr(?:y|ies|ied))\b|\bka[çc](?:t[ıi]|[ıi]yor|ar|mak|ış|is)/i.test(l.metin)) && !/\b(fall|falls|fell|trip(?:s|ped)?|stumbl\w*|collaps\w*|thud|drop(?:s|ped)?|faint\w*)\b|d[üu][şs]t[üu]|y[ıi]ğ[ıi]ld/i.test(l.metin),
  },
];

/** The misfit rule a line's own sound breaks, if any. */
export function soundMisfit(l: SceneLine): (typeof SFX_MISFITS)[number] | undefined {
  return l.sfx ? SFX_MISFITS.find((m) => m.sfx === l.sfx && m.when(l)) : undefined;
}

/** The script as the council reads it: scene by scene, numbered lines, who is on stage, what they do. */
export function compactScript(episode: Episode, times?: ScriptTimes): string {
  const name = (id: string) => (episode.oyuncu_kadrosu.find((c) => c.id === id)?.gorunur ? id : `${id} (voice only)`);
  return episode.sahneler
    .map((sc, si) => {
      const kind = sc.harita?.merkez ? "map" : sc.kip === "fotograf" ? "photo" : "stage";
      const t = times?.scenes[si];
      const set = kind === "stage" && sc.ortam ? ` — set: ${sc.ortam.manzara}, ${sc.ortam.uslup}, ${sc.ortam.zaman}` : "";
      const stage = [...onStage(sc)];
      const head = `SCENE ${sc.id} — ${kind} — ${sc.mekan}${set}${stage.length ? ` — on stage: ${stage.join(", ")}` : ""}${t ? ` — ${t.start.toFixed(0)}–${t.end.toFixed(0)} s` : ""}`;
      const lines = sc.satirlar.map((l, li) => {
        const low = times?.lowRetention?.find((c) => c.sahne === sc.id && c.satir === li);
        const lowTag = low ? `low-retention gap ${low.gapS.toFixed(1)} s${low.cuttable ? ", cuttable" : ""}` : "";
        const extra = [l.jest ? `gesture ${l.jest}` : "", l.hareket ? `move ${l.hareket}` : "", l.balon ? `bubble "${l.balon}"` : "", l.oyun?.length ? `acts: ${l.oyun.map((a) => [a.karakter, a.jest, a.duygu, a.efekt].filter(Boolean).join(" ")).join("; ")}` : "", l.sfx ? `sound ${l.sfx}${((m) => (m ? ` (does not fit: ${m.neden}; better ${m.yerine})` : ""))(soundMisfit(l))}` : "", lowTag].filter(Boolean).join(", ");
        return `  #${li} ${name(l.karakter)} (${l.duygu}): ${l.metin}${extra ? ` [${extra}]` : ""}`;
      });
      return [head, ...lines].join("\n");
    })
    .join("\n");
}

export interface CouncilContext {
  readonly baslik: string;
  readonly sureSn: number;
  readonly shorts: boolean;
  /** Our pace against the studied references, one line each. */
  readonly tempo?: readonly string[];
  /** The QC rows the cut failed. */
  readonly qc?: readonly string[];
  /** What the other brains and the measures found (quality frames, layout, sound…), one line each. */
  readonly bulgular?: readonly string[];
  /** The episode's tone ("mizahi": the council never asks for the humour to go). Filled from the episode by holdCouncil. */
  readonly ton?: string;
  /**
   * The source bank's facts that carry a number (sourcedNumberFacts), shown to the historian. On the Baghdad Short
   * (13 Nov 2026) the historian, who never saw the bank, called "108,589 men" and "walls 25 metres tall" exaggerated and
   * unclear in the sources — both are in the bank word for word — and AYAS ordered them blurred.
   */
  readonly kaynakSayilari?: readonly string[];
}

/** A humorous episode's standing rule for every critic, AYAS and the writer (owner, 13 Nov 2026). */
const HUMOUR_RULE = "This is a humorous video: never make a line serious or take its joke out — a joke that falls flat is made funnier or subtler, and stays a joke; a grave moment is answered with a deadpan line, not with the humour removed.";
const NUMBER_RULE = "Numbers, dates and measurements in the lines come from the verified source bank: never call them exaggerated or unclear, and never ask for one to be dropped or replaced by a vague phrase (\"tens of thousands\", \"high and thick\").";

/**
 * What the humourist can ask for and the studio can make. On the Iran war Short (27 Nov 2026) its notes asked for the
 * X-Files theme, a "cha-ching" and a captain cartoon that no menu item could build; it now names one of our own sound
 * effects for a gag and writes a pop-culture or modern comparison as our own line, never another work's tune or quote.
 */
export const HUMOUR_TOOLBOX = `YOUR TOOLBOX (what the studio can make):
- A line ("satir"): a deadpan aside, an absurd modern comparison ("like your Wi-Fi dropping mid-game"), a character talking like a modern person, understatement, a callback to an earlier joke. Pop culture only as our own words (an everyday habit, a gadget, a meme-like phrase), never a film's, show's or song's title line, quote or theme tune — those cannot be used.
- A sound on a line ("oyun", name it in "oneri" by its id): ${SFX_IDS.map((id) => `${id} (${SFX_NOTES[id]})`).join(", ")}. A sound lands at the start of the line; a line marked "sound" already has one, unless it is marked "does not fit" — then name the better one.
- An act ("oyun"): the characters on stage react with a gesture or a face while the line is said.`;

export function criticPrompt(beyin: Critic, script: string, ctx: CouncilContext, lessons: readonly string[], example = "s1"): string {
  const bank = beyin === "arastirma" && ctx.kaynakSayilari?.length ? `\nVERIFIED IN THE SOURCE BANK (the script's numbers were checked against these):\n${ctx.kaynakSayilari.map((x) => `- ${x}`).join("\n")}\n${NUMBER_RULE}\n` : "";
  const humour = ctx.ton === "mizahi" ? `\n${HUMOUR_RULE}\n` : "";
  const toolbox = beyin === "mizah" ? `\n${HUMOUR_TOOLBOX}\n` : "";
  return `You are ${CRITIC_ROLES[beyin]} in the council of an animated history video studio. AYAS, the director, will decide what to fix in this first cut of "${ctx.baslik}" (${Math.round(ctx.sureSn)} s, ${ctx.shorts ? "a YouTube Short, watched on a phone and shown as the whole 16:9 picture" : "a YouTube video"}). Judge it ONLY from your discipline; another brain covers the rest.
${bank}${humour}${toolbox}
${((m) => (m.length ? `\nWHAT WAS MEASURED IN THE CUT:\n${m.map((x) => `- ${x}`).join("\n")}\n` : ""))([...(CRITIC_SEES[beyin].includes("tempo") ? (ctx.tempo ?? []) : []), ...(CRITIC_SEES[beyin].includes("qc") ? (ctx.qc ?? []).map((q) => `QC failed: ${q}`) : []), ...(CRITIC_SEES[beyin].includes("bulgular") ? (ctx.bulgular ?? []) : [])])}${lessons.length ? `\nYOUR LESSONS (earlier episodes, studied reference videos, the owner's rules):\n${lessons.map((l) => `- ${l}`).join("\n")}\n` : ""}
SCRIPT (#n = line number; "on stage" = who can act; acts = what characters do while a line is said):
${script}

ASK YOURSELF: ${CRITIC_FOCUS[beyin]}

Score the cut 1–10 from your discipline (8 = good enough to publish, 10 = as good as the best history channels) and write at most ${MAX_NOTES} notes, worst first. Each note points to one scene (and a line when it is about a line), says in Turkish what is wrong ("sorun") and the concrete fix ("oneri"), and names the fix: "satir" = rewrite that line; "kes" = cut a redundant/low-retention filler line that adds no sourced number, hook or visual cue; "oyun" = the characters on stage act it out during that line; "set" = the stage scene's set does not fit what happens; "yok" = none of these can fix it. "sahne" is the scene id exactly as written after SCENE, "satir" a plain number. Keep "sorun" and "oneri" under 200 characters each. Faces, likeness and costumes are judged by other brains: never write notes about them.
Return ONLY JSON: {"puan": 7, "notlar": [{"sahne": "${example}", "satir": 3, "sorun": "...", "oneri": "...", "eylem": "satir|kes|oyun|set|yok"}]}`;
}

export function parseCriticReport(beyin: Critic, text: string, episode: Pick<Episode, "sahneler">, first = 1): CriticReport | undefined {
  const v = readJsonAnswer<{ puan?: unknown; notlar?: unknown }>(text);
  const score = typeof v?.puan === "number" ? v.puan : typeof v?.puan === "string" ? Number.parseFloat(v.puan) : NaN;
  if (!v || !Number.isFinite(score)) return undefined;
  const notes = (Array.isArray(v.notlar) ? (v.notlar as Record<string, unknown>[]) : []).flatMap((n): CriticNote[] => {
    const sc = findScene(episode, n?.sahne);
    const sorun = clip(n?.sorun, 300);
    if (!sc || !sorun) return [];
    const li = lineIndex(sc, n.satir);
    const eylem = (["satir", "kes", "oyun", "set"] as const).find((k) => k === n.eylem) ?? "yok";
    return [{ id: "", beyin, sahne: sc.id, ...(li !== undefined ? { satir: li } : {}), sorun, oneri: clip(n.oneri, 300), eylem }];
  });
  return { beyin, puan: Math.max(1, Math.min(10, Math.round(score))), notlar: notes.slice(0, MAX_NOTES).map((n, i) => ({ ...n, id: `n${first + i}` })) };
}

const noteLine = (episode: Episode, n: CriticNote) => {
  const line = n.satir !== undefined ? episode.sahneler.find((s) => s.id === n.sahne)?.satirlar[n.satir] : undefined;
  return `${n.id} (${n.beyin}) ${n.sahne}${n.satir !== undefined ? `#${n.satir}` : ""} [${n.eylem}]: ${n.sorun} → ${n.oneri}${line ? ` | line: ${line.karakter}: "${line.metin}"` : ""}`;
};

export function replyPrompt(beyin: Critic, episode: Episode, notes: readonly CriticNote[]): string {
  return `You are ${CRITIC_ROLES[beyin]} in the council of an animated history video studio. The other brains wrote these notes on the first cut of "${episode.baslik}":
${notes.filter((n) => n.beyin !== beyin).map((n) => `- ${noteLine(episode, n)}`).join("\n")}

From your discipline, support the notes you agree with and object to the ones whose fix would harm the video (a rewrite that would break a fact or lose a joke, an action that would distract from the line, a set change that would not fit the period…), each objection with its reason in Turkish. Leave out notes you have no view on.
Return ONLY JSON: {"destek": ["n3"], "itiraz": [{"id": "n5", "neden": "..."}]}`;
}

export function parseReply(beyin: Critic, text: string, ids: ReadonlySet<string>): CriticReply {
  const v = readJsonAnswer<{ destek?: unknown; itiraz?: unknown }>(text);
  const destek = (Array.isArray(v?.destek) ? v!.destek : []).map(String).filter((id) => ids.has(id));
  const itiraz = (Array.isArray(v?.itiraz) ? (v!.itiraz as Record<string, unknown>[]) : []).flatMap((x) => (ids.has(String(x?.id)) && clip(x.neden, 300) ? [{ id: String(x.id), neden: clip(x.neden, 300) }] : []));
  return { beyin, destek: [...new Set(destek)], itiraz };
}

/** Other disciplines that must support a note, with none objecting, before it counts as helpful. */
export const NOTE_BRIDGE_MIN = 2;

export type NoteStatus = "yardimci" | "tartismali" | "bekliyor";

/**
 * A note's standing by the Community Notes (Birdwatch) bridging rule (owner approved the brains' proposal, 4 Dec 2026:
 * "Integrate a community-sourced fact-checking model"): each brain is a different viewpoint, so a note is helpful only
 * when at least NOTE_BRIDGE_MIN other disciplines support it and none objects, disputed when its objections match or
 * outnumber its support, and otherwise still needs ratings. Computed, not asked of a model, so AYAS sees the same
 * verdict for the same replies.
 */
export function noteStatus(note: Pick<CriticNote, "id" | "beyin">, replies: readonly CriticReply[]): NoteStatus {
  const others = replies.filter((r) => r.beyin !== note.beyin);
  const pro = others.filter((r) => r.destek.includes(note.id)).length;
  const con = others.filter((r) => r.itiraz.some((x) => x.id === note.id)).length;
  if (con > 0 && con >= pro) return "tartismali";
  return pro >= NOTE_BRIDGE_MIN && con === 0 ? "yardimci" : "bekliyor";
}

export function councilMean(reports: readonly CriticReport[]): number {
  return reports.length ? Math.round((reports.reduce((a, r) => a + r.puan, 0) / reports.length) * 10) / 10 : 0;
}

export function directorPrompt(episode: Episode, script: string, reports: readonly CriticReport[], replies: readonly CriticReply[], earlier: readonly string[], maxEdits = MAX_EDITS): string {
  const notes = reports.flatMap((r) => r.notlar);
  const views = (id: string) => {
    const pro = replies.filter((r) => r.destek.includes(id)).map((r) => r.beyin);
    const con = replies.flatMap((r) => r.itiraz.filter((x) => x.id === id).map((x) => `${r.beyin}: ${x.neden}`));
    return `${pro.length ? ` | supported by ${pro.join(", ")}` : ""}${con.length ? ` | objections — ${con.join("; ")}` : ""}`;
  };
  const standing = (n: CriticNote) => ` | ${{ yardimci: "HELPFUL", tartismali: "DISPUTED", bekliyor: "NEEDS RATINGS" }[noteStatus(n, replies)]}`;
  const stages = episode.sahneler.filter((s) => onStage(s).size).map((s) => `${s.id}: ${[...onStage(s)].join(", ")}`).join("; ");
  return `You are AYAS, the director and manager of an animated history video studio. Your council (script writer, historian, humour writer, picture critic) debated the first cut of "${episode.baslik}". Scores: ${reports.map((r) => `${r.beyin} ${r.puan}/10`).join(", ")}.

NOTES (with the other brains' support and objections):
${notes.map((n) => `- ${noteLine(episode, n)}${views(n.id)}${standing(n)}`).join("\n") || "- none"}
${earlier.length ? `\nYOUR EARLIER DECISIONS AND HOW THEY WORKED:\n${earlier.map((l) => `- ${l}`).join("\n")}\n` : ""}
SCRIPT:
${script}

Decide what to fix in ONE revision round, using ONLY these fixes:
1. {"tur": "satir", "sahne", "satir", "talimat": "<English instruction to the script writer>"} — the writer rewrites that line, keeping its speaker and facts;
2. {"tur": "oyun", "sahne", "satir", "oyun": [{"karakter", "jest", "duygu", "efekt"}], "sfx"} — characters ON STAGE in that scene act during the line (the speaker's own entry sets the gesture and face it speaks with; one entry per character); jest: ${GESTURES.join(", ")}; duygu: ${EMOTIONS.join(", ")}; efekt: ${EFFECTS.join(", ")}; optional "sfx": a sound at the start of a line that has none yet, or in place of a sound marked "does not fit" (any scene, "oyun" may then be empty): ${SFX_IDS.join(", ")};
3. {"tur": "set", "sahne", "manzara", "tasarim"} — a stage scene gets another place: manzara one of ${LANDSCAPES.join(", ")}, and/or "tasarim" a new English description of the drawn place with NO people in it (the characters stand on the stage in front of it);
4. {"tur": "kes", "sahne", "satir"} — cut a redundant or low-retention filler line completely (only when the scene keeps at least one other line and the cut line carries no sourced number, hook, closing question, card or map cue).
On stage: ${stages || "nobody"}. "sahne" is the scene id exactly as written after SCENE (like "${exampleScene(episode)}"); "satir" is the line's number as a plain number.
Faces, likeness and costumes are not yours to fix here: the retouch brain redesigns them by its own measures; never use a set or an act for them.
${NUMBER_RULE} A note asking for that is wrong: leave it out.${episode.ton === "mizahi" ? `\n${HUMOUR_RULE} A note asking for that is wrong: leave it out.` : ""}
At most ${maxEdits} fixes, the most valuable first. Prefer HELPFUL notes (several disciplines support them, none objects), act on a DISPUTED note only when its objections are wrong, weigh every objection, and leave out what these fixes cannot change. If the cut is good enough, order no fix. Every fix has "neden": its reason in Turkish.
Return ONLY JSON: {"ozet": "<two Turkish sentences: your verdict and what you change>", "duzeltmeler": [...]}`;
}

/**
 * AYAS's answer as fixes the production can apply: only known scenes and lines, only characters on that stage (never
 * the speaker of the line), only the menu's gestures, faces, effects and landscapes, no set on a map or photo scene,
 * one fix of a kind per scene line, at most `maxEdits`.
 */
export function parseDecision(episode: Episode, text: string, maxEdits = MAX_EDITS): Omit<DirectorDecision, "yeniden"> | undefined {
  const v = readJsonAnswer<{ ozet?: unknown; duzeltmeler?: unknown }>(text);
  if (!v) return undefined;
  const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur).map((c) => c.id));
  const seen = new Set<string>();
  const touchedLines = new Set<string>();
  const cutLines = new Set<string>();
  const cutsPerScene = new Map<string, number>();
  let totalCuts = 0;
  const edits: DirectorEdit[] = [];
  for (const e of Array.isArray(v.duzeltmeler) ? (v.duzeltmeler as Record<string, unknown>[]) : []) {
    const sc = findScene(episode, e?.sahne);
    if (!sc || edits.length >= maxEdits) continue;
    const neden = clip(e.neden, 300);
    const li = lineIndex(sc, e.satir);
    const key = `${e.tur}|${sc.id}|${e.tur === "set" ? "" : li}`;
    if (seen.has(key)) continue;
    const lKey = li !== undefined ? `${sc.id}#${li}` : "";
    if (lKey && cutLines.has(lKey)) continue;
    if (e.tur === "satir" && li !== undefined && clip(e.talimat, 400)) {
      edits.push({ tur: "satir", sahne: sc.id, satir: li, talimat: clip(e.talimat, 400), neden });
      touchedLines.add(lKey);
    } else if (e.tur === "kes" && li !== undefined) {
      const alreadyCut = cutsPerScene.get(sc.id) ?? 0;
      if (totalCuts >= MAX_CUTS_PER_ROUND || touchedLines.has(lKey) || sc.satirlar.length - alreadyCut <= 1 || !canCutLine(episode, sc.id, li)) continue;
      edits.push({ tur: "kes", sahne: sc.id, satir: li, neden });
      cutLines.add(lKey);
      cutsPerScene.set(sc.id, alreadyCut + 1);
      totalCuts++;
    } else if (e.tur === "oyun" && li !== undefined && (Array.isArray(e.oyun) || e.sfx !== undefined)) {
      const stage = onStage(sc);
      // A sound only where the line has none or a misfit one (a fight's sword or a fall's thud stays on its cue).
      const had = sc.satirlar[li]!;
      const sfx = SFX_IDS.includes(e.sfx as SfxId) && e.sfx !== had.sfx && (!had.sfx || soundMisfit(had)) ? (e.sfx as SfxId) : undefined;
      const acts = (Array.isArray(e.oyun) ? (e.oyun as Record<string, unknown>[]) : []).flatMap((a): LineAct[] => {
        const id = String(a?.karakter ?? "");
        if (!stage.has(id) || !visible.has(id)) return [];
        const act: LineAct = {
          karakter: id,
          ...(GESTURES.includes(a.jest as never) ? { jest: a.jest as LineAct["jest"] } : {}),
          ...(EMOTIONS.includes(a.duygu as never) ? { duygu: a.duygu as LineAct["duygu"] } : {}),
          ...(EFFECTS.includes(a.efekt as never) ? { efekt: a.efekt as LineAct["efekt"] } : {}),
        };
        return act.jest || act.duygu || act.efekt ? [act] : [];
      });
      // One act per character, its first gesture, face and effect (AYAS once gave the captain three gestures for a line).
      const merged = new Map<string, LineAct>();
      for (const a of acts) {
        const had = merged.get(a.karakter);
        merged.set(a.karakter, had ? { ...a, ...had } : a);
      }
      const once = [...merged.values()];
      if (!once.length && !sfx) continue;
      edits.push({ tur: "oyun", sahne: sc.id, satir: li, oyun: once, ...(sfx ? { sfx } : {}), neden });
      touchedLines.add(lKey);
    } else if (e.tur === "set" && isStage(sc)) {
      const manzara = LANDSCAPES.includes(e.manzara as V3Landscape) ? (e.manzara as V3Landscape) : undefined;
      const tasarim = clip(e.tasarim, 600);
      if (!manzara && tasarim.length < 20) continue;
      edits.push({ tur: "set", sahne: sc.id, ...(manzara ? { manzara } : {}), ...(tasarim.length >= 20 ? { tasarim } : {}), neden });
    } else continue;
    seen.add(key);
  }
  const asked = Array.isArray(v.duzeltmeler) ? Math.min(v.duzeltmeler.length, maxEdits) : 0;
  return { ozet: clip(v.ozet, 600), duzeltmeler: edits, ...(asked > edits.length ? { elenen: asked - edits.length } : {}) };
}

const SEP = "\u0001";
const lineKey = (sahne: string, satir: number) => `${sahne}${SEP}${satir}`;

/**
 * A Short's rewritten line may grow this much at most (share of its old length, and a few characters): the Zanzibar
 * remake's retouch round (4 Nov 2026) let lines grow up to 1.8× and the 48 s Short ran 60.1 s, over the ceiling.
 */
export const SHORT_REWRITE_GROWTH = 1.1;
const SHORT_REWRITE_SLACK = 15;

export function rewritePrompt(episode: Episode, edits: readonly DirectorEdit[], dil: string, opts: { readonly short?: boolean } = {}): string {
  const rows = edits.flatMap((e) => {
    if (e.tur !== "satir") return [];
    const sc = episode.sahneler.find((s) => s.id === e.sahne)!;
    const line = sc.satirlar[e.satir]!;
    const before = sc.satirlar[e.satir - 1];
    const after = sc.satirlar[e.satir + 1];
    return [`- ${e.sahne}#${e.satir} — ${line.karakter} (${line.duygu}): "${line.metin}"${line.balon ? ` | bubble: "${line.balon}"` : ""}\n  before: ${before ? `${before.karakter}: "${before.metin}"` : "(scene start)"} | after: ${after ? `${after.karakter}: "${after.metin}"` : "(scene end)"}\n  AYAS: ${e.talimat}`];
  });
  return `You are the script writer of "${episode.baslik}" (an animated history video, ${episode.donem}). AYAS, the director, asked for these lines to be rewritten. Write each new line in the video's language (${dil === "tr" ? "Turkish" : "American English"}); keep its speaker, every name, date and fact it carries — every number and measurement exactly as written, never a vaguer phrase — and add no new fact (when AYAS asks for context, use only what the other lines already say);${episode.ton === "mizahi" ? " a line that was a joke stays a joke (a subtler joke is still a joke);" : ""} keep it at most 240 characters and ${opts.short ? "NO LONGER than its old line — this is a YouTube Short at its time limit; a funny line stays funny" : "within about ±40% of its old length"}; keep stage directions in (parentheses) only where the old line had them; follow AYAS's instruction. "metin" holds only the spoken words — never the speaker's name or a "NAME:" label. A line with a speech bubble gets a new "balon" of at most 8 words taken from the new line.
${rows.join("\n")}
Return ONLY JSON, "sahne" and "satir" as given above: {"satirlar": [{"sahne": "${edits.find((e) => e.tur === "satir")?.sahne ?? exampleScene(episode)}", "satir": 3, "metin": "...", "balon": "..."}]}`;
}

const bubbleWords = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").split(/\s+/).filter(Boolean);

/**
 * A rewritten line's speech bubble: the writer's, when it has at most 8 words and most of them are in the new line;
 * else the new line's last sentence cut to 8 words — an old bubble never hangs over a line that no longer says it.
 */
export function bubbleFor(metin: string, offered: string): string {
  const words = new Set(bubbleWords(metin));
  const b = bubbleWords(offered);
  if (b.length && b.length <= 8 && b.filter((w) => words.has(w)).length / b.length >= 0.6) return offered;
  const last = metin.split(/(?<=[.!?…])\s+/).filter((s) => s.trim()).pop() ?? metin;
  const cut = last.trim().split(/\s+/);
  return cut.length <= 8 ? last.trim() : `${cut.slice(0, 8).join(" ").replace(/[,;:]$/, "")}…`;
}

const MONTHS =
  /^(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)$/iu;
const SENTENCE_STARTERS = new Set(["the", "a", "an", "at", "on", "in", "but", "and", "after", "before", "well", "so", "then", "now", "yes", "no", "oh", "please", "even", "right", "who", "what", "why", "how", "is", "it", "i", "we", "you", "they", "he", "she", "this", "that", "history", "bu", "ve", "ama", "sonra", "önce"]);

/**
 * What a rewritten line says that the old one did not and the episode nowhere does: numbers, months, and names
 * (capitalised words) — the writer's new facts. The rewrite prompt forbids them and the fact check missed some: the
 * Zanzibar remake's rounds wrote "After Sultan Hamoud died on August 25…" and "At exactly 9:00 AM, August 27, Rawson
 * delivered his ultimatum" (it was delivered on the 26th, ran out at 9:00 on the 27th). Empty: nothing new.
 */
export function newFacts(episode: Episode, oldLine: string, newLine: string): string[] {
  const norm = (s: string) => s.toLocaleLowerCase("en-US").replace(/[’']s$/u, "");
  const tokens = (s: string) => s.split(/[^\p{L}\p{N}:’']+/u).filter(Boolean);
  const old = new Set(tokens(oldLine).map(norm));
  const known = new Set([
    ...old,
    ...episode.sahneler.flatMap((sc) => sc.satirlar.flatMap((l) => tokens(l.metin).map(norm))),
    ...episode.oyuncu_kadrosu.flatMap((c) => tokens(`${c.ad} ${c.id}`).map(norm)),
    ...tokens(`${episode.baslik} ${episode.konu} ${episode.donem}`).map(norm),
  ]);
  const out: string[] = [];
  // A sentence's first word is capitalised anyway ("Forward, Thirteenth! Into history!"): only later ones may be names.
  const sentenceStart = new Set(newLine.split(/(?<=[.!?…])\s+/u).map((s) => norm(tokens(s)[0] ?? "")));
  for (const [i, t] of tokens(newLine).entries()) {
    const n = norm(t);
    const isNumber = /\d/.test(t);
    const isMonth = MONTHS.test(t);
    const isName = /^\p{Lu}/u.test(t) && !SENTENCE_STARTERS.has(n) && i > 0 && !sentenceStart.has(n);
    // Numbers and months must be in the old line itself (a date moved from elsewhere is still a new claim here).
    if ((isNumber || isMonth) && !old.has(n)) out.push(t);
    else if (isName && !known.has(n)) out.push(t);
  }
  return [...new Set(out)];
}

/** The numbers a text carries, thousands separators dropped ("108,589" → "108589"). */
export function numbersIn(s: string): string[] {
  return [...new Set((s.match(/\d[\d,.]*\d|\d/g) ?? []).map((n) => n.replace(/,(?=\d{3}\b)/g, "").replace(/\.$/, "")))];
}

/** The numbers of the old line a rewrite no longer says (a line was fact-checked with them; a rewrite may not drop one). */
export function lostNumbers(oldLine: string, newLine: string): string[] {
  const now = new Set(numbersIn(newLine));
  return numbersIn(oldLine).filter((n) => !now.has(n));
}

/**
 * The source bank's facts whose numbers the script says, for the historian (at most `max`). Baghdad Short, 13 Nov
 * 2026: "108,589 men" and "walls 25 metres tall, 7 to 10 wide" were bank facts word for word.
 */
export function sourcedNumberFacts(bank: Pick<SourceBank, "olgular"> | undefined, episode: Pick<Episode, "sahneler">, max = 12): string[] {
  if (!bank) return [];
  const said = new Set(episode.sahneler.flatMap((sc) => sc.satirlar.flatMap((l) => numbersIn(l.metin))));
  return [...new Set(bank.olgular.filter((o) => numbersIn(o.metin).some((n) => said.has(n))).map((o) => o.metin.replace(/\s+/g, " ").trim().slice(0, 240)))].slice(0, max);
}

const BLUR_NUMBER = /\b(?:avoid|drop|remove|omit|instead of|replace|rather than|vaguer?|general(?:ise|ize)?|approximate|round(?:ed)?)\b[^.]{0,60}\b(?:numbers?|figures?|counts?|measurements?|statistics?|dimensions?|exact|precise)\b|\btens of thousands\b|\bthousands of\b|\bhigh and thick\b/i;
const DROP_HUMOUR = /\bserious(?:ness|ly)?\b|\bless (?:humou?rous|funny|jokey|comic)\b|\bmore (?:dramatic|solemn|grave|sober)\b|\b(?:remove|drop|cut|avoid|lose|without|no|tone down)\b[^.]{0,30}\b(?:jokes?|humou?r|gags?|quips?|comedy)\b|\bnot (?:a |as a )?joke\b/i;

/**
 * Why a line fix must not be applied (Turkish reason + English lesson), or undefined. Baghdad Short, 13 Nov 2026: the
 * council called sourced numbers exaggerated, and AYAS ordered "say 'tens of thousands' instead of '108,589 men'",
 * walls "high and thick" instead of their sourced measurements, and three jokes made serious in a humorous video; the
 * rewrite check only looked for added facts, so the round would have delivered a vaguer, flatter video.
 */
export function refuseInstruction(episode: Pick<Episode, "ton" | "sahneler">, edit: Extract<DirectorEdit, { tur: "satir" }>): Pick<RefusedFix, "neden" | "ders"> | undefined {
  const line = episode.sahneler.find((s) => s.id === edit.sahne)?.satirlar[edit.satir]?.metin ?? "";
  if (numbersIn(line).length && BLUR_NUMBER.test(edit.talimat))
    return { neden: "kaynaklı sayıyı belirsiz ifadeyle değiştirmek istiyor", ders: "Never order a line's sourced number or measurement replaced by a vague phrase; the numbers were checked against the source bank." };
  if (episode.ton === "mizahi" && DROP_HUMOUR.test(edit.talimat))
    return { neden: "mizahi videoda espriyi ciddileştirmek istiyor", ders: "In a humorous video never order a joke made serious or dramatic; ask for a funnier or subtler joke instead." };
  return undefined;
}

/**
 * A rewritten line without a leading speaker label. The Taranto Short's second retouch round (11 Nov 2026) got
 * "SWORDFISH PILOT : Flying slow biplanes at night into flak?…" from the writer, and the voice read the label aloud.
 * Only a label naming a cast member (its id, full name, or the name's first or last word, any case) is cut, so a
 * line that opens "Rule one: never fly at night" stays as it is.
 */
export function withoutSpeakerLabel(episode: Episode, metin: string): string {
  const m = /^\s*([^:.!?"]{1,60}?)\s*:\s*(\S[\s\S]*)$/u.exec(metin);
  if (!m) return metin;
  const fold = (s: string) => s.toLocaleLowerCase("en-US").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const names = new Set(
    episode.oyuncu_kadrosu.flatMap((c) => {
      const words = c.ad.trim().split(/\s+/);
      return [c.id, c.ad, words[0] ?? "", words[words.length - 1] ?? ""].map(fold).filter(Boolean);
    }),
  );
  return names.has(fold(m[1]!)) ? m[2]!.trim() : metin;
}

/** The writer's rewrites that can be used: an ordered line, a new non-empty text of a sane length; a bubble only where one was. */
export function parseRewrites(episode: Episode, edits: readonly DirectorEdit[], text: string, opts: { readonly short?: boolean; readonly refused?: RefusedFix[] } = {}): LineRewrite[] {
  const asked = new Set(edits.flatMap((e) => (e.tur === "satir" ? [lineKey(e.sahne, e.satir)] : [])));
  const v = readJsonAnswer<{ satirlar?: unknown }>(text);
  const out = new Map<string, LineRewrite>();
  for (const r of Array.isArray(v?.satirlar) ? (v!.satirlar as Record<string, unknown>[]) : []) {
    const sc = findScene(episode, r?.sahne);
    const key = lineKey(sc?.id ?? "", Number(r?.satir));
    if (!sc || !asked.has(key) || out.has(key)) continue;
    const line = sc.satirlar[Number(r.satir)]!;
    // A stage direction "(stands tall)" only where the old line had one (the Caesar dry run's writer added one).
    const said = withoutSpeakerLabel(episode, clip(r.metin, 240));
    const metin = line.metin.includes("(") ? said : said.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    const longest = opts.short ? Math.max(line.metin.length * SHORT_REWRITE_GROWTH, line.metin.length + SHORT_REWRITE_SLACK) : Math.max(line.metin.length * 1.8, line.metin.length + 80);
    if (!metin || metin === line.metin || metin.length > longest || metin.length < Math.min(12, line.metin.length)) continue;
    // No new numbers, dates or names (the writer's facts are not checked against the sources line by line).
    if (newFacts(episode, line.metin, metin).length) continue;
    // No number of the old line dropped: it was fact-checked with it (Baghdad Short, 13 Nov 2026: "108,589 men" →
    // "tens of thousands"). Reported to the caller, so the brains learn it.
    const lost = lostNumbers(line.metin, metin);
    if (lost.length) {
      opts.refused?.push({ sahne: sc.id, satir: Number(r.satir), talimat: metin, neden: `yeniden yazım kaynaklı sayıyı düşürdü (${lost.join(", ")})`, ders: "A rewrite must keep every number and measurement of the old line exactly; a vaguer phrase loses a sourced fact." });
      continue;
    }
    const balon = line.balon ? bubbleFor(metin, clip(r.balon, 70)) : "";
    out.set(key, { sahne: sc.id, satir: Number(r.satir), eski: line.metin, metin, ...(balon ? { balon } : {}) });
  }
  return [...out.values()];
}

const isLineRefKey = (k: string): boolean => k === "satir" || k.endsWith("_satir");

function collectSceneLineRefs(node: unknown, out: Set<number>): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectSceneLineRefs(item, out);
    return;
  }
  for (const [k, v] of Object.entries(node)) {
    if (k === "satirlar") continue;
    if (isLineRefKey(k) && typeof v === "number" && Number.isInteger(v)) out.add(v);
    else collectSceneLineRefs(v, out);
  }
}

function shiftSceneLineRefs<T>(node: T, cutAt: number): T {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map((item) => shiftSceneLineRefs(item, cutAt)) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "satirlar") out[k] = v;
    else if (isLineRefKey(k) && typeof v === "number" && Number.isInteger(v)) out[k] = v > cutAt ? v - 1 : v;
    else out[k] = shiftSceneLineRefs(v, cutAt);
  }
  return out as T;
}

/**
 * Whether line `satir` of `sahne` may be safely cut as a redundant/low-retention chunk (Kurgu brain proposal,
 * owner-approved 9 Dec 2026): never the opening hook (scene 0 line 0), never the episode's closing line, never a
 * scene's only line, never a line carrying sourced numbers or a comic speech-bubble punchline in a humorous episode,
 * and never a line anchored by a card, picture, crowd move or map cue.
 */
export function canCutLine(episode: Pick<Episode, "ton" | "sahneler">, sahne: string, satir: number): boolean {
  const si = episode.sahneler.findIndex((s) => s.id === sahne);
  if (si < 0) return false;
  const sc = episode.sahneler[si]!;
  if (!Number.isInteger(satir) || satir < 0 || satir >= sc.satirlar.length || sc.satirlar.length <= 1) return false;
  if (si === 0 && satir === 0) return false;
  if (si === episode.sahneler.length - 1 && satir === sc.satirlar.length - 1) return false;
  const line = sc.satirlar[satir]!;
  if (numbersIn(line.metin).length > 0) return false;
  if (episode.ton === "mizahi" && sc.duygu === "komik" && Boolean(line.balon?.trim())) return false;
  const refs = new Set<number>();
  collectSceneLineRefs(sc, refs);
  return !refs.has(satir);
}

/**
 * Identifies low-retention chunks on a rendered cut by matching visual-event dead stretches (`>= minGapS`) against the
 * spoken line timings that occupy them, marking whether each chunk can be cut outright (`cuttable`) or must be tightened
 * by rewriting/acting instead.
 */
export function lowRetentionChunks(
  episode: Pick<Episode, "ton" | "sahneler">,
  lines: readonly { readonly sceneIndex: number; readonly lineIndex: number; readonly start: number; readonly end: number }[],
  events: readonly number[],
  opts: { readonly minGapS?: number; readonly durationS?: number } = {},
): LowRetentionChunk[] {
  const minGapS = opts.minGapS ?? LOW_RETENTION_GAP_S;
  const durationS = opts.durationS ?? Math.max(0, ...lines.map((l) => l.end), ...events);
  if (!(durationS > 0) || !lines.length) return [];
  const points = [0, ...events.filter((t) => t > 0 && t < durationS), durationS].sort((a, b) => a - b);
  const found = new Map<string, LowRetentionChunk>();
  for (let i = 1; i < points.length; i++) {
    const fromS = points[i - 1]!;
    const toS = points[i]!;
    const gapS = Math.round((toS - fromS) * 100) / 100;
    if (gapS < minGapS) continue;
    for (const l of lines) {
      const sahne = episode.sahneler[l.sceneIndex]?.id;
      if (!sahne) continue;
      const overlapS = Math.min(toS, l.end) - Math.max(fromS, l.start);
      const lenS = Math.max(0.01, l.end - l.start);
      if (overlapS < Math.min(2, lenS * 0.5)) continue;
      const key = `${sahne}#${l.lineIndex}`;
      const prev = found.get(key);
      if (!prev || gapS > prev.gapS) {
        found.set(key, {
          sahne,
          satir: l.lineIndex,
          fromS: Math.round(fromS * 100) / 100,
          toS: Math.round(toS * 100) / 100,
          gapS,
          cuttable: canCutLine(episode, sahne, l.lineIndex),
        });
      }
    }
  }
  return [...found.values()].sort((a, b) => b.gapS - a.gapS || a.fromS - b.fromS);
}

/**
 * The episode with AYAS's fixes: rewritten lines (a line without a usable rewrite keeps its text), acts added to the
 * line's own (one per character, AYAS's wins), redundant/low-retention lines cut (shifting downstream `satir` cues),
 * and the set's landscape and design replaced. Pure; the caller validates.
 */
export function applyEdits(episode: Episode, edits: readonly DirectorEdit[], rewrites: readonly LineRewrite[]): Episode {
  const texts = new Map(rewrites.map((r) => [lineKey(r.sahne, r.satir), r] as const));
  return {
    ...episode,
    sahneler: episode.sahneler.map((sc) => {
      const mine = edits.filter((e) => e.sahne === sc.id);
      if (!mine.length) return sc;
      const set = mine.find((e): e is Extract<DirectorEdit, { tur: "set" }> => e.tur === "set");
      let satirlar = sc.satirlar.map((l, li): SceneLine => {
        const rw = texts.get(lineKey(sc.id, li));
        const act = mine.find((e): e is Extract<DirectorEdit, { tur: "oyun" }> => e.tur === "oyun" && e.satir === li);
        let out: SceneLine = l;
        if (rw && mine.some((e) => e.tur === "satir" && e.satir === li)) out = { ...out, metin: rw.metin, ...(rw.balon ? { balon: rw.balon } : {}) };
        if (act) {
          // The speaker's own act is the line's gesture, face and effect (the render never plays "oyun" on the speaker).
          const own = act.oyun.find((a) => a.karakter === l.karakter);
          const others = act.oyun.filter((a) => a.karakter !== l.karakter);
          if (own) out = { ...out, ...(own.jest ? { jest: own.jest } : {}), ...(own.duygu ? { duygu: own.duygu } : {}), ...(own.efekt ? { efekt: own.efekt } : {}) };
          if (others.length) out = { ...out, oyun: [...new Map([...(l.oyun ?? []), ...others].map((a) => [a.karakter, a] as const)).values()] };
          if (act.sfx && (!l.sfx || soundMisfit(l))) out = { ...out, sfx: act.sfx };
        }
        return out;
      });
      let updated: EpisodeScene = {
        ...sc,
        satirlar,
        ...(set?.manzara && sc.ortam ? { ortam: { ...sc.ortam, manzara: set.manzara } } : {}),
        ...(set?.tasarim ? { arka_plan_sorgusu: { ...sc.arka_plan_sorgusu, tasarim: set.tasarim } } : {}),
      };
      const cuts = [...new Set(mine.filter((e): e is Extract<DirectorEdit, { tur: "kes" }> => e.tur === "kes").map((e) => e.satir))]
        .filter((i) => i >= 0 && i < satirlar.length)
        .sort((a, b) => b - a);
      for (const cutAt of cuts) {
        if (satirlar.length <= 1) break;
        satirlar = satirlar.filter((_, idx) => idx !== cutAt);
        updated = { ...shiftSceneLineRefs(updated, cutAt), satirlar };
      }
      return updated;
    }),
  };
}

/** The rewrites the fact check flags (wrong or disputed), with its reason; the other claims (old lines) are not the rewrite's. */
export function droppedRewrites(rewrites: readonly LineRewrite[], claims: readonly { readonly sahne: string; readonly satir: number; readonly karar: string; readonly gerekce?: string }[]): (LineRewrite & { readonly gerekce: string })[] {
  return rewrites.flatMap((r) => {
    const c = claims.find((x) => x.sahne === r.sahne && Number(x.satir) === r.satir && (x.karar === "yanlis" || x.karar === "tartismali"));
    return c ? [{ ...r, gerekce: c.gerekce ?? c.karar }] : [];
  });
}

/** The fixes that are in effect: a line fix only with its rewrite (an unusable rewrite drops it). */
export function effectiveEdits(edits: readonly DirectorEdit[], rewrites: readonly LineRewrite[]): DirectorEdit[] {
  const done = new Set(rewrites.map((r) => lineKey(r.sahne, r.satir)));
  return edits.filter((e) => e.tur !== "satir" || done.has(lineKey(e.sahne, e.satir)));
}

/** The earliest production step the fixes need: new or cut words rebuild audio/timeline, a new set is drawn, an act is rendered. */
export function editsStep(edits: readonly DirectorEdit[]): "ses" | "gorsel" | "render" | undefined {
  if (edits.some((e) => e.tur === "satir" || e.tur === "kes")) return "ses";
  if (edits.some((e) => e.tur === "set")) return "gorsel";
  return edits.length ? "render" : undefined;
}

export function editLine(e: DirectorEdit): string {
  if (e.tur === "satir") return `${e.sahne}#${e.satir} satır yeniden yazılacak: ${e.talimat}`;
  if (e.tur === "kes") return `${e.sahne}#${e.satir} düşük tutmalı dolgu satırı kesilecek${e.neden ? `: ${e.neden}` : ""}`;
  if (e.tur === "oyun") return `${e.sahne}#${e.satir} sahnede oynanacak: ${[...e.oyun.map((a) => [a.karakter, a.jest, a.duygu, a.efekt].filter(Boolean).join(" ")), ...(e.sfx ? [`${e.sfx} efekti`] : [])].join("; ")}`;
  return `${e.sahne} seti değişecek: ${[e.manzara, e.tasarim].filter(Boolean).join(" — ")}`;
}

/** The session as a council transcript (Turkish, for KURUL.md and AYAS's inbox). */
export function sessionDebate(s: CouncilSession): DebateEntry[] {
  return [
    ...s.raporlar.flatMap((r) => [{ rol: `${BRAIN_NAMES[r.beyin]} (${r.puan}/10)`, metin: r.notlar.length ? r.notlar.map((n) => `${n.id} ${n.sahne}${n.satir !== undefined ? `#${n.satir}` : ""}: ${n.sorun} → ${n.oneri} [${n.eylem}]`).join(" · ") : "not yok" }]),
    ...s.yanitlar.filter((y) => y.destek.length || y.itiraz.length).map((y) => ({ rol: BRAIN_NAMES[y.beyin], metin: [y.destek.length ? `destekliyor: ${y.destek.join(", ")}` : "", ...y.itiraz.map((x) => `itiraz ${x.id}: ${x.neden}`)].filter(Boolean).join(" · ") })),
    s.karar
      ? { rol: BRAIN_NAMES.sef, metin: `kurul ${s.puan}/10. ${s.karar.ozet}${s.karar.duzeltmeler.length ? ` Düzeltmeler: ${s.karar.duzeltmeler.map(editLine).join(" · ")}` : " Düzeltme yok."}${s.karar.elenen ? ` (${s.karar.elenen} düzeltme menü kurallarına uymadığı için elendi)` : ""}` }
      : { rol: BRAIN_NAMES.sef, metin: `kurul ${s.puan}/10 — ${s.kararYok ?? "karar istenmedi"}` },
    ...(s.karar?.reddedilen ?? []).map((r) => ({ rol: "Rötuş koruması", metin: `${r.sahne}#${r.satir} reddedildi — ${r.neden}: "${r.talimat}"` })),
    ...(s.karar?.yeniden ?? []).map((r) => ({ rol: BRAIN_NAMES.kurgu, metin: `${r.sahne}#${r.satir}: "${r.eski}" → "${r.metin}"` })),
  ];
}

/**
 * Holds one round's council: every critic reports (a critic whose answer is unreadable is left out), every critic
 * answers the others' notes, then — when the cut is under the bar and a round is left — AYAS decides and the writer
 * rewrites the ordered lines. `check` validates the episode the fixes would make (the production's own validator);
 * fixes that would make an invalid episode are dropped as a whole.
 */
export async function holdCouncil(input: {
  readonly budget: V3Budget;
  readonly critic: V3ModelChoice;
  readonly director: V3ModelChoice;
  readonly episode: Episode;
  readonly dil: string;
  readonly round: number;
  readonly canRevise: boolean;
  readonly context: CouncilContext;
  readonly times?: ScriptTimes;
  readonly lessons: (beyin: Critic) => Promise<readonly string[]>;
  readonly earlier: readonly string[];
  readonly check: (e: Episode) => void;
  /**
   * The script's fact check (the production's editor against its source bank) on the episode the rewrites make: the
   * claims it finds wrong or disputed. A rewritten line it flags is dropped and the old one — already checked — stays
   * (Zanzibar remake, 4 Nov 2026: a rewrite asked for "context" wrote "After Sultan Hamoud died…" — Hamad died; Hamoud
   * succeeded him). Undefined: no check (as before).
   */
  readonly factCheck?: (e: Episode) => Promise<readonly { readonly sahne: string; readonly satir: number; readonly karar: string; readonly gerekce?: string }[] | undefined>;
  readonly maxEdits?: number;
  /**
   * The humour critic's own model (a satire-tuned local model, `humourModel`); its report falls back to `critic` when it
   * fails or answers twice unreadably. Undefined: `ATOLYE_V3_MIZAH_MODEL` decides, unset as before.
   */
  readonly humour?: V3ModelChoice;
  readonly log?: (s: string) => void;
}): Promise<CouncilSession> {
  const log = input.log ?? (() => {});
  const humour = input.humour ?? humourModel();
  const spent0 = input.budget.spentUsd;
  const script = compactScript(input.episode, input.times);
  const context: CouncilContext = { ...input.context, ton: input.context.ton ?? input.episode.ton };
  const raporlar: CriticReport[] = [];
  const okunamayan: { beyin: Critic; ham: string }[] = [];
  for (const beyin of COUNCIL_CRITICS) {
    const prompt = criticPrompt(beyin, script, context, await input.lessons(beyin), exampleScene(input.episode));
    // An unreadable answer is asked once more (the picture critic's JSON broke twice in the Caesar dry runs).
    let r: CriticReport | undefined;
    let last = "";
    const choices = beyin === "mizah" && humour ? [humour, input.critic] : [input.critic];
    for (const [i, choice] of choices.entries()) {
      if (r) break;
      if (i) log(`  kurul: ${BRAIN_NAMES[beyin]} kendi modeliyle (${choices[0]!.model}) okunur yanıt veremedi, olağan eleştirmen soruluyor`);
      for (let attempt = 0; attempt < 2 && !r; attempt++) {
        const out = await input.budget.generate(`kurul-${beyin}`, choice, attempt ? `${prompt}\n\nYour last answer could not be read as JSON. Return ONLY the JSON object.` : prompt, { maxTokens: 1_800 }).catch((e: Error) => (log(`  kurul: ${BRAIN_NAMES[beyin]} yanıt veremedi (${e.message.slice(0, 120)})`), undefined));
        if (!out) break;
        last = out.result.content;
        r = parseCriticReport(beyin, last, input.episode, raporlar.reduce((a, x) => a + x.notlar.length, 0) + 1);
      }
    }
    if (r) raporlar.push(r);
    else if (last) {
      okunamayan.push({ beyin, ham: last.slice(0, 300) });
      log(`  kurul: ${BRAIN_NAMES[beyin]} iki kez okunamayan yanıt verdi`);
    }
  }
  const puan = councilMean(raporlar);
  const notes = raporlar.flatMap((r) => r.notlar);
  const ids = new Set(notes.map((n) => n.id));
  const yanitlar: CriticReply[] = [];
  if (notes.length) {
    for (const r of raporlar) {
      if (!notes.some((n) => n.beyin !== r.beyin)) continue;
      const out = await input.budget.generate(`kurul-yanit-${r.beyin}`, input.critic, replyPrompt(r.beyin, input.episode, notes), { maxTokens: 700 }).catch(() => undefined);
      if (out) yanitlar.push(parseReply(r.beyin, out.result.content, ids));
    }
  }
  const base = { tur: input.round, puan, raporlar, yanitlar, ...(okunamayan.length ? { okunamayan } : {}) };
  const done = (rest: { karar?: DirectorDecision; kararYok?: string }): CouncilSession => ({ ...base, ...rest, maliyetUsd: Math.round((input.budget.spentUsd - spent0) * 1e6) / 1e6 });
  if (!raporlar.length) return done({ kararYok: "kurul yanıt vermedi" });
  if (!input.canRevise) return done({ kararYok: "rötuş turu hakkı kalmadı" });
  if (puan >= DIRECTOR_BAR && !raporlar.some((r) => r.puan < DIRECTOR_BAR - 1)) return done({ kararYok: `kesim eşiği geçti (${puan}/10 ≥ ${DIRECTOR_BAR})` });
  if (!notes.some((n) => n.eylem !== "yok")) return done({ kararYok: "menüdeki düzeltmelerle giderilecek not yok" });
  const out = await input.budget.generate("ayas-yonetmen", input.director, directorPrompt(input.episode, script, raporlar, yanitlar, input.earlier, input.maxEdits), { maxTokens: 2_000 }).catch((e: Error) => (log(`  AYAS (yönetmen) karar veremedi: ${e.message.slice(0, 120)}`), undefined));
  const parsed = out ? parseDecision(input.episode, out.result.content, input.maxEdits) : undefined;
  if (!parsed) return done({ kararYok: "AYAS'ın kararı okunamadı" });
  // The retouch guard (Baghdad Short, 13 Nov 2026): a line fix that would blur a sourced number or take the humour out
  // of a humorous video is refused before the writer is asked.
  const reddedilen: RefusedFix[] = [];
  const decision = {
    ...parsed,
    duzeltmeler: parsed.duzeltmeler.filter((e) => {
      const why = e.tur === "satir" ? refuseInstruction(input.episode, e) : undefined;
      if (why && e.tur === "satir") reddedilen.push({ sahne: e.sahne, satir: e.satir, talimat: e.talimat, ...why });
      return !why;
    }),
  };
  let yeniden: LineRewrite[] = [];
  if (decision.duzeltmeler.some((e) => e.tur === "satir")) {
    const short = { short: input.context.shorts };
    const rw = await input.budget.generate("ayas-yeniden-yazim", input.director, rewritePrompt(input.episode, decision.duzeltmeler, input.dil, short), { maxTokens: 2_000 }).catch(() => undefined);
    yeniden = rw ? parseRewrites(input.episode, decision.duzeltmeler, rw.result.content, { ...short, refused: reddedilen }) : [];
    if (yeniden.length && input.factCheck) {
      const claims = await input.factCheck(applyEdits(input.episode, decision.duzeltmeler.filter((e) => e.tur !== "kes"), yeniden)).catch((e: Error) => (log(`  yeniden yazılan satırların doğrulaması hata verdi: ${e.message.slice(0, 120)}`), undefined));
      // An unchecked rewrite is never voiced (13 Nov 2026 audit: a thrown or unreadable check kept every new line): the
      // old lines, already checked by the script step, stay.
      if (!claims) {
        log(`  AYAS'ın yeniden yazdığı ${yeniden.length} satır doğrulanamadı, eskileri kalıyor: ${yeniden.map((r) => `${r.sahne}#${r.satir}`).join(", ")}`);
        yeniden = [];
      }
      const flagged = droppedRewrites(yeniden, claims ?? []);
      for (const d of flagged) log(`  AYAS'ın yeniden yazdığı satır doğrulamadan geçmedi, eskisi kalıyor: ${d.sahne}#${d.satir} "${d.metin.slice(0, 90)}" — ${d.gerekce.slice(0, 160)}`);
      if (flagged.length) yeniden = yeniden.filter((r) => !flagged.some((d) => d.sahne === r.sahne && d.satir === r.satir));
    }
  }
  for (const r of reddedilen) log(`  rötuş koruması reddetti: ${r.sahne}#${r.satir} — ${r.neden}: "${r.talimat.slice(0, 120)}"`);
  const refused = reddedilen.length ? { reddedilen } : {};
  const duzeltmeler = effectiveEdits(decision.duzeltmeler, yeniden);
  try {
    if (duzeltmeler.length) input.check(applyEdits(input.episode, duzeltmeler, yeniden));
  } catch (e) {
    log(`  AYAS'ın düzeltmeleri geçersiz bölüm yapıyordu, uygulanmayacak: ${(e as Error).message.slice(0, 200)}`);
    return done({ karar: { ozet: decision.ozet, duzeltmeler: [], yeniden: [], ...refused }, kararYok: "düzeltmeler bölüm doğrulamasından geçmedi" });
  }
  return done({ karar: { ozet: decision.ozet, duzeltmeler, yeniden, ...(decision.elenen ? { elenen: decision.elenen } : {}), ...refused } });
}
