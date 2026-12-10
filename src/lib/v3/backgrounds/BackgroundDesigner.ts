import { createHash } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { hasSimilarLesson, recall, remember } from "../council/ExperienceMemory";
import type { Episode, EpisodeScene } from "../episode/EpisodeTypes";
import { MODERN_SHIPS_FROM } from "../episode/Period";
import { sideProcessEnv } from "../tts/Tts";
import { periodEndYear } from "./HistorySources";
import { freeGpuMemory, GPU_PAUSE_C, GPU_START_C, waitForCoolGpu } from "../util/Gpu";
import { PythonLineServer } from "../util/PythonLineServer";
import type { V3Paths } from "../V3Paths";

/**
 * Designs a scene's set when no period image exists: the script's description of the place as it looked in the
 * period (`arka_plan_sorgusu.tasarim`) goes to local SDXL in the house cartoon style. Every image is kept in an
 * append-only library (`<workRoot>/_kutuphane/setler/<hash>.png` + `.json`): the same design is never drawn twice
 * and an earlier image is never overwritten. Judging is the caller's job (the same vision judge, set mode).
 */
export const SDXL_MODEL_ID = "stabilityai/stable-diffusion-xl-base-1.0@462165984030";

/**
 * The house style, first in the prompt (CLIP reads 77 tokens; the place description goes to the second encoder in
 * full). The reference channel's look (owner, 20 Oct 2026): flat bright colours, clean dark outlines, simple shapes,
 * a plain sky — not a painting.
 */
const SET_STYLE = "flat 2D vector cartoon background, bold clean dark outlines, flat bright saturated colors, cel shading, simple geometric shapes, daytime, plain light blue sky, minimal detail, wide establishing shot, eye level, flat empty ground across the foreground, no people";

/** Things a period set must never show; the judge checks the picture as well. */
export const SET_NEGATIVE =
  "people, person, human, crowd, character, face, hands, text, letters, words, caption, signature, watermark, logo, frame, border, photograph, photorealistic, 3d render, sketch, pencil drawing, line art only, grayscale, monochrome, sepia, parchment, engraving, hatching, paper texture, painterly, brush strokes, oil painting, watercolor, impressionism, soft focus, bokeh, volumetric light, realistic lighting, anime, sunset, sunrise, dusk, twilight, night, orange sky, red sky, blurry, low quality, deformed, distorted perspective, cluttered foreground, objects in the foreground, modern buildings, skyscraper, apartment block, car, truck, road markings, asphalt, power lines, electric pole, street lamp, antenna, airplane, motorboat, ferry, steamship, plastic, neon";

export interface SetDesign {
  /** Style + place, for the first text encoder. */
  readonly prompt: string;
  /** The full place description with its period, for the second text encoder. */
  readonly prompt2: string;
  readonly negative: string;
}

/**
 * Buildings a set of this period must not show although models like to draw them into any "old town" (the Rubicon
 * pilot's 49 BC street had church towers): religious buildings of later eras.
 */
export function periodNegatives(donem: string): string[] {
  const year = periodEndYear(donem);
  if (year === undefined) return [];
  const out: string[] = [];
  if (year < 400) out.push("church, bell tower, steeple, cross, gothic cathedral, medieval town, castle, castle keep, turrets, conical tower roofs, medieval fortress");
  if (year < 630) out.push("minaret, mosque, onion dome");
  // The Taranto Short (11 Nov 2026) got a burning square-rigger and a masted, yard-hung battleship for 1940, the
  // Gallipoli video a sailing-ship Nusret for 1915 — and the judge passed them 10/10 for the period.
  if (year >= MODERN_SHIPS_FROM) out.push("sailing ship, tall ship, sails, square-rigged, masts with yards, rigging, galleon, wooden warship");
  return out;
}

export { MODERN_SHIPS_FROM };

const SHIP_WORDS = /\b(ships?|fleets?|navy|naval|battleships?|cruisers?|destroyers?|carriers?|warships?|harbou?rs?|torpedo(?:es)?|vessels?|boats?|submarines?|minelayers?)\b/i;

