/**
 * Atölye V3 — tek komutla bölüm, her dönem ve konu için: konu → araştırma + senaryo → gardırop (gerçek kişilerin
 * portreden, o yıla göre çizilen benzerliği dahil) → ses → ağız senkronu → dönem görselleri + setler → render → miks → final.
 *
 *   npx tsx scripts/atolye-v3.ts uret --konu "…" --donem "…" [--sure 90sn|45dk] [--ton mizahi] [--dil en|tr] (varsayılan en: Amerikan İngilizcesi)
 *        [--dizi "<dizi adı>" --dizi-no <n>] (bir dizinin bölümü: yazar önceki bölümleri bilir, kapakta "Fatih 06")
 *        [--kaynaklar <banka.json> | --wiki "Makale 1|Makale 2" | --arastirma-yok] [--saglayici ollama|openai] [--kategori <kategori id>]
 *        [--anlatici <ses id>] [--bolum <episode.json>] [--cikti <klasör>] [--altyazi-gom]
 *        [--from-step senaryo|gardirop|ses|senkron|gorsel|render|miks|birlestir] [--onizleme] [--yalniz-senaryo]
 *
 * Her adımın sonucu bölüm klasöründe dosya olarak durur; var olan adım atlanır, --from-step o adımdan itibaren
 * yeniden üretir; render ~3 dk'lık parçalarla yapılır, yarıda kalan render yalnız eksik parçaları çizer. --onizleme
 * 486p/15 fps render eder. OpenAI çağrıları video başına tavanla sınırlıdır (kısa video 1 $, uzun video 4 $).
 * Ekranda altyazı yoktur (konuşma yazısı ve isimler; --altyazi-gom eski gömülü altyazıyı açar).
 * Çıktılar: final.mp4 (+ yüklenecek adıyla aynı dosya, ör. battle-of-kosovo-1389-animated-history.mp4), altyazi.srt
 * (YouTube CC), CREDITS.md, aciklama.txt, QC.md (+ ara dosyalar).
 */
import { createHash } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { listTracksForMood } from "../src/lib/audio/music/MusicLibrary";
import { resolveOllamaBaseUrl, resolveOllamaConfig } from "../src/lib/ai/OllamaConfig";
import type { AIProvider } from "../src/lib/ai/providers/AIProvider";
import { OllamaProvider } from "../src/lib/ai/providers/OllamaProvider";
import { OpenAIProvider } from "../src/lib/ai/providers/OpenAIProvider";
import { ClipRanker, clipQuery } from "../src/lib/v3/backgrounds/ClipRanker";
import { ancientPlace, BackgroundDesigner, designFor, type DesignedSet, LANDSCAPE_NEGATIVE, landscapeOnly, momentDesign, momentText, periodRewritePrompt, readPeriodRewrite, rememberSetExample, setExamples, setRewriteKind } from "../src/lib/v3/backgrounds/BackgroundDesigner";
import { type CandidateVerdict, englishTitle, fitScore, MAX_JUDGED, MIN_FIT_SCORE, passes, periodFallback, pickBackground, type SceneForJudge, unreadableVerdicts, verdictLine } from "../src/lib/v3/backgrounds/BackgroundJudge";
import { commonsPreview, downloadCommons, searchCommonsVideos } from "../src/lib/v3/backgrounds/CommonsProvider";
import { cutFilmClip, designedCaption, filmCaption, maxDesignedPictures, pictureRequests } from "../src/lib/v3/backgrounds/MomentPictures";
import { drawnBackground } from "../src/lib/v3/backgrounds/DrawnSetChoice";
import { findPeriodCandidates, insertCaption, periodEndYear, reservePrioritySlots, reserveSubjectSlots } from "../src/lib/v3/backgrounds/HistorySources";
import { attributionLine, type CreditRecord, descriptionImageLines, judgeLicense, musicLicenseProblem, shownLicenceProblem } from "../src/lib/v3/backgrounds/LicenseFilter";
import { crowdCast, toRenderCast } from "../src/lib/v3/costumes/CastMapper";
import { checkLikenesses, designLikenesses, keepLikenesses, likenessHistory, likenessPlateau, type LikenessRecord, noteColours } from "../src/lib/v3/faces/LikenessDesigner";
import { clothesClashes, distinctLooks } from "../src/lib/v3/costumes/LookVariety";
import { loadMapData, type Polygon, withBothViews } from "../src/lib/v3/maps/MapBuilder";
import { landOf } from "../src/lib/v3/maps/LandUnits";
import { type CloseCoast, OHM_CREDIT, OSM_CREDIT } from "../src/lib/v3/maps/CloseCoast";
import { closeSiteLookup, hasCloseMap, prepareCloseMaps } from "../src/lib/v3/maps/CloseSite";
import { mapGroundFor } from "../src/lib/v3/maps/MapGround";
import { mapViewMix } from "../src/lib/v3/council/MapFramingCheck";
import { CLOSE_RELIEF_CREDIT, RELIEF_CREDIT, reliefAvailable } from "../src/lib/v3/maps/Relief";
import { checkEpisodePlaces, wikipediaPlaces } from "../src/lib/v3/maps/PlaceCheck";
import { HISTORICAL_BASEMAPS_CREDIT, loadSnapshot, nearestSnapshots, snapshotNames, withAtlasYears, yearLabel } from "../src/lib/v3/maps/HistoricalBorders";
import { withRouteZoom } from "../src/lib/v3/maps/RouteZoom";
import { canvaCoverFor } from "../src/lib/v3/thumbnail/CanvaClient";
import { coverWanted, designThumbnail, type ThumbnailResult } from "../src/lib/v3/thumbnail/ThumbnailDesigner";
import { categoryDescriptionBlock, chapterScenes, chapters, chapterText, descriptionLead, packagePrompt, packageQuestion, readPackage, uploadFileName, type YoutubePackage } from "../src/lib/v3/thumbnail/YoutubePackage";
import { BRAIN_NAMES, chiefReview, CouncilLog, councilMarkdown, isMeasureBrain, writeCouncilReport } from "../src/lib/v3/council/Council";
import { brainBudget, brainVision, steadyJudge } from "../src/lib/v3/council/BrainModels";
import { activeAdditions, harvestReport, tunedSetting } from "../src/lib/v3/council/SelfImprovement";
import { applyEdits, councilCapUsd, type CouncilSession, editLine, holdCouncil, lowRetentionChunks, sessionDebate, sourcedNumberFacts } from "../src/lib/v3/council/DirectorCouncil";
import { cutMeasures, detectCuts, gapLesson, isReferenceLesson, kindOf, listReferences, measureGaps, measuresLine, referenceTargets, speechMeasures, targetsLine, type VideoMeasures } from "../src/lib/v3/council/ReferenceStudy";
import { designedWindows, frameKindAt, layoutReview, narratedSpans, pixelReview, qualityReview, qualityTimes, shortsUiReview } from "../src/lib/v3/council/QualityBrain";
import { blockingLayoutFaults, type LayoutFault } from "../src/lib/v3/council/LayoutCheck";
import { emptyBottomCheck, scanFlatBottom } from "../src/lib/v3/council/PixelCheck";
import { openingSubjectCheck, openingSubjectPicture, sameWord, type PictureCandidate } from "../src/lib/v3/council/OpeningSubject";
import { AREA_TR, BALANCE_MIN_LU, BED_CLOSE_LU, BED_CLOSE_MAX_SHARE, VOICE_OVER_BED_MIN_LU, type VoiceOverBed, closingHoldS, CUE_MAX_CHARS, CUE_MAX_CPS, FREEZE_MIN_S, FREEZE_NOISE, GATE_TARGET, type GateCheck, gateLine, gateMarkdown, gateSummary, longestGapIn, parseFreezes, parseMomentary, parseSrt, qcChecks, scoreGate, speechMusicBalance, subtitleFaults, tc } from "../src/lib/v3/council/QualityGate";
import { decideRepair, describeRepair, type RepairAction } from "../src/lib/v3/council/RepairBrain";
import { similarCaseLines } from "../src/lib/v3/council/DevBrain";
import { CATEGORY_ID, readProductionCategory } from "../src/lib/v3/council/ProductionCategory";
import { firstTurnCheck, maxEventGapOf } from "../src/lib/v3/council/FirstTurn";
import { adChecks, loadAdRules } from "../src/lib/v3/council/AdSuitability";
import { recentStructures, sceneShapes, structureCheck } from "../src/lib/v3/council/StructureSimilarity";
import { brainCases, criticBriefing, factCheckBriefing } from "../src/lib/v3/council/BrainBriefing";
import { learnedRemedy, ollamaEmbedder, type OwnerRule, recall, remedyTopic, remember, seedRules, enableMeaningSearch } from "../src/lib/v3/council/ExperienceMemory";
import { bestRound, cutFaults, deliverAfterFailedRound, faultsDecided, finalDelivery, keepRound, keptRounds, LIKENESS_OK, likenessLessons, MAX_RETOUCH_ROUNDS, planRetouch, restoreRound, roundImproved, roundLine, roundScore, type RetouchPlan, retouchDebate, type RoundScore, roundVideo, withDirector } from "../src/lib/v3/council/RetouchBrain";
import { OpenAIVisionProvider } from "../src/lib/v3/wardrobe/OpenAIVision";
import { reviewCostumes } from "../src/lib/v3/wardrobe/WardrobeBrain";
import { loadAccessories, packCatalog } from "../src/lib/v3/costumes/CostumePackLoader";
import { applyParts, costumeRootsFor, designParts, partOrders, type PartRecord } from "../src/lib/v3/costumes/PartDesigner";
import { periodDressBlock, readAtlas } from "../src/lib/v3/costumes/PeriodAtlas";
import { ensureEra, withArchive } from "../src/lib/v3/costumes/PeriodArchivist";
import { beats, blankOpening, buildRenderPlan, cardBackdropCheck, CLOSING_TEMPO_S, closingTempoGaps, HOOK_S, OPENING_CHANGE_S, longestEmptyStretch, OPENING_HOLD_S, openingHook, opensOnNarrator, PICTURE_SHARE_TARGET, pictureShares, realPictureCount, realPictureWindows, type SceneInsert, type SceneShotPicture, SHORTS_PICTURE_SHARE_TARGET, shortShots, shotEventFrames, stageEmptyScenes } from "../src/lib/v3/director/Director";
import { CLOSE_MAP_MAX_KM, EPISODE_TONES, MAX_EPISODE_S, type Episode, type EpisodeTone, type SfxId } from "../src/lib/v3/episode/EpisodeTypes";
import { assertEpisode } from "../src/lib/v3/episode/EpisodeValidator";
import { armsOf } from "../src/lib/v3/episode/Period";
import { analyzeLines, hearLines, type LineSync, readWavPcm16 } from "../src/lib/v3/lipsync/LipSync";
import { EXTRA_MAX_TAKES, EXTRA_TAKE_BASE, extraSpeech, quietTailCut, rmsDb, scriptEndHeard, TAIL_FADE_S } from "../src/lib/v3/tts/ExtraSpeech";
import { measureBroken, measureWhine, whineLine } from "../src/lib/v3/mix/AudioQuality";
import { battleCredit, battleWindows, renderBattleBed } from "../src/lib/v3/mix/BattleBed";
import { measureLoudness, type MixDeclick, type MixHorn, planMusic, renderMix, sceneMusicMood, sfxCues, sfxLibraryFiles, verifiedMusicTracks } from "../src/lib/v3/mix/Mixer";
import { composeBeds, MusicComposer } from "../src/lib/v3/mix/MusicComposer";
import { type AmbienceBed, designSounds, SfxDesigner } from "../src/lib/v3/mix/SfxDesigner";
import type { V3Background, V3RenderPlan } from "../src/lib/v3/render/RenderPlanTypes";
import { remotionDeps, renderInChunks } from "../src/lib/v3/render/ChunkedRender";
import { addDepthMaps, depthDeps } from "../src/lib/v3/render/DepthMaps";
import { figureScaleFor, isShorts, lengthOk, lengthTopS, mapStageFor, outputFrame, rotatedShortArgs, SHORTS_SIZE, shortsLayout, shortsMinS, SHORTS_MAX_S, shortsTopS, STAGE_SIZE } from "../src/lib/v3/render/Format";
import { channelGoalNote, loadChannelGoals, openingChecks, openingPlanCheck, scenePlanCheck, shortBeatRule, subscribeTexts } from "../src/lib/v3/publish/ChannelGoals";
import { applyOpeningFixes, openingFixes, openingFixLine, studioMade } from "../src/lib/v3/council/OpeningRetouch";
import { applyShowFixes, planShowTold, showFixLine } from "../src/lib/v3/council/ShowTold";
import { reviewScriptData } from "../src/lib/v3/council/ScriptDataCheck";
import { applyLayoutFixes, layoutFixLine, planLayoutFixes } from "../src/lib/v3/council/LayoutRepair";
import { applyPictureWiden, type PictureMiss, planPictureWiden, widenFixLine } from "../src/lib/v3/council/PictureWiden";
import { applySoundFix, planSoundFixes, readSoundState, retakeKey, SOUND_STATE_FILE, soundFixLine, type SoundState } from "../src/lib/v3/council/SoundRepair";
import { DESCRIPTION_MAX_BYTES, fitDescriptionReport, REQUIRED_CREDIT } from "../src/lib/v3/publish/YoutubeUpload";
import { PREVIEW_SCALE } from "../src/lib/v3/render/RemotionRunner";
import { checkFacts, dialogueSceneRatio, ScriptError, writeScript } from "../src/lib/v3/script/ScriptEngine";
import { closingQuestion, ensureClosingLine, oneWordAnswerable } from "../src/lib/v3/script/ClosingLine";
import { OPENING_PICTURE_FLOOR, SHORT_MIN_PICTURES, SHORT_SHARES_FROM_S, toldNotShown } from "../src/lib/v3/script/MapRules";
import { slopHits } from "../src/lib/v3/script/SlopCheck";
import { openingScreenChecks } from "../src/lib/v3/script/ShortOpening";
import { longOpeningChecks } from "../src/lib/v3/script/LongOpening";
import { episodeNames, hookFollowLine } from "../src/lib/v3/script/HookFollow";
import { opensWithQuestion } from "../src/lib/v3/script/QuestionTitle";
import type { ScriptBrief, ScriptLanguage, SourceBank } from "../src/lib/v3/script/ScriptPrompts";
import { inventedPeople, type ArticleLookup } from "../src/lib/v3/research/CastCheck";
import { researchBankDir, researchDepoInput, researchTopicReusing } from "../src/lib/v3/research/ResearchReuse";
import { depoNote, noteLookup } from "../src/lib/v3/depo/DepoReuse";
import type { DepoInput } from "../src/lib/v3/depo/DepoStore";
import { fetchArticle, resolveTopic, type TopicResolution } from "../src/lib/v3/research/SourceResearch";
import { CategoryUnsure, secKategori } from "../src/lib/v3/research/CategorySelector";
import { loadRecipeIfAny, mapModeOf } from "../src/lib/v3/research/CategoryRecipe";
import { cardBackdropOf, musicLeanOf, prioritySourcesOf, recognisabilityAsked, sourceOrderOf, thumbnailStyleOf, transitionsOf } from "../src/lib/v3/research/CategoryMedia";
import type { KategoriTarifi } from "../src/lib/v3/research/CategorySelector";
import { adGate, adRisk } from "../src/lib/v3/orders/AdRisk";
import { EXIT_CATEGORY_PENDING } from "../src/lib/v3/orders/ProductionOrders";
import { episodeRunningGags, episodeSummary, loadSeries, recordEpisode, seriesBrief } from "../src/lib/v3/script/Series";
import { EXTRA_CAP_MAX_USD, fellBackChecks, V3Budget, type V3ModelChoice, type V3SpendEntry, videoCapUsd } from "../src/lib/v3/script/V3Budget";
import { buildTimeline, DEFAULT_TIMELINE, type EpisodeTimeline, fitTimeline, type LineAudio } from "../src/lib/v3/timeline/Timeline";
import { type TtsProviderId, TtsService, voiceCredit, type VoiceMap } from "../src/lib/v3/tts/Tts";
import { splitDirections } from "../src/lib/v3/tts/StageDirections";
import { coolGpuProvider, freeGpuMemory, unloadOllama, V3_OLLAMA_THERMAL, waitForCoolGpu } from "../src/lib/v3/util/Gpu";
import { healthDirs, healthLine, waitForPcHealth } from "../src/lib/v3/util/PcHealth";
import { runChecked, runProcess } from "../src/lib/v3/util/Proc";
import { PRODUCTION_STEPS, roundStartLine } from "../src/lib/v3/orders/ProductionOrders";
import { loadV3Settings, resolveV3Paths, type V3Paths, v3Secret } from "../src/lib/v3/V3Paths";

// One list with the order queue, which resumes an interrupted production after its last finished step.
const STEPS = PRODUCTION_STEPS;

/**
 * Paid-text providers for the script and part stages: OpenAI when chosen (the key is borrowed for this process
 * only), gemma4 as the free fallback the budget falls back to near the cap.
 */
function scriptBudget(paths: V3Paths, capUsd?: number, vision = false): { budget: V3Budget; providerName: "openai" | "ollama" } {
  const providerName = (arg("--saglayici") ?? process.env.ATOLYE_V3_SCRIPT_PROVIDER ?? "ollama") as "openai" | "ollama";
  if (providerName === "openai") {
    const key = v3Secret("OPENAI_API_KEY", paths.repoRoot);
    if (!key) throw new Error("OPENAI_API_KEY bulunamadı (ATOLYE_V3_SECRETS_ENV)");
    process.env.OPENAI_API_KEY = key;
    process.env.AI_PROVIDER = "openai";
  }
  const ollama = coolGpuProvider(new OllamaProvider(fetch, () => ({ ...resolveOllamaConfig(), model: process.env.ATOLYE_V3_OLLAMA_MODEL ?? "gemma4:12b", timeoutMs: 1_200_000, numCtx: 16_384, format: "json" as const, think: false }), V3_OLLAMA_THERMAL), (s) => console.log(s));
  return { providerName, budget: new V3Budget({ providers: { openai: vision ? new OpenAIVisionProvider() : new OpenAIProvider(), ollama }, fallback: { provider: "ollama" }, ...(capUsd !== undefined ? { capUsd } : {}) }) };
}

/**
 * The free local vision judge (gemma4 through Ollama) for period images, sets and portraits; it waits for a cool GPU
 * before every call (BrainModels.brainVision). `steady`: temperature 0 and a fixed seed — the quality brain's measured choice.
 */
function visionJudge(steady = false): AIProvider {
  return brainVision(steady);
}
type Step = (typeof STEPS)[number];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function seconds(text: string): number {
  const m = /^(?:(\d+)\s*dk)?\s*(?:(\d+)\s*(?:sn)?)?$/i.exec(text.trim());
  const total = m ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : NaN;
  if (!Number.isFinite(total) || total < 20 || total > MAX_EPISODE_S) throw new Error(`--sure 20 sn ile ${MAX_EPISODE_S / 60} dk arasında olmalı: ${text}`);
  return total;
}

function slug(text: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
  return text.toLocaleLowerCase("tr-TR").replace(/[çğıöşüâîû]/g, (c) => map[c] ?? c).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "bolum";
}

const readJson = async <T>(file: string): Promise<T> => JSON.parse(await fs.readFile(file, "utf8")) as T;
const writeJson = (file: string, data: unknown) => fs.writeFile(file, `${JSON.stringify(data, null, 2)}\n`);

/** Voices for a narration language: Turkish profiles have no `dil`, English ones `dil: "en"`. */
function voicesFor(map: VoiceMap, dil: ScriptLanguage): string[] {
  return Object.entries(map.sesler).filter(([, v]) => (v.dil ?? "tr") === dil).map(([id]) => id);
}

const PALETTE: Readonly<Record<ScriptLanguage, readonly string[]>> = {
  tr: ["mehmed", "halil", "zaganos", "urban", "konstantinos", "giustiniani", "yeniceri", "isci"],
  en: ["en-genc-lider", "en-gur-asker", "en-yasli-temkinli", "en-kurnaz", "en-ingiliz-asil", "en-telasli", "en-gundelik", "en-ingiliz-yasli", "en-ingiliz-genc", "en-kadin-lider", "en-kadin-genc", "en-kadin-ingiliz"],
};

/**
 * Voices: the narrator gets the language's narrator (or --anlatici); a character keeps the voice the script chose
 * when it exists for this language and nobody has it yet, else the next free one from the palette.
 */
function assignVoices(episode: Episode, known: ReadonlySet<string>, dil: ScriptLanguage, narrator: string): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>([narrator]);
  for (const c of episode.oyuncu_kadrosu) {
    if (!c.gorunur) out.set(c.id, narrator);
    else if (known.has(c.ses_id) && !used.has(c.ses_id)) {
      out.set(c.id, c.ses_id);
      used.add(c.ses_id);
    }
  }
  for (const c of episode.oyuncu_kadrosu) {
    if (out.has(c.id)) continue;
    const palette = PALETTE[dil].filter((v) => known.has(v));
    const pick = palette.find((v) => !used.has(v)) ?? palette[out.size % Math.max(1, palette.length)] ?? narrator;
    out.set(c.id, pick);
    used.add(pick);
  }
  return out;
}

/** Library sets (earlier SDXL renders) by keyword: tried first for a scene's set, and kept only if the judge agrees. */
const THEMES: readonly [RegExp, string][] = [
  [/bizans|konstantinopol|sur(lar)?\b|ayasofya|kilise|byzant/i, "byzantine"],
  [/saray|divan|taht|çadır|masa|meclis|palace|throne|tent|council/i, "ottoman"],
  [/liman|deniz|boğaz|kıyı|gemi|harbor|bosphorus|sea|shore/i, "harbor_early"],
  [/avlu|bahçe|inşaat|iskele|hisar|kale|şantiye|courtyard|fortress|castle|scaffold|building site/i, "courtyard_ottoman"],
  [/roma|senato|forum|rome|roman/i, "roman"],
  [/mısır|piramit|egypt|pyramid/i, "egyptian"],
  [/orman|forest/i, "forest"],
];

/** The set a scene's characters act in. */
interface SceneSet extends V3Background {
  readonly credit: CreditRecord;
  /**
   * bolum: the episode's own file; kutuphane: an earlier library render; tasarim: designed for this scene; arsiv: the
   * period image itself (no one on stage); konu: a real photo of the place or subject today (no set could be drawn);
   * ortam: the scene's drawn living set (its "ortam"), composed and animated by the renderer.
   */
  readonly kaynak: "bolum" | "kutuphane" | "tasarim" | "arsiv" | "harita" | "konu" | "ortam";
  readonly secim?: CandidateVerdict;
  /** A designed set the judge did not pass after every attempt (a QC miss, never silent). */
  readonly esikAlti?: boolean;
  readonly tohum?: number;
}

/** A picture shown in a scene: found online (a still or archive film) or designed (painted locally) when none was. */
type FoundPicture = SceneInsert & { readonly credit: CreditRecord; readonly secim: CandidateVerdict; readonly video?: boolean; readonly tasarim?: boolean };

/** A scene's visuals: its set, and the period image the narrator's lines cut away to (if one exists). */
interface SceneVisual {
  readonly set: SceneSet;
  readonly arsiv?: FoundPicture;
  /** The scene's further pictures (`gorseller`) that were found or designed, by the line they cut in at. */
  readonly gorseller?: readonly (FoundPicture & { readonly satir: number })[];
  readonly donemGorseli: "bulundu" | "bulunamadi" | "aranmadi" | "bolum" | "tasarlandi";
  /** What happened, in plain words, for the log and QC. */
  readonly not: string;
}

const extOf = (url: string) => (path.extname(new URL(url).pathname) || ".jpg").toLowerCase();

/** A 960 px JPEG of a local image for the vision judge (a full-size PNG is slow to send and adds nothing). */
async function localPreview(paths: V3Paths, file: string): Promise<Buffer> {
  await fs.mkdir(paths.asciiTemp, { recursive: true });
  const out = path.join(paths.asciiTemp, `onizleme-${Date.now()}-${Math.round(Math.random() * 1e6)}.jpg`);
  await runChecked(paths.ffmpeg, ["-v", "error", "-y", "-i", file, "-vf", "scale=960:-2", "-q:v", "4", out]);
  try {
    return await fs.readFile(out);
  } finally {
    await fs.rm(out, { force: true });
  }
}

function sceneForJudge(episode: Episode, si: number): SceneForJudge {
  const scene = episode.sahneler[si]!;
  const q = scene.arka_plan_sorgusu;
  return { konu: episode.konu, donem: episode.donem, mekan: scene.mekan, tr: q.tr, en: q.en, anlatim: scene.satirlar.slice(0, 3).map((l) => l.metin).join(" "), kisiler: episode.oyuncu_kadrosu.map((c) => c.ad).join(", "), ...(q.tasarim ? { tasarim: q.tasarim } : {}) };
}

/**
 * The category recipe the production runs under (kategori-cozumu.json of its folder), for the picture, cover, music and
 * transition leans (CategoryMedia). A war recipe and no recipe both lean nothing. An unreadable file or recipe is said
 * and means no lean: the script step has already refused an unsound recipe, so this only guards a hand-edited folder.
 */
async function productionRecipe(paths: V3Paths, work: string, log: (s: string) => void): Promise<KategoriTarifi | undefined> {
  try {
    return loadRecipeIfAny(paths.contentRoot, await readProductionCategory(work));
  } catch (e) {
    log(`⚠ kategori tarifi okunamadı (${(e as Error).message.slice(0, 160)}); görsel, kapak, müzik ve geçişte stüdyonun kendi ayarı kullanılıyor`);
    return undefined;
  }
}

/**
 * Every scene's visuals. Owner rule (20 Oct 2026): a background must belong to the period. For the narrator's
 * cutaways a period image is searched on history pages (Wikipedia article, The Met, Commons) and judged for subject
 * AND period; if none passes, no unrelated image is used and the log says so plainly. The characters' set comes
 * from the library when the judge passes it for this scene, else it is designed with local SDXL and judged the
 * same way (two rounds of two seeds). Order matters on a 12 GB card: judge (Ollama) → draw (SDXL) → judge.
 */
