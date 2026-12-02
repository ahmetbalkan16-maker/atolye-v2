import type { Episode, EpisodeScene } from "../episode/EpisodeTypes";
import type { KategoriTarifi } from "../research/CategorySelector";
import type { EpisodeTimeline } from "../timeline/Timeline";
import { actionLines } from "./ShortOpening";
import { episodeNames, hookAnchor, hookLine } from "./HookFollow";
import { splitDirections } from "../tts/StageDirections";

/** The audience should see the story move, and hear its stake, before the long-form opening has spent eight seconds. */
export const LONG_OPENING_ACTION_BY_S = 8;
/** Approximate pre-action ceiling used while repairing a script, before synthesized line timings exist. */
const LONG_OPENING_WORDS_BEFORE_ACTION = 16;
const PRE_HOOK_BACKGROUND = /^(?:(?:by the time|back in)\b|(?:\d+\s+)?(?:years?|months?|weeks?)\s+(?:earlier|before|ago)\b|after\b.{0,120}\b(?:crossed|marched|sailed|travelled|traveled|journeyed|arrived|reached|set out|set off|had come)\b|(?:yil|yillar|ay|aylar)\s+once\b)/i;
const LONG_MONTH = "(?:january|february|march|april|may|june|july|august|september|october|november|december|ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik)";
const LONG_DATE_LEAD = new RegExp([
  "^(?:(?:in|on|by|around|during|back in)\\s+(?:the\\s+year\\s+)?(?:(?:1\\d{3}|20\\d{2})|\\d{1,4}\\s*(?:bc|bce|ad|ce)))\\b",
  `^(?:(?:in|on|by)\\s+)?${LONG_MONTH}\\s+(?:\\d{1,2}(?:st|nd|rd|th)?|(?:1\\d{3}|20\\d{2}))\\b`,
  `^(?:in|on|by)\\s+${LONG_MONTH}\\b`,
  `^(?:(?:on|by)\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\s+${LONG_MONTH}\\b`,
  "^m\\.?\\s*[os]\\.?\\s*\\d{1,4}\\b",
  "^\\d{1,4}\\s*(?:bc|bce|ad|ce|yilinda)\\b",
  "^\\d{4}(?=[,:.]|\\s+(?:was|saw|marked)\\b)",
].join("|"), "i");

interface OpeningAction { readonly scene: number; readonly line: number; readonly wordsBefore: number; readonly kind: "harita" | "sahne" }
interface OpeningAssessment {
  readonly hook?: { readonly scene: number; readonly line: number; readonly text: string };
  readonly hookFaults: readonly string[];
  readonly categoryFaults: readonly string[];
  readonly action?: OpeningAction;
}

const words = (text: string) => splitDirections(text).speech.split(/\s+/).filter((w) => /\p{L}|\d/u.test(w));

/** Visual actions that belong to a non-map category opener: an acted line, a live chart/counter, or an image reveal. */
function stageActionLines(scene: EpisodeScene): Set<number> {
  const out = new Set<number>();
  scene.satirlar.forEach((line, i) => {
    if ((line.hareket && line.hareket !== "dur") || (line.jest && line.jest !== "konus")) out.add(i);
    if (line.oyun?.some((a) => (a.jest && a.jest !== "konus") || a.efekt)) out.add(i);
  });
  for (const crowd of scene.kalabalik ?? []) if (crowd.hareket) out.add(crowd.hareket.satir);
  // A chart, a measured number, or a period-picture reveal can be the first meaningful beat in an icon/image opener.
  for (const card of scene.bilgi_kartlari ?? []) out.add(card.satir);
  if (scene.ara_goruntu_satir !== undefined) out.add(scene.ara_goruntu_satir);
  for (const picture of scene.gorseller ?? []) out.add(picture.satir);
  return out;
}

function actionLinesFor(scene: EpisodeScene, recipe: KategoriTarifi): Set<number> {
  return recipe.acilis.tur === "harita" ? actionLines(scene) : stageActionLines(scene);
}

