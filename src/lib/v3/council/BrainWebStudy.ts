import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import type { CouncilMember } from "./Council";
import { improvementDir, proposeDevelopment } from "./SelfImprovement";
import { overlap } from "./TextOverlap";

/**
 * Every brain studies the internet for its own field and raises proposals (owner, 3 Dec 2026: "her beyin kendi alanında
 * internetten kendini geliştirsin", "hepsi sırayla 1 saatte bir arama yapsın", "sipariş olmayacak, bilgisayar sağlığı
 * korunacak"). Until then the only internet study was `benzer` (YouTube reference videos), which writes lessons but never a
 * proposal, so AYAS ÖNERİYOR stayed empty whenever no video was produced.
 *
 * One brain per run, round-robin, at most one run every half hour (two brains an hour since 4 Dec 2026): each brain searches 3 of its own queries, a model reads the
 * pages and names at most 3 concrete ideas, and an idea that two different web sites back is raised as a proposal ONCE PER
 * SITE, so the existing evidence gate (`proposeDevelopment`) sees two sources and shows it as AYAS ÖNERİYOR. An idea one
 * site backs waits as a one-source proposal (4 Dec 2026), so a later run that finds it on another site completes it. The developer brain studies too (owner, 3 Dec 2026: "geliştirici beyin için de yapalım"):
 * its field is the studio's own TypeScript/Node code and Remotion renderer, and its proposals are V3-scope code changes.
 * Since 4 Dec 2026 an idea is filed only when it fits the studio (`studyFitRefusal`: a named studio part, a fault it
 * fixes, no new model/3D/style/outside tool); refused ideas go to `elenen-fikirler.jsonl`.
 * Search and model are injected: this module has no network of its own, and it is imported only
 * by the watcher's processes (it reads the GPU), never by the live server.
 *
 * Health first: no run while a V3 order runs or waits, none at or above 78 °C, and the local model is not asked above 70 °C.
 * State lives in `<workRoot>/_kutuphane/gelisim/brain-web-study.json`.
 */

/** The brains that study, in turn: the council's production brains and the developer brain (which has no `BrainId`). */
export const STUDY_BRAIN_ORDER = ["kurgu", "arastirma", "mizah", "kalite", "kostum", "ses", "ortam", "gelistirici"] as const satisfies readonly CouncilMember[];
export type StudyBrainId = (typeof STUDY_BRAIN_ORDER)[number];

/**
 * Search queries per brain, in the brain's own field. They are short keyword phrases, not sentences: the key-free search
 * APIs behind `researchTopic` (Wikipedia, GitHub, Hugging Face, arXiv, Hacker News) match every word, so the first
 * sentence-style list ("YouTube Shorts retention hook techniques 2026") found 0 pages on every run (4 Dec 2026). Each
 * query here was searched live that day and returned hits from at least two sites; check a new one the same way.
 */
export const BRAIN_STUDY_TOPICS: Readonly<Record<StudyBrainId, readonly string[]>> = {
  kurgu: [
    "video retention",
    "film editing",
    "storyboard animation",
    "explainer video",
    "limited animation",
  ],
  arastirma: [
    "fact checking",
    "primary source",
    "source criticism",
    "digital humanities",
    "misconceptions history",
  ],
  mizah: [
    "comedic timing",
    "comedy writing",
    "running gag",
    "satire",
    "parody",
  ],
  kalite: [
    "loudness normalization",
    "compression artifacts",
    "safe area video",
    "clickbait thumbnail",
    "video quality assessment",
  ],
  kostum: [
    "military uniform history",
    "medieval clothing",
    "history of clothing",
    "costume design",
    "character design",
  ],
  ses: [
    "speech synthesis",
    "foley sound effects",
    "sound design",
    "royalty free music",
    "lip sync animation",
  ],
  ortam: [
    "historical maps",
    "map animation",
    "topographic map",
    "terrain elevation data",
    "matte painting",
  ],
  gelistirici: [
    "Remotion",
    "Remotion video",
    "TypeScript performance",
    "Node.js performance",
    "ffmpeg",
  ],
};

/**
 * One brain studies every half hour: two brains an hour (owner, 4 Dec 2026: "saatte 2 beyin"; once an hour from 3 Dec),
 * so each of the eight comes round about every four hours.
 */
