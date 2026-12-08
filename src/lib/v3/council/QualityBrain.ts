import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import type { AIProvider } from "../../ai/providers/AIProvider";
import { transitionFrames, type V3RenderPlan } from "../render/RenderPlanTypes";
import { runChecked } from "../util/Proc";
import type { V3Paths } from "../V3Paths";
import { type CouncilLog, readJsonAnswer } from "./Council";
import { exampleDir, type Lesson, recall, remember } from "./ExperienceMemory";
import { type LayoutFault, type LayoutFile, layoutFaults, shortsUiFaults } from "./LayoutCheck";
import { mapFramingFaults } from "./MapFramingCheck";
import { darkToneFaults, flickerFaults, type PixelFault, pixelFaults, popFaults, scanVideo } from "./PixelCheck";

/**
 * The quality brain (Kalite beyni) watches the finished video the way the owner asked a person to: a frame every few
 * seconds goes to the local vision model, which looks for production faults (a character cut by the frame edge, text
 * cut off or on top of other text, a missing or broken face, empty or glitched areas, a modern object in a historical
 * scene). Faults become council findings with their time, for the chief and AYAS.
 */
export const QUALITY_BAR = 7;

/** A stretch of the video that shows something modern on purpose (the channel's own cards), in seconds. */
export interface DesignedWindow {
  readonly from: number;
  readonly to: number;
  readonly what: string;
}

const DESIGNED: Readonly<Partial<Record<V3RenderPlan["shots"][number]["titleCards"][number]["style"], string>>> = {
  kapak: "the episode's title cover (modern lettering)",
  abone: "the channel's own end card (a SUBSCRIBE button and a bell icon)",
};

/**
 * What the narrator tells when (seconds), for the "does the picture show it" score. A character's own line is acted by
 * the character speaking it (the Cannae Short, 9 Nov 2026: Hannibal's "Hmm... not yet." and "Ready to break a Roman
 * record?" scored 2–3/10 as "told but not shown" and came back as development proposals for movement systems).
 */
export function narratedSpans(
  episode: { readonly oyuncu_kadrosu: readonly { readonly id: string; readonly gorunur: boolean }[]; readonly sahneler: readonly { readonly satirlar: readonly { readonly karakter: string; readonly metin: string }[] }[] },
  lines: readonly { readonly sceneIndex: number; readonly lineIndex: number; readonly start: number; readonly end: number }[],
  speech: (text: string) => string,
): { from: number; to: number; text: string }[] {
  const narrators = new Set(episode.oyuncu_kadrosu.filter((c) => !c.gorunur).map((c) => c.id));
  return lines.flatMap((l) => {
    const line = episode.sahneler[l.sceneIndex]?.satirlar[l.lineIndex];
    const text = line && narrators.has(line.karakter) ? speech(line.metin) : "";
    return text ? [{ from: l.start, to: l.end, text }] : [];
  });
}

/**
 * Where the plan puts the channel's own cards. Until 21 Oct 2026 the quality brain scored the closing SUBSCRIBE card
 * 0/10 as "a modern button in a historical scene" and the episode was delivered with a warning.
 */
export function designedWindows(plan: Pick<V3RenderPlan, "fps" | "shots">): DesignedWindow[] {
  return plan.shots.flatMap((s) => s.titleCards.flatMap((c) => (DESIGNED[c.style] ? [{ from: (s.start + c.start) / plan.fps, to: (s.start + c.end) / plan.fps, what: DESIGNED[c.style]! }] : [])));
}

/**
 * `rules`: the owner's standing rules from the brain's memory (faults the owner found that this check missed);
 * `designed`: what this frame shows on purpose (never a fault).
 */
export function qualityPrompt(donem: string, rules: readonly string[] = [], designed?: string, said?: string, pointed?: { readonly kind?: FrameKind; readonly examples?: readonly Pick<FrameExample, "kusurlu" | "metin">[]; readonly edges?: boolean; readonly measured?: boolean }): string {
  const checks = pointed ? frameChecks(pointed.kind, pointed.measured) : [];
  return `You are the quality checker of an animated history show for an American YouTube channel (flat cartoon puppets, drawn sets, maps, period pictures). The story is set in ${donem}.
Look at this frame for production faults only (not taste): ${pointed?.measured ? "" : "a character cut in half by the frame edge, text cut off or printed over other text, "}unreadable text, a missing, empty or broken face or head, ${pointed?.measured ? "" : "black or empty areas, "}a stretched or glitched image, an obviously modern object in a historical scene, a building or symbol of a later era than ${donem} (in antiquity: a church, a cross on a roof or tower, a bell tower, a medieval castle; before Islam: a minaret).${pointed?.measured ? "\nWhat is cut by the frame edge, text over text and empty or dark bands are measured exactly elsewhere: do not judge them." : ""}
Part of the show, never a fault: the small source line under a real picture (title, artist, year, source), a sash, belt or scroll a cartoon character wears or holds, and in a real photo of ruins as they stand today a little of today far off (the Rome run of 21 Oct 2026 flagged all three); on a map, a ruler's round portrait badge with his name on a scroll under it, and the names of states, cities, seas and rivers; on a battle map, the white troop sign on a side's block (an ✕ for foot, an upright sword with its crossguard, a spear, a bow, a horse's head, a cannon) and the ✕ over a fallen token, never a religious cross (the Cannae run of 9 Nov 2026 flagged one); a crowd of soldiers or people who all wear the same uniform (the benchmark run of 22 Oct 2026 flagged these).
${rules.length ? `The owner also found these faults in earlier videos that this check missed — look for them too:\n${rules.map((r) => `- ${r}`).join("\n")}\n` : ""}${designed ? `By design this frame shows ${designed}; that is not a fault — judge only the rest of the frame.
` : ""}${said ? `The narration at this moment says: "${said.slice(0, 240)}"
Also score "anlati" 0–10: does the picture SHOW what is being said happening — who moves, arrives, fights, flees, what changes, where it is (owner: the viewer must live the moment)? A still picture of people standing while a march or a battle is told is 0–3; the told action happening on screen is 8–10.
` : ""}${pointed ? examplesAndChecks(pointed.kind, pointed.examples ?? [], pointed.edges, pointed.measured) : ""}Score 0–10 how clean the frame is (10 = no fault). Return ONLY JSON: {"puan": <0-10>, ${said ? `"anlati": <0-10>, ` : ""}${checks.map((c) => `"${c.key}": true|false, `).join("")}"sorunlar": ["<fault, Turkish, at most 12 words>"]}`;
}