/**
 * How the ships of a moment look, for the second encoder: SDXL paints any "warship" of a history painting as a
 * sailing ship. Only for a moment that names ships, from MODERN_SHIPS_FROM on.
 */
export function periodShipLook(text: string, donem: string): string | undefined {
  const year = periodEndYear(donem);
  if (year === undefined || year < MODERN_SHIPS_FROM || !SHIP_WORDS.test(text)) return undefined;
  return `The ships of ${donem} are grey steel warships and steamers with funnels, smoke and gun turrets — no sails, no rigging, no wooden hulls.`;
}

/** From this year on every navy dresses apart from its army: dark blue or white, not the army's field colours. */
export const NAVY_UNIFORMS_FROM = 1850;

const NAVY_PEOPLE = /\b(admirals?|commodores?|naval (?:officers?|staff|command(?:ers?)?|aviators?|pilots?)|navy (?:officers?|staff|command(?:ers?)?|pilots?)|sailors?|seamen|fleet command(?:ers?)?)\b/i;

/**
 * How the navy's people of a moment dress, for the second encoder: the Taranto Short (11 Nov 2026) painted "Japanese
 * admirals studying the raid" in army khaki with field caps — naval officers wore dark navy blue or white. Only for a
 * moment that names navy people, from NAVY_UNIFORMS_FROM on.
 */
export function periodNavyLook(text: string, donem: string): string | undefined {
  const year = periodEndYear(donem);
  if (year === undefined || year < NAVY_UNIFORMS_FROM || !NAVY_PEOPLE.test(text)) return undefined;
  return `The admirals, naval officers and sailors of ${donem} wear navy uniforms — dark navy-blue or white, with peaked naval caps — never army khaki, olive or field-grey.`;
}

/**
 * What the buildings of an ancient period look like, for the second encoder: SDXL draws any "walled hilltop town with
 * stone towers" as a medieval castle town (the Rubicon's Corfinium, 49 BC: five drawings, five castles, crosses on two,
 * 21 Oct 2026). Undefined from 400 AD on.
 */
export function periodLook(donem: string): string | undefined {
  const year = periodEndYear(donem);
  if (year === undefined || year >= 400) return undefined;
  return `Ancient-world buildings as they were in ${donem}: low houses with flat or terracotta-tiled roofs, plain square stone walls and gates.`;
}

/** Words that make an image model draw a later era (castle towns, churches) into a set. */
const LATER_ERA_WORDS = /\b(towers?|castles?|fortress(?:es)?|keeps?|battlements?|turrets?|churche?s?|spires?|steeples?|cathedrals?|medieval)\b/i;

/**
 * The setting brain rewrites a set description whose drawings came out from a later era. SDXL drew the Rubicon's
 * "walled hilltop town with stone towers" (49 BC) as a medieval castle town nine times out of nine; "a small ancient
 * Italic hill town: whitewashed stone houses with terracotta tile roofs, a low wall of large fitted stones with a simple
 * arched gate…" gave ancient villages, while only dropping "towers" did not (21 Oct 2026).
 */
export function periodRewritePrompt(place: string, mekan: string, donem: string, reasons: readonly string[], examples: readonly string[] = [], laterEra = true): string {
  const why = laterEra ? `Its drawings came out from a later era: ${reasons.slice(0, 4).join("; ") || "later-era buildings"}.` : `The history judge rejected its drawings: ${reasons.slice(0, 4).join("; ") || "they did not show the place"}.`;
  const shown = examples.length ? `\nDescriptions of similar places whose drawings the judge passed before — follow their kind of concrete detail, not their place:\n${examples.slice(0, MAX_SET_EXAMPLES).map((e) => `- "${e}"`).join("\n")}` : "";
  return `An image model draws flat cartoon backgrounds for a history show. It must draw this place as it looked in ${donem}: "${place}" (${mekan}).
${why}${shown}
Rewrite the description in English, at most 45 words: name concrete things of ${donem} at this place (the typical houses, roofs, walls and gates, public buildings, landscape, season) and keep what the scene needs. Do not use words that make image models draw later eras: tower, castle, fortress, keep, battlements, turret, church, spire, steeple, cathedral, medieval.
Return ONLY JSON: {"tasarim": "<the new description>"}`;
}