export const BRAIN_STUDY_EVERY_MS = 1_800_000;
/** Queries one run searches, and ideas one run may name. */
export const QUERIES_PER_RUN = 3;
export const MAX_IDEAS_PER_RUN = 3;
/** At or above this card temperature (°C) nothing runs; above `STUDY_EXTRACT_MAX_C` the local model is left alone. */
export const STUDY_SKIP_C = 78;
export const STUDY_EXTRACT_MAX_C = 70;
/** An idea needs this many different web sites before AYAS recommends it (the evidence gate's AYAS ÖNERİYOR). */
export const MIN_SOURCE_DOMAINS = 2;
/**
 * What of a page the model reads, and how many pages, taken in turn from the sites the search returned
 * (diverseRecords). Until 4 Dec 2026 it read the first 6 of up to 33 pages, nearly always of one or two sites, so the
 * two-site rule could almost never be met (owner: "her saat internetten araştırıyordu ama hiç öneri çıkmıyor").
 */
const RECORD_CHARS = 1000;
export const MAX_RECORDS_FOR_MODEL = 10;

/** Up to `max` records, one site after another in the order the sites first appear, so the model sees many sites. */
export function diverseRecords<T extends { readonly url: string }>(records: readonly T[], max: number): T[] {
  const bySite = new Map<string, T[]>();
  for (const r of records) {
    const site = sourceDomain(r.url) ?? r.url;
    bySite.set(site, [...(bySite.get(site) ?? []), r]);
  }
  const queues = [...bySite.values()];
  const out: T[] = [];
  for (let i = 0; out.length < max && queues.some((q) => q.length > i); i++) for (const q of queues) if (q[i] && out.length < max) out.push(q[i]!);
  return out;
}

export interface BrainWebStudyState {
  /** Index into `STUDY_BRAIN_ORDER` of the brain whose turn it is. */
  readonly nextIndex: number;
  readonly lastRunAt?: string;
  readonly lastBrain?: StudyBrainId;
  readonly lastSummary?: string;
  /** Per brain: how many of its queries were used, so the next run takes the next two. */
  readonly queryCursor: Readonly<Partial<Record<StudyBrainId, number>>>;
}

export const EMPTY_STUDY_STATE: BrainWebStudyState = { nextIndex: 0, queryCursor: {} };

const stateFile = (workRoot: string): string => path.join(improvementDir(workRoot), "brain-web-study.json");