/** A narration below this ("does the picture show what is said") is reported to the story brain. */
export const SHOWING_BAR = 5;

/** What kind of picture a frame is (from the plan): the questions asked and the examples shown follow it. */
export type FrameKind = "harita" | "yakin-harita" | "sahne" | "resim" | "gecis";
export const FRAME_KINDS: readonly FrameKind[] = ["harita", "yakin-harita", "sahne", "resim", "gecis"];

/**
 * The frame-fault questions, one yes/no each (the quality exam of 26 Oct 2026: asked only for "faults", gemma4 gave the
 * Kosovo video 10/10 with a badge cut at the top edge, land drawn as sea and a beard hanging like a bib; a small vision
 * model answers a pointed question far better than it fills an open list). Each true answer is a fault in Turkish.
 */
export const FRAME_CHECKS: readonly { readonly key: string; readonly kinds: readonly FrameKind[]; readonly ask: string; readonly fault: string }[] = [
  { key: "kenar", kinds: ["harita", "yakin-harita", "sahne", "gecis"], ask: "Look at all four edges: is a round portrait badge, a head or face, a name label, a speech text, or a state's, city's or sea's name cut by the edge of the picture (part of it outside the picture)? A body cut at the bottom by a close shot is normal framing, not a fault.", fault: "kenarda kesik rozet, yüz ya da yazı" },
  { key: "ustuste", kinds: ["harita", "yakin-harita", "sahne", "gecis"], ask: "Is any text printed over other text, or over a token, badge or face, so that one of them cannot be read in full?", fault: "yazı başka bir yazının ya da işaretin üstünde" },
  { key: "bos", kinds: ["harita", "yakin-harita", "sahne", "resim", "gecis"], ask: "Is there a black, dark or one-colour band or area that is not part of the drawing (an empty strip along an edge, a land map drawn all as water with fields and trees floating on it)?", fault: "boş/koyu şerit ya da yanlış renkli zemin" },
  { key: "bozuk", kinds: ["sahne", "gecis"], ask: "Is a cartoon character drawn wrong: a missing or broken face, a beard that does not cover the chin and hangs from it like a bib or scarf, a hat or limb out of place?", fault: "karakter yanlış çizilmiş (yüz, sakal, şapka)" },
];

/** An earlier frame of the show and what the check got wrong on it: a fault it missed, or a fault it saw that was none. */
export interface FrameExample {
  readonly image: string;
  readonly kusurlu: boolean;
  readonly metin: string;
}

/** Examples shown beside a judged frame, at most (each adds a picture to the call). */
export const MAX_EXAMPLES = 2;

/**
 * What the render's own measures answer exactly (LayoutCheck: cut and overlapping boxes; PixelCheck: dark bands, land
 * painted as sea): with them the vision model is asked only what needs an eye — a puppet drawn wrong.
 */
export const MEASURED_CHECKS: readonly string[] = ["kenar", "ustuste", "bos"];

/** The questions for a kind of frame, as the prompt asks them and the schema names them. */
export function frameChecks(kind: FrameKind | undefined, measured = false): typeof FRAME_CHECKS {
  return FRAME_CHECKS.filter((c) => (!kind || c.kinds.includes(kind)) && !(measured && MEASURED_CHECKS.includes(c.key)));
}

/**
 * The frame's top and bottom edges at full size, one picture (ffmpeg filter over a 1080p frame): the top edge's left
 * and right parts, then the bottom edge's, one under the other with a white line between. The parts overlap by a tenth
 * of the width: split at the middle, a badge there showed as two halves and was called cut (quality exam, 26 Oct 2026). On the whole frame at the
 * judge's size a badge cut by the top edge is ~40 px and was never seen (quality exam, 26 Oct 2026).
 */
export const EDGE_STRIPS_FILTER = [
  "[0]crop=iw*0.55:ih*0.2:0:0,pad=iw:ih+12:0:0:white[a]",
  "[0]crop=iw*0.55:ih*0.2:iw*0.45:0,pad=iw:ih+12:0:0:white[b]",
  "[0]crop=iw*0.55:ih*0.2:0:ih*0.8,pad=iw:ih+12:0:0:white[c]",
  "[0]crop=iw*0.55:ih*0.2:iw*0.45:ih*0.8[d]",
  "[a][b][c][d]vstack=inputs=4",
].join(";");