/** The rewritten description, or undefined when the answer is unreadable, too short or long, or names a later era again. */
export function readPeriodRewrite(content: string): string | undefined {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    const text = String((JSON.parse(content.slice(start, end + 1)) as { tasarim?: unknown }).tasarim ?? "").replace(/\s+/g, " ").trim();
    return text.length >= 20 && text.length <= 400 && !LATER_ERA_WORDS.test(text) ? text : undefined;
  } catch {
    return undefined;
  }
}

/** How many worked examples the setting brain is shown at once. */
export const MAX_SET_EXAMPLES = 3;

/**
 * Concrete examples for the setting brain (the Taranto Short's proposal, approved 12 Nov 2026: "give the designer
 * concrete examples so sets stop falling under the judge's bar"). Until now it only heard why similar sets had failed
 * (`ders`); a description whose drawing the judge passed is now kept as its worked example ("ilac", ise_yaradi) under
 * the place and period, once. Returns whether it was written.
 */
export async function rememberSetExample(workRoot: string, bolum: string, konu: string, place: string): Promise<boolean> {
  const text = place.replace(/\s+/g, " ").trim();
  if (text.length < 20 || (await hasSimilarLesson(workRoot, "ortam", text, 0.9, (l) => l.tur === "ilac"))) return false;
  await remember(workRoot, { bolum, beyin: "ortam", tur: "ilac", sonuc: "ise_yaradi", konu, metin: text });
  return true;
}

/** The worked examples closest to a place and period, the place's own description left out. */
export async function setExamples(workRoot: string, konu: string, place: string): Promise<string[]> {
  const own = place.replace(/\s+/g, " ").trim();
  const found = await recall(workRoot, "ortam", { konu, tur: "ilac", limit: MAX_SET_EXAMPLES + 1, filter: (l) => l.sonuc === "ise_yaradi" });
  return found.map((l) => l.metin).filter((m) => m !== own).slice(0, MAX_SET_EXAMPLES);
}

/**
 * Whether a failing set's description is rewritten before the second round: always when its drawings came out from a
 * later era (period ≤ 3), and also when they missed the subject while worked examples of similar places exist.
 */
export function setRewriteKind(failed: readonly { readonly donem?: number }[], examples: number): "donem" | "ornek" | undefined {
  if (!failed.length) return undefined;
  if (failed.some((v) => (v.donem ?? 10) <= 3)) return "donem";
  return examples > 0 ? "ornek" : undefined;
}

/**
 * The ancient wording that worked when the setting brain's rewrite is refused twice (it repeats a castle word): the
 * Corfinium trial's "small ancient Italic hill town: whitewashed stone houses with terracotta tile roofs, a low wall of
 * large fitted stones with a simple arched gate" gave ancient villages. Undefined from 400 AD on.
 */
export function ancientPlace(mekan: string, donem: string): string | undefined {
  return periodLook(donem) ? `A small ancient town at ${mekan} in ${donem}: low stone houses with terracotta tile roofs, a low wall of large fitted stones with a simple arched gate.` : undefined;
}

/** The last resort when every drawing of a place showed a later era: its countryside, with no buildings to get wrong. */
export function landscapeOnly(mekan: string, donem: string): string {
  return `The open countryside near ${mekan} in ${donem}: green hills, a dirt road, a few trees, distant mountains.`;
}

/** What the landscape-only set must not show (SDXL reads "no buildings" as buildings, so they go to the negative). */
export const LANDSCAPE_NEGATIVE = ["buildings, houses, town, village, castle, tower, walls"];

/**
 * The scene's set description (script-written, else built from the place fields) as an SDXL prompt pair. `avoid`:
 * why the judge rejected similar sets before (the setting brain's experience memory), told to the second encoder.
 */