function assessLongOpening(episode: Episode, recipe: KategoriTarifi): OpeningAssessment {
  const hook = hookLine(episode);
  const hookScene = hook ? episode.sahneler.findIndex((s) => s.id === hook.sahne) : -1;
  const hookLineIndex = hook ? hook.satir - 1 : -1;
  const hookFaults: string[] = [];
  if (!hook) hookFaults.push("first spoken line is missing");
  else {
    const anchor = hookAnchor(hook.metin, episodeNames(episode));
    const openingSpeech = splitDirections(hook.metin).speech.trim();
    const date = LONG_DATE_LEAD.exec(openingSpeech)?.[0];
    const backstory = PRE_HOOK_BACKGROUND.exec(openingSpeech)?.[0];
    if (!anchor) hookFaults.push("the first line has no concrete stake, consequence, number or name");
    if (date) hookFaults.push(`the first line opens on a date/time (\"${date}\")`);
    if (backstory) hookFaults.push(`the first line gives background before the hook (\"${backstory}\")`);
  }

  const firstScene = episode.sahneler[0];
  const expectsMap = recipe.acilis.tur === "harita";
  const firstSceneIsMap = Boolean(firstScene?.harita);
  const categoryFaults: string[] = [];
  if (expectsMap && !firstSceneIsMap) categoryFaults.push(`the ${recipe.id} opening must begin on its battle map`);
  if (!expectsMap && firstSceneIsMap) categoryFaults.push(`the ${recipe.id} opening uses a battle-map frame; open with its category's evidence/image/scene instead`);

  let spokenBefore = 0;
  let action: OpeningAction | undefined;
  for (const [sceneIndex, scene] of episode.sahneler.entries()) {
    const actionSet = actionLinesFor(scene, recipe);
    for (const [lineIndex, line] of scene.satirlar.entries()) {
      if (!action && actionSet.has(lineIndex)) action = { scene: sceneIndex, line: lineIndex, wordsBefore: spokenBefore, kind: recipe.acilis.tur === "harita" ? "harita" : "sahne" };
      if (action?.scene === sceneIndex && action.line === lineIndex) break;
      if (splitDirections(line.metin).speech) spokenBefore += words(line.metin).length;
    }
    if (action) break;
  }
  return { ...(hook ? { hook: { scene: hookScene, line: hookLineIndex, text: hook.metin } } : {}), hookFaults, categoryFaults, ...(action ? { action } : {}) };
}

/** Script repair asks for a concrete, category-matched hook and a visible story action in the opening eight seconds. */
export function longOpeningProblems(episode: Episode, recipe: KategoriTarifi): string[] {
  const assessment = assessLongOpening(episode, recipe);
  const problems = [
    ...assessment.hookFaults,
    ...assessment.categoryFaults,
    ...(!assessment.action ? ["no visible story action/reveal is planned in the opening"] : assessment.action.wordsBefore > LONG_OPENING_WORDS_BEFORE_ACTION ? [`the first visible action comes after ${assessment.action.wordsBefore} spoken words (keep it within about ${LONG_OPENING_ACTION_BY_S} seconds)`] : []),
  ];
  if (!problems.length) return [];
  return [`long-video opening: ${problems.join("; ")}; start with a category-accurate stake, put a real visual action/reveal under the opening narration by ${LONG_OPENING_ACTION_BY_S}s, and move dates/background later — LONG OPENING`];
}

export interface OpeningQcCheck { readonly ok: boolean; readonly text: string }

/** Measured post-render QC for a long video's opening; action time comes from the actual voice timeline. */
export function longOpeningChecks(episode: Episode, timeline: EpisodeTimeline, recipe: KategoriTarifi): OpeningQcCheck[] {
  const assessment = assessLongOpening(episode, recipe);
  const hookTiming = assessment.hook ? timeline.lines.find((l) => l.sceneIndex === assessment.hook!.scene && l.lineIndex === assessment.hook!.line) : undefined;
  const actionTiming = assessment.action ? timeline.lines.find((l) => l.sceneIndex === assessment.action!.scene && l.lineIndex === assessment.action!.line) : undefined;
  const categoryOk = assessment.categoryFaults.length === 0;
  const hookOk = !assessment.hookFaults.length && hookTiming !== undefined && hookTiming.start <= LONG_OPENING_ACTION_BY_S;
  const actionOk = Boolean(assessment.action && assessment.action.wordsBefore <= LONG_OPENING_WORDS_BEFORE_ACTION && actionTiming && actionTiming.start <= LONG_OPENING_ACTION_BY_S);
  const actionLabel = assessment.action?.kind ?? "görsel";
  return [
    { ok: hookOk, text: `Uzun video açılışı: kanca ve pay ${hookTiming ? `${hookTiming.start.toFixed(1)} sn'de` : "yok"}${assessment.hookFaults.length ? ` — ${assessment.hookFaults.join("; ")}` : ""} (somut tehlike/sonuç veya kanıtlı çelişki; tarih ve arka plan sonra; ≤ ${LONG_OPENING_ACTION_BY_S} sn)` },
    { ok: categoryOk, text: `Uzun video açılışı: kategori görüntüsü ${categoryOk ? `${recipe.id} için uygun` : `uygunsuz — ${assessment.categoryFaults.join("; ")}`} (${recipe.acilis.tur === "harita" ? "harita yalnız savaş kategorisinin açılışıdır" : "harita açılışı değil; kategoriye uygun kanıt, resim veya sahne"})` },
    { ok: actionOk, text: `Uzun video açılışı: gerçek görsel hamle ${actionTiming ? `${actionTiming.start.toFixed(1)} sn'de (${actionLabel})` : "YOK"} (kamera kayması tek başına sayılmaz; hedef ≤ ${LONG_OPENING_ACTION_BY_S} sn)` },
  ];
}