/** ffmpeg arguments cutting the edge strips of the frame at `t` seconds of `video` into `out` (JPEG). */
export const edgeStripArgs = (video: string, t: number, out: string): string[] => ["-v", "error", "-y", "-ss", t.toFixed(2), "-i", video, "-frames:v", "1", "-filter_complex", EDGE_STRIPS_FILTER, "-q:v", "4", out];

/**
 * The prompt's part about the pictures (examples first, the frame, its edge strips) and the pointed questions (keys
 * answered true/false).
 */
export function examplesAndChecks(kind: FrameKind | undefined, examples: readonly Pick<FrameExample, "kusurlu" | "metin">[], edges = false, measured = false): string {
  const checks = frameChecks(kind, measured);
  const n = examples.length + 1;
  const shown = examples.length
    ? `You first see ${examples.length} earlier frame${examples.length > 1 ? "s" : ""} of this show that this check judged wrongly; learn what such a fault looks like, but say it only if you see it in the frame you judge:\n${examples.map((e, i) => `- Picture ${i + 1}: ${e.kusurlu ? `a FAULT the check missed: ${e.metin}` : `NOT a fault, though the check called it one: ${e.metin}`}`).join("\n")}\n`
    : "";
  const judged = examples.length || edges ? `The frame you judge is picture ${n}.${edges ? ` Picture ${n + 1} shows that same frame's top edge (rows 1 and 2: its left and right parts) and bottom edge (rows 3 and 4) at full size, white lines between the rows: a badge, name or text cut by the frame's top edge runs off the top of row 1 or 2, one cut by the bottom edge runs off the bottom of row 3 or 4. The left and right parts overlap in the middle, so something cut only at the side of a row, where the parts meet, is whole in the other row: that is not a fault.` : ""}\n` : "";
  return `${shown}${judged}${checks.length ? `Answer each question about the frame you judge with true or false:\n${checks.map((c) => `- "${c.key}": ${c.ask}`).join("\n")}\n` : ""}`;
}

/** What the judge said of one frame. `okunamadi`: no readable answer (scored as passing, never as a fault). */
export interface FrameVerdict {
  readonly puan: number;
  readonly anlati?: number;
  readonly sorunlar: readonly string[];
  readonly okunamadi?: boolean;
}

/** A yes to a pointed question is a fault however high the judge scored the frame. */
const CHECK_FAULT_MAX = 4;

/**
 * One frame to the vision judge (the production's watch and the quality exam use the same call). `image`: base64 JPEG;
 * `kind`: what the frame shows (asks that kind's questions); `examples`: earlier misses shown before it.
 */
export async function judgeFrame(input: { readonly judge: AIProvider; readonly image: string; readonly donem: string; readonly rules?: readonly string[]; readonly designed?: string; readonly said?: string; readonly kind?: FrameKind; readonly examples?: readonly FrameExample[]; readonly edges?: string; readonly measured?: boolean }): Promise<FrameVerdict> {
  const { said } = input;
  const examples = (input.examples ?? []).slice(0, MAX_EXAMPLES);
  const checks = frameChecks(input.kind, input.measured);
  const props: Record<string, unknown> = { puan: { type: "integer" }, ...(said ? { anlati: { type: "integer" } } : {}), ...Object.fromEntries(checks.map((c) => [c.key, { type: "boolean" }])), sorunlar: { type: "array", items: { type: "string" } } };
  const prompt = qualityPrompt(input.donem, input.rules, input.designed, said, { ...(input.kind ? { kind: input.kind } : {}), examples, edges: Boolean(input.edges), measured: Boolean(input.measured) });
  const out = await input.judge.generate(prompt, { images: [...examples.map((e) => e.image), input.image, ...(input.edges ? [input.edges] : [])], maxTokens: 260, jsonSchema: { type: "object", properties: props, required: ["puan", ...(said ? ["anlati"] : []), ...checks.map((c) => c.key), "sorunlar"] } });
  const v = readJsonAnswer<Record<string, unknown> & { puan?: unknown; anlati?: unknown; sorunlar?: unknown[] }>(typeof out === "string" ? out : out.content);
  const read = typeof v?.puan === "number";
  const yes = checks.filter((c) => v?.[c.key] === true);
  const said0 = (v?.sorunlar ?? []).map(String).filter(Boolean);
  const puan = read ? Math.max(0, Math.min(10, Math.round(v!.puan as number))) : QUALITY_BAR;
  return {
    puan: yes.length ? Math.min(puan, CHECK_FAULT_MAX) : puan,
    ...(said && typeof v?.anlati === "number" ? { anlati: Math.max(0, Math.min(10, Math.round(v.anlati))) } : {}),
    sorunlar: [...yes.map((c) => c.fault), ...said0].slice(0, 3),
    ...(read ? {} : { okunamadi: true }),
  };
}

/**
 * The examples for a frame of this kind from the brain's lessons (as recall gives them, newest first; pictures read from
 * `dir`): a missed fault and a false alarm in turn, so neither kind crowds the other out (the quality exam of 26 Oct
 * 2026: shown only faults the judge repeated them on clean frames; three false alarms taught at once would have hidden
 * every fault).
 */