/**
 * 2D matte-painting depth-plane composition principles (Ortam brain proposal, owner-approved 10 Dec 2026: "integrate
 * matte painting principles into backgrounds"). Stage sets keep the flat 2D cel-outlined house style (no smooth
 * gradients or painterly blur) while separating foreground stage floor, midground architecture and distant horizon;
 * painted historical moments use classic foreground framing, lit midground subject and atmospheric aerial depth.
 */
export const MATTE_SET_PLANES =
  "Composed in three clear 2D matte-painting depth planes: an open unobstructed foreground stage floor where actors stand, a distinct midground architectural or landscape focal plane, and a receding distant background horizon plane separated by lighter flat colour values.";

export const MATTE_MOMENT_PLANES =
  "Matte-painting depth composition with foreground framing, a clear lit midground focal plane for the main subject, and atmospheric aerial depth separating the distant horizon.";

export function designFor(scene: EpisodeScene, episode: Pick<Episode, "donem">, extraNegative: readonly string[] = [], avoid: readonly string[] = []): SetDesign {
  const q = scene.arka_plan_sorgusu;
  const place = (q.tasarim?.trim() || `${scene.mekan}; ${q.en}`).replace(/\s+/g, " ");
  return {
    prompt: `${SET_STYLE}, ${place}`,
    prompt2: `${place}. Historically accurate for ${episode.donem}.${periodLook(episode.donem) ? ` ${periodLook(episode.donem)}` : ""} ${MATTE_SET_PLANES} Flat cartoon background illustration with clean outlines and bright flat colors, in daylight under a plain light blue sky (unless the place is indoors or the scene is at night), without people.${avoid.length ? ` Avoid what failed before: ${avoid.join("; ")}.` : ""}`,
    negative: [SET_NEGATIVE, ...periodNegatives(episode.donem), ...extraNegative].join(", "),
  };
}

/**
 * A designed picture of the moment (owner, 23 Oct 2026: "when no period picture is found, make that moment's picture";
 * DFT Tarih's Odysseus is told in such paintings): a history painting, never a photo-real image (owner, 21 Oct 2026: no
 * photo-real AI pictures), shown with a "designed" source plate.
 */
const MOMENT_STYLE = "historical oil painting, dramatic light, rich colours, cinematic composition";

export const MOMENT_NEGATIVE =
  "text, letters, words, caption, signature, watermark, logo, frame, border, photograph, photorealistic, photo, 3d render, cgi, anime, cartoon, comic, flat vector, modern buildings, skyscraper, car, truck, asphalt, power lines, plastic, neon, deformed hands, extra fingers, extra limbs, distorted faces, duplicated people, blurry, low quality, cropped";

/** What to paint when the script gave no `an`: the searched subject and what is said over it. */
export function momentText(an: string | undefined, en: string, narration: string): string {
  return (an?.trim() || `${en}. ${narration}`).replace(/\s+/g, " ").slice(0, 600);
}

/**
 * The moment comes first and the style after (unlike a set): the first encoder reads only 77 tokens, and with the style
 * first the Trojan Horse trial (23 Oct 2026) painted warriors round a bronze drum — the subject fell off the end.
 */
export function momentDesign(text: string, episode: Pick<Episode, "donem">): SetDesign {
  // The first encoder reads only 77 tokens: a steel-ship moment says so at the very start, before "history painting"
  // pulls SDXL to square-riggers (Guadalcanal, 12 Nov 2026: the ship look sat only in the second prompt).
  const steel = periodShipLook(text, episode.donem) ? "Grey steel warships with funnels and gun turrets, no sails: " : "";
  return {
    prompt: `${steel}${text}, ${MOMENT_STYLE}`,
    prompt2: `${text}. A history painting of this very moment as it happened in ${episode.donem}: the people, clothes, arms, buildings, ships and landscape of the period, nothing from a later age. ${MATTE_MOMENT_PLANES}${periodLook(episode.donem) ? ` ${periodLook(episode.donem)}` : ""}${periodShipLook(text, episode.donem) ? ` ${periodShipLook(text, episode.donem)}` : ""}${periodNavyLook(text, episode.donem) ? ` ${periodNavyLook(text, episode.donem)}` : ""}`,
    negative: [MOMENT_NEGATIVE, ...periodNegatives(episode.donem)].join(", "),
  };
}