/** The saved state; a missing file is the start, a damaged one is an error the caller sees (never silently restarted). */
export async function readStudyState(workRoot: string): Promise<BrainWebStudyState> {
  const file = stateFile(workRoot);
  if (!existsSync(file)) return EMPTY_STUDY_STATE;
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(file, "utf8"));
  } catch (e) {
    throw new Error(`V3_BRAIN_STUDY_STATE_UNREADABLE: ${file}: ${(e as Error).message}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`V3_BRAIN_STUDY_STATE_UNREADABLE: ${file}: not an object`);
  const o = raw as Partial<BrainWebStudyState>;
  const cursor: Partial<Record<StudyBrainId, number>> = {};
  for (const id of STUDY_BRAIN_ORDER) {
    const n = (o.queryCursor as Record<string, unknown> | undefined)?.[id];
    if (typeof n === "number" && Number.isInteger(n) && n >= 0) cursor[id] = n;
  }
  const lastBrain = (STUDY_BRAIN_ORDER as readonly string[]).includes(o.lastBrain as string) ? (o.lastBrain as StudyBrainId) : undefined;
  return {
    nextIndex: Number.isInteger(o.nextIndex) && (o.nextIndex as number) >= 0 ? (o.nextIndex as number) % STUDY_BRAIN_ORDER.length : 0,
    ...(typeof o.lastRunAt === "string" ? { lastRunAt: o.lastRunAt } : {}),
    ...(lastBrain ? { lastBrain } : {}),
    ...(typeof o.lastSummary === "string" ? { lastSummary: o.lastSummary } : {}),
    queryCursor: cursor,
  };
}

async function writeStudyState(workRoot: string, state: BrainWebStudyState): Promise<void> {
  const file = stateFile(workRoot);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, `${JSON.stringify(state, null, 2)}\n`);
  await fs.rename(`${file}.tmp`, file);
}

/** The brain whose turn it is (round-robin over `STUDY_BRAIN_ORDER`). */
export function nextStudyBrain(state: BrainWebStudyState, now: Date = new Date()): { readonly brain: StudyBrainId; readonly due: boolean; readonly waitMs: number } {
  const brain = STUDY_BRAIN_ORDER[((state.nextIndex % STUDY_BRAIN_ORDER.length) + STUDY_BRAIN_ORDER.length) % STUDY_BRAIN_ORDER.length]!;
  const last = state.lastRunAt ? Date.parse(state.lastRunAt) : Number.NaN;
  const waitMs = Number.isFinite(last) ? Math.max(0, BRAIN_STUDY_EVERY_MS - (now.getTime() - last)) : 0;
  return { brain, due: waitMs === 0, waitMs };
}

export interface StudyDecision {
  /** Whether a run may happen at all this hour. */
  readonly run: boolean;
  /** Whether the local model may be asked (the search is skipped with it: its pages would have no reader). */
  readonly extract: boolean;
  /** Turkish line saying why not (empty when both are allowed). */
  readonly reason: string;
}

/**
 * The health guard (owner, 3 Dec 2026: "sipariş olmayacak, bilgisayar sağlığı korunacak"): nothing while an order runs or
 * waits, nothing at or above 78 °C, an unreadable card is a skip too, and above 70 °C no model call (the idea extraction
 * would heat it further), so that hour is over and the same brain comes again.
 */
export function studyAllowed(d: { readonly ordersRunning: boolean; readonly gpuTempC: number | undefined; readonly now?: Date; readonly state?: BrainWebStudyState }): StudyDecision {
  if (d.ordersRunning) return { run: false, extract: false, reason: "bir V3 siparişi çalışıyor ya da bekliyor; beyinler internet çalışmasını sipariş bitince yapar" };
  if (d.state) {
    const turn = nextStudyBrain(d.state, d.now);
    if (!turn.due) return { run: false, extract: false, reason: `yarım saatlik aralık dolmadı (${Math.ceil(turn.waitMs / 60_000)} dk kaldı)` };
  }
  if (d.gpuTempC === undefined || !Number.isFinite(d.gpuTempC)) return { run: false, extract: false, reason: "ekran kartının sıcaklığı okunamadı; bilgisayar sağlığı için bu saat atlandı" };
  if (d.gpuTempC >= STUDY_SKIP_C) return { run: false, extract: false, reason: `ekran kartı ${d.gpuTempC} °C (sınır ${STUDY_SKIP_C}); bu saat atlandı` };
  if (d.gpuTempC > STUDY_EXTRACT_MAX_C) return { run: true, extract: false, reason: `ekran kartı ${d.gpuTempC} °C (yerel model ${STUDY_EXTRACT_MAX_C} °C üstünde sorulmaz); fikirler sonraki saate kaldı` };
  return { run: true, extract: true, reason: "" };
}

/**
 * The watcher's hourly decision (pure): whether to start `gelisim.ts dongu --yalniz brainStudy` now. The study is switched
 * off with `ATOLYE_V3_BEYIN_WEB=0`.
 */
export function brainStudyDue(d: { readonly state: BrainWebStudyState; readonly ordersRunning: boolean; readonly now?: Date; readonly env?: Readonly<Record<string, string | undefined>>; readonly lastFailureAt?: number; readonly retryMs?: number }): boolean {
  const now = d.now ?? new Date();
  if ((d.env ?? process.env).ATOLYE_V3_BEYIN_WEB === "0") return false;
  if (d.ordersRunning) return false;
  if (d.lastFailureAt !== undefined && now.getTime() - d.lastFailureAt < (d.retryMs ?? 5 * 60_000)) return false;
  return nextStudyBrain(d.state, now).due;
}

/** The host of a URL without "www." (the site a source counts for), or undefined for a URL that cannot be read. */
export function sourceDomain(url: string): string | undefined {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return host.includes(".") ? host : undefined;
  } catch {
    return undefined;
  }
}

export interface StudyRecord {
  readonly title: string;
  readonly url: string;
  readonly text: string;
}

export interface StudyIdea {
  readonly title: string;
  readonly reason: string;
  /** URLs of the pages that back the idea (only ones the search returned count). */
  readonly sources: readonly string[];
  /** The studio part the idea changes, one of STUDIO_PARTS (studio fit filter, 4 Dec 2026). */
  readonly part?: string;
  /** What goes wrong in our videos or pipeline today that the idea fixes. */
  readonly fault?: string;
}

/**
 * The studio fit filter (owner, 4 Dec 2026: "bize yaramayanlar düşmesin, sadece yarayanlar düşsün, filtrelensin
 * araştırmalar"). That day all 23 filed web-study ideas were useless — new models, a retro style, cloth simulation, USGS
 * maps, outside editing/music services, a compiler swap, or checks the studio already had — and the developer spent its
 * Claude session on them. The model now has to name the studio part an idea changes and the fault it fixes, sees what
 * the studio already has and its fixed limits, and `studyFitRefusal` drops what still does not fit.
 */
export const STUDIO_PARTS = [
  "script writer",
  "research and fact check",
  "humour",
  "director and shot plan",
  "map and battle animation",
  "character and costume drawing",
  "period pictures and backgrounds",
  "music composer",
  "sound effects and mix",
  "narration voice",
  "quality checks",
  "title, cover and description",
  "renderer",
  "development tooling",
] as const;

/** What the studio already has, shown to the model so it does not propose it again. */
export const STUDIO_ALREADY_HAS: readonly string[] = [
  "a storyboard/shot plan made from the script (Director) and checked by a director council before render",
  "fact check: every fact's quote is found verbatim in the page it came from, and a history gate stops unsupported claims",
  "safe-area, cut-off and text-overlap checks on rendered frames (LayoutCheck), including the Shorts player's controls",
  "a title rule against clickbait and a 10-area quality gate for cover, title and description",
  "running gags and callbacks in the writer's rules",
  "local royalty-free music composition (ACE-Step) and a sound effect library",
  "narrative sound design: mood-driven underscore, beat-synced visual cuts, era-specific ambience and action-driven Foley/SFX cues",
  "a short-shot rule (no shot under 1.5 s) and narrated actions acted on stage",
  "maps from OpenStreetMap, a map library and a period atlas, for any place in the world",
  "period uniforms and costumes: an atlas of each era's sides and ranks, and an archivist that writes any missing era once and keeps it",
  "recorded physical sound effect takes (Foley-style) before synthesis, with period prompts naming the real sources",
  "faded period pictures (sketches, yellowed maps, dark paintings) get their tones and paper tint restored when downloaded",
  "Flash-style non-interpolated (stepped) mouth visemes with half-frame lip-sync lead and RMS fallback",
  "lossless chunked MP4 rendering and automatic FFmpeg concat-demuxer joining",
  "C²-continuous quintic S-curves (smootherstep), damped follow-through springs and monotone cubic camera splines",
  "social-class hierarchy, cultural origins, era material/dye limits and character personality archetypes",
  "series memory with the Envelope Test for episode endings and a running-gag timeline across episodes",
  "Birdwatch/Community Notes cross-discipline bridging rule in the council (noteStatus HELPFUL/DISPUTED) alongside verbatim source-quote fact checking",
  "word-level phonetic pause measurements (edgeSilence and punchlineGap) for comic timing and dead-air trimming",
  "two-pass ITU-R BS.1770 / EBU R128 loudness normalization (-14 LUFS / -1.5 dBTP) on the final mix with automatic loudness retouch",
  "low-retention video chunk detection and safe redundant-line cutting in the director council alongside post-publish retention drop mapping",
  "aesthetic vexillological flag, banner and heraldry simplification rules for small-scale stick-figure props",
  "SSML narration tag parsing (<speak>, <break>, <prosody>, <emphasis>, <sub alias>) translated into local neural TTS pauses, tempo and acting cues",
  "expanded historical map archives including OpenHistoricalMap, historical-basemaps and Library of Congress Geography and Map Division",
  "local Whisper speech-to-text transcription and word-level alignment (whisper.cpp in LipSync and ExtraSpeech)",
  "strict music-license verification on every background track (rejecting unverified royalty-free, NC, ND or missing-attribution beds)",
  "slope-angle terrain shading combined with directional hillshade on close elevation tiles",
  "automated place-name search and vision toponym verification on historical maps",
  "micro-edit timing rules for meaningful reaction silences and smooth camera highlights on character reactions",
  "primary-source archive prioritization ahead of secondary summaries in web research, script writing and fact checking",
  "multi-agent comedy orchestration: dedicated mizah critic on humourModel checking setup vs punchline, cross-brain debate, AYAS director and contextual line-rewrite pass",
  "modular 2D limited-animation puppet rig: stepped mouth visemes, independent eye blinks and brows, and articulated arm gestures over held body layers",
  "human-in-the-loop suspension on repeated script or history failures (RepairBrain tur 'dur') and human director approval gate before YouTube upload",
];

/** The studio's fixed limits, shown to the model. */
export const STUDIO_LIMITS: readonly string[] = [
  "the 2D stick-figure cartoon look is fixed: no new visual style, no 3D, no simulation, no raytracing",
  "no new AI model downloads and no fine-tuning",
  "no outside paid or online editing, music or analysis services",
  "topics are history from the whole world, so no single-country data sets",
  "everything runs on one Windows PC with one 12 GB GPU",
  "an idea must fix something visible or audible in our videos, or a real fault in our pipeline",
];

const OUTSIDE_TOOL_WORDS = /\b(tool|tools|app|apps|plugin|plugins|platform|service|services|saas|extension|framework)\b/i;
const FIT_RULES: readonly (readonly [RegExp, string])[] = [
  [/\b(gguf|fine-?tun\w*|lora|train(ing)? (a |our )?model|new model)\b/i, "yeni model indirme/eğitim"],
  [/\b(3d|three-dimensional|simulat\w*|ray-?trac\w*|avatar\w*|physics|garment)\b/i, "3B/simülasyon stilimize uymaz"],
  [/\b(visual style|style preset|retro|art style)\b/i, "görünüm değişikliği sahibin kararı"],
  [/\b(dau|recommend(er|ation)s?|user retention)\b/i, "platform öneri sistemi konusu"],
  [/\busgs\b/i, "tek ülkeye özel veri"],
  [/\b(compiler|bundler|rust-based|deepkit|tsz)\b/i, "derleyici değişimi videoyu iyileştirmez"],
  // Already in the studio (owner, 7 Dec 2026: "bizde olanları yapmakla uğraşmasın, onaya gelmesin").
  [/\b(evolution|history) of (military )?uniforms?\b|\buniforms?\b[^.]{0,40}\b(evolution|archive|period|historical)\b/i, "bizde zaten var: dönem atlası + dönem arşivcisi"],
  [/\bfoley\b/i, "bizde zaten var: kayıtlı fiziksel efekt sesleri"],
  [/\bdigital(ly)? restor\w*|\brestor\w* (of )?(old |vintage |faded |antique )?(pictures?|images?|photos?|prints?|maps?|scans?)\b/i, "bizde zaten var: soluk resim restorasyonu"],
  [/\b(vmaf|ssimulacra\w*)\b/i, "referanslı sıkıştırma metriği hattımıza uymaz (referanssız PixelCheck var)"],
  [/\b(protocol buffers?|protobuf(?:\.js)?)\b/i, "Remotion JSON props kullanır, serileştirme darboğaz değil"],
  [/\bparody (?:of )?religio\w*|\breligious parod\w*/i, "dini sistem parodisi kanal ve reklam uygunluğu kuralına aykırı"],
  [/\bcrowd-?sourc\w* fact[- ]check\w*|\bcommunity-?(?:driven|sourced)[^.]{0,30}fact[- ]check\w*|\bbirdwatch\b|\bfact bounty\b/i, "bizde zaten var: kurulda disiplinler arası Birdwatch köprüleme kuralı + birebir kaynak doğrulaması"],
  [/\bphonetic pause\w*/i, "bizde zaten var: Timeline.edgeSilence + punchlineGap fonetik duraklama ölçümü"],
  [/\b(?:apply|target|standardiz\w*)[^.]{0,35}\blufs\b|\blufs\b[^.]{0,35}\b(?:target|final mix|loudness)\b|\bebu r\s?128\b|\bbs\.?\s?1770\b/i, "bizde zaten var: Mixer iki geçişli -14 LUFS / -1.5 dBTP loudnorm + SoundRepair"],
  [/\bwhisper\b[^.]{0,45}\b(transcri\w*|speech[- ]to[- ]text|captions?|subtitles?|ffmpeg)\b|\b(transcri\w*|speech[- ]to[- ]text)\b[^.]{0,45}\bwhisper\b/i, "bizde zaten var: LipSync ve ExtraSpeech içinde yerel whisper.cpp transkripsiyon ve kelime hizalama"],
  [/\bprioritiz\w* primary (?:historical )?sources?\b/i, "bizde zaten var: WebResearch ve ScriptPrompts birincil kaynak arşivlerine öncelik veriyor"],
  [/\bsubagent orchestrat\w*[^.]{0,40}\bcomed\w*|\bcomed\w*[^.]{0,40}\bsubagent orchestrat\w*/i, "bizde zaten var: DirectorCouncil mizah beyni (humourModel) + kurgu/arastirma çapraz tartışması + AYAS satır yeniden yazımı"],
  [/\blimited animation\b|\bmodular movements? for[^.]{0,40}\b(?:mouth|eyes|arms)\b/i, "bizde zaten var: Character/Face/Arms modüler 2B sınırlı animasyon kukla sistemi (adımlı ağız viseme, bağımsız göz kırpma, eklemli kol jestleri)"],
  [/\bhuman[- ]in[- ]the[- ]loop\b|\bsuspend for human review\b/i, "bizde zaten var: RepairBrain tekrarlayan senaryo/tarih hatasında üretimi insan incelemesi için durduruyor + PublishApproval onay kapısı"],
];

/** Why an idea does not fit this studio (Turkish, for the log), or undefined when it does. Pure. */
export function studyFitRefusal(idea: StudyIdea): string | undefined {
  const part = (idea.part ?? "").trim().toLowerCase();
  if (!part || !(STUDIO_PARTS as readonly string[]).includes(part)) return "stüdyonun bir parçasına bağlı değil";
  if ((idea.fault ?? "").trim().length < 15) return "bizde ölçülmüş/görünen bir sorunu çözmüyor";
  const text = `${idea.title} ${idea.reason}`;
  for (const [rule, why] of FIT_RULES) if (rule.test(text)) return why;
  if (/^\s*(integrate|use|adopt)\b/i.test(idea.title) && OUTSIDE_TOOL_WORDS.test(idea.title)) return "dış araç/servis ekleme";
  return undefined;
}

/** Appends a refused idea to `elenen-fikirler.jsonl` so the owner can see what was dropped; never throws. */
async function logUnfitIdea(workRoot: string, line: { readonly tarih: string; readonly beyin: StudyBrainId; readonly baslik: string; readonly neden: string; readonly sebep: string }): Promise<void> {
  try {
    const dir = improvementDir(workRoot);
    await fs.mkdir(dir, { recursive: true });
    await fs.appendFile(path.join(dir, "elenen-fikirler.jsonl"), `${JSON.stringify(line)}\n`, "utf8");
  } catch {
    // The log is for reading only; a failed write must not stop the study run.
  }
}

/** One query's pages; `brain` lets the search ask that brain's own communities too (StudySources). */
export type StudyResearch = (query: string, brain: StudyBrainId) => Promise<{ readonly records: readonly StudyRecord[] }>;
export type StudyExtract = (brain: StudyBrainId, records: readonly StudyRecord[]) => Promise<readonly StudyIdea[]>;

export interface BrainWebStudyResult {
  readonly ran: boolean;
  readonly brain?: StudyBrainId;
  readonly summary: string;
  readonly proposals: number;
  /** Ideas only one site backed: counted, never raised. */
  readonly lessonOnly: number;
  readonly failedQueries: number;
  /** Ideas dropped by the studio fit filter (`studyFitRefusal`). */
  readonly unfit?: number;
  readonly skipped?: string;
}

/** Whether an idea is worth keeping: a real title and reason, and not just the search query said back. */
export function usableIdea(idea: StudyIdea, queries: readonly string[]): boolean {
  if (idea.title.trim().length < 12 || idea.reason.trim().length < 20) return false;
  return !queries.some((q) => overlap(idea.title, q) >= 0.8);
}

/**
 * One study run for the brain whose turn it is. A failed query never stops the run; the state moves on (next brain, next
 * two queries) whatever the outcome, except when the card was too warm for the model: then the same brain comes again.
 * A run that is refused by the health guard writes nothing except, for heat, the hour it used.
 */
export async function runBrainWebStudy(d: {
  readonly workRoot: string;
  readonly research: StudyResearch;
  readonly extract: StudyExtract;
  readonly ordersRunning?: boolean;
  readonly gpuTempC?: number;
  readonly now?: Date;
}): Promise<BrainWebStudyResult> {
  const now = d.now ?? new Date();
  const state = await readStudyState(d.workRoot);
  const turn = nextStudyBrain(state, now);
  const decision = studyAllowed({ ordersRunning: d.ordersRunning ?? false, gpuTempC: d.gpuTempC, now, state });
  const brain = turn.brain;
  if (!decision.run) {
    // An order or a due hour does not use the hour; heat or an unreadable card does, so the watcher does not ask every 30 s.
    if (!d.ordersRunning && turn.due) await writeStudyState(d.workRoot, { ...state, lastRunAt: now.toISOString(), lastSummary: decision.reason.slice(0, 200) });
    return { ran: false, brain, summary: decision.reason, proposals: 0, lessonOnly: 0, failedQueries: 0, skipped: decision.reason };
  }
  if (!decision.extract) {
    await writeStudyState(d.workRoot, { ...state, lastRunAt: now.toISOString(), lastSummary: decision.reason.slice(0, 200) });
    return { ran: false, brain, summary: decision.reason, proposals: 0, lessonOnly: 0, failedQueries: 0, skipped: decision.reason };
  }

  const topics = BRAIN_STUDY_TOPICS[brain];
  const cursor = state.queryCursor[brain] ?? 0;
  const queries = Array.from({ length: Math.min(QUERIES_PER_RUN, topics.length) }, (_, i) => topics[(cursor + i) % topics.length]!);
  const records: StudyRecord[] = [];
  const seen = new Set<string>();
  let failedQueries = 0;
  const failures: string[] = [];
  for (const query of queries) {
    try {
      const found = await d.research(query, brain);
      for (const r of found.records) {
        if (!sourceDomain(r.url) || seen.has(r.url)) continue;
        seen.add(r.url);
        records.push(r);
      }
    } catch (e) {
      failedQueries++;
      failures.push(`"${query.slice(0, 40)}": ${(e as Error).message.slice(0, 80)}`);
    }
  }

  let proposals = 0;
  let lessonOnly = 0;
  let rejected = 0;
  let unfit = 0;
  let extractError = "";
  if (records.length) {
    let ideas: readonly StudyIdea[] = [];
    try {
      ideas = await d.extract(brain, records);
    } catch (e) {
      extractError = (e as Error).message.slice(0, 120);
    }
    const day = now.toISOString().slice(0, 10);
    for (const idea of ideas.slice(0, MAX_IDEAS_PER_RUN)) {
      if (!usableIdea(idea, queries)) {
        rejected++;
        continue;
      }
      const unfitWhy = studyFitRefusal(idea);
      if (unfitWhy) {
        unfit++;
        await logUnfitIdea(d.workRoot, { tarih: now.toISOString(), beyin: brain, baslik: idea.title.trim(), neden: idea.reason.trim(), sebep: unfitWhy });
        continue;
      }
      // Only pages the search itself returned back an idea; one site counts once however many pages it gave.
      const domains = [...new Set(idea.sources.filter((u) => seen.has(u)).map((u) => sourceDomain(u)).filter((x): x is string => !!x))];
      if (!domains.length) {
        rejected++;
        continue;
      }
      // A one-site idea is filed too (owner, 4 Dec 2026: "araştırma mı dar ... genişletelim"): it waits as a proposal
      // with one source, and the same idea from another site later merges into it and passes the evidence gate.
      if (domains.length < MIN_SOURCE_DOMAINS) lessonOnly++;
      for (const domain of domains) {
        // The developer brain's ideas are about the V3 studio's own code, so they are filed as V3-scope jobs.
        await proposeDevelopment(d.workRoot, { beyin: brain, baslik: idea.title.trim(), neden: idea.reason.trim(), kaynak: `web-${domain}-${day}`, kaynakTuru: "fikir", ...(brain === "gelistirici" ? { kapsam: "v3" as const } : {}) }, now);
      }
      if (domains.length >= MIN_SOURCE_DOMAINS) proposals++;
    }
  }

  const next: BrainWebStudyState = {
    nextIndex: (state.nextIndex + 1) % STUDY_BRAIN_ORDER.length,
    lastRunAt: now.toISOString(),
    lastBrain: brain,
    queryCursor: { ...state.queryCursor, [brain]: (cursor + QUERIES_PER_RUN) % topics.length },
  };
  const summary = [
    `${brain}: ${queries.length} arama, ${records.length} kaynak sayfa`,
    `${proposals} öneri (en az ${MIN_SOURCE_DOMAINS} ayrı siteden)`,
    lessonOnly ? `${lessonOnly} fikir tek siteden: tek kaynaklı öneri olarak bekliyor` : "",
    rejected ? `${rejected} fikir elendi (kısa ya da aramayı tekrarlıyor)` : "",
    unfit ? `${unfit} fikir bize uymadığı için elendi` : "",
    failedQueries ? `${failedQueries} arama başarısız (${failures.join("; ")})` : "",
    extractError ? `fikir çıkarma başarısız: ${extractError}` : "",
  ].filter(Boolean).join("; ");
  await writeStudyState(d.workRoot, { ...next, lastSummary: summary.slice(0, 400) });
  return { ran: true, brain, summary, proposals, lessonOnly, failedQueries, unfit };
}

/** The prompt the local model reads (English, JSON out): ideas for this brain's own field, each tied to the pages that say it. */
export function studyPrompt(brain: StudyBrainId, records: readonly StudyRecord[]): string {
  const pages = diverseRecords(records, MAX_RECORDS_FOR_MODEL).map((r, i) => `[${i + 1}] ${r.title.slice(0, 120)}\nSITE: ${sourceDomain(r.url) ?? "?"}\nURL: ${r.url}\n${r.text.replace(/\s+/g, " ").trim().slice(0, RECORD_CHARS)}`).join("\n\n");
  // The developer brain's field is the studio's own software, not the videos themselves (owner, 3 Dec 2026).
  const studio = brain === "gelistirici"
    ? "a studio that makes animated educational history videos and YouTube Shorts, and you own its software: TypeScript and Node tooling and the Remotion renderer"
    : "a studio that makes animated educational history videos and YouTube Shorts (stick-figure style, narrated, humorous)";
  return [
    `You are the "${brain}" brain of ${studio}.`,
    "Below are web pages found by searching for new techniques in your own field.",
    `Name at most ${MAX_IDEAS_PER_RUN} CONCRETE improvements the studio could build into its software or its prompts (a check, a rule, a data source, a setting, a tool). Each must be something the pages actually say, not general advice.`,
    "For every idea list the URLs of the pages that back it, copied exactly from below. Prefer ideas that pages of two or more different SITEs agree on, and then list a URL of each; an idea backed by only one site is still allowed but must list its one URL.",
    `Every idea must change one of the studio's parts, copied exactly into "part": ${STUDIO_PARTS.join("; ")}.`,
    `In "fault" say what goes wrong in the studio's videos or pipeline today that the idea fixes.`,
    `The studio already has: ${STUDIO_ALREADY_HAS.join("; ")}.`,
    `The studio's limits: ${STUDIO_LIMITS.join("; ")}.`,
    "Leave out every idea that fits none of the parts, breaks a limit, repeats what the studio already has, or only adds an outside tool or model. Few good ideas beat many weak ones; an empty list is a good answer.",
    'Answer with JSON only: {"ideas":[{"title":"<at least 12 characters, imperative, specific>","reason":"<at least 20 characters: what the pages say and why it helps this studio>","part":"<one part from the list>","fault":"<the concrete fault in our videos it fixes>","sources":["<url>","<url>"]}]}. If nothing is concrete, answer {"ideas":[]}.',
    "",
    pages,
  ].join("\n");
}