export async function frameExamples(lessons: readonly Lesson[], dir: string, kind: FrameKind | undefined, skip?: (file: string) => boolean): Promise<FrameExample[]> {
  const usable = lessons.filter((l) => l.ornek && !(skip && skip(l.ornek)) && (!kind || l.konu.endsWith(`· ${kind}`)) && existsSync(path.join(dir, l.ornek)));
  const faults = usable.filter((l) => !l.konu.startsWith(FALSE_ALARM));
  const alarms = usable.filter((l) => l.konu.startsWith(FALSE_ALARM));
  const picked: Lesson[] = [];
  for (let i = 0; picked.length < MAX_EXAMPLES && (i < faults.length || i < alarms.length); i++) for (const l of [faults[i], alarms[i]]) if (l && picked.length < MAX_EXAMPLES) picked.push(l);
  return Promise.all(picked.map(async (l) => ({ image: (await fs.readFile(path.join(dir, l.ornek!))).toString("base64"), kusurlu: !l.konu.startsWith(FALSE_ALARM), metin: l.metin })));
}

/** What the frame at `t` seconds shows, by the plan: a shot's first frames are its transition in (transitionFrames, ShotView). */
export function frameKindAt(plan: Pick<V3RenderPlan, "fps" | "shots">, t: number): FrameKind | undefined {
  const f = Math.round(t * plan.fps);
  const shot = plan.shots.find((s) => f >= s.start && f < s.start + s.duration);
  if (!shot) return undefined;
  const local = f - shot.start;
  if (local < transitionFrames(shot, plan.fps)) return "gecis";
  if ((shot.inserts ?? []).some((i) => local >= i.start && local < i.end)) return "resim";
  if (shot.geoMap) return shot.geoMap.close ? "yakin-harita" : "harita";
  return "sahne";
}

/** Frames the layout check does not judge: a shot's transition in (boxes slide and grow) and a period picture over the set. */
export function layoutSkip(plan: Pick<V3RenderPlan, "fps" | "shots">): (frame: number) => boolean {
  return (frame) => {
    const kind = frameKindAt(plan, frame / plan.fps);
    return kind === "gecis" || kind === "resim";
  };
}

/** Title cards that darken or cover the picture on purpose. */
const DESIGNED_DARK: ReadonlySet<string> = new Set(["kelime", "kapak", "bolum", "abone"]);

/**
 * Moments the pixel check does not judge, dark or changing by design: a white-flash or ink transition, a full-screen word,
 * the cover, a chapter scroll, the end card, a period picture (archive film comes letterboxed). A slide or a dissolve is
 * judged: the old slide's dark band down the edge was a real fault (Kosovo 1389, Rubicon).
 */
export function pixelSkip(plan: Pick<V3RenderPlan, "fps" | "shots"> & Partial<Pick<V3RenderPlan, "shortsView" | "stage" | "width" | "height">>): (t: number) => boolean {
  return (t) => {
    const f = Math.round(t * plan.fps);
    const shot = plan.shots.find((s) => f >= s.start && f < s.start + s.duration);
    if (!shot) return false;
    // A native vertical Short shows a 16:9 stage whole across its tall frame (owner, 23 Nov 2026): the dark bands above
    // and below are the design, the question written in one (the Stalingrad Short's outro was flagged "üst kenarda koyu
    // şerit, 235 px").
    const stage = shot.stage ?? plan.stage;
    if (plan.shortsView === "butun" && stage && plan.width && plan.height && Math.abs(stage.width / stage.height - plan.width / plan.height) > 0.01) return true;
    const local = f - shot.start;
    if ((shot.transitionIn === "beyaz" || shot.transitionIn === "murekkep") && local < transitionFrames(shot, plan.fps)) return true;
    if ((shot.inserts ?? []).some((i) => local >= i.start && local < i.end)) return true;
    return shot.titleCards.some((c) => DESIGNED_DARK.has(c.style) && local >= c.start && local < c.end);
  };
}

/** A measured fault shorter than this is reported as a warning, a longer one as a missing piece. */
const MEASURED_FAULT_S = 1.5;

const LAYOUT_TITLES: Readonly<Record<LayoutFault["tur"], { baslik: string; oneri: string }>> = {
  kenar: { baslik: "kenarda kesik öğe", oneri: "öğe kadrajın içinde kalmalı: haritada rozet/etiket yeri ya da kamera, sahnede konuşma/ad etiketinin kenar payı" },
  ustuste: { baslik: "üst üste binen yazı", oneri: "yazılardan biri kaymalı ya da ekranda kalma zamanları ayrılmalı" },
};