export interface DesignedSet {
  readonly file: string;
  readonly seed: number;
  readonly design: SetDesign;
  readonly cached: boolean;
}

export class BackgroundDesigner {
  private server?: PythonLineServer;
  readonly libraryDir: string;

  /** `library`: the library folder — "setler" for sets, "anlar" for designed pictures of a moment. */
  constructor(private readonly paths: V3Paths, private readonly log: (s: string) => void = () => {}, library: "setler" | "anlar" = "setler") {
    this.libraryDir = path.join(paths.workRoot, "_kutuphane", library);
  }

  /** Library file of a design + seed (exists only once drawn). */
  fileFor(design: SetDesign, seed: number): string {
    const key = createHash("sha256").update(JSON.stringify({ v: 1, model: SDXL_MODEL_ID, ...design, seed, steps: 30, size: [1344, 768, 1920, 1080] })).digest("hex").slice(0, 24);
    return path.join(this.libraryDir, `${key}.png`);
  }

  async draw(design: SetDesign, seed: number, tags: Readonly<Record<string, string>> = {}): Promise<DesignedSet> {
    const file = this.fileFor(design, seed);
    if (existsSync(file)) return { file, seed, design, cached: true };
    if (!existsSync(this.paths.sdxlModel)) throw new Error(`V3_SDXL_MODEL_MISSING: ${this.paths.sdxlModel}`);
    await fs.mkdir(this.libraryDir, { recursive: true });
    await fs.mkdir(this.paths.asciiTemp, { recursive: true });
    if (!this.server) {
      // The 12 GB card holds one big model: Ollama (the judge, AYAS chat) is unloaded first.
      await freeGpuMemory(10_500, this.log);
      this.server = new PythonLineServer({
        python: this.paths.genPython,
        script: path.join(this.paths.repoRoot, "scripts", "v3", "sdxl_server.py"),
        env: { ...sideProcessEnv(this.paths), ATOLYE_V3_SDXL_MODEL: this.paths.sdxlModel, PYTORCH_CUDA_ALLOC_CONF: "expandable_segments:True" },
        label: "SDXL",
        startTimeoutMs: 15 * 60_000,
        // The card rests between steps while it is hot (owner rule), so one drawing may take long.
        requestTimeoutMs: 30 * 60_000,
        log: this.log,
      });
    }
    await waitForCoolGpu(this.log);
    const tmp = path.join(this.paths.asciiTemp, `set-${path.basename(file)}`);
    const r = await this.server.request({ prompt: design.prompt, prompt_2: design.prompt2, negative: design.negative, seed, out: tmp, steps: 30, width: 1344, height: 768, final_width: 1920, final_height: 1080, pace: 0.2, max_temp: GPU_PAUSE_C, resume_below: GPU_START_C });
    if (!r.ok) throw new Error(`V3_SDXL_FAILED: ${r.error ?? "bilinmeyen hata"}`);
    // Append-only: copy, never overwrite (another run may have drawn the same design meanwhile).
    if (!existsSync(file)) await fs.copyFile(tmp, file);
    await fs.rm(tmp, { force: true });
    const meta = { model: SDXL_MODEL_ID, seed, ...design, tags, seconds: r.seconds, peakVramGb: r.peak_vram_gb, created: new Date().toISOString(), license: "CreativeML Open RAIL++-M (generated image)", paidCalls: 0 };
    const metaFile = file.replace(/\.png$/, ".json");
    if (!existsSync(metaFile)) await fs.writeFile(metaFile, `${JSON.stringify(meta, null, 2)}\n`);
    this.log(`  set çizildi (${r.seconds} sn, tohum ${seed}): ${path.basename(file)}`);
    return { file, seed, design, cached: false };
  }

  /** Ends the SDXL process so the vision judge gets the card back. */
  async close(): Promise<void> {
    await this.server?.close();
    this.server = undefined;
  }
}