/** The model's answer as ideas: anything that is not a well-formed idea is dropped. */
export function parseStudyIdeas(answer: unknown): StudyIdea[] {
  const list = answer && typeof answer === "object" ? (answer as { ideas?: unknown }).ideas : undefined;
  if (!Array.isArray(list)) return [];
  const out: StudyIdea[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const o = item as { title?: unknown; reason?: unknown; sources?: unknown; part?: unknown; fault?: unknown };
    if (typeof o.title !== "string" || typeof o.reason !== "string" || !Array.isArray(o.sources)) continue;
    const short = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 200) : undefined);
    const part = short(o.part);
    const fault = short(o.fault);
    out.push({ title: o.title.replace(/\s+/g, " ").trim().slice(0, 200), reason: o.reason.replace(/\s+/g, " ").trim().slice(0, 600), sources: o.sources.filter((s): s is string => typeof s === "string"), ...(part ? { part } : {}), ...(fault ? { fault } : {}) });
  }
  return out;
}

/**
 * The real `extract`: one call of the local model through `generate` (the idle cycle's `brainBudget` Ollama choice; free,
 * and its provider waits for a cool card). The JSON is read with `readAnswer` (Council.readJsonAnswer).
 */
export function modelExtract(generate: (prompt: string) => Promise<string>, readAnswer: (text: string) => unknown): StudyExtract {
  return async (brain, records) => parseStudyIdeas(readAnswer(await generate(studyPrompt(brain, records))));
}