const PIXEL_TITLES: Readonly<Record<PixelFault["tur"], { baslik: string; oneri: string }>> = {
  serit: { baslik: "kenarda koyu şerit", oneri: "geçişte görüntü kareyi doldurmalı (ShotView geçişleri)" },
  zemin: { baslik: "zemin rengi bir an bozuk", oneri: "harita zemini (kabartma resmi) yüklenmeden kare çizilmiş: render parçası başı ya da geçiş" },
  karanlik: { baslik: "bir an kararan görüntü", oneri: "geçişte ya da render parçası başında boş kare" },
  sicrama: { baslik: "planlanmamış ani sıçrama", oneri: "bir görsel/karakter bir karede belirdi ya da kaydı; geçişi ya da yüklenmeyi kontrol et" },
  titreme: { baslik: "görüntü titriyor", oneri: "kareler art arda farklı durumdan çizilmiş: geç yüklenen font/görsel, rastgele (Math.random) değer ya da render parçası dikişi; animasyon yalnız kareden hesaplanmalı" },
  koyu_artefakt: { baslik: "koyu/kırmızı tonda sıkıştırma izi", oneri: "gece veya koyu kırmızı sahnede posterizasyon/bloklaşma: CRF düşürülmeli ya da koyu zemin geçişi yumuşatılmalı" },
};

/**
 * Moments the plan itself cuts or changes the whole picture — a shot's start with its transition in, a period picture's
 * and a title card's start and end (seconds): a pop there is designed, the pop detector (PixelCheck.popFaults) leaves it.
 */
export function plannedCuts(plan: Pick<V3RenderPlan, "fps" | "shots">): { from: number; to: number }[] {
  const at = (frame: number) => frame / plan.fps;
  return plan.shots.flatMap((shot) => [
    { from: at(shot.start), to: at(shot.start + transitionFrames(shot, plan.fps)) },
    ...(shot.inserts ?? []).flatMap((i) => [{ from: at(shot.start + i.start), to: at(shot.start + i.start) }, { from: at(shot.start + i.end), to: at(shot.start + i.end) }]),
    ...shot.titleCards.flatMap((c) => [{ from: at(shot.start + c.start), to: at(shot.start + c.start) }, { from: at(shot.start + c.end), to: at(shot.start + c.end) }]),
  ]);
}

/** How far a measured cut may sit from a planned change and still be that change (seconds; scene detection is frame-rough). */
const QUICK_CUT_SLACK_S = 0.2;

/**
 * Two picture changes closer than `holdS` on the finished video, each told apart by the plan (owner's quality proposal,
 * 7 Dec 2026, Fridge Short: "videoda 1.5 sn içinde iki kesme — o anları kare kare izle: kısa çekim mi, geçiş mi"):
 * `gecis` — both cuts lie in one transition's window (a dissolve or ink flash counts twice on the scene filter), nothing to
 * fix; `plan` — each cut sits on a change the plan itself makes (a cutaway or card edge, a shot start), a short shot that
 * shortShots reports from the plan; `serbest` — a cut the plan does not make (a stray flash or a render seam), the real fault.
 */
export function classifyQuickCuts(cuts: readonly number[], plan: Pick<V3RenderPlan, "fps" | "shots">, holdS: number): { from: number; to: number; kind: "gecis" | "plan" | "serbest" }[] {
  const planned = plannedCuts(plan);
  const near = (t: number) => planned.some((p) => t >= p.from - QUICK_CUT_SLACK_S && t <= p.to + QUICK_CUT_SLACK_S);
  return cuts.slice(1).flatMap((to, i) => {
    const from = cuts[i]!;
    if (!(to - from < holdS)) return [];
    const inTransition = planned.some((p) => p.to > p.from && from >= p.from - QUICK_CUT_SLACK_S && to <= p.to + QUICK_CUT_SLACK_S);
    return [{ from, to, kind: inTransition ? ("gecis" as const) : near(from) && near(to) ? ("plan" as const) : ("serbest" as const) }];
  });
}

const span = (from: number, to: number) => `${from.toFixed(1)}–${to.toFixed(1)}. sn`;

/** A Short's map framing fault (MapFramingCheck): what acts on the map is outside the window or cut at its edge. */
const FRAMING_TITLE = { baslik: "harita kadrajı: etkin birlik kadraj dışında / kenarda", oneri: "haritanın kamerası o satırda işleyen birliklere çevrilmeli (UnitFraming), haritanın önündeki karakter onların yanında durmalı" };

/**
 * The layout check over the boxes the render wrote (`yerlesim.json`, ChunkedRender): each cut or overlapping box that
 * lasts becomes a quality finding with its time; for a Short, each moment a map's acting units stand outside the window
 * or at its edge too (MapFramingCheck, from the plan). Returns the number of faults, or undefined when the render wrote no
 * boxes: the framing faults are still reported, but a count without the boxes is no layout measure — it made the frames
 * "measured" (the vision model then no longer looks at cut edges) and the retouch round's fault count short.
 */
export async function layoutReview(input: { readonly file: string; readonly plan: Pick<V3RenderPlan, "fps" | "shots"> & Partial<Pick<V3RenderPlan, "width" | "height" | "stage">>; readonly council: CouncilLog; readonly faultsOut?: LayoutFault[] }): Promise<number | undefined> {
  const plan = input.plan;
  const framing = plan.width !== undefined && plan.height !== undefined ? mapFramingFaults({ ...plan, width: plan.width, height: plan.height }) : [];
  for (const x of framing) input.council.find({ beyin: "kalite", onem: "eksik", baslik: FRAMING_TITLE.baslik, ayrinti: `${x.shot}: ${x.ayrinti}`, oneri: FRAMING_TITLE.oneri, tur: "kod", yer: span(x.at, x.at) });
  const data = existsSync(input.file) ? (JSON.parse(await fs.readFile(input.file, "utf8")) as LayoutFile) : undefined;
  if (!data?.kareler.length) return undefined;
  const faults = layoutFaults(data, layoutSkip(input.plan));
  input.faultsOut?.push(...faults);
  for (const x of faults) input.council.find({ beyin: "kalite", onem: x.to - x.from >= MEASURED_FAULT_S ? "eksik" : "uyari", baslik: LAYOUT_TITLES[x.tur].baslik, ayrinti: x.ayrinti, oneri: LAYOUT_TITLES[x.tur].oneri, tur: "kod", yer: span(x.from, x.to) });
  return faults.length + framing.length;
}