async function resolveVisuals(paths: V3Paths, work: string, episode: Episode, dil: ScriptLanguage, log: (s: string) => void, redrawSets: ReadonlySet<string> = new Set()): Promise<SceneVisual[]> {
  const pub = path.join(work, "public", "bg");
  await fs.mkdir(pub, { recursive: true });
  const cache = path.join(paths.workRoot, "_onbellek", "commons");
  const judge = visionJudge();
  const clip = new ClipRanker(paths, log);
  // The category recipe's picture leans (owner plan 13): source order, first-asked sources kept in the judge's window, and
  // recognisability asked of the opening picture. None for war and for no recipe.
  const recipe = await productionRecipe(paths, work, log);
  const sourceOrder = sourceOrderOf(recipe);
  const prioritySources = prioritySourcesOf(recipe);
  const askRecognisable = recognisabilityAsked(recipe);
  const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur).map((c) => c.id));
  const periodEnd = periodEndYear(episode.donem);
  const used = new Set<string>();
  const n = episode.sahneler.length;
  const arsiv: (SceneVisual["arsiv"] | undefined)[] = Array(n).fill(undefined);
  const durum: SceneVisual["donemGorseli"][] = Array(n).fill("aranmadi");
  const notlar: string[] = Array(n).fill("");
  const sets: (SceneSet | undefined)[] = Array(n).fill(undefined);
  // The library set the judge saw for a scene and did not pass: a stand-in if no drawing passes either.
  const library: ({ theme: string; v: CandidateVerdict } | undefined)[] = Array(n).fill(undefined);
  // Further pictures (`gorseller`) per scene, and every picture still missing after the search — painted in 1b.
  const extras: (FoundPicture & { satir: number })[][] = Array.from({ length: n }, () => []);
  const missing: { si: number; slot: "ana" | number; satir: number; text: string; narration: string; stem: string }[] = [];
  /**
   * One picture of a moment: archive film first when asked (free Commons films, the period's own), else period stills
   * from the history sources; judged for subject and period, the best passing one downloaded. None: nothing is shown
   * and the caller may have it painted.
   */
  const findPicture = async (si: number, q: { en: string; wiki?: string; ara?: readonly string[]; commonsCategory?: string; film?: boolean }, narration: string, stem: string): Promise<{ got?: FoundPicture; note: string }> => {
    // The opening scene's pictures must make the subject recognisable at first glance when the recipe asks for it.
    const sj = { ...sceneForJudge(episode, si), en: q.en, anlatim: narration, ...(askRecognisable && si === 0 ? { taninirlik: true } : {}) };
    if (q.film) {
      const films = (await searchCommonsVideos(cache, q.en).catch((e: Error) => (log(`  film araması başarısız (${e.message.slice(0, 60)})`), [])))
        // A film made long after the period is no archive film of it (a 1960s documentary about 1915).
        .filter((c) => !used.has(c.url) && (c.year === undefined || periodEnd === undefined || c.year <= periodEnd + 10));
      log(`  ${stem}: arşiv filmi aranıyor — ${films.length} aday`);
      const pick = await pickBackground(films, sj, judge, (c) => commonsPreview(cache, c), log, { mode: "arsiv", max: 6 });
      for (const v of pick.verdicts) log(`  ${passes(v) ? "✓" : "·"} film ${verdictLine(v)}`);
      const passing = films.slice(0, pick.verdicts.length).map((c, i) => ({ c, v: pick.verdicts[i]! })).filter((x) => passes(x.v)).sort((a, b) => fitScore(b.v) - fitScore(a.v));
      for (const { c, v } of passing) {
        const raw = path.join(work, "arsiv-film", `${stem}${path.extname(new URL(c.url).pathname) || ".webm"}`);
        const clip = path.join(pub, `${stem}-film.mp4`);
        const credit = await downloadCommons(c, raw, cache).catch((e: Error) => (log(`  ${stem}: film indirilemedi (${e.message})`), undefined));
        if (!credit || !(await cutFilmClip(paths.ffmpeg, paths.ffprobe, raw, clip))) continue;
        used.add(c.url);
        return { got: { src: `bg/${stem}-film.mp4`, caption: filmCaption(insertCaption(c, dil), dil), credit: { ...credit, assetId: path.basename(clip), note: "arşiv filmi (Wikimedia Commons)" }, secim: v, video: true }, note: `arşiv filmi bulundu (${verdictLine(v)})` };
      }
    }
    // The same lookup made before is told and written to the Depo (answers, previews and downloads come from _onbellek/commons).
    if (await noteLookup(paths.workRoot, { query: q.en, periodEnd, production: path.basename(work) }, log)) log(`  ${stem}: bu dönem görseli araması daha önce yapılmış — önbellekten okunuyor`);
    const found = await findPeriodCandidates(cache, { ...(q.wiki ? { wiki: q.wiki } : {}), query: q.en, ...(episode.sahneler[si]?.mekan ? { place: episode.sahneler[si]!.mekan } : {}), ...(q.ara?.length ? { alternatives: q.ara } : {}), ...(q.commonsCategory ? { commonsCategory: q.commonsCategory } : {}) }, periodEnd, sourceOrder ? { sourceOrder } : {});
    // CLIP orders the candidates first, so the judge's looks go to the likeliest pictures (search order without it).
    // The subject's own pictures (its category, Wikidata, other Wikipedias) keep SUBJECT_SLOTS of the judge's looks.
    const fresh = reservePrioritySlots(reserveSubjectSlots(await clip.order(found.candidates.filter((c) => !used.has(c.url)), clipQuery({ en: q.en, mekan: episode.sahneler[si]!.mekan }), (c) => commonsPreview(cache, c)), MAX_JUDGED), MAX_JUDGED, prioritySources);
    log(`${stem}: dönem görseli aranıyor — ${found.report.join(", ")}`);
    const pick = await pickBackground(fresh, sj, judge, (c) => commonsPreview(cache, c), log, { mode: "arsiv" });
    for (const v of pick.verdicts) log(`  ${passes(v) ? "✓" : "·"} ${verdictLine(v)}`);
    // Passing candidates best first; one that cannot be downloaded gives way to the next.
    const passing = fresh
      .slice(0, pick.verdicts.length)
      .map((c, i) => ({ c, v: pick.verdicts[i]! }))
      .filter((x) => passes(x.v))
      .sort((a, b) => fitScore(b.v) - fitScore(a.v));
    for (const { c, v } of passing) {
      const file = path.join(pub, `${stem}-donem${extOf(c.downloadUrl)}`);
      const credit = await downloadCommons(c, file, cache).catch((e: Error) => (log(`  ${stem}: ${c.title.slice(0, 50)} indirilemedi (${e.message})`), undefined));
      if (!credit) continue;
      used.add(c.url);
      // A title in another language gets its English for the plate (owner, 21 Nov 2026); the credit keeps the original.
      const en = dil === "en" ? await englishTitle(judge, c.credit.title, c.description) : undefined;
      if (en) log(`  ${stem}: başlık İngilizceye çevrildi: "${c.credit.title.slice(0, 60)}" → "${en}"`);
      return { got: { src: `bg/${path.basename(file)}`, caption: insertCaption(c, dil, en), credit, secim: v }, note: `döneme ait görsel bulundu (${verdictLine(v)})` };
    }
    const best = [...pick.verdicts].sort((a, b) => fitScore(b) - fitScore(a))[0];
    return { note: `DÖNEME AİT GÖRSEL BULUNAMADI — ${pick.verdicts.length} aday incelendi${best ? ` (en iyisi: ${verdictLine(best)})` : ""}. İlgisiz görsel KULLANILMADI` };
  };
  const librarySet = async (theme: string, v: CandidateVerdict, esikAlti: boolean): Promise<SceneSet> => {
    await fs.copyFile(path.join(paths.backdropLibrary, `${theme}.png`), path.join(pub, `${theme}.png`));
    return { src: `bg/${theme}.png`, kind: "set", kaynak: "kutuphane", secim: v, ...(esikAlti ? { esikAlti: true } : {}), credit: { assetId: `bg-${theme}`, kind: "image", title: `Atölye yerel SDXL sahnesi — ${theme}`, author: "Atölye (yerel SDXL üretimi)", license: "CreativeML Open RAIL++-M (üretilen görsel)", attributionRequired: false } };
  };

  // 1) Period images, and library sets the judge accepts for the scene.
  for (let si = 0; si < n; si++) {
    const scene = episode.sahneler[si]!;
    const q = scene.arka_plan_sorgusu;
    if (q.dosya) {
      await fs.copyFile(path.resolve(work, q.dosya), path.join(pub, path.basename(q.dosya)));
      sets[si] = { src: `bg/${path.basename(q.dosya)}`, kind: q.tur ?? "set", kaynak: "bolum", credit: { assetId: `bg-${scene.id}`, kind: "image", title: path.basename(q.dosya), author: q.yazar ?? "bölüm dosyası", license: q.lisans ?? "bölümde belirtilmedi", ...(q.kaynak_url ? { sourceUrl: q.kaynak_url } : {}), attributionRequired: (() => { const v = judgeLicense(q.lisans); return !v.ok || v.attributionRequired; })() } };
      durum[si] = "bolum";
      notlar[si] = "arka plan bölüm dosyasında verilmiş";
      continue;
    }
    // A map scene's marked line (ara_goruntu_satir): its period picture is cut in there, the map stays the scene.
    const mapLine = scene.harita?.merkez && scene.ara_goruntu_satir !== undefined ? scene.satirlar[scene.ara_goruntu_satir] : undefined;
    if (scene.harita?.merkez) {
      // A drawn map is the whole picture (characters, if any, speak from badges on it): no set to design.
      const plain = path.join(pub, "harita-zemin.png");
      if (!existsSync(plain)) await runChecked(paths.ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x22406a:s=1920x1080", "-frames:v", "1", plain]);
      sets[si] = { src: "bg/harita-zemin.png", kind: "archival", kaynak: "harita", credit: { assetId: "natural-earth-50m", kind: "image", title: "Natural Earth 1:50m (harita verisi)", author: "Natural Earth", license: "Public domain", sourceUrl: "https://www.naturalearthdata.com/", attributionRequired: false } };
      durum[si] = "aranmadi";
      notlar[si] = "çizili harita sahnesi (Natural Earth)";
      if (!mapLine) continue;
    }
    const sj = sceneForJudge(episode, si);
    const narrated = mapLine !== undefined || scene.satirlar.some((l) => !visible.has(l.karakter));
    // The scene's further pictures (`gorseller`), each searched for the line it cuts in at.
    for (const req of pictureRequests(scene)) {
      const line = scene.satirlar[req.satir];
      const stem = `${scene.id}-g${Number(req.slot) + 1}`;
      const r = await findPicture(si, req, line?.metin ?? "", stem);
      if (r.got) extras[si]!.push({ ...r.got, satir: req.satir });
      else {
        log(`⚠ ${stem}: ${r.note}`);
        missing.push({ si, slot: req.slot, satir: req.satir, text: momentText(req.an, req.en, line?.metin ?? ""), narration: line?.metin ?? "", stem: `${stem}-an` });
      }
    }
    if (narrated) {
      // The cutaway is on screen while the narrator speaks: it must show what those lines name.
      const narration = mapLine ? mapLine.metin : scene.satirlar.filter((l) => !visible.has(l.karakter)).map((l) => l.metin).join(" ");
      const r = await findPicture(si, { en: q.en, ...(q.wiki ? { wiki: q.wiki } : {}), ...(q.ara ? { ara: q.ara } : {}), ...(q.commons_kategori ? { commonsCategory: q.commons_kategori } : {}) }, narration, scene.id);
      if (r.got) {
        arsiv[si] = r.got;
        durum[si] = "bulundu";
        notlar[si] = r.note;
      } else {
        durum[si] = "bulunamadi";
        notlar[si] = `${r.note}; anlatıcı satırları çizilen sette kalır.`;
        log(`⚠ ${scene.id}: ${notlar[si]}`);
        // Painted in 1b when nothing real exists (owner, 23 Oct 2026: "make the picture of that moment").
        missing.push({ si, slot: "ana", satir: mapLine ? scene.ara_goruntu_satir! : 0, text: momentText(q.an, q.en, narration), narration, stem: `${scene.id}-an` });
      }
    } else {
      notlar[si] = "sahnede anlatıcı satırı yok; dönem görseli gösterilecek an olmadığı için aranmadı";
    }
    if (scene.harita?.merkez) continue;
    // A photo-documentary scene has no stage: a plain dark ground under its pictures (no set is drawn for it).
    if (scene.kip === "fotograf") {
      const dark = path.join(pub, "fotograf-zemin.png");
      if (!existsSync(dark)) await runChecked(paths.ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x0b0a0d:s=1920x1080", "-frames:v", "1", dark]);
      sets[si] = { src: "bg/fotograf-zemin.png", kind: "archival", kaynak: "konu", credit: { assetId: "fotograf-zemin", kind: "image", title: "Atölye düz zemin", author: "Atölye", license: "Atölye'nin kendi çizimi", attributionRequired: false } };
      continue;
    }
    const onStage = scene.satirlar.some((l) => visible.has(l.karakter)) || (scene.sahne_duzeni ?? []).some((b) => visible.has(b.karakter));
    if (!onStage && arsiv[si]) {
      // No one on stage: the period image is the whole scene.
      sets[si] = { src: arsiv[si]!.src, kind: "archival", kenBurns: { fromZoom: 1.02, toZoom: 1.1, fromX: 0, toX: -0.015 }, kaynak: "arsiv", credit: arsiv[si]!.credit, secim: arsiv[si]!.secim };
      continue;
    }
    // A scene with its "ortam" gets the drawn living set (owner, 22 Oct 2026: "the viewer must live the moment"):
    // always about the scene, in one style, alive — no library image, no SDXL, no judge.
    const living = drawnBackground(scene, episode.id);
    if (living) {
      sets[si] = { ...living, kaynak: "ortam", credit: { assetId: `ortam-${scene.id}`, kind: "image", title: `Atölye çizili yaşayan ortam — ${scene.mekan}`, author: "Atölye (kodla çizilen sahne)", license: "Atölye'nin kendi çizimi", attributionRequired: false } };
      notlar[si] = `${notlar[si]} Çizili yaşayan ortam: ${scene.ortam!.zaman}, ${scene.ortam!.manzara}, ${scene.ortam!.uslup}${scene.ortam!.hava ? `, ${scene.ortam!.hava}` : ""}.`.trim();
      continue;
    }
    const theme = q.yerel_tema && existsSync(path.join(paths.backdropLibrary, `${q.yerel_tema}.png`)) ? q.yerel_tema : THEMES.find(([re]) => re.test(`${scene.mekan} ${q.tr} ${q.en}`))?.[1];
    // A set the retouch brain sent back is drawn anew, never taken from the library.
    if (theme && !redrawSets.has(scene.id) && existsSync(path.join(paths.backdropLibrary, `${theme}.png`))) {
      const file = path.join(paths.backdropLibrary, `${theme}.png`);
      const pick = await pickBackground([{ title: `kütüphane seti ${theme}`, file }], sj, judge, (c) => localPreview(paths, c.file), log, { mode: "set", max: 1 });
      const v = pick.verdicts[0];
      if (v) log(`  set adayı ${passes(v) ? "✓" : "·"} ${verdictLine(v)}`);
      if (pick.chosen && pick.verdict) sets[si] = await librarySet(theme, pick.verdict, false);
      else if (v) library[si] = { theme, v };
    }
  }

  // CLIP is only needed for the period-image search above.
  await clip.close();

  // 1b) Moments nothing real shows (owner, 23 Oct 2026: "when no period picture is found, make that moment's picture" —
  // myths and little-documented events cannot reach 6–10% otherwise): painted locally, two seeds each, judged for the
  // moment and the period (two rounds), and shown with a "designed" plate. Asked-for pictures first: a map's marked line, the further
  // pictures, a photo-documentary scene; a character scene's own cutaway only when the writer described the moment.
  const wanted = missing.filter((m) => {
    const sc = episode.sahneler[m.si]!;
    return m.slot !== "ana" || Boolean(sc.harita?.merkez) || sc.kip === "fotograf" || Boolean(sc.arka_plan_sorgusu.an);
  });
  const todoMoments = wanted.slice(0, maxDesignedPictures(episode.hedef_sure_sn));
  if (wanted.length > todoMoments.length) log(`⚠ tasarlanacak ${wanted.length} görselden ${todoMoments.length} tanesi çizilecek (üst sınır); kalanlar gösterilmez`);
  // Two rounds of two drawings: a moment no drawing of the first round showed gets two fresh seeds.
  const paintedOk = new Map<(typeof todoMoments)[number], { d: DesignedSet; v: CandidateVerdict }>();
  for (let round = 0; round < 2; round++) {
    const todo = todoMoments.filter((m) => !paintedOk.has(m));
    if (!todo.length) break;
    const painter = new BackgroundDesigner(paths, log, "anlar");
    const painted: { m: (typeof todoMoments)[number]; d: DesignedSet }[] = [];
    try {
      for (const m of todo)
        for (const k of [0, 1]) painted.push({ m, d: await painter.draw(momentDesign(m.text, episode), 5000 + m.si * 97 + (m.slot === "ana" ? 0 : m.slot + 1) * 13 + (round * 2 + k) * 7919, { bolum: episode.id, sahne: episode.sahneler[m.si]!.id, an: "1" }) });
    } finally {
      await painter.close();
    }
    for (const m of todo) {
      const mine = painted.filter((x) => x.m === m).map((x) => ({ title: `tasarlanan an ${path.basename(x.d.file)}`, d: x.d }));
      const pick = await pickBackground(mine, { ...sceneForJudge(episode, m.si), tasarim: m.text, anlatim: m.narration }, judge, (c) => localPreview(paths, c.d.file), log, { mode: "an" });
      for (const v of pick.verdicts) log(`  ${m.stem} ${passes(v) ? "✓" : "·"} ${verdictLine(v)}`);
      if (pick.chosen && pick.verdict) paintedOk.set(m, { d: pick.chosen.d, v: pick.verdict });
      else if (round === 1) log(`⚠ ${m.stem}: tasarlanan görsel iki turda da hakemden geçmedi; gösterilmez`);
    }
  }
  for (const [m, { d, v }] of paintedOk) {
    const file = path.join(pub, `${m.stem}.png`);
    await fs.copyFile(d.file, file);
    const pic: FoundPicture = {
      src: `bg/${m.stem}.png`,
      caption: designedCaption(dil),
      secim: v,
      tasarim: true,
      credit: { assetId: path.basename(file), kind: "image", title: `Atölye tasarlanmış görsel — ${episode.sahneler[m.si]!.mekan}`, author: "Atölye (yerel SDXL tasarımı)", license: "CreativeML Open RAIL++-M (üretilen görsel)", attributionRequired: false, sha256: createHash("sha256").update(await fs.readFile(file)).digest("hex"), note: m.text },
    };
    if (m.slot === "ana") {
      arsiv[m.si] = pic;
      durum[m.si] = "tasarlandi";
      notlar[m.si] = `${notlar[m.si]} Dönem görseli yerine anın resmi tasarlandı (${verdictLine(v)}).`;
    } else extras[m.si]!.push({ ...pic, satir: m.satir });
  }

  // 2) Design the remaining sets: draw two seeds per scene, free the card, judge; one more round for the failures.
  const designer = new BackgroundDesigner(paths, log);
  const tried = new Map<number, { d: DesignedSet; v?: CandidateVerdict }[]>();
  // A set the judge accepted for a scene in an earlier run of this episode is shown to the judge again first, unless
  // the retouch brain sent it back (a rerun without the retouch seeds drew the Rubicon's Corfinium as a medieval
  // castle, 6/10, although an 8/10 set existed).
  const acceptedFile = path.join(work, "setler-kabul.json");
  const accepted: Record<string, { dosya: string; puan: number; donem?: number; tarih: string }> = existsSync(acceptedFile) ? await readJson(acceptedFile) : {};
  for (let si = 0; si < n; si++) {
    const id = episode.sahneler[si]!.id;
    const prev = accepted[id];
    const file = prev ? path.join(designer.libraryDir, prev.dosya) : "";
    if (sets[si] || !prev || redrawSets.has(id) || !existsSync(file) || !existsSync(file.replace(/\.png$/, ".json"))) continue;
    const meta = await readJson<{ seed: number; prompt: string; prompt2: string; negative: string }>(file.replace(/\.png$/, ".json"));
    const pick = await pickBackground([{ title: `önceki kabul ${prev.dosya}`, file }], sceneForJudge(episode, si), judge, (c) => localPreview(paths, c.file), log, { mode: "set", max: 1 });
    const v = pick.verdicts[0];
    if (v) log(`  ${id} önceki kabul edilen set ${passes(v) ? "✓" : "·"} ${verdictLine(v)}`);
    if (pick.chosen && pick.verdict) sets[si] = await designedSet(pub, episode, si, { file, seed: meta.seed, design: { prompt: meta.prompt, prompt2: meta.prompt2, negative: meta.negative }, cached: true }, pick.verdict, false);
  }
  // A place whose drawings came out from a later era gets its description rewritten for the period before the next
  // round (the setting brain, on the local judge model); the judge then expects the rewritten place.
  const rewritten = new Map<number, string>();
  const sceneFor = (si: number) => {
    const sc = episode.sahneler[si]!;
    return rewritten.has(si) ? { ...sc, arka_plan_sorgusu: { ...sc.arka_plan_sorgusu, tasarim: rewritten.get(si)! } } : sc;
  };
  const judgedAs = (si: number): SceneForJudge => ({ ...sceneForJudge(episode, si), ...(rewritten.has(si) ? { tasarim: rewritten.get(si)! } : {}) });
  for (let round = 0; round < 2; round++) {
    const todo = episode.sahneler.map((_, si) => si).filter((si) => !sets[si]);
    if (!todo.length) break;
    for (const si of todo) {
      const failed = (tried.get(si) ?? []).flatMap((t) => (t.v && !passes(t.v) && !t.v.okunamadi ? [t.v] : []));
      if (round === 0 || rewritten.has(si) || !failed.length) continue;
      const sc = episode.sahneler[si]!;
      const place = sc.arka_plan_sorgusu.tasarim ?? `${sc.mekan}; ${sc.arka_plan_sorgusu.en}`;
      // The setting brain's worked examples for similar places and periods (ortam-62, approved 12 Nov 2026): a set that
      // missed its subject is rewritten too when such examples exist, a later-era one always (setRewriteKind).
      const examples = await setExamples(paths.workRoot, `${sc.mekan} ${place} ${episode.donem}`, place).catch(() => [] as string[]);
      const kind = setRewriteKind(failed, examples.length);
      if (!kind) continue;
      const reasons = failed.map((v) => v.sonrakiCag ?? v.kacin ?? v.sorun).filter(Boolean);
      // Asked twice (an answer that repeats a castle word is refused); then the ancient wording that worked.
      let text: string | undefined;
      for (let attempt = 0; attempt < 2 && !text; attempt++) {
        const out = await judge.generate(periodRewritePrompt(place, sc.mekan, episode.donem, reasons, examples, kind === "donem"), { maxTokens: 220 }).catch((e: Error) => (log(`  ${sc.id}: tarif yeniden yazılamadı (${e.message.slice(0, 80)})`), undefined));
        const content = out ? (typeof out === "string" ? out : out.content) : "";
        text = readPeriodRewrite(content);
        if (!text && content) log(`  ${sc.id}: yeniden yazılan tarif kabul edilmedi (${content.replace(/\s+/g, " ").slice(0, 120)})`);
      }
      if (kind === "donem") text ??= ancientPlace(sc.mekan, episode.donem);
      if (text) {
        rewritten.set(si, text);
        log(`  ${sc.id}: set tarifi ${kind === "donem" ? "döneme göre" : `${examples.length} işe yarayan örneğe bakarak`} yeniden yazıldı — ${text}`);
      } else {
        log(`  ${sc.id}: set tarifi yeniden yazılamadı; ikinci tur aynı tarifle`);
      }
    }
    const drawn: { si: number; d: DesignedSet }[] = [];
    try {
      for (const si of todo) {
        // The setting brain's lessons: why similar sets were rejected before, its rules and the chief's measures for it.
        const sc = sceneFor(si);
        const lessons = await recall(paths.workRoot, "ortam", { konu: `${sc.mekan} ${sc.arka_plan_sorgusu.tasarim ?? sc.arka_plan_sorgusu.en} ${episode.donem}`, tur: ["kural", "ders", "onlem"], limit: 3 });
        const design = designFor(sc, episode, [], lessons.map((l) => l.metin.slice(0, 120)));
        for (const k of [0, 1]) {
          // A retouched set gets fresh seeds (rounds 2–3), so it is not the same drawing again.
          const seed = 1000 + si * 97 + ((round + (redrawSets.has(episode.sahneler[si]!.id) ? 2 : 0)) * 2 + k) * 7919;
          drawn.push({ si, d: await designer.draw(design, seed, { bolum: episode.id, sahne: episode.sahneler[si]!.id, donem: episode.donem }) });
        }
      }
    } finally {
      await designer.close();
    }
    for (const si of todo) {
      const mine = drawn.filter((x) => x.si === si).map((x) => ({ title: `tasarım ${path.basename(x.d.file)}`, d: x.d }));
      const pick = await pickBackground(mine, judgedAs(si), judge, (c) => localPreview(paths, c.d.file), log, { mode: "set" });
      const list = tried.get(si) ?? [];
      mine.forEach((m, i) => list.push({ d: m.d, ...(pick.verdicts[i] ? { v: pick.verdicts[i] } : {}) }));
      tried.set(si, list);
      for (const v of pick.verdicts) log(`  ${episode.sahneler[si]!.id} tasarım ${passes(v) ? "✓" : "·"} ${verdictLine(v)}`);
      // Rejections become the setting brain's lessons for similar places and periods.
      for (const v of pick.verdicts.filter((x) => !passes(x) && x.kacin)) await remember(paths.workRoot, { bolum: episode.konu, beyin: "ortam", tur: "ders", konu: `${episode.sahneler[si]!.mekan} ${episode.sahneler[si]!.arka_plan_sorgusu.tasarim ?? ""} ${episode.donem}`, metin: v.kacin! }).catch(() => undefined);
      if (pick.chosen && pick.verdict) {
        sets[si] = await designedSet(pub, episode, si, pick.chosen.d, pick.verdict, false);
        accepted[episode.sahneler[si]!.id] = { dosya: path.basename(pick.chosen.d.file), puan: pick.verdict.puan, ...(pick.verdict.donem !== undefined ? { donem: pick.verdict.donem } : {}), tarih: new Date().toISOString() };
        await writeJson(acceptedFile, accepted);
        // A description the judge passed becomes the setting brain's worked example for similar places (ortam-62).
        const sc = sceneFor(si);
        const place = sc.arka_plan_sorgusu.tasarim ?? `${sc.mekan}; ${sc.arka_plan_sorgusu.en}`;
        if (await rememberSetExample(paths.workRoot, episode.konu, `${sc.mekan} ${place} ${episode.donem}`, place).catch(() => false)) log(`  ${sc.id}: set tarifi ortam beynine örnek olarak yazıldı`);
      }
    }
  }
  // Owner (22 Oct 2026, the first AYAS order): a photo or a painting is never the set behind the puppets. The 21 Oct
  // subject-photo fallback gave the Rubicon a 2012 snow photo with houses, a statue's toga folds and a storm painting,
  // each "subject 10/10". When no drawing passes, the best drawing of the right period stands in (a marble hall for the
  // Senate, subject 4, period 10), flagged for QC and the retouch brain; period pictures stay the narrator's cutaways.
  for (let si = 0; si < n; si++) {
    if (sets[si]) continue;
    const id = episode.sahneler[si]!.id;
    const stand = (tried.get(si) ?? []).filter((t): t is { d: DesignedSet; v: CandidateVerdict } => periodFallback(t.v)).sort((a, b) => b.v.puan - a.v.puan)[0];
    const lib = library[si];
    if (lib && periodFallback(lib.v) && (!stand || lib.v.puan > stand.v.puan)) {
      sets[si] = await librarySet(lib.theme, lib.v, true);
      notlar[si] = `${notlar[si]} Hakemden geçen set yok; dönemi doğru kütüphane seti kullanıldı (${verdictLine(lib.v)}).`.trim();
      log(`⚠ ${id}: hakemden geçen set yok — dönemi doğru kütüphane seti kullanıldı (QC'de işaretli)`);
      continue;
    }
    if (stand) {
      sets[si] = await designedSet(pub, episode, si, stand.d, stand.v, true);
      notlar[si] = `${notlar[si]} Hakemden geçen set yok; dönemi doğru en iyi çizim kullanıldı (${verdictLine(stand.v)}).`.trim();
      log(`⚠ ${id}: hakemden geçen set yok — dönemi doğru en iyi çizim kullanıldı (konu ${stand.v.puan}/10, dönem ${stand.v.donem}/10; QC'de işaretli)`);
      continue;
    }
    // Still nothing the judge passes: the best attempt is used and the QC says so — never an unrelated stock image.
    const unreadable = (tried.get(si) ?? []).filter((t) => t.v?.okunamadi).length;
    if (unreadable) log(`⚠ ${episode.sahneler[si]!.id}: görüntü hakemi ${unreadable} set için okunabilir yanıt vermedi (hakem modeli: ${process.env.ATOLYE_V3_VISION_MODEL ?? "gemma4:12b"})`);
    // A drawing with a building or symbol of a later era is never the fallback (Rome, 21 Oct 2026: the "best attempt"
    // for 49 BC Corfinium had a cross on a tower). When every drawing had one, the place's countryside is drawn instead.
    if ((tried.get(si) ?? []).every((t) => t.v?.sonrakiCag)) {
      const sc = episode.sahneler[si]!;
      const landscape = designFor({ ...sc, arka_plan_sorgusu: { ...sc.arka_plan_sorgusu, tasarim: landscapeOnly(sc.mekan, episode.donem) } }, episode, LANDSCAPE_NEGATIVE);
      log(`⚠ ${sc.id}: her çizimde sonraki çağdan yapı vardı — yalnız kırsal manzara çiziliyor`);
      const extra: { title: string; d: DesignedSet }[] = [];
      try {
        for (const k of [0, 1]) extra.push({ title: "", d: await designer.draw(landscape, 1000 + si * 97 + (8 + k) * 7919, { bolum: episode.id, sahne: sc.id, donem: episode.donem, manzara: "1" }) });
      } finally {
        await designer.close();
      }
      const mine = extra.map((x) => ({ title: `manzara ${path.basename(x.d.file)}`, d: x.d }));
      const pick = await pickBackground(mine, { ...sceneForJudge(episode, si), tasarim: landscapeOnly(sc.mekan, episode.donem) }, judge, (c) => localPreview(paths, c.d.file), log, { mode: "set" });
      for (const v of pick.verdicts) log(`  ${sc.id} manzara ${passes(v) ? "✓" : "·"} ${verdictLine(v)}`);
      tried.set(si, [...(tried.get(si) ?? []), ...mine.map((m, i) => ({ d: m.d, ...(pick.verdicts[i] ? { v: pick.verdicts[i] } : {}) }))]);
      if (pick.chosen && pick.verdict) {
        sets[si] = await designedSet(pub, episode, si, pick.chosen.d, pick.verdict, false);
        continue;
      }
    }
    const clean = (tried.get(si) ?? []).filter((t) => !t.v?.sonrakiCag);
    const best = [...(clean.length ? clean : (tried.get(si) ?? []))].sort((a, b) => (b.v ? fitScore(b.v) : -1) - (a.v ? fitScore(a.v) : -1))[0];
    if (!best) throw new Error(`sahne ${episode.sahneler[si]!.id}: set tasarlanamadı`);
    if (!clean.length) log(`⚠ ${episode.sahneler[si]!.id}: temiz çizim yok — sonraki çağ izi taşıyan en iyi deneme kullanıldı (QC'de işaretli)`);
    sets[si] = await designedSet(pub, episode, si, best.d, best.v, true);
    log(`⚠ ${episode.sahneler[si]!.id}: tasarlanan set hakem eşiğini geçemedi; en iyi deneme kullanıldı (QC'de işaretli)`);
  }
  return sets.map((set, si) => ({ set: set!, ...(arsiv[si] ? { arsiv: arsiv[si] } : {}), ...(extras[si]!.length ? { gorseller: extras[si]! } : {}), donemGorseli: durum[si]!, not: notlar[si]! }));
}

async function designedSet(pub: string, episode: Episode, si: number, d: DesignedSet, v: CandidateVerdict | undefined, esikAlti: boolean): Promise<SceneSet> {
  const scene = episode.sahneler[si]!;
  const name = `${scene.id}-set.png`;
  await fs.copyFile(d.file, path.join(pub, name));
  return {
    src: `bg/${name}`,
    kind: "set",
    kaynak: "tasarim",
    tohum: d.seed,
    ...(v ? { secim: v } : {}),
    ...(esikAlti ? { esikAlti: true } : {}),
    credit: { assetId: path.basename(d.file), kind: "image", title: `Atölye V3 set tasarımı — ${scene.mekan}`, author: "Atölye (yerel SDXL tasarımı)", license: "CreativeML Open RAIL++-M (üretilen görsel)", attributionRequired: false, note: d.design.prompt2 },
  };
}

/** Visual beats of a render plan (the Director's own event definition, near-simultaneous events merged), in seconds. */
function visualEvents(plan: V3RenderPlan): number[] {
  const frames = plan.shots.flatMap((s) => shotEventFrames(s.performers, s.titleCards, s.camera).map((f) => s.start + f));
  return beats(frames, plan.fps).map((f) => f / plan.fps);
}

function srtTime(s: number): string {
  const ms = Math.max(0, Math.round(s * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
}

/** Captions: up to two lines of ~42 characters, never longer than 3.5 s, timed by the words. */
function buildSrt(timeline: EpisodeTimeline): string {
  const cues: string[] = [];
  for (const line of timeline.lines) {
    let page: { text: string; start: number; end: number }[] = [];
    const flush = () => {
      if (!page.length) return;
      cues.push(`${cues.length + 1}\n${srtTime(line.start + page[0]!.start)} --> ${srtTime(line.start + page[page.length - 1]!.end)}\n${page.map((w) => w.text).join(" ")}\n`);
      page = [];
    };
    for (const w of line.words) {
      const chars = page.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length;
      if (page.length && (chars > 84 || line.start + w.end - (line.start + page[0]!.start) > 3.5)) flush();
      page.push(w);
    }
    flush();
  }
  return cues.join("\n");
}

async function main() {
  if (process.argv[2] !== "uret") throw new Error('Kullanım: npx tsx scripts/atolye-v3.ts uret --konu "…" --donem "…" [--sure 90sn] …');
  // The switches of .env.v3.local (voice engine, composer, judge model…) apply to this run like the paths do.
  loadV3Settings();
  const paths = resolveV3Paths();
  const log = (s: string) => console.log(s);
  // The production council: every brain's findings and debates, reported to AYAS at the end.
  const council = new CouncilLog();
  // Owner decision (20 Oct 2026): the videos are in American English; Turkish only when asked for explicitly.
  const dil = (arg("--dil") ?? "en") as ScriptLanguage;
  const ton = (arg("--ton") ?? "mizahi") as EpisodeTone;
  if (!EPISODE_TONES.includes(ton)) throw new Error(`--ton şunlardan biri olmalı: ${EPISODE_TONES.join(", ")}`);
  // "portre" was a step of its own until the likeness moved into the wardrobe (20 Oct 2026).
  const fromStep = (arg("--from-step") === "portre" ? "gardirop" : (arg("--from-step") ?? undefined)) as Step | undefined;
  if (fromStep && !STEPS.includes(fromStep)) throw new Error(`--from-step şunlardan biri olmalı: ${STEPS.join(", ")}`);
  const preview = process.argv.includes("--onizleme");
  // The whole video's paid-call ceiling by its length (owner, 21 Oct 2026: $4 for a long one, $1 for a short one).
  const targetS = seconds(arg("--sure") ?? "90");
  const baseCapUsd = videoCapUsd(targetS);
  // 60 s or less: a vertical YouTube Short (Format) — no cover, no subscribe card, no chapters, "#Shorts" in the title.
  const shorts = isShorts(targetS);
  const layout = shortsLayout();
  if (shorts) log(`Shorts: ${targetS} sn, dikey ${SHORTS_SIZE.width}×${SHORTS_SIZE.height}, ${layout === "dogal" ? "haritalar dikey çizilir, öteki sahneler bütün ve dik görünür" : layout === "dondur" ? "yatay video bütün olarak çeyrek tur döndürülür" : "yatay sahnede kayan dikey pencere"} (kapak ve abone kartı yok)`);
  // Retouch round of this run (0 = the first production; the retouch brain starts round 1 by itself).
  const rotusTuru = Number(arg("--rotus-turu") ?? 0);
  const given = arg("--bolum");
  const konu = arg("--konu") ?? (given ? (await readJson<Episode>(given)).konu : undefined);
  const donem = arg("--donem") ?? (given ? (await readJson<Episode>(given)).donem : undefined);
  if (!konu || !donem) throw new Error("--konu ve --donem gerekli (ya da --bolum <episode.json>)");
  // The monetization gate again at the production's own door (owner, 30 Nov 2026): a topic that earns nothing is not made
  // by any entrance, an order or a hand-started run alike, and there is no flag to open it.
  adGate(konu, undefined, paths.contentRoot);
  // A series episode (owner, 23 Oct 2026, after DFT Tarih's "Fatih 06"): --dizi "<name>" --dizi-no <n>.
  const seriesNo = Number(arg("--dizi-no") ?? 1);
  if (arg("--dizi") !== undefined && (!Number.isInteger(seriesNo) || seriesNo < 1 || seriesNo > 99)) throw new Error("--dizi-no 1..99 arası olmalı");
  const series = arg("--dizi")?.trim() ? { ad: arg("--dizi")!.trim().slice(0, 40), no: seriesNo } : undefined;
  // Owner plan (30 Kas 2026): --kategori "<id>" forces the category recipe; otherwise KategoriSecici resolves
  // from the topic and the recipes under content/v3/kategoriler/*.json.
  const kategoriSecim = arg("--kategori");
  const work = path.resolve(arg("--cikti") ?? path.join(paths.workRoot, "bolumler", `${slug(konu)}-${dil}`));
  await fs.mkdir(work, { recursive: true });
  const f = (name: string) => path.join(work, name);
  // The production's topic category (kategori-cozumu.json): the label its lessons carry and the filter its recalls use, so
  // the brains learn by category (owner plan, 30 Nov 2026). A broken file is told and means "no label".
  // A line in the Depo for work done or not redone (owner, 30 Nov 2026: "kayıtlar tutulacak"). A refused or failed record is
  // told in the log; the production goes on.
  const depoLine = async (input: DepoInput): Promise<void> => void (await depoNote(paths.workRoot, input, log));
  const categoryLabel = () => readProductionCategory(work).catch((e: Error) => (log(`  kategori etiketi okunamadı: ${e.message.slice(0, 120)}`), undefined));
  // The file to upload: the same bytes as the cut (a hard link), or for a Short in the "dondur" layout the whole 16:9 cut
  // turned a quarter clockwise into 1080×1920 (Format.rotatedShortArgs; owner, 12 Nov 2026).
  const rotateUpload = shorts && layout === "dondur";
  const writeUploadFile = async (cut: string, upload: string) => {
    await fs.rm(upload, { force: true });
    if (rotateUpload) await runChecked(paths.ffmpeg, rotatedShortArgs(cut, upload), { timeoutMs: 30 * 60_000 });
    else await fs.link(cut, upload).catch(() => fs.copyFile(cut, upload));
  };
  // An owner-granted extra for this one video (ek-tavan.json in its folder; owner, 23 Oct 2026: "only this one may spend
  // again, but not more than $1"): added to the ceiling, never more than EXTRA_CAP_MAX_USD, logged.
  const extra = existsSync(f("ek-tavan.json")) ? await readJson<{ ekUsd?: unknown; neden?: unknown }>(f("ek-tavan.json")).catch((): { ekUsd?: unknown; neden?: unknown } => ({ ekUsd: 0 })) : undefined;
  const extraUsd = Math.min(EXTRA_CAP_MAX_USD, Math.max(0, Number(extra?.ekUsd) || 0));
  const capUsd = baseCapUsd + extraUsd;
  if (extraUsd) log(`bütçe: owner izniyle bu videoya ek $${extraUsd.toFixed(2)} (tavan $${capUsd.toFixed(2)})${typeof extra?.neden === "string" ? ` — ${extra.neden}` : ""}`);
  const redo = (s: Step) => fromStep !== undefined && STEPS.indexOf(s) >= STEPS.indexOf(fromStep);
  const need = (s: Step, file: string) => redo(s) || !existsSync(f(file));
  const t0 = Date.now();
  // The owner's standing rules (faults found in finished videos) reach every brain's memory before anyone works.
  const rulesFile = path.join(paths.contentRoot, "owner-kurallari.json");
  if (existsSync(rulesFile)) {
    const added = await seedRules(paths.workRoot, (await readJson<{ kurallar: OwnerRule[] }>(rulesFile)).kurallar).catch((e: Error) => (log(`owner kuralları hafızaya yazılamadı: ${e.message}`), 0));
    if (added) log(`owner kuralları: ${added} yeni kural beyinlerin hafızasına yazıldı`);
  }
  log(`beyinlerin hafızası: ${await enableMeaningSearch(ollamaEmbedder(resolveOllamaBaseUrl()))}`);
  const bordersDir = path.join(paths.mapsDir, "historical");
  // The retouch brain's plan for this round (written by the previous run of this production), if any.
  const retouch: RetouchPlan | undefined = rotusTuru > 0 && existsSync(f("rotus-plani.json")) ? await readJson<RetouchPlan>(f("rotus-plani.json")) : undefined;
  if (retouch) log(`↺ rötuş turu ${rotusTuru}: ${retouch.kisiler.map((k) => `${k.kisi} yeniden tasarlanıyor`).concat(retouch.setler.map((x) => `${x.sahne} seti yeniden çiziliyor`), (retouch.yonetmen?.duzeltmeler ?? []).filter((e) => e.tur !== "set").map((e) => `AYAS: ${editLine(e)}`)).join("; ")}`);
  // Every step runs under the repair brain: a failure is diagnosed and remedied (wait, free the GPU, change an
  // allowed setting, skip an optional step) and the step runs again; only an unrecoverable one stops the production,
  // and then the council report still goes to AYAS. The local model thinks for unknown failures (free, no agent).
  const repairModel = visionJudge();
  const step = async <T>(s: Step, run: () => Promise<T>, skip?: () => Promise<T>): Promise<T> => {
    // The remedy tried for the last failure: its outcome goes to the experience memory, so a cure is reused next time.
    let tried: { topic: string; action: RepairAction } | undefined;
    const outcome = (sonuc: "ise_yaradi" | "ise_yaramadi") =>
      tried ? remember(paths.workRoot, { bolum: konu, beyin: "onarim", tur: "ilac", konu: tried.topic, metin: `${s}: ${describeRepair(tried.action)}`, sonuc, eylem: tried.action }).catch(() => undefined) : undefined;
    for (let attempt = 1; ; attempt++) {
      const started = Date.now();
      try {
        // The PC first (owner, 23 Oct 2026): a nearly full disk stops, short RAM or a throttling processor rests.
        log(`  sağlık: ${healthLine(await waitForPcHealth(healthDirs(paths), log, { free: () => unloadOllama(log, "RAM az") }))}`);
        const r = await run();
        log(`✓ ${s} (${Math.round((Date.now() - started) / 1000)} sn)${attempt > 1 ? ` — ${attempt}. denemede` : ""}`);
        await outcome("ise_yaradi");
        return r;
      } catch (e) {
        // The owner is asked, nothing is broken: no repair, no retry (the order waits for the answer).
        if (e instanceof CategoryUnsure) throw e;
        const message = (e as Error).message;
        await outcome("ise_yaramadi");
        const learned = await learnedRemedy(paths.workRoot, s, message).catch(() => undefined);
        // How similar failures were understood and solved before (the case library, no model): shown to the repair
        // model and named in the log, so the person reading it sees the path that worked last time.
        const failedIn = await categoryLabel();
        const vakalar = await similarCaseLines(paths.workRoot, `${s} ${message}`, 3, 500, failedIn ? { category: failedIn } : {});
        if (vakalar.length) log(`  benzer geçmiş vaka: ${vakalar[0]!.slice(2, 200)}`);
        const action = await decideRepair({ step: s, error: message, attempt, optional: !!skip, env: process.env, vakalar }, repairModel, learned);
        tried = action.tur === "dur" ? undefined : { topic: remedyTopic(s, message), action };
        log(`⚕ onarım beyni [${s}, deneme ${attempt}]: ${describeRepair(action)}`);
        council.find({ beyin: "onarim", onem: action.tur === "dur" ? "eksik" : "uyari", baslik: `${s} adımında hata`, ayrinti: `${message.slice(0, 300)} → ${describeRepair(action)} (${action.kaynak})`, tur: action.kaynak === "bilinen" || action.kaynak === "hafiza" ? "ayar" : "kod", yer: s });
        // Out of attempts, an optional step is left out, never the video (3 Nov 2026: the cover's fourth 429 ended a
        // whole retouch round).
        const exhausted = attempt >= 4 && action.tur !== "dur";
        if (action.tur === "dur" || (exhausted && !skip)) {
          await writeCouncilReport({ workDir: work, workRoot: paths.workRoot, bolum: konu, log: council }).catch(() => undefined);
          throw new Error(`ADIM ${s} başarısız: ${message}`);
        }
        if ((action.tur === "atla" || exhausted) && skip) {
          const r = await skip();
          log(`↷ ${s} atlandı, üretim sürüyor`);
          return r;
        }
        if (action.tur === "bekle_tekrar" && action.saniye > 0) await new Promise((res) => setTimeout(res, action.saniye * 1000));
        if (action.tur === "gpu_bosalt") {
          await freeGpuMemory(12_000, log);
          await waitForCoolGpu(log);
        }
        if (action.tur === "ayar") process.env[action.anahtar] = action.deger;
      }
    }
  };

  // 1) Senaryo
  // Whether this run wrote (or copied in) the script, so the wardrobe step knows its saved orders are stale.
  let scriptWritten = false;
  if (given && need("senaryo", "episode.json")) {
    await fs.copyFile(given, f("episode.json"));
    scriptWritten = true;
  }
  if (need("senaryo", "episode.json")) {
    scriptWritten = true;
    await step("senaryo", async () => {
      // The video's spend so far counts, as in every other paid step (13 Nov 2026 audit: each repair retry of this step got
      // a fresh cap and its maliyet.json kept only the last attempt; a --from-step senaryo rerun forgot the earlier spend).
      const before = existsSync(f("maliyet.json")) ? await readJson<{ toplamUsd: number; adimlar: unknown[] }>(f("maliyet.json")) : { toplamUsd: 0, adimlar: [] };
      const { budget, providerName } = scriptBudget(paths, Math.max(0, capUsd - before.toplamUsd));
      const writer: V3ModelChoice = providerName === "openai" ? { provider: "openai", model: process.env.ATOLYE_V3_WRITER_MODEL ?? "gpt-4.1" } : { provider: "ollama" };
      const checker: V3ModelChoice = providerName === "openai" ? { provider: "openai", model: process.env.ATOLYE_V3_CHECKER_MODEL ?? "gpt-4.1" } : { provider: "ollama" };
      try {
        // Sources: a hand-made bank (--kaynaklar), else the one researched for this episode earlier, else research
        // the topic now (Wikipedia revisions, every fact checked against a quote from the article).
        const bankFile = arg("--kaynaklar");
        let bank: SourceBank | undefined = bankFile ? await readJson<SourceBank>(bankFile) : existsSync(f("kaynak-bankasi.json")) ? await readJson<SourceBank>(f("kaynak-bankasi.json")) : undefined;
        const researcher: V3ModelChoice = providerName === "openai" ? { provider: "openai", model: process.env.ATOLYE_V3_RESEARCH_MODEL ?? "gpt-4.1-mini" } : { provider: "ollama" };
        // The owner's words as English Wikipedia knows them (an AYAS order is often Turkish and its period a
        // placeholder); kept beside the bank so a rerun of this step reads the same answer.
        let topic: TopicResolution | undefined = existsSync(f("konu-cozumu.json")) ? await readJson<TopicResolution>(f("konu-cozumu.json")) : undefined;
        if (!topic && ((!bank && !process.argv.includes("--arastirma-yok")) || periodEndYear(donem) === undefined)) {
          // An empty OpenAI account is not a topic Wikipedia lacks (Lake Trasimene Short, 21 Nov 2026: swallowed here, it
          // came out as V3_RESEARCH_NOTHING "no Wikipedia article"); it stops the step so the repair brain says "credit".
          topic = await resolveTopic({ konu, donem, budget, model: researcher }).catch((e: Error) => {
            if (/insufficient_quota|credit_balance_exhausted|billing_hard_limit/i.test(e.message)) throw e;
            log(`konu çözümü yapılamadı: ${e.message.slice(0, 160)}`);
            return undefined;
          });
          if (topic) {
            await writeJson(f("konu-cozumu.json"), topic);
            log(`konu çözümü: "${topic.konu}"${topic.donem ? ` (${topic.donem})` : ""}; makaleler: ${topic.wiki.join(" | ") || "—"}`);
          }
        }

        // Kategori seçici (owner plan, 30 Kas 2026): --kategori verilmişse doğrudan, yoksa konu çözümü ile
        // eşleştirilir; içerik dosyası content/v3/kategoriler/<id>.json, kod değişmez.
        // The research's own words (topic resolution titles, an earlier bank's sources and first facts) are evidence for the
        // selector only when the order's words alone say nothing (CategorySelector); a wrong --kategori throws here.
        const evidence = [topic?.konu, ...(topic?.wiki ?? []), ...(bank?.kaynaklar.map((k) => k.kunye) ?? []), ...(bank?.olgular.slice(0, 12).map((o) => o.metin) ?? [])].filter(Boolean).join("\n");
        const kategoriSecimi = secKategori(konu, donem, kategoriSecim, paths.contentRoot, evidence);
        const kategoriId = kategoriSecimi.kategori;
        const risk = adRisk(konu, evidence, paths.contentRoot);
        if (risk.level === "limited") log(`Reklam riski: sınırlı reklam (${risk.reason}); ton ciddi, grafik görüntü ve kanlı kapak yok`);
        await writeJson(f("kategori-cozumu.json"), { status: kategoriSecimi.ask ? "unknown" : "known", kategori: kategoriId, guven: kategoriSecimi.guven, gerekce: kategoriSecimi.gerekce, onerilen: kategoriSecimi.onerilenKategori, runnerUp: kategoriSecimi.runnerUp, adRisk: risk.level });
        if (kategoriSecimi.ask) {
          // Fail closed before the script step (owner decision, 30 Nov 2026: AYAS asks, the order waits). The queue runner reads
          // the exit code and kategori-cozumu.json and puts the order into "category-pending".
          log(`CATEGORY_PENDING: ${kategoriSecimi.gerekce} öneri: ${kategoriSecimi.onerilenKategori ?? "yok"}${kategoriSecimi.runnerUp ? `, ikinci aday: ${kategoriSecimi.runnerUp}` : ""}`);
          throw new CategoryUnsure(kategoriSecimi);
        }
        // The loader checks the recipe (id equals the file name, tokens, the English twin of a non-war one) and refuses an unsound one.
        const kategoriTarifi = loadRecipeIfAny(paths.contentRoot, kategoriId);
        const category = CATEGORY_ID.test(kategoriId) ? kategoriId : undefined;
        // The owner's own period wins; the resolved one stands in only for a period without a year.
        const period = periodEndYear(donem) === undefined && topic?.donem ? topic.donem : donem;
        if (!bank && !process.argv.includes("--arastirma-yok")) {
          // Research is done once per topic (ResearchReuse): a kept bank of the same topic is read, with no fetch and no model
          // call, and each reuse and each new bank is written to the Depo (owner, 30 Nov 2026: depoda yapılan iş tekrar yapılmaz).
          const research = await researchTopicReusing({
            cacheDir: path.join(paths.workRoot, "_onbellek", "wikipedia"),
            konu: topic?.konu || konu,
            donem: period,
            dil,
            budget,
            model: researcher,
            extraTitles: [...(arg("--wiki") ?? "").split("|").map((t) => t.trim()).filter(Boolean), ...(topic?.wiki ?? [])],
            seconds: targetS,
            log,
          }, {
            bankDir: researchBankDir(paths.workRoot),
            production: path.basename(work),
            onReuse: (r) => depoLine(researchDepoInput("reused", { ...r, konu: topic?.konu || konu, production: path.basename(work) })),
            onStore: (r) => depoLine(researchDepoInput("made", { ...r, konu: topic?.konu || konu })),
          });
          await writeJson(f("kaynak-bankasi.json"), research.bank);
          bank = research.bank;
        }
        const voiceMap = await readJson<VoiceMap>(path.join(paths.contentRoot, "voices.json"));
        // English characters get native voices the writer picks by description; Turkish ones keep their own ids.
        const sesler = dil === "en" ? voicesFor(voiceMap, "en").filter((id) => !id.startsWith("en-anlatici")).map((id) => ({ id, tarif: voiceMap.sesler[id]!.tarif ?? id })) : undefined;
        // The script brain's experience: what the QC and the chief found in earlier episodes, and the pace the studied
        // reference videos of this kind keep (ReferenceStudy; owner approval, 2 Nov 2026).
        // Words per minute only from references in the script's language (a Turkish line needs fewer, longer words).
        const targets = referenceTargets(await listReferences(paths.workRoot).catch(() => []), kindOf(seconds(arg("--sure") ?? "90")), dil);
        // Each source keeps its share, so the many lessons of studied videos never push the productions' own out:
        // the owner's rules and 4 production lessons, 3 reference lessons, 2 of the humourist's (the writer writes the jokes)
        // from references and 2 from productions and commits (13 Nov 2026: a commit's Ders-mizah was never read), then up
        // to 3 past cases of the script and humour brains near the topic (BrainBriefing; the owner's words and Wikipedia's).
        const dersler: string[] = [...new Set([
          ...(targets && targetsLine(targets) ? [targetsLine(targets)] : []),
          ...(await recall(paths.workRoot, "kurgu", { limit: 4, filter: (l) => !isReferenceLesson(l), ...(category ? { category } : {}) }).catch(() => [])).map((l) => l.metin),
          ...(await recall(paths.workRoot, "kurgu", { tur: "ders", limit: 3, filter: isReferenceLesson }).catch(() => [])).map((l) => l.metin),
          ...(await recall(paths.workRoot, "mizah", { tur: "ders", limit: 2, filter: isReferenceLesson }).catch(() => [])).map((l) => l.metin),
          ...(await recall(paths.workRoot, "mizah", { konu: `${konu} ${period}`, tur: ["kural", "ders", "onlem"], limit: 1, filter: (l) => !isReferenceLesson(l), ...(category ? { category } : {}) }).catch(() => [])).map((l) => l.metin),
          ...(await recall(paths.workRoot, "mizah", { tur: ["ders", "onlem"], limit: 2, filter: (l) => !isReferenceLesson(l), ...(category ? { category } : {}) }).catch(() => [])).map((l) => l.metin),
          ...(await brainCases(paths.workRoot, ["kurgu", "mizah"], [`${konu} ${period}`, topic?.konu ? `${topic.konu} ${period}` : undefined], undefined, undefined, category)),
        ])];
        // The history editor's lessons and research cases (BrainBriefing; the research brain's lessons were never read).
        const denetciDersleri = await factCheckBriefing(paths.workRoot, [`${konu} ${period}`, topic?.konu ? `${topic.konu} ${period}` : undefined], category).catch(() => [] as string[]);
        // The historical atlas's polities nearest the episode's year, for real borders on the maps.
        const year = periodEndYear(period);
        const tarihiSinirlar = year === undefined ? [] : (await Promise.all(nearestSnapshots(year).map(async (yil) => ({ yil, adlar: await snapshotNames(bordersDir, yil).catch(() => [] as string[]) })))).filter((x) => x.adlar.length);
        // An episode of a series: the writer is told what the earlier episodes told.
        const dizi = series ? seriesBrief(await loadSeries(paths.workRoot, series.ad), series.no) : undefined;
        if (dizi) log(`dizi: "${dizi.ad}" ${dizi.no}. bölüm — önceki ${dizi.onceki.length} bölüm yazara verildi`);
        // A Short's beat map from the channel goals (owner, 5 Nov 2026; content/v3/kanal-hedefleri.json is the one source).
        const shortS = seconds(arg("--sure") ?? "90");
        const channelGoals = isShorts(shortS) ? (() => { try { return loadChannelGoals(paths.contentRoot); } catch (e) { log(`  kanal hedefleri okunamadı: ${(e as Error).message.slice(0, 120)}`); return undefined; } })() : undefined;
        const kisaZamanHaritasi = channelGoals ? shortBeatRule(channelGoals, shortS, dil) : undefined;
        // The period atlas: each side's uniform by rank for this era (owner, 6 Nov 2026), so the writer dresses them right.
        const atlas = withArchive(readAtlas(paths.repoRoot), paths.workRoot);
        // An era the atlas lacks is written once by the archivist (one short text call) and kept for later episodes.
        const era = await ensureEra({ atlas, donem: period, konu, workRoot: paths.workRoot, budget, model: providerName === "openai" ? { provider: "openai", model: "gpt-4.1-mini" } : { provider: "ollama" }, log });
        const donemKiyafetleri = era ? periodDressBlock({ ...atlas, donemler: [era] }, period) : undefined;
        // The history gate's stop (owner, 9 Nov 2026: "bu durdurmayı sonraki videolar için sisteme ekle"): what an
        // earlier draft of this very script got wrong goes to the writer of the next one.
        const historyErrors = existsSync(f("tarih-hatalari.json")) ? (await readJson<{ hatalar: string[] }>(f("tarih-hatalari.json"))).hatalar : [];
        for (const h of historyErrors) dersler.push(`An earlier draft of THIS script got this history wrong — tell it right, with the deed or words given to the person history gives them to: ${h}`);
        const brief: ScriptBrief = { konu, donem: period, hedefSureSn: shortS, ton, dil, ...(bank ? { kaynakBankasi: bank } : {}), ...(sesler ? { sesler } : {}), ...(dersler.length ? { dersler } : {}), ...(denetciDersleri.length ? { denetciDersleri } : {}), ...(tarihiSinirlar.length ? { tarihiSinirlar } : {}), ...(dizi ? { dizi } : {}), ...(kisaZamanHaritasi ? { kisaZamanHaritasi } : {}), ...(donemKiyafetleri ? { donemKiyafetleri } : {}), kategori: kategoriId, kategoriTarifi };
        // Invented people (owner, 11 Nov 2026, the Taranto Short's "Admiral Luigi de Pignati"): a character called real
        // must have their Wikipedia article, an invented one no rank and full name — else the history gate's redraft.
        const wikiCache = path.join(paths.workRoot, "_onbellek", "wikipedia");
        const lookup: ArticleLookup = async (title) => {
          try {
            return (await fetchArticle(wikiCache, title)) ?? "missing";
          } catch {
            return "error";
          }
        };
        // Natural Earth's land and lakes, so the writer is asked to take land units out of the water (MapRules).
        const natural = await loadMapData(paths.mapsDir).catch((e: Error) => (log(`  senaryo: Natural Earth yüklenemedi (${e.message.slice(0, 80)}); birliklerin suda durması sorulmaz`), undefined));
        const onLand = natural ? landOf(natural.land, natural.lakes) : undefined;
        const out = await writeScript({ brief, catalog: await packCatalog(costumeRootsFor(paths)), writer, checker, budget, log, ...(onLand ? { onLand } : {}) }).then(async (o) => {
          // A person the verified research names (the 1638 siege's Bektash Khan) is real without an article of their own.
          const sourced = bank ? [...bank.olgular.map((x) => x.metin), ...(bank.alintilar ?? []).flatMap((x) => [x.metin, x.alinti])].join("\n") : "";
          const people = await inventedPeople(o.episode, lookup, sourced);
          if (people.length) throw new ScriptError("V3_SCRIPT_HISTORY", `uydurma kişi, üretim gardıroptan önce durdu — ${people.join(" | ")}`, JSON.stringify(o.episode, null, 2), people);
          return o;
        }).catch(async (e: unknown) => {
          if (e instanceof ScriptError && e.draft) await fs.writeFile(f("senaryo-hatali.json"), e.draft);
          if (e instanceof ScriptError && e.code === "V3_SCRIPT_HISTORY" && e.reasons?.length) {
            await writeJson(f("tarih-hatalari.json"), { hatalar: [...historyErrors, ...e.reasons].slice(-8) });
            for (const r of e.reasons) log(`  tarih kapısı: ${r}`);
            council.find({ beyin: "arastirma", onem: "uyari", baslik: "senaryoda tarih hatası — üretim gardıroptan önce durdu", ayrinti: e.reasons.join(" | ").slice(0, 600), oneri: "yeni taslak bu hataları bilerek yazılır; yine olursa bir kişi bakmalı", tur: "veri", yer: "senaryo" });
          }
          throw e;
        });
        // The main character closes every video with a subscribe invitation (owner, 13 Nov 2026): added when the writer forgot.
        const channelName = (() => { try { return loadChannelGoals(paths.contentRoot)?.kanal?.ad; } catch { return undefined; } })() ?? "Crowns & Doodles";
        const closed = ensureClosingLine(out.episode, dil, channelName, konu);
        for (const fix of closed.fixes) log(`  senaryo: ${fix}`);
        const written = series ? { ...closed.episode, dizi: series } : closed.episode;
        await writeJson(f("episode.json"), written);
        if (series) {
          const sakalar = episodeRunningGags(written);
          await recordEpisode(paths.workRoot, series.ad, { no: series.no, konu, baslik: written.baslik, ozet: episodeSummary(written), cikti: work, ...(sakalar.length ? { sakalar } : {}) });
        }
        await writeJson(f("dogrulama.json"), out.factCheck);
      } finally {
        await writeJson(f("maliyet.json"), { tavanUsd: capUsd, toplamUsd: before.toplamUsd + budget.spentUsd, adimlar: [...before.adimlar, ...budget.ledger] });
        // A fact check the cap sent to the free model is named now; QC raises it as a finding from maliyet.json.
        const fell = fellBackChecks(budget.ledger);
        for (const e of [...fell.gate, ...fell.other]) log(`  bütçe: ${e.step} tavan yüzünden ${e.fellBackFrom} yerine ${e.provider} ile yapıldı`);
      }
    });
  }
  let episode = assertEpisode(await readJson<unknown>(f("episode.json")));

  // 1b) The maps' places checked against Wikipedia's coordinates (free, anywhere on Earth): a city or battle the writer
  // put far from where it is moves there, with every badge, route or arrow point that stood on it. Without the
  // internet the script's own places stay.
  if (scriptWritten || !existsSync(f("konumlar.json"))) {
    const checked = await checkEpisodePlaces(episode, wikipediaPlaces(path.join(paths.workRoot, "_onbellek", "wikipedia"))).catch((e: Error) => (log(`  konum denetimi yapılamadı: ${e.message.slice(0, 160)}`), undefined));
    if (checked) {
      for (const x of checked.fixes) {
        log(`  konum: ${x.ad} ${x.km} km uzaktaydı → ${x.kaynak} [${x.to.join(", ")}]`);
        council.find({ beyin: "arastirma", onem: "bilgi", baslik: "harita konumu düzeltildi", ayrinti: `${x.sahne}: ${x.ad} yazarın verdiği yerden ${x.km} km uzaktaydı; ${x.kaynak} koordinatına taşındı`, tur: "veri", yer: x.sahne });
      }
      if (checked.unchecked.length) council.find({ beyin: "arastirma", onem: "uyari", baslik: "harita konumları denetlenemedi", ayrinti: `Wikipedia'ya ulaşılamadı: ${checked.unchecked.join(", ")} yazarın verdiği yerde kaldı`, oneri: "internet bağlantısını kontrol et; scripts/v3/harita-onizleme.ts --dogrula ile yeniden denetle", tur: "ayar", yer: "senaryo" });
      if (checked.fixes.length) {
        episode = assertEpisode(checked.episode);
        await writeJson(f("episode.json"), episode);
      }
      await writeJson(f("konumlar.json"), { duzeltmeler: checked.fixes, denetlenemeyen: checked.unchecked });
    }
  }
  // 1c) Every atlas state on a year the atlas has: a writer's "Roman Republic" at -49 is drawn from the nearest snapshot
  // that has it (until 22 Oct 2026 the map lost that outline and every other state's colour).
  const atlas = await withAtlasYears(episode, async (y, name) => (await loadSnapshot(bordersDir, y)).has(name));
  for (const x of atlas.moved) log(`  harita: "${x.ad}" için ${yearLabel(x.from)} atlası yok → ${yearLabel(x.to)} sınırları (${x.sahne})`);
  // ...and an arrow too short to see gets the camera moved in on it when it is told (the Rubicon's 25 km on 1,800 km).
  const zoom = withRouteZoom(atlas.episode);
  for (const id of zoom.scenes) log(`  harita: ${id} sahnesinde ok ekranda görünmeyecek kadar kısaydı → kamera oka yaklaşır`);
  // ...and the maps show both views, straight down and the 2.5D tilt (owner, 13 Nov 2026: "bu iki görünüşü de kullansın";
  // a long video's every chapter): before the close maps' and the grounds' worlds, which follow the tilt (MapBuilder.mapTilt).
  const views = withBothViews(zoom.episode);
  for (const id of views.scenes) log(`  harita: ${id} sahnesi düz açılıp eğik görünüşe geçer (videoda iki görünüş de olsun)`);
  if (atlas.moved.length || zoom.scenes.length || views.scenes.length) {
    episode = assertEpisode(views.episode);
    await writeJson(f("episode.json"), episode);
  }
  // 1d) The close maps' walls and castles on their real traces (OpenStreetMap: Overpass, else Nominatim by name; owner,
  // 23 Oct 2026: "for any event anywhere on Earth — the close map, the castle"); a castle OSM lacks is drawn in its
  // period's manner, a wall OSM lacks keeps the writer's line.
  if (hasCloseMap(episode) && (scriptWritten || !existsSync(f("yakin-harita.json")))) {
    const site = await prepareCloseMaps(episode, closeSiteLookup(paths, log), periodEndYear(episode.donem));
    for (const n of site.notes) log(`  yakın harita: ${n.sahne} "${n.ad}": ${n.ayrinti}`);
    if (!site.sources.length) council.find({ beyin: "arastirma", onem: "uyari", baslik: "yakın harita açık verisi alınamadı", ayrinti: "Overpass ve Nominatim yanıt vermedi: surlar yazarın çizgisiyle, kaleler çağın biçimiyle çizilecek", oneri: "bağlantı dönünce scripts/v3/harita-onizleme.ts ile yeniden dene", tur: "ayar", yer: "senaryo" });
    episode = assertEpisode(site.episode);
    await writeJson(f("episode.json"), episode);
    await writeJson(f("yakin-harita.json"), { kaynaklar: site.sources, notlar: site.notes });
  }
  // --yalniz-senaryo: only the script and its checked places, by the production's own path (a brain or the owner reads
  // it, or previews its maps with scripts/v3/harita-onizleme.ts, before the hours of production).
  if (process.argv.includes("--yalniz-senaryo")) {
    const maps = episode.sahneler.filter((s) => s.harita?.merkez).length;
    log(`senaryo hazır: ${f("episode.json")} — ${episode.sahneler.length} sahne (${maps} harita, ${episode.sahneler.length - maps} karakter sahnesi)`);
    return;
  }

  // 2) Gardırop: parts the catalog lacks ("yeni:…") are drawn, tried on, judged and added to the wardrobe library.
  let parts: PartRecord[] = existsSync(f("gardirop.json")) ? await readJson<PartRecord[]>(f("gardirop.json")) : [];
  let likenesses: LikenessRecord[] = existsSync(f("benzerlik.json")) ? await readJson<LikenessRecord[]>(f("benzerlik.json")) : [];
  if (need("gardirop", "gardirop.json")) {
    parts = await step("gardirop", async () => {
      // The script's own orders are kept, so a rerun of this step can try again the parts that were left off.
      if (scriptWritten || !existsSync(f("episode-siparisli.json"))) await writeJson(f("episode-siparisli.json"), episode);
      else episode = assertEpisode(await readJson<unknown>(f("episode-siparisli.json")));
      // The costumes as the script ordered them: a part that fails goes back to the catalog item it replaced.
      const ordered = episode;
      let records: PartRecord[] = [];
      const before = existsSync(f("maliyet.json")) ? await readJson<{ toplamUsd: number; adimlar: unknown[] }>(f("maliyet.json")) : { toplamUsd: 0, adimlar: [] };
      // The costume brain (OpenAI with image input for the designer; the small model for historian and chief).
      const { budget, providerName } = scriptBudget(paths, Math.max(0, capUsd - before.toplamUsd), true);
      const judge = visionJudge();
      const brain = providerName === "openai" ? { cacheDir: path.join(paths.workRoot, "_onbellek", "commons"), judge, budget, critic: { provider: "openai" as const, model: process.env.ATOLYE_V3_CRITIC_MODEL ?? "gpt-4.1-mini" }, council, log } : undefined;
      try {
        // First the historian reviews the whole cast's costumes (it may order new parts); then the real people are
        // drawn after their portraits as they looked in the episode's period (their parts are ordered too); every named
        // character is made distinct; then the parts are made.
        if (brain) {
          // The costume brain's lessons on this period and cast (the Gallipoli review of 10 Nov 2026 had none and dressed
          // a 1915 commander in armour).
          // Since 13 Nov 2026 also the owner's costume rules, the chief's measures and up to 3 past costume cases near the
          // topic or the cast (BrainBriefing; a "ders" filter had left the rules and measures out).
          const castLessons = [
            ...(await recall(paths.workRoot, "kostum", { konu: `${episode.konu} ${episode.donem} ${episode.oyuncu_kadrosu.map((c) => `${c.ad} ${c.rol}`).join(" ")}`, tur: ["kural", "ders", "onlem"], limit: 4 }).catch(() => [])).map((l) => l.metin),
            ...(await brainCases(paths.workRoot, ["kostum"], [`${episode.konu} ${episode.donem}`, `${episode.konu} ${episode.oyuncu_kadrosu.map((c) => c.ad).join(" ")}`], undefined, undefined, await categoryLabel())),
          ];
          episode = await reviewCostumes(episode, await packCatalog(costumeRootsFor(paths)), brain, castLessons);
        }
        const designer: V3ModelChoice = providerName === "openai" ? { provider: "openai", model: process.env.ATOLYE_V3_PART_MODEL ?? "gpt-4.1" } : { provider: "ollama" };
        const critic: V3ModelChoice = providerName === "openai" ? { provider: "openai", model: process.env.ATOLYE_V3_CRITIC_MODEL ?? "gpt-4.1-mini" } : { provider: "ollama" };
        const redo = new Map((retouch?.kisiler ?? []).map((k) => [k.castId, k.farklar] as const));
        const likeness = await designLikenesses(episode, { paths, commonsCache: path.join(paths.workRoot, "_onbellek", "commons"), wikiCache: path.join(paths.workRoot, "_onbellek", "wikipedia"), judge, budget, designer, critic, council, log, ...(redo.size ? { redo } : {}) });
        episode = likeness.episode;
        const variety = distinctLooks(episode, new Map(likeness.records.flatMap((r) => (r.not ? [[r.castId, noteColours(r.not.giyim)] as const] : []))));
        episode = variety.episode;
        for (const fix of variety.fixes) log(`  görünüş: ${fix}`);
        const orders = partOrders(episode);
        if (orders.length) {
          const r = await designParts({ paths, orders, donem: episode.donem, budget, model: designer, judge, workDir: path.join(work, "gardirop-prova"), log, likeness: likeness.references, ...(brain ? { brain } : {}) });
          records = r.records;
          episode = assertEpisode(applyParts(episode, r.made, ordered));
        }
        const kept = await keepLikenesses(paths, episode, likeness.records, records);
        if (kept.size) log(`  benzerlik: ${kept.size} kişi kişi kütüphanesine eklendi`);
        const checked = await checkLikenesses({ paths, episode, outcome: likeness, budget, designer, workDir: path.join(work, `benzerlik-prova${rotusTuru ? `-rotus${rotusTuru}` : ""}`), council, log, kept, lastRound: rotusTuru >= MAX_RETOUCH_ROUNDS || process.argv.includes("--rotus-yok") }).catch((e: Error) => (log(`  benzerlik kontrolü yapılamadı: ${e.message.slice(0, 160)}`), likeness.records));
        await writeJson(f("benzerlik.json"), checked);
        likenesses = checked;
        await writeJson(f("episode.json"), episode);
      } finally {
        await writeJson(f("maliyet.json"), { tavanUsd: capUsd, toplamUsd: before.toplamUsd + budget.spentUsd, adimlar: [...before.adimlar, ...budget.ledger] });
      }
      await writeJson(f("gardirop.json"), records);
      return records;
    }, async () => {
      // Without the wardrobe step the video still gets made: ordered parts are left off.
      episode = assertEpisode(applyParts(distinctLooks(episode).episode, new Map()));
      likenesses = [];
      await writeJson(f("benzerlik.json"), []);
      await writeJson(f("episode.json"), episode);
      await writeJson(f("gardirop.json"), []);
      return [];
    });
  }

  // A narrated scene with no one on stage gets the lead as a silent actor, so it is not one still picture throughout.
  const staged = stageEmptyScenes(episode);
  if (staged.fixes.length) {
    episode = assertEpisode(staged.episode);
    for (const fix of staged.fixes) log(`  sahne: ${fix}`);
    await writeJson(f("episode.json"), episode);
  }

  // What earlier retouch rounds asked of the sound steps: lines voiced again, a deeper cut of the beds, a loudness target (SoundRepair).
  const soundState: SoundState | undefined = existsSync(f(SOUND_STATE_FILE)) ? readSoundState(await readJson<unknown>(f(SOUND_STATE_FILE)).catch((e: Error) => (log(`  ${SOUND_STATE_FILE} okunamadı (${e.message.slice(0, 100)}); ses adımları kendi ayarıyla çalışıyor`), undefined))) : undefined;

  // 3) Ses
  // The engine of each line goes into the credits (older ses.json files have none).
  type Voiced = { file: string; duration: number; voice: string; provider?: TtsProviderId };
  let voiced: Voiced[][];
  if (need("ses", "ses.json")) {
    voiced = await step("ses", async () => {
      await freeGpuMemory(5_000, log);
      const tts = await TtsService.load(paths, log);
      const known = new Set(voicesFor(await readJson<VoiceMap>(path.join(paths.contentRoot, "voices.json")), dil));
      const narrator = arg("--anlatici") ?? (dil === "en" ? "en-anlatici" : "anlatici");
      if (!known.has(narrator)) throw new Error(`--anlatici: bu dilde böyle bir ses yok: ${narrator}`);
      const voices = assignVoices(episode, known, dil, narrator);
      // The lines a retouch round asked to have voiced again with a new take (SoundRepair; a tick or a stuck stretch stayed in the old one).
      const retakes = soundState?.tekrar ?? {};
      for (const [key, n] of Object.entries(retakes)) log(`  ses: ${key} satırı ${n}. yeni kayıtla seslendiriliyor (rötuş)`);
      const voiceAll = async (): Promise<Voiced[][]> => {
        const out: Voiced[][] = [];
        for (const scene of episode.sahneler) {
          const lines: Voiced[] = [];
          for (const [li, line] of scene.satirlar.entries()) {
            const voice = voices.get(line.karakter) ?? narrator;
            try {
              const take = retakes[retakeKey(scene.id, li)] ?? 0;
              const r = await tts.synthesize({ text: line.metin, voiceId: voice, emotion: line.duygu, language: dil, ...(take > 0 ? { retake: take } : {}) });
              lines.push({ file: r.file, duration: r.duration, voice, provider: r.provider });
            } catch (e) {
              throw new Error(`sahne ${scene.id} satır ${li} (${line.karakter}, ses ${voice}): ${(e as Error).message}`);
            }
          }
          out.push(lines);
        }
        return out;
      };
      // Speech after the script's end (ExtraSpeech, 4 Dec 2026: the owner's cloned narrator mumbled a "What?" after a
      // line): every cloned line is heard by whisper and one with such a tail is voiced again with a new take; a line
      // that keeps it after EXTRA_MAX_TAKES is the sound brain's finding. Kokoro/Piper lines are not cloned and keep no seed.
      const cleanTails = async (lines: Voiced[][]): Promise<void> => {
        const tried = new Map<string, number>();
        let pending = episode.sahneler.flatMap((s, si) => s.satirlar.map((_, li) => ({ si, li }))).filter(({ si, li }) => ["chatterbox", "voxcpm"].includes(lines[si]![li]!.provider ?? ""));
        while (pending.length) {
          const heard = await hearLines(paths, pending.map(({ si, li }) => ({ wav: lines[si]![li]!.file, language: dil })), log);
          const next: typeof pending = [];
          for (const [i, { si, li }] of pending.entries()) {
            const scene = episode.sahneler[si]!;
            const line = scene.satirlar[li]!;
            const v = lines[si]![li]!;
            const wav = readWavPcm16(await fs.readFile(v.file));
            const extra = extraSpeech(splitDirections(line.metin).speech, heard[i], wav.samples.length / wav.sampleRate, (a, b) => rmsDb(wav.samples, wav.sampleRate, a, b));
            if (!extra) continue;
            const key = retakeKey(scene.id, li);
            const n = tried.get(key) ?? 0;
            const said = `"${extra.words.join(" ").slice(0, 60)}" (${extra.from.toFixed(1)}–${extra.to.toFixed(1)} sn)`;
            if (n >= EXTRA_MAX_TAKES) {
              log(`  ⚠ ses: ${key} satırı ${n} yeni kayıttan sonra da metinden sonra konuşuyor: ${said}`);
              council.find({ beyin: "ses", onem: "uyari", baslik: "satırın sonunda metinde olmayan konuşma", ayrinti: `${key} (${line.karakter}, ${v.voice}): ${said}; ${EXTRA_MAX_TAKES} yeni kayıt denendi`, oneri: "satırı yeniden yaz ya da sonunu kısalt; sonra 'ses' adımından devam et", tur: "veri", yer: "ses" });
              continue;
            }
            tried.set(key, n + 1);
            log(`  ses: ${key} satırı metinden sonra konuşuyor ${said}, ${n + 1}. yeni kayıt`);
            const r = await tts.synthesize({ text: line.metin, voiceId: v.voice, emotion: line.duygu, language: dil, retake: (retakes[key] ?? 0) + EXTRA_TAKE_BASE + n });
            lines[si]![li] = { file: r.file, duration: r.duration, voice: v.voice, provider: r.provider };
            next.push({ si, li });
          }
          pending = next;
        }
        // A quiet tail after the speech (a murmur or breath 12+ dB under the voice, ExtraSpeech.quietTailCut) is cut,
        // into a file of its own beside the take, but only when whisper still hears the script's last words in the cut line.
        const cuts: { si: number; li: number; file: string }[] = [];
        for (const [si, scene] of episode.sahneler.entries()) {
          for (const li of scene.satirlar.keys()) {
            const v = lines[si]![li]!;
            if (!["chatterbox", "voxcpm"].includes(v.provider ?? "")) continue;
            const wav = readWavPcm16(await fs.readFile(v.file));
            const at = quietTailCut(wav.samples, wav.sampleRate);
            if (at === undefined) continue;
            const file = v.file.replace(/\.wav$/i, `-kuyruk${Math.round(at * 1000)}.wav`);
            if (!existsSync(file)) await runChecked(paths.ffmpeg, ["-v", "error", "-y", "-i", v.file, "-t", at.toFixed(3), "-af", `afade=t=out:st=${Math.max(0, at - TAIL_FADE_S).toFixed(3)}:d=${TAIL_FADE_S}`, "-ac", "1", "-ar", String(wav.sampleRate), "-c:a", "pcm_s16le", file]);
            cuts.push({ si, li, file });
          }
        }
        if (cuts.length) {
          const heard = await hearLines(paths, cuts.map((c) => ({ wav: c.file, language: dil })), log);
          for (const [i, c] of cuts.entries()) {
            const scene = episode.sahneler[c.si]!;
            const v = lines[c.si]![c.li]!;
            const key = retakeKey(scene.id, c.li);
            if (!scriptEndHeard(splitDirections(scene.satirlar[c.li]!.metin).speech, heard[i])) {
              log(`  ⚠ ses: ${key} satırının sessiz kuyruğu kesilmedi (kesik satırda son kelimeler duyulmadı)`);
              continue;
            }
            const wav = readWavPcm16(await fs.readFile(c.file));
            const duration = wav.samples.length / wav.sampleRate;
            log(`  ses: ${key} satırının sonundaki ${(v.duration - duration).toFixed(1)} sn mırıltı/nefes kesildi`);
            lines[c.si]![c.li] = { ...v, file: c.file, duration };
          }
        }
      };
      let out: Voiced[][];
      let motor = tts.voxcpmActive() ? "voxcpm" : "profil";
      try {
        try {
          out = await voiceAll();
        } catch (e) {
          // VoxCPM failed: the whole episode is voiced again with the voices' own engines (never half and half).
          if (!/V3_VOXCPM/.test((e as Error).message) || !tts.voxcpmActive()) throw e;
          log(`⚠ VoxCPM2 kullanılamadı (${(e as Error).message.slice(0, 160)}); bölüm seslerin kendi motorlarıyla seslendiriliyor`);
          council.find({ beyin: "ses", onem: "uyari", baslik: "VoxCPM2 kullanılamadı", ayrinti: (e as Error).message.slice(0, 300), oneri: "kurulumu ve sesleri kontrol et; bu bölüm Kokoro/Chatterbox ile seslendirildi", tur: "ayar", yer: "ses" });
          await tts.disableVoxcpm();
          motor = "profil";
          out = await voiceAll();
        }
        await cleanTails(out);
      } finally {
        await tts.close();
      }
      await writeJson(f("ses.json"), { sesler: Object.fromEntries(voices), satirlar: out, motor });
      return out;
    });
  } else voiced = (await readJson<{ satirlar: Voiced[][] }>(f("ses.json"))).satirlar;

  // 4) Ağız senkronu + kelime zamanları
  let synced: LineSync[][];
  if (need("senkron", "senkron.json")) {
    synced = await step("senkron", async () => {
      const flat = episode.sahneler.flatMap((s, si) => s.satirlar.map((l, li) => ({ wav: voiced[si]![li]!.file, text: splitDirections(l.metin).speech, language: dil })));
      const res = await analyzeLines(paths, flat, log);
      let k = 0;
      const out = episode.sahneler.map((s) => s.satirlar.map(() => res[k++]!));
      await writeJson(f("senkron.json"), out);
      return out;
    });
  } else synced = await readJson<LineSync[][]>(f("senkron.json"));
  const audio: LineAudio[][] = episode.sahneler.map((s, si) => s.satirlar.map((_, li) => ({ ...voiced[si]![li]!, ...synced[si]![li]! })));
  // The opening cover (episode title over the first picture) is 3.5 s of the timeline; --kapak-yok drops it.
  // A Short ends by its ordered length: its pauses tighten when the voice ran past it (fitTimeline).
  const timelineOpts = { ...DEFAULT_TIMELINE, introS: process.argv.includes("--kapak-yok") || shorts ? 0 : 3.5 };
  const shortCeilingS = Math.min(targetS, episode.hedef_sure_sn || targetS);
  // A longer video past the top of its ±10% (Format.lengthTopS) tightens its pauses the same way (14 Nov 2026: the
  // Shorts' improvements in the long video too); one in its band is unchanged.
  const timeline = fitTimeline(episode, audio, timelineOpts, lengthTopS(shorts ? shortCeilingS : episode.hedef_sure_sn || targetS) - 0.5);
  if (timeline.duration < buildTimeline(episode, audio, timelineOpts).duration) log(shorts ? `  Short süresi: duraklar sıkıştırıldı, ${timeline.duration.toFixed(1)} sn (üst sınır ${shortsTopS(shortCeilingS)} sn)` : `  süre: duraklar sıkıştırıldı, ${timeline.duration.toFixed(1)} sn (hedef ${episode.hedef_sure_sn || targetS} sn, üst sınır +%10)`);

  // 5) Görsel (gorseller-v2.json: set + dönem görseli; the old one-image-per-scene file is not reused)
  let visuals: SceneVisual[];
  if (need("gorsel", "gorseller-v2.json")) {
    visuals = await step("gorsel", async () => {
      const out = await resolveVisuals(paths, work, episode, dil, log, new Set((retouch?.setler ?? []).map((x) => x.sahne)));
      await writeJson(f("gorseller-v2.json"), out);
      // A judge that gives no readable answers rejects every image silently: said plainly, as the judge's fault.
      if (unreadableVerdicts()) council.find({ beyin: "ortam", onem: "eksik", baslik: "görüntü hakemi okunamayan yanıt verdi", ayrinti: `${unreadableVerdicts()} değerlendirmede okunabilir yanıt yok (model: ${process.env.ATOLYE_V3_VISION_MODEL ?? "gemma4:12b"}); "bulunamadı" ve "eşik altı" sonuçları hakemden kaynaklanıyor olabilir`, oneri: "beyin sınavını çalıştır (scripts/v3/beyin-sinavi.ts calistir); ATOLYE_V3_VISION_MODEL'i kontrol et", tur: "ayar", yer: "gorsel" });
      return out;
    });
  } else visuals = await readJson<SceneVisual[]>(f("gorseller-v2.json"));
  const backgrounds = visuals.map((v) => v.set);

  // 6) Render (sessiz; ses izi miksten gelir)
  const fps = preview ? 15 : 30;
  // Actors and every scene's crowd groups (extras load their costumes the same way).
  // A native vertical Short draws its characters larger (Format.figureScaleFor, 4 Dec 2026), its crowds with them.
  const figureScale = figureScaleFor(!!shorts, layout);
  const cast = [...toRenderCast(episode.oyuncu_kadrosu, "kukla", episode.donem), ...crowdCast(episode, "kukla")].map((m) => (figureScale === 1 ? m : { ...m, scale: m.scale * figureScale }));
  const borderYears = [...new Set(episode.sahneler.flatMap((s) => (s.harita?.bolgeler ?? []).flatMap((b) => (b.tarihi ? [b.tarihi.yil] : []))))];
  const baseMap = episode.sahneler.some((s) => s.harita?.merkez) ? await loadMapData(paths.mapsDir) : undefined;
  // Real historical borders the script picked (a missing snapshot only loses that outline, never the map).
  const historical = new Map((await Promise.all(borderYears.map(async (y) => [y, await loadSnapshot(bordersDir, y).catch((e: Error) => (log(`⚠ tarihî sınır ${y} yüklenemedi: ${e.message.slice(0, 120)}`), undefined))] as const))).filter((x): x is [number, Map<string, Polygon[]>] => !!x[1]));
  const mapData = baseMap ? { ...baseMap, ...(historical.size ? { historical } : {}) } : undefined;
  // Terrain relief under every drawn map (Natural Earth, public domain), cut for the map's world; none: flat map.
  // A close battle map gets its own coast (OpenStreetMap) and real elevation instead.
  const reliefs = new Map<string, string>();
  const reliefDetails = new Map<string, import("../src/lib/v3/render/RenderPlanTypes").V3ReliefDetail[]>();
  const coasts = new Map<string, CloseCoast>();
  for (const sc of episode.sahneler) {
    if (!sc.harita?.merkez || !sc.harita.genislik_km || !baseMap) continue;
    // A native vertical Short's map ground is cut for its tall stage (Format.mapStageFor).
    const ground = await mapGroundFor(paths, sc.harita, path.join(work, "public"), baseMap.land, log, mapStageFor(shorts, layout));
    if (ground.relief) reliefs.set(sc.id, ground.relief);
    if (ground.reliefDetails?.length) reliefDetails.set(sc.id, [...ground.reliefDetails]);
    if (ground.coast) coasts.set(sc.id, ground.coast);
  }
  const planRecipe = await productionRecipe(paths, work, log);
  const transitions = transitionsOf(planRecipe);
  // The ground a category gives its cards over a drawn set (owner, 3 Dec 2026); war and no recipe: none, cards keep the scene.
  const cardBackdrop = cardBackdropOf(planRecipe);
  // The question's object on screen in the Short's first 3 seconds (owner, 7 Dec 2026, the tulip Short `Z0oFADeqBvI`,
  // "How Did One Tulip Cost More Than a House?": 58.9 % of viewers swiped away and retention fell 100 % → 70 % between
  // 0:03 and 0:06; the screen held the question title and two small figures on a drawn set — no tulip and no house
  // anywhere — and every opening row had passed). A real picture of that object the episode already holds goes on the
  // first line; nothing is searched or designed here.
  const pictureText = (p: FoundPicture, si: number, satir?: number): string => {
    const ask = satir !== undefined ? episode.sahneler[si]?.gorseller?.find((g) => g.satir === satir) : undefined;
    return `${p.caption ?? ""} ${p.credit.title} ${p.secim?.gosterilen ?? ""}${ask ? ` ${ask.en} ${ask.an ?? ""}` : ""}`;
  };
  /** What the episode says a shown picture is; "" for a picture it does not know (a drawn ground, an unknown file). */
  const describePicture = (src: string): string => {
    for (let si = 0; si < visuals.length; si++) {
      const v = visuals[si]!;
      if (v.arsiv?.src === src) return pictureText(v.arsiv, si);
      const found = v.gorseller?.find((g) => g.src === src);
      if (found) return pictureText(found, si, found.satir);
      if (v.set.src === src) return `${v.set.credit.title} ${v.set.secim?.gosterilen ?? ""}`;
    }
    return "";
  };
  // Every picture the episode holds, real ones preferred over designed ones (openingSubjectPicture).
  const openingCandidates: PictureCandidate[] = visuals.flatMap((v, si) => [
    ...(v.arsiv ? [{ src: v.arsiv.src, text: pictureText(v.arsiv, si), designed: v.arsiv.tasarim === true, ...(v.arsiv.caption ? { caption: v.arsiv.caption } : {}), ...(v.arsiv.video ? { video: true } : {}) }] : []),
    ...(v.gorseller ?? []).map((g) => ({ src: g.src, text: pictureText(g, si, g.satir), designed: g.tasarim === true, ...(g.caption ? { caption: g.caption } : {}), ...(g.video ? { video: true } : {}) })),
  ]);
  const accessories = await loadAccessories(costumeRootsFor(paths), cast);
  const makePlan = (pictures: readonly (readonly SceneShotPicture[] | undefined)[]) =>
    buildRenderPlan({
      ...(transitions ? { transitions } : {}),
      ...(cardBackdrop ? { cardBackdrop } : {}),
      ...(reliefs.size ? { reliefs } : {}),
      ...(reliefDetails.size ? { reliefDetails } : {}),
      ...(coasts.size ? { coasts } : {}),
      ...(mapData ? { mapData } : {}),
      episode,
      timeline,
      cast,
      accessories,
      backgrounds: backgrounds.map((b): V3Background => ({ src: b.src, kind: b.kind, ...(b.kenBurns ? { kenBurns: b.kenBurns } : {}), ...(b.drawn ? { drawn: b.drawn } : {}) })),
      inserts: visuals.map((v) => (v.arsiv && v.set.kaynak !== "arsiv" ? { src: v.arsiv.src, ...(v.arsiv.caption ? { caption: v.arsiv.caption } : {}), ...(v.arsiv.video ? { video: true } : {}), ...(v.arsiv.tasarim ? { designed: true } : {}) } : undefined)),
      pictures,
      language: dil,
      fps,
      // Every shot is laid out on the 16:9 stage. A native vertical Short (Format.shortsLayout "dogal", owner 23 Nov 2026)
      // draws its maps on a tall stage and shows every other shot whole, its question above; "dondur" turns the 16:9 upload
      // file, "dikey" brings the old sliding window back.
      ...STAGE_SIZE,
      ...(shorts ? { endCard: false, short: true, ...(outputFrame(shorts, layout) ? { output: outputFrame(shorts, layout)! } : {}), ...(layout === "dogal" ? { mapStage: mapStageFor(shorts, layout), ...(episode.soru ? { question: episode.soru } : {}) } : {}) } : {}),
      // No burned-in subtitles (owner, 20 Oct 2026; for Shorts too, 2 Nov 2026): speech on screen, altyazi.srt for CC.
      showCaptions: process.argv.includes("--altyazi-gom"),
      log,
    });
  const plan = ((): V3RenderPlan => {
    const pictures = visuals.map((v) => v.gorseller?.map((g) => ({ satir: g.satir, src: g.src, ...(g.caption ? { caption: g.caption } : {}), ...(g.video ? { video: true } : {}) })));
    const first = makePlan(pictures);
    // Only a question Short with an ordinary first scene: a map opening names its places, never the title's object.
    if (!shorts || !episode.soru || episode.sahneler[0]?.harita?.merkez) return first;
    const subject = openingSubjectCheck({ title: episode.soru, plan: first, describe: describePicture });
    if (subject.ok) return first;
    const pick = openingSubjectPicture(subject.words, openingCandidates);
    if (!pick) {
      log("açılış konusu: ilk 3 sn'de görünmüyor ve bölümde uygun resim yok");
      return first;
    }
    const word = subject.words.find((w) => pick.text.toLocaleLowerCase("en-US").split(/[^\p{L}]+/u).some((x) => sameWord(x, w))) ?? subject.words[0]!;
    log(`açılış konusu: "${word}" ilk 3 sn'de görünmüyordu — ${pick.src} açılış satırına konuldu`);
    const openingLine: SceneShotPicture[] = [...(pictures[0] ?? []).filter((p) => p.satir !== 0), { satir: 0, src: pick.src, ...(pick.caption ? { caption: pick.caption } : {}) }];
    return makePlan([openingLine, ...pictures.slice(1)]);
  })();
  const silent = preview ? "video-onizleme.mp4" : "video-sessiz.mp4";
  if (need("render", silent)) {
    await step("render", async () => {
      // Period pictures move in 2.5D by their depth (owner, 6 Nov 2026; on the processor, a few seconds a picture).
      const depth = await addDepthMaps(plan, depthDeps(paths, path.join(work, "public"), log));
      if (depth.yeni || depth.hazir || depth.hata) log(`  derinlik: ${depth.yeni} yeni harita, ${depth.hazir} hazırdı${depth.hata ? `, ${depth.hata} çıkarılamadı (düz kayar)` : ""}`);
      await writeJson(f("plan.json"), { plan: depth.plan });
      // The render's Chrome workers need RAM; the vision judge is not needed until the cover (PC health first).
      await unloadOllama(log, "render için RAM");
      // In pieces of ~3 minutes cut at shot starts: a rerun of this step renders only the pieces still missing.
      // The render also writes where its badges, names, speech and cards stand (the quality brain's layout check).
      const probe = plan.layoutProbe;
      const layout = probe ? { artifacts: path.join(paths.remotionRoot, "out", "Episode", probe.dir), out: f("yerlesim.json"), every: probe.every, width: plan.width, height: plan.height } : undefined;
      const r = await renderInChunks({ planFile: f("plan.json"), publicDir: path.join(work, "public"), out: f(silent), chunkDir: f("render-parcalar"), durationInFrames: plan.durationInFrames, fps, cuts: plan.shots.map((s) => s.start), muted: true, log, ...(layout ? { layout } : {}), ...(preview ? { scale: PREVIEW_SCALE } : {}), ...(Number(process.env.ATOLYE_V3_RENDER_CONCURRENCY) > 0 ? { concurrency: Number(process.env.ATOLYE_V3_RENDER_CONCURRENCY) } : {}) }, remotionDeps(paths));
      if (r.chunks > 1) log(`  render: ${r.chunks} parça birleştirildi${r.reused ? ` (${r.reused} parça önceki denemeden)` : ""}`);
    });
  }

  // 6b) Kapak + YouTube paketi: the thumbnail from the episode's own cast and sets, titles, chapters, tags. Optional:
  // without it the video is still made.
  type YoutubeFile = { paket: YoutubePackage; kapak?: Omit<ThumbnailResult, "file"> & { file: string } };
  let youtube: YoutubeFile | undefined = existsSync(f("youtube.json")) ? await readJson<YoutubeFile>(f("youtube.json")) : undefined;
  if (need("kapak", "youtube.json")) {
    youtube = await step("kapak", async () => {
      const before = existsSync(f("maliyet.json")) ? await readJson<{ toplamUsd: number; adimlar: unknown[] }>(f("maliyet.json")) : { toplamUsd: 0, adimlar: [] };
      const { budget, providerName } = scriptBudget(paths, Math.max(0, capUsd - before.toplamUsd));
      let paket: YoutubePackage;
      // The package follows the video's category (tags, hashtags, description lines: owner, 3 Dec 2026) and is kept clear of
      // the advertiser-unfriendly words the Video Quality Gate knows; war and no recipe keep the studio's old package.
      const packageRecipe = await productionRecipe(paths, work, log);
      try {
        const out = await budget.generate("youtube-paketi", providerName === "openai" ? { provider: "openai", model: process.env.ATOLYE_V3_CRITIC_MODEL ?? "gpt-4.1-mini" } : { provider: "ollama" }, packagePrompt(episode, shorts, packageRecipe), { maxTokens: 900 });
        paket = readPackage(out.result.content, episode, shorts, { ...(packageRecipe ? { recipe: packageRecipe } : {}), adRules: loadAdRules(paths.contentRoot) });
      } finally {
        await writeJson(f("maliyet.json"), { tavanUsd: capUsd, toplamUsd: before.toplamUsd + budget.spentUsd, adimlar: [...before.adimlar, ...budget.ledger] });
      }
      if (paket.denetim) log(`Paket denetimi: "${paket.denetim.baslik}" + "${paket.denetim.kapak}"${paket.denetim.yenidenSiralandi ? " (modelin ilk seçimi yerine)" : ""} — ${paket.denetim.sorunlar.length ? paket.denetim.sorunlar.map((s) => s.metin).join("; ") : "sorun yok"}`);
      if (paket.aciklamaDenetim?.length) log(`Açıklama girişi: ${paket.aciklamaDenetim.map((s) => s.metin).join("; ")}`);
      if (paket.reklamDenetim?.length) log(`⚠ Paket reklam uygunluğu: ${paket.reklamDenetim.map((s) => s.metin).join("; ")}`);
      if (paket.oynatmaListesi) log(`  kategori: oynatma listesi "${paket.oynatmaListesi}"`);
      // The owner makes the covers (7 Dec 2026): no drawing, no judge, unless ATOLYE_V3_KAPAK=1 (see coverWanted).
      const coverStyle = coverWanted() ? thumbnailStyleOf(await productionRecipe(paths, work, log)) : undefined;
      if (coverStyle) log(`  kapak: kategori stili "${coverStyle}"`);
      if (!coverWanted()) log("  kapak resmi çizilmedi: kapağı sahibi kendisi yapıyor (ATOLYE_V3_KAPAK=1 ile açılır)");
      const kapak = !coverWanted() ? undefined : await designThumbnail({ paths, episode, cast: plan.cast, accessories: plan.accessories, sets: backgrounds.map((b) => ({ src: b.src, kind: b.kind, ...(b.drawn ? { drawn: b.drawn } : {}) })), publicDir: path.join(work, "public"), headlines: paket.kapakBasliklari, judge: visionJudge(), workDir: work, log, ...(coverStyle ? { style: coverStyle } : {}) });
      // Optional Canva cover (ATOLYE_V3_CANVA=1, owner 13 Nov 2026): kapak-canva.jpg becomes the uploaded thumbnail; kapak.jpg stays.
      const canva = kapak ? await canvaCoverFor({ paths, episode, workDir: work, publicDir: path.join(work, "public"), cover: kapak, headline: paket.kapakBasliklari[0], title: paket.basliklar[0], shorts, log }) : undefined;
      const result: YoutubeFile = { paket, ...(kapak ? { kapak: canva ? { ...kapak, file: canva } : kapak } : {}) };
      await writeJson(f("youtube.json"), result);
      return result;
    }, async () => undefined);
  }

  // 7) Miks
  type MixMeta = { integratedLufs: number; truePeakDb: number; credits: readonly string[]; muzik?: readonly { ruh_hali: string; parca: string; bas: number; son: number; lisans?: string | null; kaynak?: string | null; atif?: string | null }[]; sesTasarimi?: boolean; savas?: unknown; efekt?: readonly { dosya?: string }[]; tik?: MixDeclick; borazan?: readonly MixHorn[]; balans?: VoiceOverBed; bedTrim?: { db: number; once: number; sonra: number } };
  let mix: MixMeta;
  if (need("miks", "miks.json")) {
    mix = await step("miks", async () => {
      const env = { ...process.env, ATOLYE_MUSIC_LIBRARY_ROOT: paths.musicRoot };
      // Music starts under the opening cover; every chapter of a long episode opens on a bed of its own.
      const cards = chapterScenes(episode).map((m) => m.index);
      const scenes = timeline.scenes.map((s) => ({ start: s.sceneIndex === 0 ? 0 : s.start, end: s.end, mood: sceneMusicMood(episode.sahneler[s.sceneIndex]!.duygu, episode.sahneler[s.sceneIndex]!.muzik_ruh_hali), chapter: cards.filter((c) => c <= s.sceneIndex).length }));
      const musicLean = musicLeanOf(await productionRecipe(paths, work, log));
      let music = planMusic(scenes, (m) => verifiedMusicTracks(listTracksForMood(m, env), env), episode.id);
      // The composer: an original piece for every bed (ACE-Step, local); a bed it cannot make keeps its library track.
      const composer = new MusicComposer(paths, log);
      if (process.env.ATOLYE_V3_MUSIC_COMPOSER !== "0" && composer.available()) {
        try {
          const composed = await composeBeds(music, episode, composer, log, musicLean);
          music = composed.segments;
          for (const line of composed.report) log(`  müzik: ${line}`);
          for (const line of composed.report.filter((l) => l.includes("kütüphane parçası kaldı"))) council.find({ beyin: "ses", onem: "uyari", baslik: "özgün müzik yapılamadı", ayrinti: line, tur: "veri", yer: "miks" });
        } finally {
          await composer.close();
        }
      } else log(`  müzik: besteci ${composer.available() ? "kapalı (ATOLYE_V3_MUSIC_COMPOSER=0)" : "kurulu değil"}; kütüphane parçaları`);
      const sfxDir = path.join(paths.repoRoot, "public", "sfx");
      // The mix's own film cues (hook hit, cut impacts) in Shorts and long videos alike (owner, 27 Nov 2026).
      const cues = sfxCues(episode, timeline, { film: true });
      // The sound designer: period versions of the effects and a quiet ambience per scene (MOSS, local); whatever it
      // cannot make keeps the Kenney recording or stays silent.
      let periodSfx = new Map<SfxId, string>();
      let ambience: AmbienceBed[] = [];
      const sounds = new SfxDesigner(paths, log);
      if (process.env.ATOLYE_V3_SFX_DESIGNER !== "0" && sounds.available()) {
        try {
          const designed = await designSounds(episode, timeline, cues.map((c) => c.id), sounds);
          periodSfx = designed.effects;
          ambience = designed.ambience;
          for (const line of designed.report) log(`  ses: ${line}`);
          const failed = designed.report.filter((l) => l.includes(" kaldı — ") || l.includes("ortam sesi yok"));
          if (failed.length) council.find({ beyin: "ses", onem: "uyari", baslik: "dönem efekti/ortam sesi yapılamadı", ayrinti: failed.join(" | ").slice(0, 400), tur: "veri", yer: "miks" });
        } finally {
          await sounds.close();
        }
      } else log(`  ses: efektçi ${sounds.available() ? "kapalı (ATOLYE_V3_SFX_DESIGNER=0)" : "kurulu değil"}; Kenney kayıtları, ortam sesi yok`);
      // An effect with several recorded takes plays them in turn (twelve clashes are twelve different swords).
      const turn = new Map<SfxId, number>();
      const sfx = cues.flatMap((c) => {
        const takes = sfxLibraryFiles(sfxDir, c.id);
        const n = turn.get(c.id) ?? 0;
        turn.set(c.id, n + 1);
        const designed = periodSfx.get(c.id);
        const file = designed ?? takes[n % Math.max(1, takes.length)];
        return file ? [{ ...c, file, ...(designed ? { donem: true as const } : {}) }] : [];
      });
      // The battle behind the narration, fought with the weapons of its age: swords, muskets and cannon, or rifles,
      // machine guns and shells; cries and a distant roar while the tokens fight (owner, 26 Oct 2026).
      const arms = armsOf(episode.donem);
      const windows = battleWindows(episode, timeline);
      const battle = arms ? await renderBattleBed(paths, sfxDir, windows, timeline.duration, episode.id, path.join(paths.asciiTemp, "savas-yatagi.wav"), arms) : undefined;
      if (battle) log(`  savaş sesi (${battle.arms}): ${battle.windows.length} pencere, ${battle.windows.reduce((a, w) => a + w.end - w.start, 0).toFixed(0)} sn, ${Object.entries(battle.counts).map(([k, n]) => `${n} ${k}`).join(", ")}`);
      else if (windows.length) council.find({ beyin: "ses", onem: "uyari", baslik: "savaş sesi yok", ayrinti: `kütüphanede ${arms} çağının silah kaydı yok — scripts/v3/sfx-savas.ts ve scripts/v3/sfx-barut.ts çalıştırılmalı`, tur: "veri", yer: "miks" });
      const r = await renderMix(paths, { duration: timeline.duration, dialogue: timeline.lines.map((l) => ({ file: l.file, start: l.start })), music, sfx, ambience, ...(battle ? { battle: battle.file } : {}), ...(soundState?.kisDb !== undefined ? { bedTrimFloorDb: soundState.kisDb } : {}), ...(soundState?.hedefLufs !== undefined ? { targetLufs: soundState.hedefLufs } : {}), ...(soundState?.anlaticiDb !== undefined ? { voiceLiftDb: soundState.anlaticiDb } : {}) }, f("miks.wav"));
      if (soundState?.kisDb !== undefined || soundState?.hedefLufs !== undefined || soundState?.anlaticiDb !== undefined) log(`  miks: rötuş ayarı${soundState.kisDb !== undefined ? ` — fon en az ${soundState.kisDb} dB kısılır` : ""}${soundState.hedefLufs !== undefined ? ` — hedef ${soundState.hedefLufs} LUFS` : ""}${soundState.anlaticiDb !== undefined ? ` — sesler ${soundState.anlaticiDb} dB yükseltilir` : ""}`);
      if (battle) await fs.rm(battle.file, { force: true });
      for (const c of r.cleanup) log(`  ses temizliği: ${c.kaynak} — ${c.once} sabit tiz çizgi → ${c.sonra}`);
      if (r.declick.once) log(`  ses tıkırtısı: ${r.declick.satir} satırda ${r.declick.once} tık → ${r.declick.sonra}`);
      for (const h of r.borazan) log(`  ⚠ çalınmadı: ${h.kaynak} — ${h.sorun}`);
      const meta = { ...(r.balans ? { balans: r.balans } : {}), integratedLufs: r.integratedLufs, truePeakDb: r.truePeakDb, credits: r.credits, muzik: music.map((m) => ({ ruh_hali: m.mood, parca: m.track.title, bas: m.start, son: m.end, lisans: m.track.license, kaynak: m.track.source, atif: m.track.attribution })), efekt: sfx.map((s) => ({ id: s.id, t: s.t, dosya: path.basename(s.file), ...(periodSfx.has(s.id) ? { donem: true } : {}) })), ortam: ambience.length, sesTasarimi: periodSfx.size > 0 || ambience.length > 0, temizlik: r.cleanup, tik: r.declick, ...(r.borazan.length ? { borazan: r.borazan } : {}), ...(battle ? { savas: { pencereler: battle.windows, silah: battle.arms, ...battle.counts } } : {}) };
      await writeJson(f("miks.json"), meta);
      return meta;
    });
  } else mix = await readJson<MixMeta>(f("miks.json"));

  // 8) Birleştir + altyazı + jenerik + QC
  let retouchPlan: RetouchPlan | undefined;
  let thisRound: RoundScore | undefined;
  await step("birlestir", async () => {
    const final = preview ? "final-onizleme.mp4" : "final.mp4";
    // AAC lifts peaks: with the ambience beds (broadband river and wind) a −1.5 dBTP mix came out at +1.7 dBTP. A limiter
    // under the codec keeps the loudness (−14.3 measured) and the peaks well under −1; if a file still peaks over −1, the
    // ceiling comes down by the excess and it is encoded again.
    let ceilingDb = -3;
    for (let attempt = 0; attempt < 3; attempt++) {
      await runChecked(paths.ffmpeg, ["-v", "error", "-y", "-i", f(silent), "-i", f("miks.wav"), "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-af", `alimiter=limit=${(10 ** (ceilingDb / 20)).toFixed(4)}:attack=1:release=50:level=false`, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest", "-movflags", "+faststart", f(final)], { timeoutMs: 30 * 60_000 });
      const peak = (await measureLoudness(paths, f(final))).truePeakDb;
      if (peak <= -1) break;
      ceilingDb -= peak + 1.3;
      log(`  ses tepesi ${peak.toFixed(1)} dBTP (sınır −1): sınırlayıcı ${ceilingDb.toFixed(1)} dB ile yeniden kodlanıyor`);
    }
    // The file to upload carries the topic's name (owner, 26 Oct 2026): the same bytes as final.mp4 (a hard link, no
    // second 200 MB copy), which AYAS and the retouch round keep using. Made again on every run.
    const upload = preview ? undefined : uploadFileName(episode, dil);
    if (upload) {
      await writeUploadFile(f(final), f(upload));
      log(`  YouTube dosyası: ${upload}${rotateUpload ? " (Short: yatay video çeyrek tur döndürüldü, 1080×1920)" : ""}`);
    }
    await fs.writeFile(f("altyazi.srt"), buildSrt(timeline));
    const images = [...new Map([...backgrounds.map((b) => b.credit), ...visuals.flatMap((v) => [...(v.arsiv ? [v.arsiv.credit] : []), ...(v.gorseller ?? []).map((g) => g.credit)])].map((c) => [c.sha256 ?? c.assetId, c])).values()];
    const periodShown = visuals.filter((v) => v.arsiv);
    const shownPictures = visuals.flatMap((v) => [...(v.arsiv ? [v.arsiv] : []), ...(v.gorseller ?? [])]);
    // The maps' ground: Natural Earth's relief on wide maps; OpenStreetMap's coast and the AWS elevation on close ones.
    const maps = episode.sahneler.flatMap((x) => (x.harita?.merkez && x.harita.genislik_km ? [x.harita.genislik_km] : []));
    // OpenHistoricalMap is credited when the close maps' walls or castles came from it (yakin-harita.json's sources).
    const siteSources = existsSync(f("yakin-harita.json")) ? ((await readJson<{ kaynaklar?: string[] }>(f("yakin-harita.json")).catch(() => ({}))) as { kaynaklar?: string[] }).kaynaklar ?? [] : [];
    const mapCredits = [...(maps.some((km) => km > CLOSE_MAP_MAX_KM) && reliefAvailable(paths) ? [RELIEF_CREDIT] : []), ...(maps.some((km) => km <= CLOSE_MAP_MAX_KM) ? [OSM_CREDIT, CLOSE_RELIEF_CREDIT] : []), ...(reliefDetails.size && !maps.some((km) => km <= CLOSE_MAP_MAX_KM) ? [CLOSE_RELIEF_CREDIT] : []), ...(siteSources.includes("ohm") ? [OHM_CREDIT] : [])];
    const en = dil === "en";
    // The description's picture credits (12 Nov 2026): the ones a licence requires and the map data first, never cut;
    // public-domain ones fold into a count line when the description would not fit (CREDITS.md keeps every one).
    const imageCredits = (compact: boolean) => {
      const d = descriptionImageLines(images, compact, en);
      const mapLines = [...(borderYears.length ? [HISTORICAL_BASEMAPS_CREDIT] : []), ...mapCredits];
      return { required: [...d.required, ...mapLines], lines: [...d.required, ...mapLines, ...d.lines.slice(d.required.length)] };
    };
    // The engines that voiced the lines; an older ses.json without them keeps the language's usual engine.
    const engines = voiced.flat().flatMap((l) => (l.provider ? [l.provider] : []));
    const voiceLine = voiceCredit(engines.length ? engines : [en ? "kokoro" : "chatterbox"], dil);
    // The battle recordings (CC0 or U.S. public domain, no credit owed; named anyway), by the weapons of the age.
    const battleRecordings = mix.savas || mix.efekt?.some((e) => /^atolye-v3-[a-z_]+-[a-z]+-\d{2}\.wav$/.test(e.dosya ?? "")) ? battleCredit(armsOf(episode.donem) ?? "kilic", en) : "";
    const H = en
      ? { credits: "Credits", music: "Music", images: "Images", sfx: "Sound effects", sfxLine: `Kenney (CC0)${battleRecordings ? `, ${battleRecordings}` : ""} and Atölye V3 effects${mix.sesTasarimi ? "; period effects and ambience generated locally with MOSS-SoundEffect v2 (Apache-2.0)" : ""}`, voices: "Voices", sources: "Sources", none: "none", note: "This video contains dramatization; the dialogue is invented for storytelling. Period images are credited on screen and below." }
      : { credits: "Jenerik", music: "Müzik", images: "Görseller", sfx: "Ses efektleri", sfxLine: `Kenney (CC0)${battleRecordings ? `, ${battleRecordings}` : ""} ve Atölye V3 efektleri${mix.sesTasarimi ? "; dönem efektleri ve ortam sesleri yerelde MOSS-SoundEffect v2 (Apache-2.0) ile üretildi" : ""}`, voices: "Seslendirme", sources: "Kaynaklar", none: "yok", note: "Bu video canlandırma içerir; diyaloglar temsilîdir." };
    await fs.writeFile(
      f("CREDITS.md"),
      `# ${H.credits} — ${episode.baslik}\n\n## ${H.music}\n\n${mix.credits.map((c) => `- ${c.replace(/\n/g, " · ")}`).join("\n") || `- ${H.none}`}\n\n## ${H.images}\n\n${images.map((c) => `- ${attributionLine(c)}`).join("\n")}${borderYears.length ? `\n- ${HISTORICAL_BASEMAPS_CREDIT}` : ""}${mapCredits.map((c) => `\n- ${c}`).join("")}\n\n## ${H.sfx}\n\n- ${H.sfxLine}\n\n## ${H.voices}\n\n- ${voiceLine}\n\n## ${H.sources}\n\n${episode.kaynaklar.map((k) => `- ${k.kunye}${k.url ? ` — ${k.url}` : ""}`).join("\n")}\n`,
    );
    // YouTube: the package's title, the hook sentences and the chapters first, hashtags last.
    // A long episode's chapters are its chapter cards; a short one has a chapter per scene.
    const marked = chapterScenes(episode);
    const chs = !youtube || shorts
      ? []
      : marked.length >= 3
        ? chapters(marked.map((m) => timeline.scenes[m.index]?.start ?? 0), marked.map((m) => m.baslik), timeline.duration)
        : chapters(timeline.scenes.map((sc) => sc.start), youtube.paket.bolumler, timeline.duration);
    // A Short's subscribe texts (owner, 27 Nov 2026: "neredeyse hiç takip gelmiyor"): the channel's promise and days in the
    // description, and a comment for the owner to pin built on the closing line's open question (ChannelGoals.subscribeTexts).
    const subscribe = shorts ? (() => { try { const g = loadChannelGoals(paths.contentRoot); return g ? subscribeTexts(g, dil, closingQuestion(episode)) : {}; } catch { return {}; } })() : {};
    if (youtube) await writeJson(f("youtube.json"), { ...youtube, paket: { ...youtube.paket, ...(subscribe.sabitYorum ? { sabitYorum: subscribe.sabitYorum } : {}) }, bolumler: chs, ...(upload ? { dosya: upload } : {}) });
    if (subscribe.sabitYorum) log(`  sabitlenecek yorum (youtube.json → paket.sabitYorum): ${subscribe.sabitYorum}`);
    const hook = descriptionLead(youtube?.paket.aciklamaGiris, subscribe.aciklama);
    const chapterBlock = chs.length ? `${en ? "Chapters" : "Bölümler"}:\n${chapterText(chs)}\n\n` : "";
    // The category's sentence and playlist line sit before the credits (a package from before this has none).
    const categoryBlock = categoryDescriptionBlock(youtube?.paket);
    const hashtags = youtube?.paket.hashtagler.length ? `\n${youtube.paket.hashtagler.join(" ")}\n` : "";
    // One line per music credit (its three attribution lines joined, as in CREDITS.md), so no cut can split one.
    const musicLines = mix.credits.map((c) => c.replace(/\n/g, " · "));
    // A question Short's description (owner, 23 Nov 2026, after Knowledgia's Shorts): the question first, the short answer,
    // the hashtags, and every source and credit below a "Sources & credits" heading (all of them kept, licences need them).
    const question = shorts ? packageQuestion(episode, shorts) : undefined;
    const describe = (compact: boolean) => {
      const imageLines = imageCredits(compact).lines;
      const credits = `${H.sources}:\n${episode.kaynaklar.map((k) => `• ${k.kunye}`).join("\n")}\n\n${H.music}:\n${musicLines.join("\n")}\n${imageLines.length ? `\n${H.images}:\n${imageLines.join("\n")}\n` : ""}\n${H.voices}: ${voiceLine}\n\n${H.note}\n`;
      return question
        ? `${youtube?.paket.basliklar[0] ?? episode.baslik}\n\n${question}\n${hook}${categoryBlock}${hashtags.trim() ? `${hashtags.trim()}\n\n` : ""}${en ? "Sources & credits" : "Kaynaklar ve jenerik"}\n\n${credits}`
        : `${youtube?.paket.basliklar[0] ?? episode.baslik}\n\n${hook}${chapterBlock}${categoryBlock}${credits}${hashtags}`;
    };
    // What uploadMeta sends: everything after the title line.
    const bodyOf = (t: string) => t.split("\n").slice(1).join("\n");
    const compactCredits = Buffer.byteLength(bodyOf(describe(false)).trim()) > DESCRIPTION_MAX_BYTES;
    const aciklama = describe(compactCredits);
    const descFit = fitDescriptionReport(bodyOf(aciklama), [...imageCredits(true).required, ...musicLines.filter((l) => REQUIRED_CREDIT.test(l))]);
    await fs.writeFile(f("aciklama.txt"), aciklama);

    const durationS = Number((await runChecked(paths.ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f(final)])).stdout.trim());
    const loud = await measureLoudness(paths, f(final));
    // The sound brain's own measurement (owner, 26 Oct 2026: a crackling war horn behind the Kosovo narration): a whine
    // the cleaning missed is a finding, never a pass.
    const whine = await measureWhine(paths, f("miks.wav"));
    if (whine.length) council.find({ beyin: "ses", onem: "uyari", baslik: "miksde sabit tiz vızıltı", ayrinti: `${whineLine(whine)} — müzik/efekt üreticisinin izi; temizlik bunları almadı`, tur: "kod", yer: "miks" });
    // A stuck voice or effect (Guadalcanal, 12 Nov 2026: Abe's last line was 3.5 s of a loud roar) is a fault, never a pass.
    const broken = await measureBroken(paths, f("miks.wav"));
    const brokenLine = broken.map((b) => `${b.start.toFixed(1)}–${b.end.toFixed(1)} sn (tepe/ortalama ${b.crestDb.toFixed(1)} dB)`).join(", ");
    if (broken.length) council.find({ beyin: "ses", onem: "eksik", baslik: "miksde bozuk ses (takılı sinyal / uğultu)", ayrinti: `${brokenLine} — o andaki seslendirme ya da efekt dosyası bozuk`, oneri: "o andaki satırın ses dosyasını sil, yeniden seslendir", tur: "veri", yer: "miks" });
    // A held tone where a noise belongs (owner, 13 Nov 2026: "savaş borazanı sesi ... hala videonun bazı yerlerinde"): the
    // mixer leaves such an effect or bed out; that it reached the mix at all is the sound designer's fault to look at.
    if (mix.borazan?.length) council.find({ beyin: "ses", onem: "uyari", baslik: "borazan gibi tutan ton miksten çıkarıldı", ayrinti: mix.borazan.map((h) => `${h.kaynak}: ${h.sorun}`).join(" | "), oneri: "SfxDesigner.make bu sesi neden geçirdi bak (hornProblems)", tur: "kod", yer: "miks" });
    // Ticks in the voiced lines (owner, 12 Nov 2026: "arkada bazı yerlerde cızıltı"): the mixer repairs them; one left is a fault.
    if (mix.tik?.sonra) council.find({ beyin: "ses", onem: "eksik", baslik: "miksde tıkırtı (seslendirmede düşen örnek / sessizliğe sert kesilen satır)", ayrinti: `${mix.tik.sonra} tık kaldı (seslendirmede ${mix.tik.once} vardı, ${mix.tik.satir} satır)`, oneri: "Mixer.renderMix declickClip'i her satıra uyguluyor mu bak; miksi yeniden yap", tur: "kod", yer: "miks" });
    const events = visualEvents(plan);
    const gaps = events.slice(1).map((t, i) => t - events[i]!);
    const avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : Infinity;
    const maxGap = Math.max(0, ...gaps, timeline.duration - (events[events.length - 1] ?? 0));
    const emptyStretch = longestEmptyStretch(plan);
    const clashes = clothesClashes(episode);
    const visible = episode.oyuncu_kadrosu.filter((c) => c.gorunur);
    const voices = (await readJson<{ sesler: Record<string, string> }>(f("ses.json"))).sesler;
    const lipsync = synced.flat();
    const factCheck = existsSync(f("dogrulama.json")) ? await readJson<{ durum: string; uygulanan: number; iddialar: unknown[] }>(f("dogrulama.json")) : undefined;
    const cost = existsSync(f("maliyet.json")) ? await readJson<{ toplamUsd: number; adimlar?: Partial<V3SpendEntry>[] }>(f("maliyet.json")) : { toplamUsd: 0 };
    const dialogScenes = dialogueSceneRatio(episode, { short: shorts });
    const target = episode.hedef_sure_sn;
    const lengthRight = lengthOk(durationS, target);
    // A Short opens on a character's line or move within HOOK_S (owner, 2 Nov 2026); a long video's first words within 10 s.
    const opening = openingHook(plan);
    // Shots under 1.5 s anywhere in the plan (owner, 13 Nov 2026, the Baghdad Short: a close-up seen for half a second):
    // the director merges camera cuts and closes cutaway tails; what is left is reported.
    const briefShots = shortShots(plan);
    const openingWho =opening ? (episode.oyuncu_kadrosu.find((c) => c.id === opening.castId)?.ad ?? opening.castId) : "";
    // The open checks of the cut itself, for the retouch brain's choice between rounds (RetouchBrain.cutFaults): a row
    // passed `cut = false` restates the likeness or set shortfall, or is a standing note no retouch round changes.
    let openCutChecks = 0;
    const row = (ok: boolean, text: string, cut = true) => {
      if (!ok && cut) openCutChecks++;
      return `- [${ok ? "x" : " "}] ${text}`;
    };
    // The channel goals (content/v3/kanal-hedefleri.json, owner 5 Nov 2026): a Short's first three seconds and its scene
    // plan are checked here; the audience numbers are only stated in QC.md, to be measured after publishing.
    const goals = (() => { try { return loadChannelGoals(paths.contentRoot); } catch (e) { log(`  kanal hedefleri okunamadı: ${(e as Error).message.slice(0, 120)}`); return undefined; } })();
    const narrators = new Set(episode.oyuncu_kadrosu.filter((c) => !c.gorunur).map((c) => c.id));
    const firstLine = timeline.lines[0];
    // The line after the hook (19 Nov 2026: the channel's Shorts lost half their viewers on it, 4–12 s).
    const followLine = hookFollowLine(episode);
    // A Short's opening scenes with no camera or no effect at all — the writer's, the Director's or the Mixer's — are a
    // fault (owner, 23 Nov 2026): a missing piece of the delivery and a retouch round that puts them in (OpeningRetouch).
    const openingPlan = shorts ? openingPlanCheck(episode.sahneler, studioMade(plan, episode, timeline)) : undefined;
    const openingFixList = openingPlan && !openingPlan.ok ? openingFixes(episode, timeline, openingPlan.eksik) : [];
    // The resolved category (kategori-cozumu.json, written by the script step) decides which opening checks apply: a Short's
    // first-move and opening-picture rows are war's (owner, 30 Nov 2026, the Eiffel Short); a missing file is war, as before.
    const openingCategoryId = existsSync(f("kategori-cozumu.json"))
      ? (await readJson<{ kategori?: string }>(f("kategori-cozumu.json"))).kategori
      : undefined;
    const openingRecipe = loadRecipeIfAny(paths.contentRoot, openingCategoryId);
    const openingMapMode = mapModeOf(openingRecipe);
    const longOpeningRows = shorts ? [] : openingRecipe
      ? longOpeningChecks(episode, timeline, openingRecipe).map((c) => row(c.ok, c.text))
      : [row(false, "Uzun video açılışı: kategori tarifi okunamadı; kategoriye uygun görsel hamle doğrulanamadı")];
    const goalRows = shorts && goals
      ? [
          ...openingChecks(goals, {
            ...(firstLine ? { firstLine: { text: splitDirections(episode.sahneler[firstLine.sceneIndex]?.satirlar[firstLine.lineIndex]?.metin ?? "").speech, byCharacter: !narrators.has(firstLine.speaker), startS: firstLine.start } } : {}),
            ...(events.length ? { firstVisualEventS: events[0]! } : {}),
            firstSceneCards: (episode.sahneler[0]?.yazi_karti ?? []).map((k) => k.stil),
            ...(followLine ? { followUp: { text: splitDirections(followLine.metin).speech, byCharacter: !followLine.anlatici } } : {}),
            names: episodeNames(episode),
            // A question Short opens on its question (QuestionTitle; owner 23 Nov 2026), never on an empty frame.
            ...(episode.soru ? { question: episode.soru } : {}),
            blankMeasured: true,
            ...((b) => (b ? { blank: b } : {}))(blankOpening(plan)),
          }),
          // The first action and the stakes line on the screen itself (owner, 27 Nov 2026, the Gaugamela Short's hook).
          ...openingScreenChecks(episode, (si, li) => timeline.lines.find((l) => l.sceneIndex === si && l.lineIndex === li)?.start, realPictureWindows(plan), OPENING_PICTURE_FLOOR, openingMapMode, { names: episodeNames(episode) }),
          // Every category but war names its own first turn (the money crashing, the discovery, the launch): checked in the
          // Short's first seconds from the voice timeline (council/FirstTurn); war keeps the first-move rows above.
          ...((c) => (c ? [c] : []))(firstTurnCheck(episode, openingRecipe, (si, li) => timeline.lines.find((l) => l.sceneIndex === si && l.lineIndex === li)?.start, realPictureWindows(plan))),
          scenePlanCheck(episode.sahneler),
          ...(openingPlan ? [openingPlan] : []),
        ].map((c) => row(c.ok, c.text))
      : [];
    // Script-data checks (owner, 4 Dec 2026): a counter card that says the opposite of its line, two characters on one spot,
    // a closing line given to someone the scene does not name; the first one is also fixed by the retouch round below.
    const scriptData = reviewScriptData(episode, council);
    // The opening on the screen itself (owner, 7 Dec 2026, the tulip Short `Z0oFADeqBvI`: 58.9 % swiped away): the
    // question's object in the first 3 s of the final plan, and a filled frame measured from the finished video's pixels.
    const openingSubject = shorts && episode.soru ? openingSubjectCheck({ title: episode.soru, plan, describe: describePicture }) : undefined;
    const openingEmpty = shorts
      ? emptyBottomCheck(
          await scanFlatBottom(paths.ffmpeg, f(final), { toS: HOOK_S }).catch((e: Error) => {
            log(`  açılış ekranı ölçülemedi: ${e.message.slice(0, 160)}`);
            return [];
          }),
          HOOK_S,
        )
      : undefined;
    const qc = [
      shorts && episode.soru
        ? row(opensWithQuestion(episode) && (timeline.lines[0]?.start ?? 99) <= HOOK_S, `Açılış sorusu: ${opensWithQuestion(episode) ? `${timeline.lines[0]!.start.toFixed(1)} sn'de anlatıcı "${episode.soru}" diye soruyor` : `ilk söz başlıktaki soru değil ("${episode.soru}")`} (Short: ilk ${HOOK_S} sn içinde başlıktaki soru)`)
        : shorts
        ? row(!!opening && opening.at <= HOOK_S, `Kanca: ${opening ? `${opening.at.toFixed(1)} sn'de ${openingWho} ${opening.kind === "replik" ? "konuşuyor" : "hareket ediyor"}` : "açılış sahnesinde karakter yok"} (Short: ilk ${HOOK_S} sn içinde karakterin repliği ya da hareketi)`)
        : row((timeline.lines[0]?.start ?? 99) < 10, `İlk konuşma ${timeline.lines[0]?.start.toFixed(1)} sn'de (kanca ilk 10 sn içinde)`),
      ...goalRows,
      ...(openingSubject ? [row(openingSubject.ok, openingSubject.text)] : []),
      ...(openingEmpty ? [row(openingEmpty.ok, openingEmpty.text)] : []),
      ...longOpeningRows,
      // A card over a drawn set sits on its category's own ground, never on an unrelated scene picture (owner, 3 Dec 2026); war and no recipe: no row.
      ...(cardBackdropOf(openingRecipe) ? [((c) => row(c.ok, c.text))(cardBackdropCheck(plan))] : []),
      // A Short's picture moves every 1–3 s (owner, 23 Nov 2026, after Knowledgia's Shorts; its maps pulse every 3 s).
      row(avgGap >= (shorts ? 0.8 : 1.5) && avgGap <= 4, `Ortalama görsel olay aralığı ${avgGap.toFixed(1)} sn (hedef ${shorts ? "1–3" : "2–4"})`),
      // A category may set its own ceiling (kaliteOlcutleri.tempo.maxEventGapS); war and the others keep 6 s.
      ((gapMax) => row(maxGap <= gapMax, `En uzun olaysız aralık ${maxGap.toFixed(1)} sn (hedef ≤ ${gapMax})`))(maxEventGapOf(openingRecipe, 6)),
      row(emptyStretch <= 6, `Karaktersiz en uzun süre ${emptyStretch.toFixed(1)} sn (hedef ≤ 6; ekranda kimsenin olmadığı arşiv/tablo kareleri, kapak hariç)`),
      row(!briefShots.length, `Kısa çekim (< ${OPENING_HOLD_S} sn): ${briefShots.length ? `${briefShots.length} — ${briefShots.slice(0, 4).map((x) => `${x.at.toFixed(1)}. sn ${x.lengthS.toFixed(2)} sn`).join(", ")}` : "yok"}`, false),
      row(!clashes.length, `Adlı karakterlerin kıyafeti: ${clashes.length ? `AYNI — ${clashes.join(", ")}` : `${visible.filter((c) => c.kostum).length} karakter, hepsi farklı`}`),
      row(visible.length >= 3 && new Set(visible.map((c) => voices[c.id])).size === visible.length, `${visible.length} görünür karakter, ${new Set(visible.map((c) => voices[c.id])).size} farklı ses`),
      row(dialogScenes >= 0.3, `Diyaloglu sahne oranı %${Math.round(dialogScenes * 100)} (hedef ≥ %30)`),
      row(lipsync.every((l) => l.lipSync === "rhubarb"), `Ağız senkronu: ${lipsync.filter((l) => l.lipSync === "rhubarb").length}/${lipsync.length} satır Rhubarb, ${lipsync.filter((l) => l.lipSync === "rms").length} RMS yedeği`),
      // Every shown picture's licence judged again (12 Nov 2026): an episode-given file without a stated licence, BY-SA
      // without the owner's yes, or anything unrecognised is a fault, not a pass.
      ((problems) => row(!problems.length, `Görsel lisansları: ${[...new Set(images.map((c) => c.license))].join(", ")}${problems.length ? ` — SORUN: ${problems.join("; ")}` : " (NC/ND/belirsiz yok; BY-SA yalnız owner onayıyla)"}`))(images.flatMap((c) => shownLicenceProblem(c) ?? [])),
      ...(mix.muzik?.some((m) => "lisans" in m)
        ? [((problems) => row(!problems.length, `Müzik lisansları: ${[...new Set((mix.muzik ?? []).map((m) => m.lisans || "belirtilmemiş"))].join(", ") || "müziksiz"}${problems.length ? ` — SORUN: ${problems.join("; ")}` : " (doğrulanmamış royalty-free/NC/ND yok)"}`))((mix.muzik ?? []).flatMap((m) => musicLicenseProblem({ title: m.parca, license: m.lisans, source: m.kaynak, attribution: m.atif }) ?? []))]
        : []),
      row(
        periodShown.every((v) => passes(v.arsiv!.secim)) && new Set(periodShown.map((v) => v.arsiv!.credit.sha256)).size === periodShown.length,
        `Dönem görselleri: ${periodShown.length}/${visuals.filter((v) => v.donemGorseli !== "aranmadi" && v.donemGorseli !== "bolum").length} aranan sahnede bulundu${periodShown.length ? ` (konu/dönem ${periodShown.map((v) => `${v.arsiv!.secim.puan}/${v.arsiv!.secim.donem ?? "?"}`).join(", ")}; eşik ${MIN_FIT_SCORE})` : ""}; ${visuals.filter((v) => v.donemGorseli === "bulunamadi").length} sahnede bulunamadı — ilgisiz görsel kullanılmadı; tasarlanan an resmi ${shownPictures.filter((g) => g.tasarim).length}, arşiv filmi ${shownPictures.filter((g) => g.video).length}, sahne ara görseli ${visuals.reduce((a, v) => a + (v.gorseller?.length ?? 0), 0)}`,
      ),
      row(!parts.some((p) => p.kaynak === "basarisiz"), `Gardırop: ${parts.filter((p) => p.kaynak === "tasarim").length} yeni parça tasarlandı, ${parts.filter((p) => p.kaynak === "aile").length} aileden (ücretsiz), ${parts.filter((p) => p.kaynak === "kutuphane").length} kütüphaneden${parts.some((p) => p.kaynak === "basarisiz") ? `, ${parts.filter((p) => p.kaynak === "basarisiz").length} parça kabul edilmedi (kostümden çıkarıldı: ${parts.filter((p) => p.kaynak === "basarisiz").map((p) => p.tarif).join("; ")})` : ""}`),
      row(likenesses.every((l) => l.kaynak !== "degismedi" && (l.benzerlik ?? 10) >= LIKENESS_OK), `Gerçek kişiler: ${likenesses.filter((l) => l.kaynak !== "degismedi").length}/${episode.oyuncu_kadrosu.filter((c) => c.gorunur && c.portre?.wiki).length} portreden ve ${episode.donem} yılına göre çizildi${likenesses.length ? ` (${likenesses.map((l) => `${l.castId}: ${l.kaynak === "kutuphane" ? "kişi kütüphanesinden" : l.kaynak === "degismedi" ? "çizilemedi" : `portre ${l.portre ? "var" : "yok"}${l.benzerlik !== undefined ? `, benzerlik ${l.benzerlik}/10` : ""}`}`).join("; ")})` : ""}`, false),
      row(coverWanted() ? !!youtube?.kapak && !youtube.kapak.esikAlti : !!youtube, `Kapak: ${!coverWanted() ? "sahibi yapıyor (çizilmedi)" : youtube?.kapak ? `${youtube.kapak.varyantlar.length} çeşit, en iyisi ${youtube.kapak.secim ? verdictLine(youtube.kapak.secim) : "puansız"}${youtube.kapak.esikAlti ? " — HAKEM EŞİĞİNİN ALTINDA" : ""}` : "yok"}; YouTube paketi: ${youtube ? `${youtube.paket.basliklar.length} başlık, ${chs.length} bölüm, ${youtube.paket.etiketler.length} etiket` : "yok"}`, false),
      row(!backgrounds.some((b) => b.esikAlti), `Setler: ${backgrounds.filter((b) => b.kaynak === "tasarim").length} tasarlandı, ${backgrounds.filter((b) => b.kaynak === "kutuphane").length} kütüphaneden (hakem onaylı)${backgrounds.some((b) => b.esikAlti) ? `, ${backgrounds.filter((b) => b.esikAlti).length} hakem eşiğinin ALTINDA` : ""}`, false),
      row(Math.abs(loud.integratedLufs + 14) <= 1 && loud.truePeakDb <= -1, `Ses seviyesi ${loud.integratedLufs.toFixed(1)} LUFS, gerçek tepe ${loud.truePeakDb.toFixed(1)} dBTP (hedef −14 ±1, ≤ −1)`),
      row(!whine.length, `Ses temizliği: miksde ${whineLine(whine)} (4–18 kHz; referans belgeselde yok)`),
      row(!broken.length, `Ses bozukluğu: ${broken.length ? `BOZUK — ${brokenLine}` : "takılı sinyal ya da uğultu yok"}`),
      mix.tik ? row(!mix.tik.sonra, `Ses tıkırtısı: ${mix.tik.sonra ? `${mix.tik.sonra} TIK KALDI` : "miksde tık yok"} (seslendirmede ${mix.tik.once} tık, ${mix.tik.satir} satır onarıldı)`) : row(false, "Ses tıkırtısı: ölçülmedi (miks bu ölçümden önce yapılmış)", false),
      row(factCheck?.durum === "tamam", `Tarih doğrulaması: ${factCheck ? `${factCheck.durum}, ${factCheck.uygulanan} düzeltme, ${factCheck.iddialar.length} bildirim` : "bölüm dışarıdan verildi, doğrulama kaydı yok"}`, false),
      row(mix.credits.length > 0 || images.length > 0, "CREDITS.md ve YouTube açıklama metni üretildi"),
      row(!descFit.requiredDropped.length, `YouTube açıklaması: ${Buffer.byteLength(bodyOf(aciklama).trim())} bayt${compactCredits ? ", kamu malı görseller tek satırda sayıldı" : ""}; zorunlu atıf satırları ${descFit.requiredDropped.length ? `— ${descFit.requiredDropped.length} SATIR 5000 BAYTA SIĞMIYOR, yükleme reddedilir` : "hepsi açıklamada"}`, false),
      row(lengthRight, shorts ? `Süre ${durationS.toFixed(1)} sn (Short: hedef ${target} sn, üst sınır ${shortsTopS(target)} sn, en az ${Math.round(shortsMinS(target))} sn)` : `Süre ${durationS.toFixed(1)} sn (hedef ${target} sn ±%10)`),
      // The owner's shares for a long video (23 Oct 2026) and for a Short (3 Nov 2026); a trial in between is only reported.
      ((s, t) => row(!t || (["harita", "sahne", "gorsel"] as const).every((k) => s[k] >= t[k][0] && s[k] <= t[k][1]), `Görüntü payları: harita %${Math.round(s.harita * 100)}, çöp adam %${Math.round(s.sahne * 100)}, dönem görseli %${Math.round(s.gorsel * 100)} (${shorts ? "Short'ta hedef ~%85–95 harita, çöp adam ve dönem görseli en çok ~%15–20" : "uzun videoda hedef ~%75–80 / ~%15 / %6–10"})`))(pictureShares(plan), shorts ? SHORTS_PICTURE_SHARE_TARGET : target >= 600 ? PICTURE_SHARE_TARGET : undefined),
      // Real pictures in every Short, the 60 s one too (owner, 27 Nov 2026: "en azından 3 tane", "60 sn shortslarda da").
      // Told moves the map does not show (owner, 27 Nov 2026: "anlatılanla senkronize"), in every video.
      // Stock AI phrasing in the narration (SlopCheck): scored as a small deduction in the story area, never a blocker.
      ((h) => row(!h.length, `Yapay zekâ kalıpları: ${h.length ? `${h.length} kalıp satırda — ${h.slice(0, 3).map((x) => `${x.sahne} ${x.satir + 1}. satır (${x.label}: "${x.phrase.slice(0, 40)}")`).join("; ")}` : "anlatımda hazır yapay zekâ kalıbı yok"}`, false))(slopHits(episode)),
      row(!scriptData.contradictions.length, `Kart–anlatım tutarlılığı: ${scriptData.contradictions.length ? `${scriptData.contradictions.length} sayaç anlatımla çelişiyor — ${scriptData.contradictions.slice(0, 3).map((x) => `${x.sahne}#${x.kart.satir} "${x.kart.etiket}" ${x.kart.deger} / "${x.cumle.slice(0, 40)}"`).join("; ")}` : "sayaç kartları anlatımla çelişmiyor"}`),
      ((t) => row(!t.length, `Anlatım–harita senkronu: ${t.length ? `${t.length} anlatılan hamle haritada görünmüyor — ${t.slice(0, 3).map((x) => `${x.sahne} ${x.satir + 1}. satır ("${x.metin.slice(0, 50)}")`).join("; ")}` : "anlatılan her hamle kendi satırında haritada"} (hücum, bozgun, ateş, batış, gedik anlatıldığı satırda görünür)`))(toldNotShown(episode)),
      ...(shorts && target >= SHORT_SHARES_FROM_S ? [((n: number) => row(n >= SHORT_MIN_PICTURES, `Gerçek görseller: ${n} farklı gerçek fotoğraf/tablo/arşiv filmi ekranda (Short'ta en az ${SHORT_MIN_PICTURES}; tasarlanmış görsel ve harita sayılmaz)`))(realPictureCount(plan))] : []),
      // Both views over the maps, straight down and the 2.5D tilt (owner, 13 Nov 2026: "bu iki görünüşü de kullansın";
      // "uzun videolarda da olsun": a long video's every chapter). A standing note: no retouch round changes it.
      ((mix) => row(mix.every((m) => m.ikisi), `Harita görünüşleri: ${mix.length ? mix.map((m) => `${m.bolum ? `${m.bolum}: ` : ""}${m.dikey} sn düz, ${m.egik} sn eğik (2.5D)${m.ikisi ? "" : " — TEK GÖRÜNÜŞ"}`).join("; ") : "haritalı sahne yok"}`, false))(mapViewMix(plan)),
    ];
    await fs.writeFile(
      f("QC.md"),
      `# QC — ${episode.baslik} (${new Date().toLocaleString("tr-TR")})\n\n${qc.join("\n")}\n\n- Maliyet: $${cost.toplamUsd.toFixed(4)} / $${capUsd.toFixed(2)}\n- Toplam üretim süresi: ${Math.round((Date.now() - t0) / 1000)} sn${preview ? " (önizleme: 486p, 15 fps)" : ""}\n- Sesler: ${Object.entries(voices).map(([c, v]) => `${c}→${v}`).join(", ")}\n\n${goals ? `${channelGoalNote(goals, durationS)}\n` : ""}## Görsel raporu (sahne sahne)\n\n${visuals
        .map((v, i) => `- ${v.donemGorseli === "bulunamadi" || v.set.esikAlti ? "⚠ " : ""}${episode.sahneler[i]!.id}: ${v.not}. Set: ${v.set.kaynak}${v.set.secim ? ` (${verdictLine(v.set.secim)})` : ""}${v.set.esikAlti ? " — HAKEM EŞİĞİNİN ALTINDA" : ""}`)
        .join("\n")}\n`,
    );
    log(`\nfinal: ${f(final)} (${durationS.toFixed(1)} sn) · QC: ${f("QC.md")}`);
    for (const r of qc) log(r);

    // The council: each brain's findings from what this production left behind, the quality brain's watch of the
    // finished video, the chief's plan, and the report to AYAS's inbox.
    for (const v of visuals) {
      const where = episode.sahneler[visuals.indexOf(v)]!.id;
      if (v.donemGorseli === "bulunamadi") council.find({ beyin: "ortam", onem: "uyari", baslik: "dönem görseli bulunamadı", ayrinti: v.not, oneri: "sahnenin 'ara' alanına eski adlar ve yazımlar, 'wiki' alanına doğru makale", tur: "veri", yer: where });
      if (v.set.esikAlti) council.find({ beyin: "ortam", onem: "eksik", baslik: "set hakem eşiğinin altında", ayrinti: `tasarlanan set geçemedi (${v.set.secim ? verdictLine(v.set.secim) : "puan yok"})`, oneri: "tasarim tarifini somutlaştır, yeniden çiz", tur: "veri", yer: where });
    }
    for (const l of likenesses.filter((x) => x.kaynak === "tasarim" && !x.portre)) council.find({ beyin: "kostum", onem: "bilgi", baslik: "portre bulunamadı", ayrinti: `${l.kisi}: görünüş yalnız tarihçinin notundan çizildi`, oneri: "portre.wiki makale adını kontrol et", tur: "veri", yer: l.castId });
    for (const p of parts.filter((x) => x.kaynak === "basarisiz")) if (!council.findings.some((x) => x.yer === p.tarif)) council.find({ beyin: "kostum", onem: "eksik", baslik: "parça tasarlanamadı", ayrinti: p.tarif, tur: "veri", yer: p.tarif });
    const rms = lipsync.filter((l) => l.lipSync === "rms").length;
    if (rms) council.find({ beyin: "ses", onem: "uyari", baslik: "ağız senkronu yedekte", ayrinti: `${rms}/${lipsync.length} satır Rhubarb yerine ses düzeyiyle`, oneri: "Rhubarb çalıştırma ortamını kontrol et", tur: "ayar" });
    if (!lengthRight) council.find({ beyin: "kurgu", onem: "uyari", baslik: shorts ? "Short süre sınırı dışında" : "süre hedef dışı", ayrinti: shorts ? `${durationS.toFixed(0)} sn / üst sınır ${shortsTopS(target)} sn (en az ${Math.round(shortsMinS(target))})` : `${durationS.toFixed(0)} sn / hedef ${target} sn`, oneri: durationS < target ? "senaryoya sahne bazlı satır ekle" : "satırları kısalt", tur: "ayar" });
    if (shorts && episode.soru && !(opensWithQuestion(episode) && (timeline.lines[0]?.start ?? 99) <= HOOK_S)) council.find({ beyin: "kurgu", onem: "uyari", baslik: "Short sorusuyla açılmıyor", ayrinti: `ilk söz: "${splitDirections(episode.sahneler[timeline.lines[0]?.sceneIndex ?? 0]?.satirlar[timeline.lines[0]?.lineIndex ?? 0]?.metin ?? "").speech.slice(0, 80)}"`, oneri: `ilk satır anlatıcının "${episode.soru}" sorusu olmalı (QuestionTitle.questionFirst)`, tur: "veri", yer: episode.sahneler[0]?.id ?? "senaryo" });
    if (shorts && blankOpening(plan)) council.find({ beyin: "kalite", onem: "uyari", baslik: "Short boş/siyah kareyle açılıyor", ayrinti: blankOpening(plan)!, oneri: "ilk sahne düz kesmeyle ve resimle açılmalı (Director: Short'un ilk geçişi kes)", tur: "veri", yer: episode.sahneler[0]?.id ?? "senaryo" });
    if (shorts && !episode.soru && !(opening && opening.at <= HOOK_S)) council.find({ beyin: "kurgu", onem: "uyari", baslik: "Short kancası geç", ayrinti: opening ? `ilk karakter ${opening.kind === "replik" ? "repliği" : "hareketi"} ${opening.at.toFixed(1)} sn'de (${openingWho})` : "açılış sahnesinde karakter yok", oneri: `ilk satırı bir karaktere ver ya da açılışı karakterli bir sahneyle yap (ilk ${HOOK_S} sn)`, tur: "veri", yer: episode.sahneler[0]?.id ?? "senaryo" });
    if (openingPlan && !openingPlan.ok) council.find({ beyin: "kurgu", onem: "eksik", baslik: "Short açılışında kamera/efekt yok", ayrinti: openingPlan.text, oneri: openingFixList.length ? `rötuş turunda eklenir: ${openingFixList.map(openingFixLine).join(" · ")}` : "haritalı ya da boş sahne: senaryoda harita kamerası ya da satıra sfx ver", tur: "veri", yer: openingPlan.eksik.map((x) => x.sahne).join(", ") });
    for (const x of briefShots) council.find({ beyin: "kalite", onem: "uyari", baslik: `${OPENING_HOLD_S} sn'den kısa çekim`, ayrinti: `${x.shot}: ${x.what}, ${x.lengthS.toFixed(2)} sn`, oneri: "Director.noShortShots / closeInsertTail bu kesmeyi neden bırakmadı bak: kesme birleşmeli ya da ara görüntü sahne sonuna uzamalı", tur: "kod", yer: `${x.at.toFixed(1)}. sn` });
    for (const claim of (factCheck?.iddialar ?? []) as { sahne?: string; satir?: number; karar?: string; gerekce?: string; sonuc?: string }[]) {
      if (claim.sonuc === "rapor" || claim.sonuc === "gecersiz_metin" || claim.sonuc === "dayanaksiz") council.find({ beyin: "kurgu", onem: "bilgi", baslik: `tarih editörü: ${claim.karar}`, ayrinti: claim.gerekce ?? "", tur: "veri", yer: `${claim.sahne}#${claim.satir}` });
    }
    // An unchecked script is a missing piece, never a clean delivery (13 Nov 2026 audit: an unreadable fact check passed
    // the video as if it had been checked). An episode given from outside has no record and is only stated in QC.
    if (factCheck && factCheck.durum !== "tamam") council.find({ beyin: "arastirma", onem: "eksik", baslik: "senaryonun tarih doğrulaması okunamadı", ayrinti: `dogrulama.json durum "${factCheck.durum}": editörün yanıtı iki denemede de okunamadı; satırlar kaynak bankasına karşı denetlenmeden seslendirildi (${factCheck.uygulanan} sipariş düzeltmesi uygulandı)`, oneri: "senaryoyu scripts/v3 ile yeniden denetlet ya da --from-step senaryo ile yeniden yazdır; yanıt kesildiyse FACT_CHECK_RETRY_MAX_TOKENS'a bak", tur: "veri", yer: "senaryo" });
    // A fact check the cap sent to the free local model (V3Budget fellBackFrom): the history gate's is a missing piece.
    const fellBack = fellBackChecks(cost.adimlar ?? []);
    const fellLine = (xs: readonly V3SpendEntry[]) => [...new Set(xs.map((e) => `${e.step} (${e.fellBackFrom} → ${e.provider})`))].join(", ");
    if (fellBack.gate.length) council.find({ beyin: "arastirma", onem: "eksik", baslik: "tarih kapısı tavan yüzünden yerel modelle yapıldı", ayrinti: `ücretli denetçi yerine: ${fellLine(fellBack.gate)}`, oneri: "ek-tavan.json ile bu videoya pay ver ve senaryoyu yeniden denetlet; tavana neyin yaklaştırdığına maliyet.json'dan bak", tur: "ayar", yer: "senaryo" });
    if (fellBack.other.length) council.find({ beyin: "arastirma", onem: "uyari", baslik: "rötuş satır doğrulaması tavan yüzünden yerel modelle yapıldı", ayrinti: `ücretli denetçi yerine: ${fellLine(fellBack.other)}`, tur: "ayar", yer: "senaryo" });
    // The owner's rules and the quality brain's own prompt additions that its exam measured better (SelfImprovement).
    // Since 13 Nov 2026 also up to 2 past quality cases near the topic (BrainBriefing): faults found after an earlier cut.
    const qualityRules = [...(await recall(paths.workRoot, "kalite", { tur: "kural" }).catch(() => [])).map((l) => l.metin), ...(await activeAdditions(paths.workRoot, "kalite").catch(() => [])), ...(await brainCases(paths.workRoot, ["kalite"], [`${episode.konu} ${episode.donem}`], 2, 300, await categoryLabel()))];
    // Showing taught frames as examples: the environment decides, else what the brain chose by its exam.
    const qualityExamples = process.env.ATOLYE_V3_QUALITY_EXAMPLES === "1" || (process.env.ATOLYE_V3_QUALITY_EXAMPLES !== "0" && (await tunedSetting(paths.workRoot, "kalite", "ornekler").catch(() => undefined)) === true);
    // Each frame is asked its kind's pointed questions with its top and bottom edges shown at full size; the frames it judged
    // wrongly before are shown only with ATOLYE_V3_QUALITY_EXAMPLES=1 (gemma4 copied their faults onto clean frames).
    // scripts/v3/kalite-sinavi.ts measures and teaches (owner, 26 Oct 2026).
    // A long video is sampled across its whole length (6 s apart filled only its first two minutes): up to 48 frames.
    const qualityFrames = Math.max(18, Math.min(48, Math.round(durationS / 25)));
    // What the narrator tells when: each frame is also judged on whether it shows what is being told.
    const said = narratedSpans(episode, timeline.lines, (t) => splitDirections(t).speech);
    // The render's own measures (owner, 2 Nov 2026; the exam's faults were 4 of 7 geometry, 2 of 7 pixels): boxes cut by
    // the frame or printed over each other, from what the render wrote, and dark bands and flashes, from every frame.
    // With both, the vision model is asked only what needs an eye (a puppet drawn wrong) and whether the told shows.
    const layoutFaultList: LayoutFault[] = [];
    const layoutCount = await layoutReview({ file: f("yerlesim.json"), plan, council, faultsOut: layoutFaultList }).catch((e: Error) => (log(`  yerleşim denetimi yapılamadı: ${e.message.slice(0, 120)}`), undefined));
    const pixelCount = await pixelReview({ paths, video: f(final), plan, council }).catch((e: Error) => (log(`  piksel denetimi yapılamadı: ${e.message.slice(0, 120)}`), undefined));
    const measured = layoutCount !== undefined && pixelCount !== undefined;
    log(`kalite ölçümü: yerleşim ${layoutCount === undefined ? "ölçülmedi" : `${layoutCount} kusur`}, piksel ${pixelCount === undefined ? "ölçülmedi" : `${pixelCount} kusur`}`);
    // The judge runs steady (temperature 0, fixed seed) when the quality brain's exam chose it (SelfImprovement "sabit").
    const steady = steadyJudge(await tunedSetting(paths.workRoot, "kalite", "sabit").catch(() => undefined));
    if (steady) log("  kalite beyni: sabit hakem (sıcaklık 0, sabit tohum)");
    const unshown: { t: number; said: string; score: number }[] = [];
    const quality = await qualityReview({ paths, video: f(final), durationS, maxFrames: qualityFrames, everyS: Math.max(6, (durationS - 4) / qualityFrames), ...(process.env.ATOLYE_V3_QUALITY_TIMES !== "0" ? { times: qualityTimes(plan, durationS, qualityFrames, Math.max(6, (durationS - 4) / qualityFrames)) } : {}), donem: episode.donem, judge: visionJudge(steady), council, log, rules: qualityRules, designed: designedWindows(plan), said, kindAt: (t) => frameKindAt(plan, t), edges: process.env.ATOLYE_V3_QUALITY_EDGES !== "0", examples: qualityExamples, measured, unshownOut: unshown });
    log(`kalite beyni: ${quality.checked} kare incelendi, ${quality.faulty} karede sorun, ortalama ${quality.averageScore.toFixed(1)}/10${quality.showing !== undefined ? `; anlatılanı gösterme ${quality.showing.toFixed(1)}/10` : ""}`);

    // Our own pace, measured like the studied references (ReferenceStudy): the same cut filter on the final video, the
    // speech from the timeline, where every speaker is known. Kept as olcum.json for the council and the idle loop.
    let detectedCuts: readonly number[] = [];
    const ours: VideoMeasures | undefined = await (async () => {
      const lines = timeline.lines.map((l) => ({ start: l.start, end: l.end, text: splitDirections(episode.sahneler[l.sceneIndex]?.satirlar[l.lineIndex]?.metin ?? "").speech, turn: false }));
      const turns = timeline.lines.filter((l, i) => i > 0 && l.speaker !== timeline.lines[i - 1]!.speaker).length;
      const finalCuts = await detectCuts(paths.ffmpeg, f(final));
      detectedCuts = finalCuts;
      // Two picture changes closer than OPENING_HOLD_S on the finished video (a transition's flash may count twice: told,
      // not a fault; the plan's own check above is the measure).
      const quick = finalCuts.slice(1).flatMap((t, i) => (t - finalCuts[i]! < OPENING_HOLD_S ? [`${finalCuts[i]!.toFixed(1)}–${t.toFixed(1)}`] : []));
      if (quick.length) council.find({ beyin: "kalite", onem: "bilgi", baslik: `videoda ${OPENING_HOLD_S} sn içinde iki kesme`, ayrinti: `${quick.length} yer: ${quick.slice(0, 8).join(", ")}. sn`, oneri: "o anları kare kare izle: kısa çekim mi, geçiş mi", tur: "kod", yer: "final" });
      return { sureSn: durationS, ...speechMeasures(lines, durationS, turns), ...cutMeasures(finalCuts, durationS) };
    })().catch((e: Error) => (log(`  tempo ölçülemedi: ${e.message.slice(0, 120)}`), undefined));
    if (ours) await writeJson(f("olcum.json"), ours);
    const paceTargets = referenceTargets(await listReferences(paths.workRoot).catch(() => []), kindOf(target), dil);
    if (ours) log(`tempo: ${measuresLine(ours)}${paceTargets ? ` · ${targetsLine(paceTargets)}` : ""}`);

    // The director's council (owner approval, 2 Nov 2026): script writer, historian, humourist and quality score the cut
    // and argue; AYAS orders fixes from the fixed menu (lines, stage acts, sets) for the next retouch round, which
    // shares MAX_RETOUCH_ROUNDS with the likeness and set retouch. Its spend counts against the video's own cap.
    const canRevise = !process.argv.includes("--rotus-yok") && rotusTuru < MAX_RETOUCH_ROUNDS;
    let session: CouncilSession | undefined;
    if (!process.argv.includes("--kurul-yok")) {
      const before = existsSync(f("maliyet.json")) ? await readJson<{ toplamUsd: number; adimlar: unknown[] }>(f("maliyet.json")) : { toplamUsd: 0, adimlar: [] };
      const models = brainBudget(paths, Math.min(councilCapUsd(target), Math.max(0, capUsd - before.toplamUsd)), arg("--saglayici") ?? process.env.ATOLYE_V3_SCRIPT_PROVIDER ?? "ollama");
      try {
        const tempo = [ours ? `our cut: ${measuresLine(ours)}` : "", paceTargets ? targetsLine(paceTargets) : "", ...(ours && paceTargets ? measureGaps(ours, paceTargets).map((g) => gapLesson(g).metin) : [])].filter(Boolean);
        const earlier = (await recall(paths.workRoot, "sef", { tur: "ders", limit: 5 }).catch(() => [])).map((l) => `${l.metin}${l.sonuc ? ` (${l.sonuc === "ise_yaradi" ? "worked" : "did not work"})` : ""}`);
        const bank = existsSync(f("kaynak-bankasi.json")) ? await readJson<SourceBank>(f("kaynak-bankasi.json")).catch(() => undefined) : undefined;
        session = await holdCouncil({
          budget: models.budget,
          critic: models.critic,
          director: models.director,
          episode,
          dil,
          round: rotusTuru,
          canRevise,
          context: { baslik: episode.baslik, sureSn: durationS, shorts, tempo, qc: qc.filter((r) => r.startsWith("- [ ]")).map((r) => r.slice(6)), bulgular: council.findings.filter((x) => x.onem !== "bilgi").slice(0, 30).map((x) => `${BRAIN_NAMES[x.beyin]}: ${x.baslik}${x.yer ? ` (${x.yer})` : ""} — ${x.ayrinti.slice(0, 160)}`), kaynakSayilari: sourcedNumberFacts(bank, episode) },
          times: { ...timeline, ...(detectedCuts.length ? { lowRetention: lowRetentionChunks(episode, timeline.lines, detectedCuts, { durationS, minGapS: shorts ? 4.5 : 6 }) } : {}) },
          // Each critic: its rules, 2 lessons about the episode, its 2 newest, and 2 past cases of its own brain near the
          // topic or near its findings in this production (BrainBriefing, 13 Nov 2026).
          lessons: (b) => categoryLabel().then((cat) => criticBriefing(paths.workRoot, b, `${episode.konu} ${episode.donem}`, council.findings.filter((x) => x.beyin === b && x.onem !== "bilgi").slice(0, 8).map((x) => `${x.baslik} ${x.ayrinti.slice(0, 160)}`).join(" "), cat)).catch(() => []),
          earlier,
          check: (e) => void assertEpisode(e),
          // Rewritten lines pass the script's own fact check against the source bank (a flagged one keeps its old text).
          factCheck: async (e) => checkFacts(e, dil, bank, models.budget, models.critic),
          log,
        });
      } catch (e) {
        log(`yönetmen kurulu toplanamadı: ${(e as Error).message.slice(0, 160)}`);
      } finally {
        await writeJson(f("maliyet.json"), { tavanUsd: capUsd, toplamUsd: before.toplamUsd + models.budget.spentUsd, adimlar: [...before.adimlar, ...models.budget.ledger] });
      }
    }
    const category = await categoryLabel();
    const labelled = category ? { category } : {};
    if (session) {
      await writeJson(f("yonetmen-kurulu.json"), session);
      council.debate("sef", "yönetmen kurulu", sessionDebate(session));
      // A note no menu item can fix stays a finding: the manager below reads it, the idle loop may turn it into a proposal.
      for (const n of session.raporlar.flatMap((r) => r.notlar).filter((x) => x.eylem === "yok")) council.find({ beyin: n.beyin, onem: "uyari", baslik: "kurul notu", ayrinti: `${n.sorun} → ${n.oneri}`, tur: "veri", yer: n.satir !== undefined ? `${n.sahne}#${n.satir}` : n.sahne });
      log(`yönetmen kurulu: ${session.raporlar.map((r) => `${BRAIN_NAMES[r.beyin]} ${r.puan}/10`).join(", ")} → ${session.puan}/10; ${session.karar ? `AYAS ${session.karar.duzeltmeler.length} düzeltme istedi` : session.kararYok}${session.karar?.reddedilen?.length ? `, rötuş koruması ${session.karar.reddedilen.length} düzeltmeyi reddetti` : ""} ($${session.maliyetUsd.toFixed(4)})`);
      // What the retouch guard refused becomes AYAS's own experience (read back as `earlier` by the next council), once
      // per kind of refusal and episode — so the director stops asking for it.
      for (const ders of new Set((session.karar?.reddedilen ?? []).map((r) => r.ders))) await remember(paths.workRoot, { bolum: episode.konu, beyin: "sef", tur: "ders", konu: "yönetmen turu", metin: `Retouch guard refused: ${ders}`, sonuc: "ise_yaramadi", ...labelled }).catch(() => undefined);
      // AYAS's own experience: how the previous round's fixes moved the council's mean.
      const applied = retouch?.yonetmen?.duzeltmeler ?? [];
      const prev = applied.length ? (await keptRounds(work, final, rotusTuru)).find((r) => r.tur === rotusTuru - 1)?.kurul : undefined;
      if (prev !== undefined && session.puan > 0) await remember(paths.workRoot, { bolum: episode.konu, beyin: "sef", tur: "ders", konu: "yönetmen turu", metin: `${applied.length} fixes (${[...new Set(applied.map((e) => e.tur))].join(", ")}) — ${retouch!.yonetmen!.ozet}: council ${prev} → ${session.puan}`, sonuc: session.puan > prev ? "ise_yaradi" : "ise_yaramadi", ...labelled }).catch(() => undefined);
    }
    let chiefPlan: Awaited<ReturnType<typeof chiefReview>>;
    // The chief's few cents count against the video's own cap and stand in its maliyet.json like every other paid call
    // (until 13 Nov 2026 they were spent beside the ledger).
    const chiefBefore = existsSync(f("maliyet.json")) ? await readJson<{ toplamUsd: number; adimlar: unknown[] }>(f("maliyet.json")) : { toplamUsd: 0, adimlar: [] };
    let chiefBudget: V3Budget | undefined;
    try {
      const chief = scriptBudget(paths, Math.min(0.05, Math.max(0, capUsd - chiefBefore.toplamUsd)));
      chiefBudget = chief.budget;
      chiefPlan = await chiefReview({ budget: chief.budget, model: chief.providerName === "openai" ? { provider: "openai", model: process.env.ATOLYE_V3_CRITIC_MODEL ?? "gpt-4.1-mini" } : { provider: "ollama" }, konu: episode.konu, log: council });
    } catch (e) {
      log(`şef değerlendirmesi yapılamadı: ${(e as Error).message.slice(0, 120)}`);
    } finally {
      if (chiefBudget?.ledger.length) await writeJson(f("maliyet.json"), { tavanUsd: capUsd, toplamUsd: chiefBefore.toplamUsd + chiefBudget.spentUsd, adimlar: [...chiefBefore.adimlar, ...chiefBudget.ledger] });
    }
    // The experience memory: what this episode taught the script brain, and the chief's measures for next time.
    const lessons: { beyin: "kurgu"; metin: string }[] = [];
    // A Short's length is a ceiling: only running over it (or under half of it) is a lesson.
    if (!lengthRight) lessons.push({ beyin: "kurgu", metin: shorts ? `A Short of at most ${target} s ran ${durationS.toFixed(0)} s: ${durationS > target ? "write fewer, shorter lines" : "write a few more lines"}.` : `A ${target} s episode ran ${durationS.toFixed(0)} s: ${durationS < target ? "write more lines per scene and fill every scene's sure_hedef" : "write fewer, shorter lines"}.` });
    if (shorts && opensOnNarrator(episode)) lessons.push({ beyin: "kurgu", metin: "A Short opened on the narrator: give its very first line to a visible character, in the middle of the action." });
    if (dialogScenes < 0.4) lessons.push({ beyin: "kurgu", metin: `Only ${Math.round(dialogScenes * 100)}% of the scenes had dialogue: let the characters speak more, a quip after the narrator.` });
    if (!episode.sahneler.some((sc) => sc.satirlar.some((l) => l.sfx))) lessons.push({ beyin: "kurgu", metin: "The script gave no sfx at all: put one on a gag, a hit or an entrance in every scene." });
    for (const l of lessons) await remember(paths.workRoot, { bolum: episode.konu, beyin: l.beyin, tur: "ders", konu: "senaryo", metin: l.metin, ...labelled }).catch(() => undefined);
    // A measure the chief tied to no brain, or to one whose memory no prompt reads (ses, onarim, sef), stays in the report
    // only (no brain would recall it).
    for (const o of chiefPlan?.onlemler ?? []) if (isMeasureBrain(o.beyin)) await remember(paths.workRoot, { bolum: episode.konu, beyin: o.beyin, tur: "onlem", konu: o.baslik, metin: `${o.baslik}: ${o.neden}`, ...labelled }).catch(() => undefined);
    // The retouch brain: what the brains measured decides one more round, run below by the production itself.
    const scored = { likenesses, sets: backgrounds.map((b, si) => ({ sahne: episode.sahneler[si]!.id, ...(b.esikAlti ? { esikAlti: true } : {}), ...(b.secim ? { secim: b.secim } : {}) })) };
    // The measured faults of this cut, the second key between rounds: its open QC checks with the layout and pixel faults.
    thisRound = roundScore(rotusTuru, scored, session?.puan, cutFaults(openCutChecks, layoutCount, pixelCount));
    const earlierRounds = rotusTuru > 0 ? await keptRounds(work, final, rotusTuru) : [];
    // What this round's redesigns did to each likeness goes to the costume brain's memory, better or worse.
    if (retouch?.kisiler.length) for (const l of likenessLessons(retouch, thisRound, episode.donem, (id) => likenesses.find((x) => x.castId === id)?.tarif)) await remember(paths.workRoot, { bolum: episode.konu, beyin: "kostum", tur: "ders", ...l, ...labelled }).catch(() => undefined);
    // A person whose designs stopped getting closer to the portrait opens no more rounds; their best design is reused.
    const plateau = new Set<string>();
    for (const l of likenesses.filter((x) => x.kaynak === "tasarim" && x.benzerlik !== undefined && x.benzerlik < LIKENESS_OK)) if (likenessPlateau(await likenessHistory(paths, l.kisi, episode.donem))) plateau.add(l.castId);
    if (plateau.size) log(`↺ rötuş beyni: ${[...plateau].join(", ")} — tasarımlar portreye yaklaşmıyor; yeniden tasarım turu açılmıyor`);
    // A round no better than the best before it stops the retouch: the best round is delivered below.
    const improved = roundImproved(earlierRounds, thisRound);
    // When the bars tied, the measured faults name why this round did or did not earn another one.
    const byFaults = earlierRounds.length ? faultsDecided([...earlierRounds, thisRound]) : undefined;
    if (improved && byFaults) log(`↺ rötuş beyni: tur ${rotusTuru} en iyi tur (${byFaults})`);
    if (!improved) {
      const why = `tur ${rotusTuru} en iyi turu geçmedi (${roundLine(thisRound)}; en iyisi ${roundLine(bestRound([...earlierRounds, thisRound])!)}${byFaults ? `; ${byFaults}` : ""}); yeni rötuş turu açılmıyor, en iyi tur teslim edilecek`;
      log(`↺ rötuş beyni: ${why}`);
      council.debate("sef", "rötuş kararı", [{ rol: "Rötuş beyni", metin: why }]);
    }
    // The told-but-unshown narrator lines (worst first) and the contradicting cards: the retouch round puts a period picture or a
    // one-word card on the line and takes the card off (ShowTold; owner, 4 Dec 2026: the brains that see a fault fix it).
    const showFixList = [...scriptData.fixes, ...planShowTold(episode, [...unshown].sort((a, b) => a.score - b.score).flatMap((u) => { const l = timeline.lines.find((x) => u.t >= x.start && u.t <= x.end); return l ? [{ sceneIndex: l.sceneIndex, lineIndex: l.lineIndex }] : []; }), { short: shorts })];
    // Text over text: each overlap's two boxes are mapped back to the cards that drew them; the later one moves a line on or goes
    // (LayoutRepair). An overlap no data element explains stays a reported fault.
    const layoutPlan = planLayoutFixes(episode, layoutFaultList, timeline);
    for (const o of layoutPlan.acik) log(`  yerleşim: ${o.from.toFixed(1)}–${o.to.toFixed(1)} sn üst üste yazı veriyle düzeltilemedi — ${o.neden}`);
    // Period pictures the search did not find (or only a painted stand-in): searched again with broader words (PictureWiden).
    const pictureMisses: PictureMiss[] = visuals.flatMap((v, si) => {
      const sc = episode.sahneler[si]!;
      const moments = (sc.gorseller ?? []).filter((g) => { const got = v.gorseller?.find((x) => x.satir === g.satir); return !got || got.tasarim; }).map((g) => ({ sahne: sc.id, satir: g.satir }));
      return [...(v.donemGorseli === "bulunamadi" || v.donemGorseli === "tasarlandi" ? [{ sahne: sc.id }] : []), ...moments];
    });
    const widenList = planPictureWiden(episode, pictureMisses);
    // Sound: the findings with a deterministic fix — a tick or a stuck stretch left in a voiced line, the narrator not clear over the beds,
    // a mix off the loudness target — become lines to voice again, a deeper bed cut or a moved target (SoundRepair).
    const soundPlan = planSoundFixes({
      ...(Number.isFinite(loud.integratedLufs) && Number.isFinite(loud.truePeakDb) ? { seviye: { lufs: loud.integratedLufs, truePeakDb: loud.truePeakDb } } : {}),
      ...(mix.balans ? { balans: mix.balans } : {}),
      ...(mix.bedTrim ? { bedTrimDb: mix.bedTrim.db } : {}),
      ...(mix.tik?.kalan ? { tikKalan: mix.tik.kalan } : {}),
      bozuk: broken,
      satirlar: timeline.lines.map((l) => ({ sceneIndex: l.sceneIndex, lineIndex: l.lineIndex, start: l.start, end: l.end })),
      sahneIdleri: episode.sahneler.map((s) => s.id),
      ...(soundState ? { durum: soundState } : {}),
    });
    for (const a of soundPlan.acik) log(`  ses: otomatik düzeltilemedi — ${a}`);
    let nextRound = process.argv.includes("--rotus-yok") || !improved ? undefined : planRetouch({ round: rotusTuru, ...scored, plateau, acilis: openingFixList, gosterme: showFixList, yerlesim: layoutPlan.fixes, genisletme: widenList, ...(soundPlan.fix ? { ses: soundPlan.fix } : {}) });
    // AYAS's fixes ride in the same round as the likeness and set retouch, from the earlier of their steps.
    if (canRevise && improved && session?.karar?.duzeltmeler.length) nextRound = withDirector(nextRound, rotusTuru, session.karar);
    if (nextRound) {
      council.debate("sef", "rötuş kararı", retouchDebate(nextRound));
      await writeJson(f("rotus-plani.json"), nextRound);
    }
    // The Video Quality Gate (owner, 27 Nov 2026, the permanent quality standard): QC's rows filed by stage and area, with
    // the measures only this point has (frames, layout, pixels, council, ending, middle, subtitles, the upload's format),
    // scored out of 10 per area from what was measured. A historical or technical blocker is a missing piece (eksik) and
    // keeps the order from "ready to publish" (PublishApproval); an area under target is a warning for the next round.
    const gate = await (async () => {
      const base = qcChecks(qc.join("\n"), shorts);
      if (base.unknownRows.length) log(`  kalite kapısı: sınıfsız QC satırı (tempo/kurgu sayıldı): ${base.unknownRows.join(" | ")}`);
      const holdS = closingHoldS(events, durationS);
      const middle = longestGapIn(events, durationS);
      const srtFaults = existsSync(f("altyazi.srt")) ? subtitleFaults(parseSrt(await fs.readFile(f("altyazi.srt"), "utf8")), durationS) : ["altyazı dosyası yok"];
      const hidden = shorts ? await shortsUiReview({ file: f("yerlesim.json"), plan, council }).catch(() => undefined) : undefined;
      const probe = upload ? await runChecked(paths.ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", f(upload)]).then((r) => JSON.parse(r.stdout) as { streams?: { width?: number; height?: number }[]; format?: { duration?: string } }).catch(() => undefined) : undefined;
      const [w, h] = [probe?.streams?.[0]?.width, probe?.streams?.[0]?.height];
      const upS = Number(probe?.format?.duration ?? NaN);
      const wantW = shorts ? 1080 : 1920;
      const wantH = shorts ? 1920 : 1080;
      // What the viewer sees standing still on the finished video (freezedetect), whatever the plan counted as an event.
      const freezes = await runChecked(paths.ffmpeg, ["-hide_banner", "-nostats", "-i", f(final), "-map", "0:v:0", "-vf", `freezedetect=n=${FREEZE_NOISE}:d=${FREEZE_MIN_S}`, "-f", "null", "-"], { timeoutMs: 20 * 60_000 }).then((r) => parseFreezes(`${r.stderr}\n${r.stdout}`, durationS)).catch(() => undefined);
      const balance = await runChecked(paths.ffmpeg, ["-hide_banner", "-nostats", "-i", f("miks.wav"), "-af", "ebur128", "-f", "null", "-"], { timeoutMs: 20 * 60_000 }).then((r) => speechMusicBalance(parseMomentary(`${r.stderr}\n${r.stdout}`), timeline.lines)).catch(() => undefined);
      const stillMax = shorts ? 4 : 6;
      const longStill = (freezes ?? []).filter((x) => x.end - x.start > stillMax && x.end < durationS - 1);
      const endStill = (freezes ?? []).find((x) => x.end >= durationS - 1 && x.end - x.start > FREEZE_MIN_S);
      const history = council.findings.filter((x) => x.beyin === "arastirma" && x.onem === "eksik");
      const ending = closingQuestion(episode);
      const extra: GateCheck[] = [
        { stage: "gorseller", area: "gorsel", ok: quality.checked > 0 && quality.averageScore >= 7 && quality.faulty <= Math.max(1, Math.round(quality.checked * 0.1)), weight: 2, unmeasured: !quality.checked, text: `Kalite beyni: ${quality.checked} kare, ${quality.faulty} karede sorun, ortalama ${quality.averageScore.toFixed(1)}/10 (hedef ≥ 7, sorunlu kare ≤ %10)` },
        ...(quality.showing !== undefined ? [{ stage: "gorseller" as const, area: "gorsel" as const, ok: quality.showing >= 7, weight: 1, text: `Anlatılanı gösterme ${quality.showing.toFixed(1)}/10 (her görsel anlatılan bilgiyle ilgili olmalı; hedef ≥ 7)` }] : []),
        { stage: "kurgu", area: "gorsel", ok: layoutCount === 0, weight: Math.min(3, Math.max(1, layoutCount ?? 1)), unmeasured: layoutCount === undefined, ...(blockingLayoutFaults(layoutFaultList).length ? { block: "teknik" as const } : {}), text: `Yerleşim: ${layoutCount ?? "ölçülmedi"} kusur (kesik ya da üst üste yazı, kadraj dışı birlik)${blockingLayoutFaults(layoutFaultList).length ? ` — açılışta ya da uzun süre üst üste yazı: ${blockingLayoutFaults(layoutFaultList).map((x) => `${x.from.toFixed(1)}–${x.to.toFixed(1)} sn`).join(", ")}` : ""}` },
        { stage: "export", area: "gorsel", ok: pixelCount === 0, weight: Math.min(3, Math.max(1, pixelCount ?? 1)), unmeasured: pixelCount === undefined, text: `Piksel: ${pixelCount ?? "ölçülmedi"} kusur (karanlık bant, flaş)` },
        ...(session ? [{ stage: "senaryo" as const, area: "hikaye" as const, ok: session.puan >= 7, weight: 2, text: `Yönetmen kurulu ${session.puan}/10 (${session.raporlar.map((r) => `${BRAIN_NAMES[r.beyin]} ${r.puan}`).join(", ")}; hedef ≥ 7)` }] : [{ stage: "senaryo" as const, area: "hikaye" as const, ok: false, unmeasured: true, text: "Yönetmen kurulu: oturum yok" }]),
        { stage: "senaryo", area: "dogruluk", ok: !history.length, weight: 4, block: "tarih", text: `Araştırma beyninin eksikleri: ${history.length ? history.map((x) => `${x.baslik} (${x.yer ?? "senaryo"})`).join("; ") : "yok"}` },
        ...(shorts ? [{ stage: "senaryo" as const, area: "final" as const, ok: Boolean(ending) && oneWordAnswerable(ending!), weight: 3, text: `Kapanış: ${ending ? `soruyla bitiyor ("${ending.slice(0, 80)}")${oneWordAnswerable(ending) ? " — tek kelimeyle cevaplanır" : " — TEK KELİMEYLE CEVAPLANMAZ"} + takip/abone çağrısı` : "son satır soru + takip/abone çağrısı değil (ClosingLine)"} (kanal kararı 7 Ara 2026: evet/hayır ya da iki seçenekli soru, sonra kısa takip çağrısı)` }] : []),
        { stage: "kurgu", area: "final", ok: holdS <= (shorts ? 4 : 8), weight: shorts ? 1 : 3, text: `Kapanış duruşu: son görsel olaydan sona ${holdS.toFixed(1)} sn (${tc(durationS - holdS)}–${tc(durationS)}; hedef ≤ ${shorts ? 4 : 8} sn, final hareketsiz beklememeli)` },
        // The picture's own changes in the last CLOSING_TEMPO_S (the Iran war Short held one framing 54–64 s while lines
        // still counted as events above); the Director cuts beats in there (withOpeningBeats `from`), a map is reported.
        ...(shorts ? [((gaps) => ({ stage: "animasyon" as const, area: "final" as const, ok: !gaps.length, weight: 3, text: `Kapanış temposu (son ${CLOSING_TEMPO_S} sn): ${gaps.length ? gaps.map((g) => `${tc(g.from)}–${tc(g.to)} ${g.shot} görüntü değişmiyor`).join("; ") : `görüntü en geç ${OPENING_CHANGE_S} sn'de bir değişiyor`}` }))(closingTempoGaps(plan))] : []),
        { stage: "kurgu", area: "final", ok: !endStill, weight: 3, unmeasured: freezes === undefined, text: `Videoda duran final: ${freezes === undefined ? "ölçülmedi" : endStill ? `görüntü ${tc(endStill.start)}–${tc(durationS)} (${(durationS - endStill.start).toFixed(1)} sn) kıpırdamıyor` : `son ${FREEZE_MIN_S} sn'den uzun donma yok`} (ffmpeg freezedetect)` },
        { stage: "kurgu", area: "tutma", ok: !longStill.length, weight: Math.min(4, 2 * Math.max(1, longStill.length)), unmeasured: freezes === undefined, text: `Videoda duran görüntü (> ${stillMax} sn): ${freezes === undefined ? "ölçülmedi" : longStill.length ? longStill.slice(0, 4).map((x) => `${tc(x.start)}–${tc(x.end)}`).join(", ") : "yok"} (ffmpeg freezedetect)` },
        { stage: "kurgu", area: "tutma", ok: middle.lengthS <= (shorts ? 4 : 6), weight: 2, text: `Orta bölüm (%30–70): en uzun olaysız aralık ${middle.lengthS.toFixed(1)} sn, ${tc(middle.from)}–${tc(middle.to)} (hedef ≤ ${shorts ? 4 : 6} sn)` },
        { stage: "altyazi", area: "altyazi", ok: !srtFaults.length, weight: 2 * Math.max(1, srtFaults.length), text: `Altyazı (YouTube CC, kelime zamanlı): ${srtFaults.length ? srtFaults.join("; ") : `okunur (≤ ${CUE_MAX_CHARS} karakter, ≤ ${CUE_MAX_CPS} karakter/sn, üst üste binme yok)`}` },
        ...(shorts ? [{ stage: "kurgu" as const, area: "altyazi" as const, ok: hidden !== undefined && !hidden.length, weight: Math.min(3, Math.max(1, hidden?.length ?? 1)), unmeasured: hidden === undefined, text: `Shorts arayüzü: ${hidden === undefined ? "ölçülmedi (yerleşim kaydı yok)" : hidden.length ? `${hidden.length} yazı alt bant/sağ butonlar/üst çubuk altında — ${hidden.slice(0, 3).map((x) => `${tc(x.from)} ${x.ayrinti}`).join("; ")}` : "önemli yazı kapanan alanda değil"}` }] : []),
        ...(upload ? [{ stage: "export" as const, area: "final" as const, ok: w === wantW && h === wantH && Number.isFinite(upS) && Math.abs(upS - durationS) <= 1 && (!shorts || upS <= SHORTS_MAX_S), weight: 0, block: "teknik" as const, text: `Yükleme dosyası ${upload}: ${w ?? "?"}×${h ?? "?"}, ${Number.isFinite(upS) ? upS.toFixed(1) : "?"} sn (beklenen ${wantW}×${wantH}${shorts ? `, ≤ ${SHORTS_MAX_S} sn` : ""}, final ile aynı süre)` }] : []),
        // Music under the narrator is mixed by rule (Mixer's ducking); no measure of it exists yet, so it is listed, not scored.
        // Scored from the mixer's stems (Mixer.renderMix balans: voices vs the bed with them silenced); an older mix has none.
        ((v?: VoiceOverBed, bt?: { db: number; once: number; sonra: number }) => ({ stage: "ses" as const, area: "ses" as const, ok: !!v && v.farkLu >= VOICE_OVER_BED_MIN_LU && v.yakinPay <= BED_CLOSE_MAX_SHARE, weight: 2, unmeasured: !v, text: `Anlatıcı müziğin üstünde: ${v ? `konuşma anlarında ses fondan ${v.farkLu} LU yüksek (hedef ≥ ${VOICE_OVER_BED_MIN_LU}), fonun sese ${BED_CLOSE_LU} LU'dan yakın olduğu an %${Math.round(v.yakinPay * 100)} (hedef ≤ %${Math.round(BED_CLOSE_MAX_SHARE * 100)}), ${v.konusmaSn} sn konuşma${bt ? `; fon ${bt.db} dB kısıldı (fark ${bt.once} -> ${bt.sonra} LU)` : ""}` : "ölçülmedi (miks bu ölçümden önce yapılmış)"}` }))((mix as { balans?: VoiceOverBed }).balans, (mix as { bedTrim?: { db: number; once: number; sonra: number } }).bedTrim),
        // Listed, not scored: the music-only moments of a Short are few and carry the battle effects too (Constantinople
        // 20 Nov 2026 measured 0.1 LU from its cannon shots, Trasimene 10.4 LU); the stems above are the score.
        { stage: "ses", area: "ses", ok: true, unmeasured: true, text: `Müzik/anlatıcı dengesi (konuşmasız anlara göre, puana katılmıyor): ${balance ? `konuşma ${balance.speech} LUFS, yalnız müzik/efekt ${balance.music} LUFS (${balance.musicS} sn), fark ${balance.diff} LU (en az ${BALANCE_MIN_LU} beklenir)` : "konuşmasız an yetersiz"}` },
      ];
      // Advertiser-friendliness and repetition (owner, 30 Nov 2026: nothing that blocks monetisation is published, even if the
      // owner asks): every finding is a "reklam" blocker PublishApproval refuses even with "yine de yükle"; the rules file
      // unreadable is a blocker too (never "no rules, nothing found"). The structure row is a warning, never a blocker.
      try {
        extra.push(...adChecks(loadAdRules(paths.contentRoot), episode, youtube?.paket));
      } catch (e) {
        extra.push({ stage: "export", area: "final", ok: false, weight: 3, block: "monetization", text: `Reklam uygunluğu: denetim yapılamadı — ${(e as Error).message.slice(0, 200)}` });
      }
      try {
        const earlier = await recentStructures(paths.workRoot, shorts ? "short" : "uzun", { exceptDir: work });
        extra.push(structureCheck(sceneShapes(episode), earlier.sequences, earlier.unreadable));
      } catch (e) {
        extra.push({ stage: "sahneler", area: "hikaye", ok: true, unmeasured: true, text: `Yapı tekrarı: ölçülmedi (${(e as Error).message.slice(0, 160)})` });
      }
      const result = scoreGate([...base.checks, ...extra]);
      await fs.writeFile(f("KALITE_KAPISI.md"), gateMarkdown(episode.baslik, result));
      await writeJson(f("kalite-kapisi.json"), { ...gateSummary(result), tur: rotusTuru, alanlar: result.areas, asamalar: result.stages });
      for (const b of result.blockers) council.find({ beyin: b.startsWith("TARİH") ? "arastirma" : "kalite", onem: "eksik", baslik: "kalite kapısı: yayını durduran hata", ayrinti: b, oneri: "giderilmeden video yayına hazır sayılmaz (KALITE_KAPISI.md)", tur: "veri", yer: "kalite kapısı" });
      for (const a of result.areas.filter((x) => x.score !== undefined && x.score < GATE_TARGET)) council.find({ beyin: "kalite", onem: "uyari", baslik: `kalite kapısı: ${AREA_TR[a.area]} ${a.score!.toFixed(1)}/10 (hedef ${GATE_TARGET})`, ayrinti: a.failed.join(" · ").slice(0, 600), tur: "veri", yer: "kalite kapısı" });
      log(gateLine(result));
      return result;
    })().catch((e: Error) => (log(`  kalite kapısı hesaplanamadı: ${e.message.slice(0, 160)}`), undefined));
    // The quality brain delivers: a production with a missing piece (an "eksik" finding) is delivered with a warning.
    const missing = council.findings.filter((x) => x.onem === "eksik").length;
    const report = await writeCouncilReport({ workDir: work, workRoot: paths.workRoot, bolum: episode.baslik, log: council, ...(chiefPlan ? { plan: chiefPlan } : {}) });
    await fs.writeFile(f("KURUL.md"), councilMarkdown(episode.baslik, council, chiefPlan));
    // The wants only code can meet go to the Gelişim Merkezi as proposals for the owner (nothing is built by itself).
    const wants = await harvestReport(paths.workRoot, report, path.basename(work)).catch((e: Error) => (log(`  geliştirme önerileri yazılamadı: ${e.message.slice(0, 120)}`), undefined));
    if (wants?.yeni || wants?.tekrar) log(`  Gelişim Merkezi: ${wants.yeni} yeni geliştirme önerisi, ${wants.tekrar} tekrar eden`);
    const councilLine = session ? `\n- Yönetmen kurulu: ${session.raporlar.map((r) => `${BRAIN_NAMES[r.beyin]} ${r.puan}/10`).join(", ")} → ${session.puan}/10; ${session.karar ? `AYAS ${session.karar.duzeltmeler.length} düzeltme istedi${nextRound?.yonetmen ? ` (${nextRound.tur}. turda uygulanacak)` : ""}` : session.kararYok}` : "";
    const paceLine = ours ? `\n- Tempo: ${measuresLine(ours)}${paceTargets ? ` (referans hedefi: ${targetsLine(paceTargets)})` : ""}` : "";
    await fs.appendFile(f("QC.md"), `\n## Yapım kurulu\n\n- Kalite beyni: ${quality.checked} kare, ${quality.faulty} karede sorun, ortalama ${quality.averageScore.toFixed(1)}/10\n- Kalite ölçümü: yerleşim ${layoutCount ?? "ölçülmedi"}${layoutCount !== undefined ? " kusur" : ""}, piksel ${pixelCount ?? "ölçülmedi"}${pixelCount !== undefined ? " kusur" : ""}${councilLine}${paceLine}\n- Bulgular: ${missing} eksik, ${council.findings.filter((x) => x.onem === "uyari").length} uyarı (ayrıntı KURUL.md)${gate ? `\n- ${gateLine(gate)} (ayrıntı KALITE_KAPISI.md)` : ""}\n- Teslim: ${missing ? "UYARIYLA teslim — eksikler AYAS'a bildirildi" : "teslim edildi"}\n`);
    log(`kurul raporu: ${report} · ${missing ? `UYARIYLA teslim (${missing} eksik)` : "teslim edildi"}`);
    retouchPlan = nextRound;

    // The last retouch round delivers the best-scored round, not itself (owner, 2 Nov 2026: Caesar's likeness went
    // 6 → 7 → 6 and the third cut was delivered). Every round's cut and package stays in tur<N>/.
    if (!nextRound && rotusTuru > 0) {
      const rounds = [...(await keptRounds(work, final, rotusTuru)), thisRound];
      const best = bestRound(rounds)!;
      await keepRound(work, final, thisRound);
      if (best.tur !== rotusTuru) {
        await restoreRound(work, final, best.tur);
        await fs.writeFile(f("QC.md"), finalDelivery(await fs.readFile(f("QC.md"), "utf8"), best));
        // The upload file is made again from the restored cut: a Short is turned a quarter into 1080×1920 (a plain link
        // left the Constantinople Shorts of 20 Nov 2026 horizontal whenever an earlier round won).
        if (upload) await writeUploadFile(f(final), f(upload));
      }
      const section = `\n## Rötuş turları\n\n${rounds.map((r) => `- ${roundLine(r)}${r.tur === best.tur ? " — **teslim edilen**" : ""}`).join("\n")}\n- Teslim: tur ${best.tur} (${roundVideo(final, best.tur)})${best.tur !== rotusTuru ? `; son tur ${rotusTuru} daha iyi puan almadı` : ""}\n`;
      await fs.appendFile(f("QC.md"), section);
      await fs.appendFile(f("KURUL.md"), section);
      const decided = faultsDecided(rounds);
      log(`rötuş: ${rounds.map(roundLine).join(" · ")} → tur ${best.tur} teslim edildi${decided ? ` (${decided})` : ""}`);
    }
  });

  // One retouch round, run by the production itself (no agent needed): the same command from the plan's step. This
  // round's cut, package and scores are kept in tur<N>/ for the last round's choice. The GPU and cost rules hold in the
  // new run as in this one.
  if (retouchPlan) {
    const finalName = preview ? "final-onizleme.mp4" : "final.mp4";
    await keepRound(work, finalName, thisRound!);
    // AYAS's fixes go into the script only now, after this round kept the script it was made from; the costume step
    // reads the script's own orders (episode-siparisli.json), so they get the same fixes.
    const fixes = retouchPlan.yonetmen;
    if (fixes?.duzeltmeler.length) {
      for (const name of ["episode.json", "episode-siparisli.json"]) {
        if (!existsSync(f(name))) continue;
        try {
          await writeJson(f(name), assertEpisode(applyEdits(assertEpisode(await readJson<unknown>(f(name))), fixes.duzeltmeler, fixes.yeniden)));
        } catch (e) {
          log(`  AYAS'ın düzeltmeleri ${name} dosyasına işlenemedi: ${(e as Error).message.slice(0, 160)}`);
        }
      }
      log(`AYAS (yönetmen): ${fixes.duzeltmeler.map(editLine).join(" · ")}`);
    }
    // A Short's opening fixes (OpeningRetouch): the same way into both scripts, after AYAS's.
    if (retouchPlan.acilis?.length) {
      for (const name of ["episode.json", "episode-siparisli.json"]) {
        if (!existsSync(f(name))) continue;
        try {
          await writeJson(f(name), assertEpisode(applyOpeningFixes(assertEpisode(await readJson<unknown>(f(name))), retouchPlan.acilis)));
        } catch (e) {
          log(`  açılış düzeltmeleri ${name} dosyasına işlenemedi: ${(e as Error).message.slice(0, 160)}`);
        }
      }
      log(`Short açılışı: ${retouchPlan.acilis.map(openingFixLine).join(" · ")}`);
    }
    // The pictures and cards for lines told but not shown, and the counter cards taken off (ShowTold): the same way into both scripts.
    if (retouchPlan.gosterme?.length) {
      for (const name of ["episode.json", "episode-siparisli.json"]) {
        if (!existsSync(f(name))) continue;
        try {
          await writeJson(f(name), assertEpisode(applyShowFixes(assertEpisode(await readJson<unknown>(f(name))), retouchPlan.gosterme)));
        } catch (e) {
          log(`  gösterme düzeltmeleri ${name} dosyasına işlenemedi: ${(e as Error).message.slice(0, 160)}`);
        }
      }
      log(`Anlatılanı gösterme: ${retouchPlan.gosterme.map(showFixLine).join(" · ")}`);
    }
    // Cards moved a line on or dropped so two texts never share a frame (LayoutRepair): the same way into both scripts, after the fixes above.
    if (retouchPlan.yerlesim?.length) {
      for (const name of ["episode.json", "episode-siparisli.json"]) {
        if (!existsSync(f(name))) continue;
        try {
          await writeJson(f(name), assertEpisode(applyLayoutFixes(assertEpisode(await readJson<unknown>(f(name))), retouchPlan.yerlesim)));
        } catch (e) {
          log(`  yerleşim düzeltmeleri ${name} dosyasına işlenemedi: ${(e as Error).message.slice(0, 160)}`);
        }
      }
      log(`Üst üste yazı: ${retouchPlan.yerlesim.map(layoutFixLine).join(" · ")}`);
    }
    // The widened picture searches (PictureWiden): the same way into both scripts; "gorsel" then searches with the broader words.
    if (retouchPlan.genisletme?.length) {
      for (const name of ["episode.json", "episode-siparisli.json"]) {
        if (!existsSync(f(name))) continue;
        try {
          await writeJson(f(name), assertEpisode(applyPictureWiden(assertEpisode(await readJson<unknown>(f(name))), retouchPlan.genisletme)));
        } catch (e) {
          log(`  genişletilmiş aramalar ${name} dosyasına işlenemedi: ${(e as Error).message.slice(0, 160)}`);
        }
      }
      log(`Dönem görseli araması genişletildi: ${retouchPlan.genisletme.map(widenFixLine).join(" · ")}`);
    }
    // The sound fix (SoundRepair): kept in ses-rotus.json, which the "ses" step (lines voiced again) and the "miks" step (bed cut, loudness target) read.
    if (retouchPlan.ses) {
      const next = applySoundFix(soundState, retouchPlan.ses);
      await writeJson(f(SOUND_STATE_FILE), next);
      log(`Ses düzeltmesi: ${soundFixLine(retouchPlan.ses)}`);
    }
    const keep = process.argv.slice(2).filter((a, i, all) => !["--from-step", "--rotus-turu"].includes(a) && !["--from-step", "--rotus-turu"].includes(all[i - 1] ?? ""));
    const args = [...process.execArgv, process.argv[1]!, ...keep, ...(keep.includes("--cikti") ? [] : ["--cikti", work]), "--from-step", retouchPlan.adim, "--rotus-turu", String(retouchPlan.tur)];
    // The order queue resumes an interrupted round from this line (ProductionOrders.resumePoint).
    log(roundStartLine(retouchPlan.tur, retouchPlan.adim));
    const r = await runProcess(process.execPath, args, { onLine: log, env: process.env });
    if (r.code !== 0) {
      // A failed round delivers the best round kept before it, with a warning, instead of failing the order.
      const best = await deliverAfterFailedRound(work, finalName, retouchPlan.tur, `çıkış ${r.code}; ayrıntı uret.log`);
      if (!best) throw new Error(`rötuş turu başarısız (çıkış ${r.code}); ilk kesim ${finalName.replace(/.mp4$/, `-tur${rotusTuru}.mp4`)} olarak duruyor`);
      const upload = preview ? undefined : uploadFileName(episode, dil);
      if (upload) await writeUploadFile(f(finalName), f(upload));
      log(`rötuş turu ${retouchPlan.tur} başarısız (çıkış ${r.code}) → tur ${best.tur} uyarıyla teslim edildi`);
    }
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  // The category question is a wait, not a failure: the queue runner reads this code (ProductionOrders.EXIT_CATEGORY_PENDING).
  process.exitCode = e instanceof CategoryUnsure ? EXIT_CATEGORY_PENDING : 1;
});