/**
 * Text under the Shorts player's own controls (LayoutCheck.shortsUiFaults; owner, 27 Nov 2026, the quality standard):
 * each lasting one is a warning for the quality gate's subtitle-and-text area. Kept apart from layoutReview so the
 * retouch round's fault count is the one it always was. Undefined without the render's boxes or on a horizontal frame.
 */
export async function shortsUiReview(input: { readonly file: string; readonly plan: Pick<V3RenderPlan, "fps" | "shots">; readonly council: CouncilLog }): Promise<readonly LayoutFault[] | undefined> {
  const data = existsSync(input.file) ? (JSON.parse(await fs.readFile(input.file, "utf8")) as LayoutFile) : undefined;
  if (!data?.kareler.length || data.height <= data.width) return undefined;
  const faults = shortsUiFaults(data, layoutSkip(input.plan));
  for (const x of faults) input.council.find({ beyin: "kalite", onem: "uyari", baslik: "yazı Shorts arayüzünün altında", ayrinti: x.ayrinti, oneri: "yazıyı alt %20, üst %7 ve sağ buton sütunu dışına al (LayoutCheck.SHORTS_UI)", tur: "kod", yer: span(x.from, x.to) });
  return faults;
}

/** The pixel check over every frame of the finished video: dark bands, a moment of land painted as sea, a flash of black. */
export async function pixelReview(input: { readonly paths: Pick<V3Paths, "ffmpeg">; readonly video: string; readonly plan: Pick<V3RenderPlan, "fps" | "shots" | "width" | "height">; readonly council: CouncilLog }): Promise<number> {
  const frames = await scanVideo(input.paths.ffmpeg, input.video, { fps: input.plan.fps, width: input.plan.width, height: input.plan.height });
  const faults = pixelFaults(frames, pixelSkip(input.plan));
  for (const x of faults) input.council.find({ beyin: "kalite", onem: x.to - x.from >= MEASURED_FAULT_S ? "eksik" : "uyari", baslik: PIXEL_TITLES[x.tur].baslik, ayrinti: x.ayrinti, oneri: PIXEL_TITLES[x.tur].oneri, tur: "kod", yer: span(x.from, x.to) });
  // Pops, flicker and dark-tone compression banding are warnings only (never part of the count above).
  const skip = pixelSkip(input.plan);
  const cuts = plannedCuts(input.plan);
  for (const x of [...popFaults(frames, skip, cuts), ...flickerFaults(frames, skip, cuts), ...darkToneFaults(frames, skip, cuts)]) input.council.find({ beyin: "kalite", onem: "uyari", baslik: PIXEL_TITLES[x.tur].baslik, ayrinti: x.ayrinti, oneri: PIXEL_TITLES[x.tur].oneri, tur: "kod", yer: span(x.from, x.to) });
  return faults.length;
}

/** Lesson topics: `kare kusuru · <kind>` for a missed fault, `yanlış alarm · <kind>` for a fault that was none. */
export const MISSED = "kare kusuru";
export const FALSE_ALARM = "yanlış alarm";

/**
 * Teaches the quality brain one frame it judged wrongly (Claude's or the owner's check of a finished video): the frame
 * is kept as an example picture and the lesson written to its memory, so it is shown that frame the next time it
 * judges one of the same kind. `frame`: a JPEG already cut, or `video` + `saniye`. Returns false when already taught.
 */
export async function teachFrame(input: { readonly workRoot: string; readonly ffmpeg: string; readonly ad: string; readonly kind: FrameKind; readonly kusurlu: boolean; readonly metin: string; readonly bolum: string; readonly frame?: string; readonly video?: string; readonly saniye?: number; readonly category?: string }): Promise<boolean> {
  const dir = exampleDir(input.workRoot);
  const name = `${input.ad.replace(/[^a-z0-9-]+/gi, "-").slice(0, 60)}.jpg`;
  if ((await recall(input.workRoot, "kalite", { tur: "ders", limit: 10_000 })).some((l) => l.ornek === name)) return false;
  await fs.mkdir(dir, { recursive: true });
  if (input.frame) await fs.copyFile(input.frame, path.join(dir, name));
  else if (input.video && input.saniye !== undefined) await runChecked(input.ffmpeg, ["-v", "error", "-y", "-ss", input.saniye.toFixed(2), "-i", input.video, "-frames:v", "1", "-vf", "scale=960:-2", "-q:v", "4", path.join(dir, name)]);
  else throw new Error("teachFrame: frame ya da video + saniye gerekir");
  await remember(input.workRoot, { bolum: input.bolum, beyin: "kalite", tur: "ders", konu: `${input.kusurlu ? MISSED : FALSE_ALARM} · ${input.kind}`, metin: input.metin, ornek: name, ...(input.category ? { category: input.category } : {}) });
  return true;
}

/** The even spacing the quality review always used: from 2 s every `everyS` seconds, at most `max` frames, clear of the end. */
function evenTimes(durationS: number, max: number, everyS: number): number[] {
  const times: number[] = [];
  for (let t = 2; t < durationS - 0.5 && times.length < max; t += everyS) times.push(t);
  return times;
}

/** Frames closer than this to a chosen one show the same thing: not asked twice. */
const QUALITY_MIN_GAP_S = 1;

/** What a shot brings that earlier shots did not show: a character, a set (background) or a map view (the first time each appears). */
function shotNovelties(shot: V3RenderPlan["shots"][number], seen: Set<string>): { readonly fresh: boolean; readonly from: number } {
  const keys: string[] = [];
  for (const pf of shot.performers ?? []) keys.push(`c:${pf.castId}`);
  const bg = shot.background;
  if (shot.geoMap) keys.push(`m:${shot.geoMap.close ? "y" : "u"}:${shot.geoMap.land.length}:${shot.geoMap.land.slice(0, 48)}`);
  else if (bg) keys.push(bg.drawn ? `s:${bg.drawn.manzara}:${bg.drawn.zaman}:${bg.drawn.uslup}:${bg.drawn.tohum}` : `s:${bg.src}`);
  const fresh = keys.filter((k) => !seen.has(k));
  for (const k of keys) seen.add(k);
  // A character who steps in later in the shot is seen from his own first frame.
  const entering = (shot.performers ?? []).filter((pf) => fresh.includes(`c:${pf.castId}`));
  const from = entering.length ? Math.max(...entering.map((pf) => pf.visible?.from ?? 0)) : 0;
  return { fresh: fresh.length > 0, from };
}

/**
 * The moments the vision judge looks at, chosen from the plan (claude-animated-shorts comparison, 30 Nov 2026): the first
 * moment each character, set (background) and map view appears — once its transition has settled and the picture has
 * had a beat — because a puppet drawn wrong shows on the frame that introduces it, not every 6 seconds; then the same
 * count as even spacing gives, filled by even spacing (the farthest free moment first). Sorted, no two within a
 * second, none inside a transition, all inside the video. Without shots, or when nothing new appears, exactly the
 * old even sequence. The count never grows, so the GPU time and its temperature stop are as before.
 */
export function qualityTimes(plan: Pick<V3RenderPlan, "fps" | "shots">, durationS: number, max: number, everyS: number): number[] {
  const legacy = evenTimes(durationS, max, everyS);
  if (!plan.shots.length || !legacy.length) return legacy;
  const seen = new Set<string>();
  const fresh: number[] = [];
  const last = durationS - 0.5;
  for (const shot of plan.shots) {
    const n = shotNovelties(shot, seen);
    if (!n.fresh) continue;
    const start = shot.start / plan.fps;
    const settled = Math.max(transitionFrames(shot, plan.fps) / plan.fps + 0.4, (0.35 * shot.duration) / plan.fps, n.from / plan.fps + 0.3);
    const end = (shot.start + shot.duration) / plan.fps;
    const t = Math.round(Math.min(start + settled, end - 0.3, last) * 10) / 10;
    if (t >= 0.3 && t >= start && frameKindAt(plan, t) !== "gecis" && fresh.every((c) => Math.abs(c - t) >= QUALITY_MIN_GAP_S)) fresh.push(t);
  }
  if (!fresh.length) return legacy;
  // More introductions than frames: an even share of them, the first always kept.
  const chosen = fresh.length <= legacy.length ? fresh : Array.from({ length: legacy.length }, (_, i) => fresh[Math.round((i * (fresh.length - 1)) / Math.max(1, legacy.length - 1))]!);
  const free = (t: number) => frameKindAt(plan, t) !== "gecis" && chosen.every((c) => Math.abs(c - t) >= QUALITY_MIN_GAP_S);
  // Fill with the even grid first, then a one-second grid, always the free moment farthest from every chosen one.
  for (const pool of [legacy, Array.from({ length: Math.max(0, Math.floor(last - 2)) }, (_, i) => 2 + i)]) {
    while (chosen.length < legacy.length) {
      const open = pool.filter(free);
      if (!open.length) break;
      const gap = (t: number) => Math.min(...chosen.map((c) => Math.abs(c - t)));
      chosen.push(open.reduce((a, b) => (gap(b) > gap(a) ? b : a)));
    }
  }
  return [...new Set(chosen.map((t) => Math.round(t * 10) / 10))].sort((a, b) => a - b);
}

export async function qualityReview(input: {
  readonly paths: V3Paths;
  readonly video: string;
  readonly durationS: number;
  readonly donem: string;
  readonly judge: AIProvider;
  readonly council: CouncilLog;
  readonly log: (s: string) => void;
  readonly everyS?: number;
  readonly maxFrames?: number;
  /** The moments to look at (qualityTimes, from the plan); without it, even spacing every `everyS` seconds. */
  readonly times?: readonly number[];
  readonly rules?: readonly string[];
  readonly designed?: readonly DesignedWindow[];
  /** What is said when (seconds): the frame is also judged on whether it shows it. */
  readonly said?: readonly { readonly from: number; readonly to: number; readonly text: string }[];
  /** What the frame at a time shows (frameKindAt over the plan): asks that kind its questions and shows its examples. */
  readonly kindAt?: (t: number) => FrameKind | undefined;
  /** Also shows the frame's top and bottom edges at full size (EDGE_STRIPS_FILTER), where cut badges and names show. */
  readonly edges?: boolean;
  /**
   * Also shows the frames of the same kind it judged wrongly before (teachFrame). Off unless asked: with gemma4:12b the
   * Kosovo run of 26 Oct 2026 wrote the taught "Lazar's beard hangs like a bib" on four frames, one with no Lazar in it.
   */
  readonly examples?: boolean;
  /** The render's layout and pixel checks ran (layoutReview, pixelReview): the frames are asked only what needs an eye. */
  readonly measured?: boolean;
  /**
   * The told-but-unshown moments (a narrator line scored under SHOWING_BAR) as {t, said, score}, for the retouch round to act
   * on (ShowTold): until 4 Dec 2026 they were only findings, and nothing in the production read them.
   */
  readonly unshownOut?: { t: number; said: string; score: number }[];
}): Promise<{ checked: number; faulty: number; averageScore: number; showing?: number }> {
  const { paths, council } = input;
  const every = input.everyS ?? 6;
  const times = input.times ? [...input.times] : evenTimes(input.durationS, input.maxFrames ?? 18, every);
  await fs.mkdir(paths.asciiTemp, { recursive: true });
  // The brain's experience: frames it judged wrongly before, with what it got wrong (taught by teachFrame).
  const lessons = input.examples ? await recall(paths.workRoot, "kalite", { tur: "ders", limit: 10_000 }).catch(() => [] as Lesson[]) : [];
  let faulty = 0;
  let sum = 0;
  // Frames the judge answered: a frame that could not be cut or judged was a 0/10 in the mean (sum over every time).
  let judged = 0;
  const showing: number[] = [];
  for (const t of times) {
    const frame = path.join(paths.asciiTemp, `kalite-${Date.now()}-${Math.round(t * 10)}.jpg`);
    const strips = frame.replace(/\.jpg$/, "-kenar.jpg");
    try {
      await runChecked(paths.ffmpeg, ["-v", "error", "-y", "-ss", t.toFixed(2), "-i", input.video, "-frames:v", "1", "-vf", "scale=960:-2", "-q:v", "4", frame]);
      const designed = input.designed?.find((w) => t >= w.from && t <= w.to)?.what;
      const said = input.said?.find((s) => t >= s.from && t <= s.to)?.text;
      // The pointed questions of this kind of frame, and the frames of the same kind the brain judged wrongly before.
      const kind = input.kindAt?.(t);
      const examples = await frameExamples(lessons, exampleDir(paths.workRoot), kind);
      // The edge strips showed cut badges and names; measured, they are not needed.
      const edged = input.edges && !input.measured && kind !== "resim" ? (await runChecked(paths.ffmpeg, edgeStripArgs(input.video, t, strips)), (await fs.readFile(strips)).toString("base64")) : undefined;
      const v = await judgeFrame({ judge: input.judge, image: (await fs.readFile(frame)).toString("base64"), donem: input.donem, ...(input.rules ? { rules: input.rules } : {}), ...(designed ? { designed } : {}), ...(said ? { said } : {}), ...(kind ? { kind } : {}), examples, ...(edged ? { edges: edged } : {}), ...(input.measured ? { measured: true } : {}) });
      const score = v.puan;
      // An unreadable answer passes the frame (judgeFrame) but is no score for the mean either.
      if (!v.okunamadi) {
        sum += score;
        judged++;
      }
      // Does the picture show what is being said (owner, 22 Oct 2026: "the viewer must live the moment").
      if (said && v.anlati !== undefined) {
        const shown = v.anlati;
        showing.push(shown);
        if (shown < SHOWING_BAR) input.unshownOut?.push({ t, said, score: shown });
        if (shown < SHOWING_BAR) council.find({ beyin: "kurgu", onem: "uyari", baslik: "anlatılan ekranda görünmüyor", ayrinti: `"${said.slice(0, 120)}" söylenirken ekranda bu olmuyor`, oneri: "o satıra hareket ver: kalabalık/ordu yürüsün, karakter girsin/koşsun, haritada ordu yürüsün ya da fetih yayılsın", tur: "veri", yer: `${t.toFixed(0)}. sn (anlatım ${shown}/10)` });
      }
      const faults = v.sorunlar;
      if (score < QUALITY_BAR && faults.length) {
        faulty++;
        council.find({ beyin: "kalite", onem: score < 5 ? "eksik" : "uyari", baslik: "karede sorun", ayrinti: faults.join("; "), tur: "veri", yer: `${t.toFixed(0)}. sn (puan ${score}/10)` });
      }
    } catch (e) {
      input.log(`  kalite: ${t.toFixed(0)}. sn incelenemedi (${(e as Error).message.slice(0, 80)})`);
    } finally {
      await fs.rm(frame, { force: true });
      await fs.rm(strips, { force: true });
    }
  }
  return { checked: judged, faulty, averageScore: judged ? sum / judged : 0, ...(showing.length ? { showing: showing.reduce((a, b) => a + b, 0) / showing.length } : {}) };
}
