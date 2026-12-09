/**
 * V3 smoke: music bed planning, effect cues and sample placement for the mix. Pure (no FFmpeg run).
 * Run: npx tsx scripts/smoke-v3-mix.ts
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { MusicMood, MusicTrack } from "../src/lib/audio/music/MusicLibrary";
import { type Episode, SFX_IDS } from "../src/lib/v3/episode/EpisodeTypes";
import { brokenStretches, CLEAN_LOWPASS_HZ, cleanupFilter, declickClip, fadeClipEdges, heldTones, HORN_LOW_HZ, HORN_MIN_S, HORN_SHARE, hornProblems, LINE_PROMINENCE_DB, MAX_NOTCHES, ticks, whineLine, whineLines } from "../src/lib/v3/mix/AudioQuality";
import { armsOf } from "../src/lib/v3/episode/Period";
import { shellOutcome, TORPEDO_EVERY_S, TORPEDO_RUN_S } from "../remotion-v3/src/scene/mapEffects";
import { fitLossDelaysS, LOSS_TAIL_S, unitLossDelaysS } from "../src/lib/v3/maps/MapBuilder";
import { readWavPcm16 } from "../src/lib/v3/lipsync/LipSync";
import { BATTLE_LUFS, BED_RATES, battleCredit, battleEvents, battleLibrary, battleWindows, splitHits, VOLLEY_SHOTS, VOLLEY_SPREAD_S, windowGain } from "../src/lib/v3/mix/BattleBed";
import { AMBIENCE_FADE_S, AMBIENCE_LUFS, ambienceChain, BED_TRIM_MAX_DB, bedMarginImproved, bedTrimDb, ambienceRuns, FADE_CURVE, LOOP_SEAM_S, loopSeamFilter, BATTLE_DUCK_RATIO, DUCK_ATTACK_MS, EFFECT_DUCK_RATIO, EFFECT_DUCK_THRESHOLD, EFFECT_LINE_MIN_HZ, MAX_SCENES_PER_TRACK, mixGraph, placeSamples, planMusic, SAMPLE_RATE, SFX_CATEGORY, sceneMusicMood, sfxCues, sfxLibraryFile, sfxLibraryFiles, SHOT_EVERY_S, SHOT_FLIGHT_S, flakCues, vehicleFireCues, verifiedMusicTracks, writerMusicMood, HOOK_STING, CUT_IMPACT, SFX_LEAD_S, SPEECH_COMPRESS, speechCompressFilter } from "../src/lib/v3/mix/Mixer";
import { musicLicenseProblem } from "../src/lib/v3/backgrounds/LicenseFilter";
import { composeBeds, composedTrack, compositionCaption, compositionKey, HORN_WORDS, longerRequest, MIN_PIECE_REQUEST_S, periodInstruments, PIECE_PAUSE_KEEP_S, pieceProblems, pieceShapeFilter, TURBO_SHIFT } from "../src/lib/v3/mix/MusicComposer";
import { ambiencePrompt, designSounds, eraOf, HIT_SECONDS, IMPACT, impactProblems, MAX_AMBIENCE_PLACES, MIN_ONSET_CONTRAST_DB, onsetContrastDb, PERCUSSIVE, periodHitRequest, periodSfxPrompt, repeatFilter, SfxDesigner, SFX_SEED_TRIES, soundKey, type SoundOutcome, soundProblems, type SoundRequest } from "../src/lib/v3/mix/SfxDesigner";
import type { V3Paths } from "../src/lib/v3/V3Paths";
import { parseSsmlNarration, splitDirections } from "../src/lib/v3/tts/StageDirections";
import { STUCK_MAX_S, stuckSeconds, voiceCredit } from "../src/lib/v3/tts/Tts";
import { chooseEngine, REFERENCE_TEXT, voxcpmDescription, voxcpmLanguages, voxcpmText } from "../src/lib/v3/tts/Voxcpm";
import type { EpisodeTimeline } from "../src/lib/v3/timeline/Timeline";

let scenarios = 0;
/** The older scenarios below describe a normal video: no Short's hook sting or cut impacts (those have their own scenarios). */
const LONG = { film: false } as const;
async function scenario(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
}

const track = (mood: MusicMood, name: string, priority = 20): MusicTrack => ({ mood, absolutePath: `/m/${mood}/${name}.mp3`, fileName: `${name}.mp3`, title: name, source: null, sourceUrl: null, license: "CC-BY-4.0", attribution: `"${name}" Kevin MacLeod`, priority });
const LIB: Record<string, MusicTrack[]> = {
  comedic: [track("comedic", "duck"), track("comedic", "monkeys"), track("comedic", "snitch")],
  tense: [track("tense", "hitman"), track("tense", "atolye-bed", 10)],
  epic: [track("epic", "armies")],
};
const tracksFor = (m: MusicMood) => LIB[m] ?? [];

async function main() {
  await scenario("A same-mood scenes share one bed; a mood change starts another", () => {
    const scenes = [
      { start: 0, end: 10, mood: "comedic" as const },
      { start: 10, end: 20, mood: "comedic" as const },
      { start: 20, end: 35, mood: "tense" as const },
      { start: 35, end: 50, mood: "epic" as const },
    ];
    const plan = planMusic(scenes, tracksFor, "fatih");
    assert.deepEqual(plan.map((p) => [p.mood, p.start, p.end, p.scenes.length]), [["comedic", 0, 20, 2], ["tense", 20, 35, 1], ["epic", 35, 50, 1]]);
    // Curated priority wins: the library's own lower-priority bed is not picked while a higher one exists.
    assert.equal(plan[1]!.track.fileName, "hitman.mp3");
  });

  await scenario("B a long run of one mood hands over to another track, never the same one twice in a row", () => {
    const scenes = Array.from({ length: 7 }, (_, i) => ({ start: i * 10, end: i * 10 + 10, mood: "comedic" as const }));
    const plan = planMusic(scenes, tracksFor, "x");
    assert.deepEqual(plan.map((p) => p.scenes.length), [MAX_SCENES_PER_TRACK, MAX_SCENES_PER_TRACK, 1]);
    for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i]!.track.absolutePath, plan[i - 1]!.track.absolutePath);
  });

  await scenario("B2 a chapter card opens a new bed even when the mood stays the same", () => {
    const scenes = [
      { start: 0, end: 10, mood: "comedic" as const, chapter: 1 },
      { start: 10, end: 20, mood: "comedic" as const, chapter: 1 },
      { start: 20, end: 30, mood: "comedic" as const, chapter: 2 },
      { start: 30, end: 40, mood: "comedic" as const, chapter: 2 },
    ];
    const plan = planMusic(scenes, tracksFor, "x");
    assert.deepEqual(plan.map((p) => [p.start, p.end]), [[0, 20], [20, 40]]);
    assert.notEqual(plan[1]!.track.absolutePath, plan[0]!.track.absolutePath, "the new chapter gets another track");
    assert.deepEqual(planMusic(scenes.map((s) => ({ start: s.start, end: s.end, mood: s.mood })), tracksFor, "x").map((p) => p.scenes.length), [MAX_SCENES_PER_TRACK, 1], "no chapters: as before");
  });

  await scenario("C a mood with no track gets no bed (silence beats a wrong mood)", () => {
    assert.equal(planMusic([{ start: 0, end: 10, mood: "calm" }], tracksFor).length, 0);
  });

  await scenario("D scene moods map onto library moods; a free text falls back through MusicLibrary", () => {
    assert.equal(sceneMusicMood("komik"), "comedic");
    assert.equal(sceneMusicMood("zafer"), "epic");
    assert.equal(sceneMusicMood(undefined, "gergin bir an"), "tense");
  });

  await scenario("E effects: the script's own at the line start, a whoosh into non-cut scenes, a pop on a surprise jump", () => {
    const ep = {
      sahneler: [
        { id: "s1", gecis: "kes", satirlar: [{ karakter: "a", metin: "x", duygu: "notr", sfx: "davul" }] },
        { id: "s2", gecis: "murekkep", satirlar: [{ karakter: "a", metin: "y", duygu: "saskin", jest: "sasir" }, { karakter: "a", metin: "z", duygu: "notr" }] },
      ],
    } as unknown as Episode;
    const tl = {
      duration: 10,
      scenes: [{ sceneIndex: 0, start: 0, end: 4 }, { sceneIndex: 1, start: 4, end: 10 }],
      lines: [
        { sceneIndex: 0, lineIndex: 0, start: 0.3, end: 2 },
        { sceneIndex: 1, lineIndex: 0, start: 4.3, end: 6 },
        { sceneIndex: 1, lineIndex: 1, start: 6.3, end: 8 },
      ],
    } as unknown as EpisodeTimeline;
    assert.deepEqual(sfxCues(ep, tl, LONG).map((c) => [c.id, Math.round(c.t * 100) / 100]), [["davul", 0], ["whoosh", 3.88], ["pop", 4.3], ["basari", 6.3]]);
  });

  await scenario("E2 automatic effects: a thud under a word card, steps on an entrance, a whoosh on a run, a boing on a question", () => {
    const ep = {
      sahneler: [
        {
          id: "s1",
          gecis: "kes",
          yazi_karti: [{ metin: "WRONG", stil: "kelime", satir: 1 }, { metin: "Rome, 49 BC", stil: "yer_tarih" }],
          satirlar: [
            { karakter: "a", metin: "x", duygu: "notr", hareket: "gir" },
            { karakter: "a", metin: "y", duygu: "notr", hareket: "kos", sfx: "para" },
            { karakter: "b", metin: "z?", duygu: "saskin", efekt: "soru" },
          ],
        },
        { id: "s2", gecis: "kes", satirlar: [{ karakter: "a", metin: "w", duygu: "notr", hareket: "kos" }, { karakter: "anlatici", metin: "Subscribe!", duygu: "mutlu" }] },
      ],
    } as unknown as Episode;
    const tl = {
      duration: 12,
      scenes: [{ sceneIndex: 0, start: 0, end: 6 }, { sceneIndex: 1, start: 6, end: 12 }],
      lines: [
        { sceneIndex: 0, lineIndex: 0, start: 0.2, end: 1.5 },
        { sceneIndex: 0, lineIndex: 1, start: 2, end: 3.5 },
        { sceneIndex: 0, lineIndex: 2, start: 4, end: 5.5 },
        { sceneIndex: 1, lineIndex: 0, start: 6.2, end: 8 },
        { sceneIndex: 1, lineIndex: 1, start: 8.5, end: 11 },
      ],
    } as unknown as EpisodeTimeline;
    assert.deepEqual(sfxCues(ep, tl, LONG).map((c) => [c.id, c.t]), [["adim", 0.2], ["para", 1.7], ["dusus", 2], ["boing", 4], ["whoosh", 6.2], ["basari", 8.5]]);
    // Owner, 22 Oct 2026 (no meaningless sound): what happens is heard — the legion's march and the water as it wades
    // in, Caesar's splash into the Rubicon, a drum as an army sets off on the map, swords where a battle flashes.
    const rubicon = {
      donem: "49 BC",
      sahneler: [
        { id: "m", satirlar: [{ karakter: "anlatici", metin: "x", duygu: "notr" }, { karakter: "anlatici", metin: "y", duygu: "notr" }], harita: { merkez: [12, 43], genislik_km: 900, ordular: [{ ad: "Caesar", konum: [12, 44], renk: "#c0392b", yol: [[12, 42]], yol_satir: 1 }], savaslar: [{ ad: "Corfinium", konum: [13.8, 42.1], satir: 1 }] } },
        { id: "k", ortam: { zaman: "gece", manzara: "nehir_gecidi", uslup: "roma", nehir: [0.46, 0.9] }, kalabalik: [{ ad: "Legio", duzen: "ordu", hareket: { tur: "yuru", satir: 1 } }], satirlar: [{ karakter: "a", metin: "Forward!", duygu: "kararli", hareket: "yuru", hedef: 0.72 }, { karakter: "b", metin: "Right behind you!", duygu: "korkmus" }, { karakter: "anlatici", metin: "z", duygu: "notr" }] },
      ],
    } as unknown as Episode;
    const tl2 = {
      duration: 12,
      scenes: [{ sceneIndex: 0, start: 0, end: 4 }, { sceneIndex: 1, start: 4, end: 12 }],
      lines: [
        { sceneIndex: 0, lineIndex: 0, start: 0, end: 2 },
        { sceneIndex: 0, lineIndex: 1, start: 2, end: 4 },
        { sceneIndex: 1, lineIndex: 0, start: 4, end: 6 },
        { sceneIndex: 1, lineIndex: 1, start: 6, end: 8 },
        { sceneIndex: 1, lineIndex: 2, start: 8, end: 11 },
      ],
    } as unknown as EpisodeTimeline;
    assert.deepEqual(sfxCues(rubicon, tl2, LONG).map((c) => [c.id, Math.round(c.t * 10) / 10]), [["davul", 2.1], ["kilic", 2.2], ["adim", 4], ["su", 4.9], ["adim", 6.2], ["su", 7.6], ["basari", 8]]);
    // 1453 on the map: the battle has cannon fire too, the fleet sets out with the sea, the guns are heard as they
    // pound; the tokens' fight is swords as they meet and with every token that falls (owner: "swords in the back").
    const siege = {
      donem: "1453",
      sahneler: [
        {
          ...rubicon.sahneler[0]!,
          harita: {
            merkez: [28.9, 41],
            genislik_km: 520,
            savaslar: [{ ad: "Walls", konum: [28.92, 41.02], satir: 1 }],
            birlikler: [{ taraf: "B", renk: "#7a3fa0", amblem: "kartal", sayi: 3, yerler: [{ satir: 0, kume: [28.94, 41.02] }, { satir: 1, kume: [28.94, 41.02], kayip: 1 }] }],
            araclar: [
              { tur: "gemi", renk: "#c0392b", konum: [28.5, 40.8], satir: 0, yol: [[28.8, 40.9]] },
              { tur: "top", renk: "#c0392b", konum: [28.86, 41.05], satir: 1, hedef: [28.92, 41.02] },
            ],
          },
        },
      ],
    } as unknown as Episode;
    const tlSiege = { duration: 4, scenes: [{ sceneIndex: 0, start: 0, end: 4 }], lines: [{ sceneIndex: 0, lineIndex: 0, start: 0, end: 2 }, { sceneIndex: 0, lineIndex: 1, start: 2, end: 4 }] } as unknown as EpisodeTimeline;
    // The token lost on the last line falls inside the 4-second scene (owner, 12 Nov 2026: Cannae's falls came after the
    // cut): its sword, 2.4 s in, used to ring at 4.4 s, after the scene; pressed in, it joins the battle's opening clash.
    assert.deepEqual(sfxCues(siege, tlSiege, LONG).map((c) => [c.id, Math.round(c.t * 10) / 10]), [["dalga", 0.2], ["basari", 2], ["kilic", 2.2], ["top_atisi", 2.3], ["su", 3.1], ["top_atisi", 3.4], ["kilic", 3.4]]);
    // The losses keep their pace when they fit the scene and are pressed together when they do not, always ending before it.
    assert.deepEqual(fitLossDelaysS([2.4, 3.4], 10), [2.4, 3.4], "room enough: as before");
    assert.deepEqual(fitLossDelaysS([2.4, 3.4], undefined), [2.4, 3.4]);
    const pressed = fitLossDelaysS(unitLossDelaysS(5), 3);
    assert.equal(pressed.length, 5);
    assert.ok(pressed.every((d, i) => i === 0 || d > pressed[i - 1]!), "still one after another");
    assert.ok(pressed[4]! <= 3 - LOSS_TAIL_S + 1e-9, `the last falls before the cut: ${pressed[4]}`);
    assert.ok(!sfxCues({ ...siege, donem: "MÖ 49" } as Episode, tlSiege, LONG).some((c) => c.id === "top_atisi"), "no cannon before gunpowder");
    // A 20th-century battle has no swords: the marker and a falling token are shells.
    const somme = sfxCues({ ...siege, donem: "1916" } as Episode, tlSiege, LONG);
    assert.ok(!somme.some((c) => c.id === "kilic") && somme.some((c) => c.id === "top_atisi"), JSON.stringify(somme));
    // A fleet broken (the Belgrade trial): each ship lost splashes down at the tokens' pace; a lost gun is a blast.
    const sunk = { ...siege, sahneler: [{ ...siege.sahneler[0]!, harita: { merkez: [20.45, 44.82], genislik_km: 20, araclar: [{ tur: "gemi", renk: "#c0392b", sayi: 4, konum: [20.44, 44.83], satir: 0, kayip: 2, kayip_satir: 1 }, { tur: "top", renk: "#c0392b", konum: [20.43, 44.81], satir: 0, kayip: 1, kayip_satir: 1 }] } }] } as unknown as Episode;
    assert.deepEqual(sfxCues(sunk, tlSiege, LONG).filter((c) => c.id === "su" || c.id === "top_atisi").map((c) => [c.id, Math.round(c.t * 10) / 10]), [["su", 4.4], ["top_atisi", 4.4], ["su", 5.4]]);
    // In a living set a run is feet, not a cartoon whoosh; the same effect twice within a second is one.
    const run = { sahneler: [{ ...rubicon.sahneler[1]!, kalabalik: [], satirlar: [{ karakter: "a", metin: "Run!", duygu: "korkmus", hareket: "kos" }, { karakter: "b", metin: "Wait!", duygu: "korkmus", hareket: "yuru" }, { karakter: "anlatici", metin: "z", duygu: "notr" }] }] } as unknown as Episode;
    const tl3 = { ...tl2, scenes: [{ sceneIndex: 0, start: 0, end: 8 }], lines: [{ sceneIndex: 0, lineIndex: 0, start: 0, end: 0.6 }, { sceneIndex: 0, lineIndex: 1, start: 0.5, end: 3 }, { sceneIndex: 0, lineIndex: 2, start: 3, end: 6 }] } as unknown as EpisodeTimeline;
    assert.deepEqual(sfxCues(run, tl3, LONG).map((c) => c.id), ["adim", "basari"], "running feet, and the walk 0.5 s later does not double them");
    // Foley sync (7 Dec 2026): a character walking off stage (`cik`) has footsteps as one walking in does; a line that
    // stays put and a writer's own effect are not touched.
    const exit = { sahneler: [{ ...rubicon.sahneler[1]!, kalabalik: [], satirlar: [{ karakter: "a", metin: "Farewell.", duygu: "notr", hareket: "cik" }, { karakter: "b", metin: "Go.", duygu: "notr", hareket: "dur" }, { karakter: "a", metin: "Bye.", duygu: "notr", hareket: "cik", sfx: "kapi" }] }] } as unknown as Episode;
    const tlExit = { duration: 9, scenes: [{ sceneIndex: 0, start: 0, end: 9 }], lines: [{ sceneIndex: 0, lineIndex: 0, start: 1, end: 2.5 }, { sceneIndex: 0, lineIndex: 1, start: 3, end: 4.5 }, { sceneIndex: 0, lineIndex: 2, start: 6, end: 7.5 }] } as unknown as EpisodeTimeline;
    assert.deepEqual(sfxCues(exit, tlExit, LONG).map((c) => [c.id, Math.round(c.t * 100) / 100]), [["adim", 1], ["kapi", Math.round((6 - SFX_LEAD_S) * 100) / 100]]);
  });

  await scenario("E3 film sound for a Short (owner, 27 Nov 2026, Gaugamela): a hook hit at 0, charges and routs heard, the writer's effect ahead of its line, no effect three times in 6 s, a hard cut that would be silent is punched", () => {
    // (the closing subscribe sting under the last line is not under test here)
    const at = (cues: readonly { t: number; id: string }[]) => cues.filter((c) => c.id !== "basari").map((c) => [c.id, Math.round(c.t * 100) / 100]);
    const scene = (id: string, gecis: string, lines: readonly Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ id, gecis, satirlar: lines.map((l) => ({ karakter: "anlatici", metin: "x", duygu: "notr", ...l })), ...extra });
    const tlOf = (duration: number, scenes: readonly [number, number][], lines: readonly [number, number, number][]) => ({ duration, scenes: scenes.map(([start, end], sceneIndex) => ({ sceneIndex, start, end })), lines: lines.map(([sceneIndex, start, end], i) => ({ sceneIndex, lineIndex: lines.slice(0, i).filter((l) => l[0] === sceneIndex).length, start, end })) }) as unknown as EpisodeTimeline;

    // 1. The hook: a Short opens on a drum hit at the first frame; a long video and an opening that already has an impact do not.
    const plain = { sahneler: [scene("a", "kes", [{}, {}])] } as unknown as Episode;
    const tlPlain = tlOf(10, [[0, 10]], [[0, 0.3, 3], [0, 3.2, 6]]);
    assert.deepEqual(at(sfxCues(plain, tlPlain, { film: true })), [[HOOK_STING, 0]]);
    assert.deepEqual(at(sfxCues(plain, tlPlain)), [], "off unless the mix step says it is a Short (other readers of the cues keep their meaning)");
    assert.deepEqual(at(sfxCues(plain, tlPlain, LONG)), [], "a normal video has no hook sting");
    const own = { sahneler: [scene("a", "kes", [{ sfx: "davul" }, {}])] } as unknown as Episode;
    assert.deepEqual(at(sfxCues(own, tlPlain, { film: true })), [["davul", 0]], "the writer's own drum is the hook, not doubled");

    // 2. Units that charge, envelop or break are heard on their line (the Gaugamela charges were silent but for swords).
    const army = (yerler: readonly Record<string, unknown>[]) => ({ donem: "331 BC", sahneler: [scene("m", "kes", [{}, {}, {}, {}], { harita: { merkez: [43, 36], genislik_km: 40, birlikler: [{ taraf: "A", renk: "#c00", amblem: "kartal", sayi: 3, yerler }] } })] }) as unknown as Episode;
    const tl4 = tlOf(20, [[0, 20]], [[0, 0.3, 4], [0, 5, 9], [0, 10, 14], [0, 15, 19]]);
    assert.deepEqual(at(sfxCues(army([{ satir: 1, kume: [43, 36], hareket: "hucum" }]), tl4, LONG)), [["kalabalik", 5.2], ["davul", 5.4]], "a charge: the roar and a drum");
    assert.deepEqual(at(sfxCues(army([{ satir: 2, kume: [43, 36], hareket: "kusat" }]), tl4, LONG)), [["kalabalik", 10.2]], "an envelopment: the roar");
    assert.deepEqual(at(sfxCues(army([{ satir: 3, kume: [43, 36], bozgun: true }]), tl4, LONG)), [["kalabalik", 15.2]], "a rout: the crowd breaking");
    assert.deepEqual(at(sfxCues(army([{ satir: 1, kume: [43, 36], hareket: "ilerle" }]), tl4, LONG)), [], "an advance stays quiet");

    // 3. The writer's effect leads its line by SFX_LEAD_S; inside a scene only, never before 0.
    const lead = { sahneler: [scene("a", "kes", [{ sfx: "pop" }]), scene("b", "kes", [{ sfx: "pop" }, { sfx: "zil" }])] } as unknown as Episode;
    const tlLead = tlOf(12, [[0, 4], [4, 12]], [[0, 0.3, 3], [1, 4.1, 6], [1, 7, 9]]);
    assert.deepEqual(at(sfxCues(lead, tlLead, LONG)), [["pop", 0.0], ["pop", 4], ["zil", Math.round((7 - SFX_LEAD_S) * 100) / 100]], "ahead of the line, held inside its scene");

    // 4. No effect more than twice within 6 s; takes played in turn (swords) are exempt.
    const thud = { sahneler: [scene("a", "kes", [{ sfx: "dusus" }, { sfx: "dusus" }, { sfx: "dusus" }, { sfx: "dusus" }, { sfx: "dusus" }])] } as unknown as Episode;
    const tlThud = tlOf(30, [[0, 30]], [[0, 2.3, 4], [0, 4.1, 6], [0, 6.2, 8], [0, 8.3, 10], [0, 10.4, 12]]);
    assert.deepEqual(at(sfxCues(thud, tlThud, LONG)), [["dusus", 2], ["dusus", 3.8], ["dusus", 8], ["dusus", 10.1]], "the third within 6 s is dropped, the later ones come back");
    const swords = { sahneler: [scene("a", "kes", Array.from({ length: 5 }, () => ({ sfx: "kilic" })))] } as unknown as Episode;
    const tlSwords = tlOf(10, [[0, 10]], [0, 1, 2, 3, 4].map((i) => [0, 0.3 + i * 1.5, 1.5 + i * 1.5] as [number, number, number]));
    assert.equal(sfxCues(swords, tlSwords, LONG).length, 5, "swords have many takes: all stay");

    // 5. A hard cut in a Short is punched unless something already sounds there; a slide has its whoosh instead.
    const cuts = { sahneler: [scene("a", "kes", [{}]), scene("b", "kes", [{}]), scene("c", "kes", [{ sfx: "pop" }]), scene("d", "kaydir", [{}])] } as unknown as Episode;
    const tlCuts = tlOf(20, [[0, 5], [5, 10], [10, 15], [15, 20]], [[0, 0.3, 4], [1, 5.3, 9], [2, 10.3, 14], [3, 15.3, 19]]);
    assert.deepEqual(at(sfxCues(cuts, tlCuts, { film: true })), [[HOOK_STING, 0], [CUT_IMPACT, 5], ["pop", 10], ["whoosh", 14.88]], "b's cut is punched; c's writer effect already sounds; d has its whoosh");
    assert.deepEqual(at(sfxCues(cuts, tlCuts, LONG)), [["pop", 10], ["whoosh", 14.88]], "a normal video keeps its silent cuts");

    // 6. The writer's music mood wins over the scene's duygu when it names a mood the library knows.
    assert.equal(sceneMusicMood("komik", "zafer"), "epic", "a king's defeat is not comedic");
    assert.equal(sceneMusicMood("gerilim", "hüzünlü"), "calm");
    assert.equal(sceneMusicMood("komik", "playful"), "comedic");
    assert.equal(sceneMusicMood("zafer", "epik"), "epic");
    assert.equal(sceneMusicMood("komik", "hafif"), "comedic", "an unknown text keeps today's duygu mapping");
    assert.equal(sceneMusicMood("gerilim", ""), "tense");
    assert.equal(sceneMusicMood(undefined, "hafif"), "dramatic");
    assert.equal(writerMusicMood("hafif"), undefined);
    assert.equal(writerMusicMood("dramatik"), "dramatic");
  });

  await scenario("E4 naval and air battles (28 Nov 2026): shells follow the drawn cadence with a splash per miss, flak is a light barrage, a torpedo or bomb has its strike, a sinking ship settles with a thud", () => {
    const veh = (extra: Record<string, unknown>) => ({ tur: "gemi", renk: "#c00", konum: [10, 40], satir: 0, ...extra });
    const sc = (araclar: readonly Record<string, unknown>[]) => ({ donem: "1941", sahneler: [{ id: "n", satirlar: [{ karakter: "anlatici", metin: "a", duygu: "notr" }, { karakter: "anlatici", metin: "b", duygu: "notr" }, { karakter: "anlatici", metin: "c", duygu: "notr" }], harita: { merkez: [10, 40], genislik_km: 100, araclar } }] }) as unknown as Episode;
    const tl = { duration: 20, scenes: [{ sceneIndex: 0, start: 0, end: 20 }], lines: [{ sceneIndex: 0, lineIndex: 0, start: 0.3, end: 4 }, { sceneIndex: 0, lineIndex: 1, start: 5, end: 9 }, { sceneIndex: 0, lineIndex: 2, start: 10, end: 14 }] } as unknown as EpisodeTimeline;
    const r1 = (x: number) => Math.round(x * 10) / 10;
    // A ship firing at another side's ship from line 1 (vehicle 0: its first shot lands on the line start): one boom per drawn shot, every other one softer.
    const barrage = sc([veh({ hedef: [10.1, 40.05], ates_satir: 1 }), veh({ renk: "#00c", konum: [10.1, 40.05] })]);
    const shots = Array.from({ length: 6 }, (_, k) => 5 + k * SHOT_EVERY_S);
    for (const opts of [LONG, { film: true }]) {
      const booms = sfxCues(barrage, tl, opts).filter((c) => c.id === "top_atisi");
      assert.deepEqual(booms.map((c) => r1(c.t)), shots.map(r1), "six shells, 1.1 s apart: the repeat limit and the de-dup do not eat a barrage");
      assert.deepEqual(booms.map((c) => c.gain ?? 1), [1, 0.6, 1, 0.6, 1, 0.6]);
    }
    // A splash where the renderer's shellOutcome says the shell fell short or over (four in ten strike).
    const misses = shots.filter((_, k) => !shellOutcome(k).hit).map((t) => r1(t + SHOT_FLIGHT_S + 0.1));
    assert.ok(misses.length > 0 && misses.length < 6, "the seeds give some hits and some misses");
    const splashes = sfxCues(barrage, tl, LONG).filter((c) => c.id === "su").map((c) => r1(c.t));
    assert.ok(splashes.length > 0 && splashes.every((t) => misses.includes(t)), `splashes ${splashes} only at misses ${misses}`);
    // At a shore (no ship near the target) every shell is just a boom.
    assert.ok(!sfxCues(sc([veh({ hedef: [10.4, 40.4], ates_satir: 1 })]), tl, LONG).some((c) => c.id === "su"), "no splash when no ship is aimed at");
    // The guns stop with the scene.
    assert.ok(vehicleFireCues(barrage.sahneler[0]!, 0, 5, 7).every((c) => c.t < 6.9));

    // Torpedo planes at a ship: a splash as each drops, a strike as it runs in; flak round the raid, low.
    const raid = sc([veh({ renk: "#00c", konum: [10, 40] }), veh({ tur: "ucak", konum: [9.8, 40], hedef: [10.01, 40.01], satir: 0, ates_satir: 1 })]);
    const raidCues = sfxCues(raid, tl, LONG);
    const strikes = raidCues.filter((c) => c.id === "top_atisi" && c.gain === undefined).map((c) => r1(c.t));
    assert.ok(strikes.length >= 2 && strikes.every((t) => t >= 5 + TORPEDO_RUN_S - 0.1 && t < 5.3 + 2 * TORPEDO_EVERY_S + TORPEDO_RUN_S + 0.1), `strikes ${strikes}`);
    assert.ok(raidCues.some((c) => c.id === "su" && c.t > 5.2 && c.t < 5.7), "a splash as the torpedo enters the water");
    const flak = raidCues.filter((c) => c.gain === 0.25);
    assert.ok(flak.length >= 5 && flak.every((c) => c.t >= 2 - 1e-9 && c.t < 12) && flak[0]!.t === 2, `flak from 3 s before the raid: ${flak.map((c) => r1(c.t))}`);
    assert.ok(flak.every((c, i) => i === 0 || c.t - flak[i - 1]!.t >= 1.19), "light, not a clatter");
    // No ship on the map: no flak, bombs blast where they land (0.7 s after each drop).
    const bombers = sc([veh({ tur: "ucak", konum: [9.8, 40], hedef: [10.4, 40.4], ates_satir: 1 })]);
    const bombCues = sfxCues(bombers, tl, LONG);
    assert.ok(!bombCues.some((c) => c.gain === 0.25), "no ship, no flak");
    assert.deepEqual(bombCues.filter((c) => c.id === "top_atisi").map((c) => r1(c.t)).slice(0, 2), [r1(5 + (Math.sin(0) * 0) + SHOT_FLIGHT_S), r1(5 + SHOT_EVERY_S + SHOT_FLIGHT_S)]);
    assert.deepEqual(flakCues(bombers.sahneler[0]!, 0, () => ({ start: 5 }), 20, 0), []);

    // A ship lost: the splash and, as the hull settles, a low thud.
    const sunk = sc([veh({ kayip: 1, kayip_satir: 1 })]);
    const down = sfxCues(sunk, tl, LONG);
    const d = unitLossDelaysS(1)[0]!;
    assert.ok(down.some((c) => c.id === "su" && r1(c.t) === r1(5 + d)));
    assert.ok(down.some((c) => c.id === "dusus" && c.gain === 0.5 && c.t > 5 + d), "the hull settling");

    // A later step (araclar[].yerler, 27 Nov 2026): the group sails off on the line that tells it and fires at the step's
    // target there — a ship the other group only reaches in its own step still counts as a ship (splashes at the misses).
    const stepped = sc([
      veh({ yerler: [{ satir: 1, yol: [[10.05, 40.02]] }, { satir: 2, hedef: [10.2, 40.1] }] }),
      veh({ renk: "#00c", konum: [10.5, 40.5], yerler: [{ satir: 1, konum: [10.2, 40.1] }] }),
    ]);
    const stepCues = sfxCues(stepped, tl, LONG);
    assert.ok(stepCues.some((c) => c.id === "dalga" && r1(c.t) === r1(5.2)), "the sea as it sets off on line 1");
    const stepBooms = stepCues.filter((c) => c.id === "top_atisi").map((c) => r1(c.t));
    assert.equal(stepBooms.length, 6, `six shells from line 2: ${stepBooms}`);
    assert.ok(stepBooms.every((t) => t >= 10 && t < 10 + 6 * SHOT_EVERY_S + 0.31));
    assert.ok(stepCues.some((c) => c.id === "su" && c.t > 10), "a miss splashes beside the ship that sailed there in its step");
    // A plane group whose only attack is a step: the flak follows that step's fire line.
    const stepRaid = sc([veh({ renk: "#00c", konum: [10, 40] }), veh({ tur: "ucak", konum: [9.8, 40], yerler: [{ satir: 2, hedef: [10.01, 40.01] }] })]);
    const stepFlak = sfxCues(stepRaid, tl, LONG).filter((c) => c.gain === 0.25);
    assert.ok(stepFlak.length >= 5 && stepFlak[0]!.t === 7, `flak from 3 s before the step's raid: ${stepFlak.map((c) => r1(c.t))}`);
  });

  await scenario("F samples land on the exact sample and anything past the end is dropped", () => {
    const dst = new Float32Array(SAMPLE_RATE);
    placeSamples(dst, new Float32Array([1, 1, 1]), 0.5, 0.5);
    const at = SAMPLE_RATE / 2;
    assert.deepEqual([dst[at - 1], dst[at], dst[at + 2], dst[at + 3]], [0, 0.5, 0.5, 0]);
    placeSamples(dst, new Float32Array(10).fill(1), (SAMPLE_RATE - 2) / SAMPLE_RATE);
    assert.equal(dst[SAMPLE_RATE - 1], 1);
  });

  await scenario("F3 smoother sound across cuts (owner, 12 Nov 2026: \"daha akıcı geçişler\"): one place's bed carries on, places cross equal-power, loops have no seam, no whoosh under a dissolve", () => {
    // Two scenes in a row in one place: one bed, no dip to silence at the cut; another place crosses into it.
    const runs = ambienceRuns([{ start: 10, end: 20, file: "saray.wav" }, { start: 0, end: 10, file: "saray.wav" }, { start: 20, end: 30, file: "nehir.wav" }, { start: 40, end: 50, file: "saray.wav" }], 50);
    assert.deepEqual(runs, [
      { start: 0, end: 20 + AMBIENCE_FADE_S / 2, file: "saray.wav" },
      { start: 20 - AMBIENCE_FADE_S / 2, end: 30 + AMBIENCE_FADE_S / 2, file: "nehir.wav" },
      { start: 40 - AMBIENCE_FADE_S / 2, end: 50, file: "saray.wav" },
    ]);
    // Every bed fades equal-power (the triangular default dipped 3 dB in the middle of a crossfade).
    assert.equal(FADE_CURVE, "qsin");
    assert.equal((ambienceChain(3, "o0", 0, 10).match(/curve=qsin/g) ?? []).length, 2);
    assert.match(ambienceChain(3, "o0", 0, 1), /afade=t=in:d=0\.5:curve=qsin,afade=t=out:st=0\.500:d=0\.5:/, "a short bed fades over half of itself at most");
    // A looped bed: its head crossed into its tail, so the loop runs on with no jump.
    assert.equal(loopSeamFilter(LOOP_SEAM_S), "[0:a]asplit=2[a][b];[a]atrim=start=1.200,asetpts=PTS-STARTPTS[body];[b]atrim=end=1.200,asetpts=PTS-STARTPTS[head];[body][head]acrossfade=d=1.200:c1=qsin:c2=qsin[loop]");
    // A dissolve is soft: no whoosh under it (a slide, an iris and a flash keep theirs).
    const ep = { sahneler: [{ id: "a", satirlar: [] }, { id: "b", gecis: "cozul", satirlar: [] }, { id: "c", gecis: "kaydir", satirlar: [] }] } as unknown as Episode;
    const tl = { duration: 9, scenes: [{ sceneIndex: 0, start: 0, end: 3 }, { sceneIndex: 1, start: 3, end: 6 }, { sceneIndex: 2, start: 6, end: 9 }], lines: [] } as unknown as EpisodeTimeline;
    assert.deepEqual(sfxCues(ep, tl, LONG).map((c) => [c.id, Math.round(c.t * 100) / 100]), [["whoosh", 5.88]]);
  });

  await scenario("F2 every bed gives way under the effects; the ambience stays steady under speech; no link left open", () => {
    // Ses beyni, Waterloo Short (approved 6 Nov 2026): an effect between two lines must not be lost under a full bed.
    const full = mixGraph({ beds: ["[2:a]anull[m0]", "[3:a]anull[m1]"], ambience: [ambienceChain(4, "o0", 3, 15)], battle: "[5:a]anull[bt0]", duration: 20 });
    const ducks = full.filter((c) => c.includes("sidechaincompress")).map((c) => /^\[(\w+)\]\[(\w+)\]sidechaincompress=threshold=([\d.]+):ratio=([\d.]+):/.exec(c)!.slice(1));
    const fx = [String(EFFECT_DUCK_THRESHOLD), String(EFFECT_DUCK_RATIO)];
    assert.deepEqual(ducks, [["amb0", "fa", ...fx], ["bt0", "kb", "0.05", String(BATTLE_DUCK_RATIO)], ["bt1", "fb", ...fx], ["bed", "km", "0.05", "8"], ["bed1", "fm", ...fx]]);
    assert.equal(full[0], "[0:a]aformat=channel_layouts=stereo,asplit=3[dlg][km][kb]", "speech keys the music and the battle, not the ambience");
    assert.equal(full[1], "[1:a]aformat=channel_layouts=stereo,asplit=4[fx][fm][fa][fb]", "the effects key every bed");
    assert.equal(full[full.length - 1], "[dlg][ducked][fx][amb][bt]amix=inputs=5:normalize=0:duration=first[mix]");
    assert.ok(EFFECT_DUCK_RATIO < BATTLE_DUCK_RATIO && EFFECT_DUCK_THRESHOLD < 0.05, "an effect dips the beds less than speech dips even the battle");
    // FFmpeg refuses a graph with an open output or a label used twice, and no smoke runs FFmpeg: every link made is used once.
    const labels = (s: string | undefined) => [...(s ?? "").matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]!);
    for (const beds of [[], ["[2:a]anull[m0]"]])
      for (const ambience of [[], [ambienceChain(3, "o0", 0, 5), ambienceChain(4, "o1", 5, 9)]])
        for (const battle of [undefined, "[5:a]anull[bt0]"]) {
          const g = mixGraph({ beds, ambience, ...(battle ? { battle } : {}), duration: 9 });
          const used = g.flatMap((c) => labels(/^(\[[^\]]+\])+/.exec(c)?.[0])).filter((l) => !/^\d+:a$/.test(l));
          const made = g.flatMap((c) => labels(/(\[[^\]]+\])+$/.exec(c)?.[0]));
          const what = JSON.stringify({ beds: beds.length, ambience: ambience.length, battle: !!battle });
          assert.equal(new Set(made).size, made.length, `${what}: a label made twice`);
          assert.deepEqual([...used].sort(), made.filter((l) => l !== "mix").sort(), `${what}: ${g.join(";")}`);
          assert.ok(made.includes("mix"), what);
        }
    assert.deepEqual(mixGraph({ beds: [], ambience: [], duration: 5 }), ["[0:a]aformat=channel_layouts=stereo[dlg]", "[1:a]aformat=channel_layouts=stereo[fx]", "[dlg][fx]amix=inputs=2:normalize=0:duration=first[mix]"], "speech and effects alone: nothing to duck");
  });

  await scenario("F3 a narrator lost over the bed gets one bed cut: the amount, the graph, the keep-only-if-better rule", () => {
    // Quality standard (owner, 27 Nov 2026): the mixer repairs what the gate measures, once, on the beds only.
    assert.equal(bedTrimDb(undefined), 0, "no measure, no cut");
    assert.equal(bedTrimDb({ farkLu: 9, yakinPay: 0.05, konusmaSn: 20 }), 0, "margin passes: untouched");
    assert.equal(bedTrimDb({ farkLu: 8, yakinPay: 0.15, konusmaSn: 20 }), 0, "the gate's own edges pass");
    assert.equal(bedTrimDb({ farkLu: 5, yakinPay: 0.4, konusmaSn: 20 }), 4, "5 LU over a bed needs the median one dB past 8");
    assert.equal(bedTrimDb({ farkLu: 7.2, yakinPay: 0.1, konusmaSn: 20 }), 2);
    assert.equal(bedTrimDb({ farkLu: 1, yakinPay: 0.9, konusmaSn: 20 }), BED_TRIM_MAX_DB, "capped");
    assert.equal(BED_TRIM_MAX_DB, 6);
    assert.equal(bedTrimDb({ farkLu: 11, yakinPay: 0.3, konusmaSn: 20 }), 2, "only the close-moments share fails");
    const g = { beds: ["[2:a]anull[m0]", "[3:a]anull[m1]"], ambience: [ambienceChain(4, "o0", 3, 15)], battle: "[5:a]anull[bt0]", duration: 20 };
    assert.deepEqual(mixGraph(g, { bedTrimDb: 0 }), mixGraph(g), "0 is the untrimmed graph, byte for byte");
    assert.deepEqual(mixGraph(g, { muteDialogue: true, bedTrimDb: 0 }), mixGraph(g, { muteDialogue: true }));
    const cut = mixGraph(g, { bedTrimDb: 3 });
    const vols = cut.filter((c) => c.includes("volume=-3dB"));
    assert.deepEqual(vols, ["[bt0]volume=-3dB[bt0t]", "[bed]volume=-3dB[bedt]"], "the bed and the battle bed only");
    assert.ok(cut.indexOf("[bed]volume=-3dB[bedt]") < cut.findIndex((c) => c.startsWith("[bedt][km]sidechaincompress")), "cut before the speech duck");
    assert.ok(cut.some((c) => c.startsWith("[bt0t][kb]sidechaincompress")));
    assert.ok(!cut.some((c) => /\[(fx|dlg|amb0?|o0)\]volume/.test(c)), "never the voice, the effects or the ambience");
    // Every link made is used once, trimmed or not (FFmpeg refuses an open output).
    const labels = (x: string | undefined) => [...(x ?? "").matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]!);
    for (const beds of [[], ["[2:a]anull[m0]"]])
      for (const battle of [undefined, "[5:a]anull[bt0]"]) {
        const t = mixGraph({ beds, ambience: [], ...(battle ? { battle } : {}), duration: 9 }, { bedTrimDb: 2 });
        const used = t.flatMap((c) => labels(/^(\[[^\]]+\])+/.exec(c)?.[0])).filter((l) => !/^\d+:a$/.test(l));
        const made = t.flatMap((c) => labels(/(\[[^\]]+\])+$/.exec(c)?.[0]));
        assert.deepEqual([...used].sort(), made.filter((l) => l !== "mix").sort(), t.join(";"));
      }
    // Kept only when better.
    const before = { farkLu: 5, yakinPay: 0.4, konusmaSn: 20 };
    assert.ok(bedMarginImproved(before, { farkLu: 8.5, yakinPay: 0.1, konusmaSn: 20 }));
    assert.ok(bedMarginImproved(before, { farkLu: 5, yakinPay: 0.3, konusmaSn: 20 }));
    assert.ok(!bedMarginImproved(before, { farkLu: 4.9, yakinPay: 0.1, konusmaSn: 20 }), "a lower median is not an improvement");
    assert.ok(!bedMarginImproved(before, before));
  });

  await scenario("F4 the narration is compressed gently: threshold, ratio, timing and limiter in one filter", () => {
    // Kalite beyni's proposal from auphonic.com (approved 4 Dec 2026): even narration loudness, no pumping, no clipping.
    const f = speechCompressFilter();
    const m = /^acompressor=threshold=([\d.]+):ratio=([\d.]+):attack=(\d+):release=(\d+):makeup=1:knee=\d+,alimiter=limit=([\d.]+):level=0$/.exec(f);
    assert.ok(m, f);
    assert.equal(Number(m[1]), 0.0631, "−24 dBFS as a linear amplitude");
    assert.equal(Number(m[5]), 0.8414, "−1.5 dBFS limiter");
    assert.ok(Number(m[2]) >= 1.5 && Number(m[2]) <= 3, "gentle ratio: speech is levelled, not squashed");
    assert.ok(Number(m[3]) >= 10 && Number(m[3]) <= 30, "the first consonant stays crisp");
    assert.ok(Number(m[4]) >= 150, "a slow release does not pump between words");
    assert.ok(Number(m[5]) < 1 && Number(m[5]) >= 0.0625, "inside FFmpeg's limiter range");
    assert.notEqual(speechCompressFilter({ ...SPEECH_COMPRESS, ratio: 4 }), f, "the settings drive the filter");
    // The mix graph itself is untouched: the compression happens on the dialogue file before the graph reads it.
    assert.equal(mixGraph({ beds: [], ambience: [], duration: 5 })[0], "[0:a]aformat=channel_layouts=stereo[dlg]");
    assert.ok(readFileSync(path.join(__dirname, "..", "src", "lib", "v3", "mix", "Mixer.ts"), "utf8").includes('"-af", speechCompressFilter()'), "renderMix runs it on the dialogue");
  });

  await scenario("G every effect id has a library file: a Kenney recording when there is one, else the synthesis, with a CC0 sidecar", () => {
    const sfxDir = path.join(__dirname, "..", "public", "sfx");
    for (const id of SFX_IDS) {
      const file = sfxLibraryFile(sfxDir, id);
      assert.ok(file, `${id}: no file in public/sfx/${SFX_CATEGORY[id]}`);
      const sidecar = JSON.parse(readFileSync(`${file}.license.json`, "utf8")) as { license: string };
      assert.equal(sidecar.license, "CC0", id);
    }
    assert.match(sfxLibraryFile(sfxDir, "kilic")!, /kilic-(snm-01|kenney).wav$/, "recorded takes win over one recording, a recording over the synthesis");
    assert.match(sfxLibraryFile(sfxDir, "yumruk")!, /yumruk-kenney.wav$/);
    assert.match(sfxLibraryFile(sfxDir, "whoosh")!, /whoosh-01.wav$/);
  });

  await scenario("composer: period and mood in the caption, stable keys, checked pieces, a failing bed keeps its library track", async () => {
    const rome = { id: "rubicon", donem: "49 BC", konu: "Julius Caesar crosses the Rubicon" };
    assert.match(periodInstruments(rome), /ancient Mediterranean/);
    assert.match(periodInstruments({ donem: "1453", konu: "Fatih Sultan Mehmed takes Constantinople" }), /Ottoman instruments/);
    assert.match(periodInstruments({ donem: "1066", konu: "Battle of Hastings" }), /medieval/);
    assert.match(periodInstruments({ donem: "1940", konu: "Battle of Britain" }), /modern cinematic/);
    const cap = compositionCaption(rome, "comedic");
    assert.match(cap, /^Instrumental underscore for an animated history cartoon set in 49 BC\. playful and comedic/);
    assert.match(cap, /No vocals, no singing, no lyrics/);
    // No bed asks for brass, horns or a zurna (owner, 13 Nov 2026: "savaş borazanı sesi ... hala videonun bazı yerlerinde"):
    // the 10 "bold brass fanfare" battle beds are the library's brightest, buzzing 8–16 kHz band.
    const horns = /\b(brass|horns?|fanfare|trumpets?|bugles?|trombones?|tubas?|zurna|shawms?|cornets?)\b/i;
    const ages = [rome, { donem: "1453", konu: "Fatih Sultan Mehmed takes Constantinople" }, { donem: "1389", konu: "Battle of Kosovo, Ottoman army" }, { donem: "1066", konu: "Battle of Hastings" }, { donem: "1571", konu: "Lepanto" }, { donem: "1815", konu: "Waterloo" }, { donem: "1942", konu: "Guadalcanal" }, { donem: "30 BC", konu: "Cleopatra of Egypt" }, { donem: "?", konu: "x" }];
    for (const age of ages) for (const mood of ["epic", "dramatic", "tense", "calm", "historical", "comedic"] as const) assert.doesNotMatch(compositionCaption(age, mood), horns, `${age.donem} ${mood}`);
    assert.ok(HORN_WORDS.test("bold brass fanfare") && !HORN_WORDS.test("big war drums, timpani"));
    assert.match(compositionCaption(rome, "epic"), /heroic and triumphant.*big war drums/, "a battle bed is still heroic, with its drums");
    const req = { mood: "comedic" as const, seconds: 31.4, caption: cap, seed: 7 };
    assert.equal(compositionKey(req), compositionKey({ ...req, seconds: 31.2 }), "the length counts to the second");
    assert.notEqual(compositionKey(req), compositionKey({ ...req, seed: 8 }));
    const ok = { durationS: 31, meanDb: -18, peakDb: -1.2, longestSilenceS: 0.4 };
    assert.deepEqual(pieceProblems(ok, 31.4), []);
    assert.equal(pieceProblems({ ...ok, durationS: 12 }, 31.4).length, 1, "too short even to loop");
    assert.deepEqual(pieceProblems({ ...ok, durationS: 20 }, 31.4), [], "a shorter piece loops in the mixer");
    assert.equal(pieceProblems({ ...ok, durationS: 60 }, 31.4).length, 1, "far too long");
    assert.ok(pieceProblems({ ...ok, meanDb: -52 }, 31.4)[0]!.startsWith("çok sessiz"));
    assert.ok(pieceProblems({ ...ok, longestSilenceS: 5 }, 31.4)[0]!.includes("sessizlik"));
    assert.ok(pieceProblems({ ...ok, peakDb: 0 }, 31.4)[0]!.startsWith("tepe"));
    // Constantinople, 20 Nov 2026: the historical bed was refused for "3.0 sn sessizlik" in its middle. Every pause over
    // a second inside a piece is shortened to a breath before the check (head and tail are still cut).
    const shape = pieceShapeFilter();
    assert.equal(shape, `silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,silenceremove=stop_periods=-1:stop_duration=1:stop_threshold=-50dB:stop_silence=${PIECE_PAUSE_KEEP_S},areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,areverse`);
    assert.ok(PIECE_PAUSE_KEEP_S < 3 && pieceProblems({ ...ok, longestSilenceS: PIECE_PAUSE_KEEP_S + 0.1 }, 31.4).length === 0, "a shortened pause passes the check");
    const lib = (mood: MusicMood): MusicTrack => track(mood, `lib-${mood}`);
    const segs = [
      { start: 0, end: 30, mood: "historical" as const, track: lib("historical"), scenes: [0, 1] },
      { start: 30, end: 50, mood: "tense" as const, track: lib("tense"), scenes: [2] },
      { start: 50, end: 70, mood: "comedic" as const, track: lib("comedic"), scenes: [3] },
    ];
    const asked: number[] = [];
    const fake = {
      compose: async (r: { mood: MusicMood; seconds: number; seed: number }) => {
        asked.push(r.seed);
        if (r.mood === "tense") return { problems: ["4.0 sn sessizlik"] };
        if (r.mood === "comedic") throw new Error("CUDA out of memory");
        return { file: `D:/muzik/${r.mood}.wav`, cached: false };
      },
    };
    const out = await composeBeds(segs, rome, fake, () => undefined);
    assert.equal(out.segments[0]!.track.absolutePath, "D:/muzik/historical.wav");
    assert.match(out.segments[0]!.track.attribution!, /ACE-Step 1\.5 \(MIT\)/);
    assert.equal(out.segments[1]!.track.title, "lib-tense", "a failed check keeps the library track");
    assert.equal(out.segments[2]!.track.title, "lib-comedic", "a crash keeps the library track");
    assert.ok(out.report[2]!.includes("CUDA out of memory"));
    assert.deepEqual([out.segments[0]!.start, out.segments[0]!.end], [0, 30], "bed timing unchanged");
    const again: number[] = [];
    await composeBeds(segs, rome, { compose: async (r) => (again.push(r.seed), { file: "x", cached: true }) }, () => undefined);
    assert.deepEqual(again, asked, "the same episode asks for the same seeds (rerun = library)");
    // A Short's 2.9 s bed (the Zanzibar Short: asked 4.9 s, got 3.8 s, refused) asks for a piece long enough to pass.
    const lengths: number[] = [];
    await composeBeds([{ start: 0, end: 2.9, mood: "historical" as const, track: lib("historical"), scenes: [0] }], rome, { compose: async (r) => (lengths.push(r.seconds), { file: "x", cached: true }) }, () => undefined);
    assert.equal(lengths[0], MIN_PIECE_REQUEST_S);
    assert.deepEqual(pieceProblems({ ...ok, durationS: MIN_PIECE_REQUEST_S - 1.2 }, lengths[0]!), [], "its piece, edges cut, is used");
    // Constantinople, 20 Nov 2026: 12 s asked, 7.4 s left after cutting, refused, and the bed kept its short library
    // track. A piece refused for being short is asked once more, longer, with another seed, checked against the bed.
    const short = { start: 0, end: 10, mood: "historical" as const, track: lib("historical"), scenes: [0] };
    const tries: { seconds: number; seed: number; checkS?: number }[] = [];
    const shortThenOk = await composeBeds([short], rome, {
      compose: async (r) => (tries.push({ seconds: r.seconds, seed: r.seed, checkS: r.checkS }), tries.length === 1 ? { problems: ["süre 7.4 sn (istenen 12.0)"], durationS: 7.4 } : { file: "D:/muzik/uzun.wav", cached: false }),
    }, () => undefined);
    assert.equal(tries.length, 2);
    assert.deepEqual(tries[1], { seconds: 20, seed: (tries[0]!.seed + 1) % 1_000_000, checkS: 12 }, "12 × 12 / 7.4 → 20 s, next seed, checked against 12 s");
    assert.equal(shortThenOk.segments[0]!.track.absolutePath, "D:/muzik/uzun.wav");
    assert.equal(shortThenOk.report[0], "yatak 1 (historical): özgün müzik, ikinci deneme (20 sn)");
    assert.deepEqual(pieceProblems({ ...ok, durationS: 19 }, 12, 20), [], "the longer piece is not refused as too long for the bed");
    assert.equal(pieceProblems({ ...ok, durationS: 19 }, 12).length, 1, "without the asked length it would be");
    const twiceShort = await composeBeds([short], rome, { compose: async (r) => ({ problems: [`süre 7.4 sn (istenen ${r.seconds.toFixed(1)})`], durationS: 7.4 }) }, () => undefined);
    assert.equal(twiceShort.segments[0]!.track.title, "lib-historical", "a second short piece keeps the library track");
    assert.match(twiceShort.report[0]!, /kütüphane parçası kaldı — süre 7\.4 sn \(istenen 12\.0\); ikinci deneme \(20 sn\): süre 7\.4 sn/);
    // Other refusals, a crash and a piece long enough are not tried again; a near-empty piece asks at most three times.
    assert.equal(longerRequest({ mood: "calm", seconds: 12, caption: cap, seed: 1 }, undefined), undefined);
    assert.equal(longerRequest({ mood: "calm", seconds: 12, caption: cap, seed: 1 }, 8.5), undefined);
    assert.equal(longerRequest({ mood: "calm", seconds: 12, caption: cap, seed: 1 }, 0.2)!.seconds, 36);
    assert.equal(longerRequest({ mood: "calm", seconds: 31.4, caption: cap, seed: 999_999 }, 15)!.seed, 0);
    assert.equal(compositionKey({ mood: "calm", seconds: 20, caption: cap, seed: 2 }), compositionKey({ mood: "calm", seconds: 20, caption: cap, seed: 2, checkS: 12 }), "the check length is not part of the library key");
  });

  await scenario("sound designer: period effects by era, ambience from the place, a failing sound keeps Kenney or silence", async () => {
    assert.deepEqual([eraOf("49 BC"), eraOf("1066"), eraOf("1453"), eraOf("1940"), eraOf("bilinmiyor")], ["antik", "orta", "erken-modern", "modern", "modern"]);
    assert.match(periodSfxPrompt("zil", "antik")!, /^a small bronze hand bell ringing twice\. Clean single sound effect, no music, no speech\.$/);
    assert.match(periodSfxPrompt("kagit", "antik")!, /papyrus/);
    assert.equal(periodSfxPrompt("whoosh", "antik"), undefined, "cartoon effects keep their recording");
    assert.equal(periodSfxPrompt("pop", "modern"), undefined);
    const scene = { mekan: "Corfinium, Italy", arka_plan_sorgusu: { tr: "", en: "Corfinium", tasarim: "A walled hilltop town with stone towers, Roman banners; smoke rising from campfires; no modern buildings, no cars." } };
    const amb = ambiencePrompt(scene, "49 BC");
    assert.match(amb, /^Quiet ambient background sound of Corfinium, Italy in 49 BC: A walled hilltop town with stone towers, Roman banners, smoke rising from campfires\. /);
    assert.doesNotMatch(amb, /modern buildings|cars/, "negations never reach the model");
    // A living set sounds like its own place and hour (owner, 22 Oct 2026: no meaningless sound).
    const night = ambiencePrompt({ ...scene, ortam: { zaman: "gece", manzara: "nehir_gecidi", uslup: "roma", hava: "sis", isik: "mesale" }, kalabalik: [{ duzen: "ordu" } as never] }, "49 BC");
    assert.equal(night, "Quiet ambient background sound in 49 BC: a shallow river flowing over stones nearby, night, crickets chirping, a distant owl, still misty air, torches crackling, a large army waiting quietly, armour and weapons clinking. Soft and steady, natural outdoor or room tone, no music, no speech, no singing.");
    // A set sounds like its own age (Guadalcanal, 12 Nov 2026: a 1942 battleship's deck had sails, crickets, an owl and torches).
    const deck = { ...scene, ortam: { zaman: "gece", manzara: "gemi_guvertesi", uslup: "roma", isik: "mesale" } } as never;
    const steelDeck = ambiencePrompt(deck, "1942");
    assert.match(steelDeck, /steel warship's deck at sea, engines throbbing/);
    assert.doesNotMatch(steelDeck, /sail|crickets|owl|torches/, steelDeck);
    const galley = ambiencePrompt(deck, "1571");
    assert.match(galley, /wooden ship's deck at sea.*wind in the sail/);
    assert.match(galley, /torches crackling/, "a wooden ship may carry torches");
    assert.doesNotMatch(galley, /crickets|owl/, "no crickets or owls on the open sea at any age");
    assert.notEqual(soundKey({ prompt: "x", seconds: 3, seed: 1, kind: "efekt" }), soundKey({ prompt: "x", seconds: 3, seed: 1, kind: "ortam" }));
    const ok = { durationS: 1.2, meanDb: -22, peakDb: -2, longestSilenceS: 0 };
    assert.deepEqual(soundProblems(ok, { prompt: "", seconds: 3, seed: 0, kind: "efekt" }), []);
    assert.ok(soundProblems({ ...ok, durationS: 9 }, { prompt: "", seconds: 20, seed: 0, kind: "ortam" })[0]!.startsWith("süre"), "an ambience bed must be nearly as long as asked");
    assert.ok(soundProblems({ ...ok, meanDb: -60 }, { prompt: "", seconds: 3, seed: 0, kind: "efekt" })[0]!.startsWith("çok sessiz"));
    // A drum must have hits (benchmark, 22 Oct 2026: "drums and a bronze horn call" came out a 3 s buzzing drone).
    const rate = 8000;
    const drone = Float32Array.from({ length: rate * 3 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / rate) + 0.1 * Math.sin((2 * Math.PI * 440 * i) / rate));
    const hits = Float32Array.from({ length: rate * 3 }, (_, i) => {
      const t = (i % (rate * 0.75)) / rate;
      return Math.exp(-30 * t) * Math.sin((2 * Math.PI * 70 * i) / rate);
    });
    assert.ok(onsetContrastDb(drone, rate) < 3, `a drone: ${onsetContrastDb(drone, rate).toFixed(1)} dB`);
    assert.ok(onsetContrastDb(hits, rate) > MIN_ONSET_CONTRAST_DB, `four hits: ${onsetContrastDb(hits, rate).toFixed(1)} dB`);
    const drum = { prompt: "", seconds: 3, seed: 0, kind: "efekt" as const, percussive: true as const };
    assert.ok(soundProblems(ok, drum, onsetContrastDb(drone, rate))[0]!.startsWith("vuruş yok"));
    assert.deepEqual(soundProblems(ok, drum, onsetContrastDb(hits, rate)), []);
    assert.ok(PERCUSSIVE.has("davul") && PERCUSSIVE.has("adim") && !PERCUSSIVE.has("su"));
    // A sword clash is one blow (owner, 26 Oct 2026: MOSS's "sword" was a 3 s buzzing swell, "not a battle sound").
    const clang = Float32Array.from({ length: rate * 3 }, (_, i) => Math.exp((-12 * i) / rate) * Math.sin((2 * Math.PI * 1500 * i) / rate));
    const swell = Float32Array.from({ length: rate * 3 }, (_, i) => (0.3 + 0.7 * Math.sin((Math.PI * i) / (rate * 3.4))) * Math.sin((2 * Math.PI * 180 * i) / rate) * (0.6 + 0.4 * Math.sin((2 * Math.PI * 9 * i) / rate)));
    assert.deepEqual(impactProblems(clang, rate), [], "loudest at once, gone in the second half");
    const bad = impactProblems(swell, rate);
    assert.ok(bad.some((p) => p.startsWith("çarpma değil: en yüksek yeri 1.")) && bad.some((p) => p.startsWith("sönmüyor")), bad.join("; "));
    assert.ok(IMPACT.has("kilic") && IMPACT.has("top_atisi") && !IMPACT.has("davul"), "four drum hits may peak on any one");
    assert.equal(soundKey({ prompt: "x", seconds: 3, seed: 1, kind: "efekt", impact: true }), soundKey({ prompt: "x", seconds: 3, seed: 1, kind: "efekt" }), "a sound made before the check keeps its key and is checked again");
    assert.doesNotMatch(periodSfxPrompt("davul", "antik")!, /horn/, "hits only");
    const ep = { id: "rubicon", donem: "49 BC", sahneler: [{ ...scene, id: "s1" }, { ...scene, id: "s2-harita", mekan: "Map of Italy", harita: { merkez: [12, 43] as [number, number], genislik_km: 700 } }, { ...scene, id: "s3", mekan: "Roman Senate" }] } as unknown as Pick<Episode, "id" | "donem" | "sahneler">;
    const tl = { scenes: [{ sceneIndex: 0, start: 3, end: 15 }, { sceneIndex: 1, start: 15, end: 25 }, { sceneIndex: 2, start: 25, end: 40 }] } as unknown as Pick<EpisodeTimeline, "scenes">;
    const made: string[] = [];
    const fake = {
      make: async (r: { prompt: string; kind: string }) => {
        made.push(r.kind);
        if (r.prompt.includes("Roman Senate")) return { problems: ["4.5 sn sessizlik"] };
        if (r.prompt.includes("papyrus")) throw new Error("CUDA out of memory");
        return { file: `D:/efekt/${made.length}.wav`, cached: false };
      },
    };
    const out = await designSounds(ep, tl, ["zil", "whoosh", "zil", "kagit"], fake);
    assert.deepEqual([...out.effects.keys()], ["zil"], "zil made once, whoosh kept, papyrus crash keeps Kenney");
    assert.deepEqual(out.ambience.map((a) => [a.start, a.end]), [[3, 15]], "the map scene gets none, the failed Senate bed stays silent");
    assert.ok(out.report.some((l) => l.startsWith("efekt kagit: kütüphane kaydı kaldı — efektçi çalışmadı: CUDA out of memory")));
    assert.ok(out.report.some((l) => l.startsWith("ortam s3: ortam sesi yok")));
    assert.equal(made.filter((k) => k === "efekt").length, 2, "a designer that could not work is not asked again with another seed");
    // Kosovo, Waterloo, Cannae, Rubicon (Oct–Nov 2026): the drum's one seed made the same hitless drone every run.
    const seeds: number[] = [];
    const asked: SoundRequest[] = [];
    const drumTake = (pass: number) => ({
      make: async (r: SoundRequest): Promise<SoundOutcome> => {
        if (r.kind === "ortam") return { problems: ["-"] };
        seeds.push(r.seed);
        asked.push(r);
        return seeds.length === pass ? { file: `D:/efekt/davul-${r.seed}.wav`, cached: false } : { problems: ["vuruş yok, sürekli ses (kontrast 4.5 dB)"], take: true };
      },
    });
    const second = await designSounds(ep, tl, ["davul"], drumTake(2));
    assert.equal(second.effects.get("davul"), `D:/efekt/davul-${seeds[1]}.wav`, "the second seed's take passed");
    assert.ok(second.report.includes("efekt davul: antik dönemi sesi (2. tohum)"), second.report.join(" | "));
    const firstSeed = seeds[0]!;
    seeds.length = 0;
    asked.length = 0;
    // Constantinople, 20 Nov 2026: all three seeds of the four-hit drum were drones (4.2, 0.0, 0.0 dB) — one blow is
    // asked for next, checked as one blow, and repeated into the marching beat.
    const fromHit = await designSounds(ep, tl, ["davul"], drumTake(SFX_SEED_TRIES + 1));
    const blow = asked[SFX_SEED_TRIES]!;
    assert.ok(asked.slice(0, SFX_SEED_TRIES).every((r) => !r.repeat && r.prompt === periodSfxPrompt("davul", "antik")), "the pattern's own seeds come first");
    assert.deepEqual([blow.repeat, blow.impact, blow.percussive, blow.seconds], [{ times: 4, everyS: 0.6 }, true, true, HIT_SECONDS]);
    assert.match(blow.prompt, /^one single deep hit on a large ancient war drum, then silence\./);
    assert.equal(blow.prompt, periodHitRequest("davul", "antik")!.prompt);
    assert.equal(fromHit.effects.get("davul"), `D:/efekt/davul-${blow.seed}.wav`);
    assert.ok(fromHit.report.includes("efekt davul: antik dönemi sesi (tek vuruştan 4 vuruş)"), fromHit.report.join(" | "));
    assert.equal(periodHitRequest("zil", "antik"), undefined, "a bell keeps its own pattern prompt");
    assert.notEqual(soundKey(blow), soundKey({ ...blow, repeat: undefined }), "the repeated pattern is its own library entry");
    assert.equal(soundKey({ prompt: "x", seconds: 3, seed: 1, kind: "efekt", repeat: undefined }), soundKey({ prompt: "x", seconds: 3, seed: 1, kind: "efekt" }), "older sounds keep their keys");
    const beat = repeatFilter({ times: 4, everyS: 0.6 });
    assert.equal(beat, "[0:a]asplit=4[h0][h1][h2][h3];[h0]adelay=0[d0];[h1]adelay=600[d1];[h2]adelay=1200[d2];[h3]adelay=1800[d3];[d0][d1][d2][d3]amix=inputs=4:normalize=0:duration=longest,loudnorm=I=-20:TP=-2:LRA=11");
    // The beat built from a good blow passes the drum's own check: four hits with air between them.
    const oneBlow = Float32Array.from({ length: rate * 0.5 }, (_, i) => Math.exp((-12 * i) / rate) * Math.sin((2 * Math.PI * 70 * i) / rate));
    assert.deepEqual(impactProblems(oneBlow, rate), [], "one blow");
    const laid = new Float32Array(Math.round(rate * 2.3));
    for (let h = 0; h < 4; h++) laid.set(oneBlow, Math.round(h * 0.6 * rate));
    assert.ok(onsetContrastDb(laid, rate) > MIN_ONSET_CONTRAST_DB, `laid beat: ${onsetContrastDb(laid, rate).toFixed(1)} dB`);
    seeds.length = 0;
    const none = await designSounds(ep, tl, ["davul"], drumTake(0));
    assert.equal(seeds.length, 2 * SFX_SEED_TRIES, "three seeds of the pattern, then three of the blow");
    assert.equal(seeds[0], firstSeed, "the first seed is the one earlier runs used: what they made is still found");
    assert.equal(new Set(seeds).size, 2 * SFX_SEED_TRIES, "every try a different take");
    assert.ok(!none.effects.has("davul") && none.report.some((l) => l.startsWith(`efekt davul: kütüphane kaydı kaldı — ${2 * SFX_SEED_TRIES} tohum: vuruş yok`)), none.report.join(" | "));
    // An effect without a blow fallback still stops at its own seeds.
    seeds.length = 0;
    await designSounds(ep, tl, ["adim"], drumTake(0));
    assert.equal(seeds.length, SFX_SEED_TRIES);
    // A refused take is remembered: its seed is skipped at once, no model started.
    const lib = mkdtempSync(path.join(os.tmpdir(), "v3-efekt-"));
    try {
      const designer = new SfxDesigner({ workRoot: lib, asciiTemp: lib, mossRoot: path.join(lib, "yok"), repoRoot: lib } as unknown as V3Paths);
      const req: SoundRequest = { prompt: periodSfxPrompt("davul", "antik")!, seconds: 3, seed: firstSeed, kind: "efekt", percussive: true };
      mkdirSync(designer.libraryDir, { recursive: true });
      writeFileSync(designer.refusedFor(req), JSON.stringify({ problems: ["vuruş yok, sürekli ses (kontrast 4.5 dB)"] }));
      const known = await designer.make(req);
      assert.ok("problems" in known && known.take && known.problems[0]!.startsWith("bu tohum daha önce reddedildi (vuruş yok"), JSON.stringify(known));
      assert.ok(designer.refusedFor(req).endsWith(`${soundKey(req)}.reddedildi.json`) && designer.fileFor(req).endsWith(`${soundKey(req)}.wav`));
    } finally {
      rmSync(lib, { recursive: true, force: true });
    }
    // A long episode: 14 places, beds only for the 10 on screen the longest (each takes the designer ~2 minutes).
    const many = { ...ep, sahneler: Array.from({ length: 14 }, (_, i) => ({ ...ep.sahneler[0]!, id: `p${i}`, mekan: `Place ${i}`, harita: undefined })) } as typeof ep;
    const manyTl = { scenes: Array.from({ length: 14 }, (_, i) => ({ sceneIndex: i, start: i * 100, end: i * 100 + 10 + i })) } as unknown as Pick<EpisodeTimeline, "scenes">;
    const beds: string[] = [];
    const bedMaker = { make: async (r: { prompt: string; kind: string }) => (r.kind === "ortam" ? (beds.push(r.prompt), { file: `D:/ortam/${beds.length}.wav`, cached: false }) : { problems: ["-"] }) };
    const long = await designSounds(many, manyTl, [], bedMaker);
    assert.equal(long.ambience.length, MAX_AMBIENCE_PLACES);
    assert.equal(long.ambience[0]!.start, 400, "the shortest four places (0–3) carry music only");
    assert.ok(long.report.some((l) => l.startsWith("ortam p0: yalnız müzik")));
    const chain = ambienceChain(5, "o0", 3, 15);
    assert.match(chain, /^\[5:a\]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-38:TP=-9:LRA=11,afade=t=in:d=0\.8:curve=qsin,afade=t=out:st=11\.200:d=0\.8:curve=qsin,adelay=3000\|3000\[o0\]$/);
    assert.ok(AMBIENCE_LUFS < -26, "ambience sits under the music");
  });

  await scenario("sound brain: a fixed whine is found and cut; changing notes, a held note and inaudible peaks are not", () => {
    const rate = 48_000;
    let seed = 1;
    const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
    // Sixteen different notes over sixteen half seconds (a tune seldom repeats one note in every quarter).
    const notes = [0, 7, 3, 10, 5, 12, 1, 8, 15, 4, 11, 6, 13, 2, 9, 14].map((k) => 196 * 2 ** (k / 12));
    // Eight seconds of "music": a new note every half second, played a little off and with vibrato like a real player,
    // harmonics up to 12 kHz, over a quiet noise floor.
    const detune = Array.from({ length: 16 }, () => 1 + 0.01 * noise());
    const music = (whineHz?: number, held?: { hz: number; untilS: number }) =>
      Float32Array.from({ length: rate * 8 }, (_, i) => {
        const t = i / rate;
        const seg = Math.floor(t * 2);
        const f0 = notes[seg]! * detune[seg]!;
        const along = t - (0.004 / (2 * Math.PI * 5.5)) * Math.cos(2 * Math.PI * 5.5 * t);
        let v = 0.001 * noise();
        for (let h = 1; h * f0 < 12_000; h++) v += (0.3 / h ** 1.5) * Math.sin(2 * Math.PI * h * f0 * along);
        if (whineHz) v += 0.004 * Math.sin(2 * Math.PI * whineHz * t);
        if (held && t < held.untilS) v += 0.02 * Math.sin(2 * Math.PI * held.hz * t);
        return v;
      });
    assert.deepEqual(whineLines(music(), rate), [], "changing notes leave a smooth long-term spectrum");
    const found = whineLines(music(7930), rate);
    assert.equal(found.length, 1, `one whine: ${JSON.stringify(found)}`);
    assert.ok(Math.abs(found[0]!.hz - 7930) < 15 && found[0]!.db > LINE_PROMINENCE_DB);
    // A tone held through the first quarter only stands out in the whole file but is music, not an artifact.
    assert.deepEqual(whineLines(music(undefined, { hz: 6100, untilS: 1.9 }), rate), [], "a held note moves on");
    // Far under the loudest band nobody hears it (a synthesised drum showed "lines" at −90 dB).
    const faint = Float32Array.from({ length: rate * 8 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / rate) + 1e-5 * Math.sin((2 * Math.PI * 7930 * i) / rate));
    assert.deepEqual(whineLines(faint, rate), [], "90 dB under the tone");
    assert.deepEqual(whineLines(music(15_996), rate, { minHz: 12_000 }).map((l) => Math.round(l.hz / 100)), [160], "an effect is searched from 12 kHz");
    assert.deepEqual(whineLines(music(7930), rate, { minHz: 12_000 }), [], "a bell's partial under 12 kHz stays");
    const chain = cleanupFilter([{ hz: 7930, db: 13 }, { hz: 16_000, db: 23 }]);
    assert.equal(chain, `equalizer=f=7930:t=h:w=60:g=-15,equalizer=f=16000:t=h:w=60:g=-25,lowpass=f=${CLEAN_LOWPASS_HZ}:p=2,lowpass=f=${CLEAN_LOWPASS_HZ}:p=2`);
    assert.equal(cleanupFilter(Array.from({ length: 80 }, (_, i) => ({ hz: 5000 + i * 100, db: 9 }))).split("equalizer").length - 1, MAX_NOTCHES);
    assert.equal(cleanupFilter([], { lowpass: false }), "");
    assert.match(whineLine([{ hz: 15_996, db: 22.9 }]), /^1 sabit tiz çizgi \(16,0 kHz \+23 dB\)$/);
    assert.equal(whineLine([]), "sabit tiz çizgi yok");
    assert.ok(EFFECT_LINE_MIN_HZ >= 12_000 && DUCK_ATTACK_MS >= 20, "effects keep their ring; ducking no longer clicks on low horns");
    // The composer asks turbo for shift 3.0, and a piece made at 1.0 is never taken from the library again.
    assert.equal(TURBO_SHIFT, 3);
    const req = { mood: "epic" as const, seconds: 25, caption: "c", seed: 470877 };
    const oldKey = createHash("sha256").update(JSON.stringify({ v: 1, model: "ACE-Step/Ace-Step1.5@acestep-v15-turbo", caption: "c", seconds: 25, seed: 470877 })).digest("hex").slice(0, 24);
    assert.notEqual(compositionKey(req), oldKey);
  });

  await scenario("battle bed: single hits cut from a take, windows where the tokens fight, a steady random battle", () => {
    const rate = 8000;
    // A take of three clangs 0.6 s apart over a faint floor.
    const take = Float32Array.from({ length: rate * 2 }, (_, i) => {
      const t = (i / rate) % 0.6;
      return 0.0005 * Math.sin(i) + (i / rate < 1.8 ? 0.8 * Math.exp(-14 * t) * Math.sin((2 * Math.PI * 1800 * i) / rate) : 0);
    });
    const hits = splitHits(take, rate);
    assert.equal(hits.length, 3, JSON.stringify(hits));
    assert.ok(hits.every((h) => !impactProblems(take.subarray(h.from, h.to), rate).length), "each piece is one blow");
    assert.ok(Math.abs(hits[1]!.from / rate - 0.6) < 0.02);
    const ep = {
      donem: "1389",
      sahneler: [
        { harita: { savaslar: [{ ad: "Kosovo", konum: [21, 42], satir: 0 }] } },
        { harita: { birlikler: [{ yerler: [{ satir: 0 }, { satir: 1, kayip: 2 }] }] } },
        { kalabalik: [{ hareket: { tur: "hucum", satir: 1 } }] },
        { harita: { birlikler: [{ yerler: [{ satir: 0 }] }] } },
      ],
    } as unknown as Episode;
    const tl = {
      scenes: [0, 1, 2, 3].map((i) => ({ sceneIndex: i, start: i * 20, end: i * 20 + 18 })),
      lines: [0, 1, 2, 3].flatMap((i) => [0, 1].map((li) => ({ sceneIndex: i, lineIndex: li, start: i * 20 + 1 + li * 6 }))),
    } as unknown as EpisodeTimeline;
    const w = battleWindows(ep, tl);
    assert.deepEqual(w.map((x) => [x.start, x.end, x.kind]), [[1, 9, "uzak"], [26, 38, "yakin"], [46, 58, "yakin"]], "marker 8 s; a fight from its first loss (1 s before) and a charge to the scene's end; no losses, no battle");
    assert.deepEqual(battleWindows({ ...ep, donem: "1942" }, tl), w, "a modern war is heard too");
    assert.deepEqual(battleWindows({ ...ep, donem: "the old days" }, tl), [], "no year, no weapons to guess");
    const ev = battleEvents(w, "kosovo");
    assert.deepEqual(ev, battleEvents(w, "kosovo"), "the same episode, the same battle");
    assert.deepEqual(ev, battleEvents(w, "kosovo", "kilic"), "swords are the default age");
    assert.deepEqual([...new Set(ev.map((e) => e.what))].sort(), ["kilic", "nara"]);
    const inClose = ev.filter((e) => e.t >= 26 && e.t <= 38 && e.what === "kilic").length / 12;
    assert.ok(inClose > BED_RATES.kilic.yakin.kilic! * 0.5 && inClose < BED_RATES.kilic.yakin.kilic! * 1.6, `close fight: ${inClose.toFixed(1)} clashes/s`);
    assert.ok(ev.every((e) => w.some((x) => e.t >= x.start + 0.5 && e.t < x.end)), "nothing outside a battle");
    assert.ok(new Set(ev.filter((e) => e.what === "kilic").map((e) => e.variant % 16)).size >= 10, "many different swords");
    assert.equal(windowGain(w, 0.5), 0);
    assert.ok(windowGain(w, 30) === 1 && windowGain(w, 5) === 0.5, "a marker is heard at half");
    assert.ok(windowGain(w, 26.75) < 0.6 && windowGain(w, 37.5) < 0.5, "fades in and out");
    // The library: every sword take in turn, before the single Kenney recording.
    const sfxDir = path.join(__dirname, "..", "public", "sfx");
    const swords = sfxLibraryFiles(sfxDir, "kilic");
    if (swords.length > 1) assert.ok(swords.every((s) => /kilic-snm-\d{2}\.wav$/.test(s)) && swords.length >= 8);
    assert.equal(sfxLibraryFiles(sfxDir, "whoosh").length, 1);
    assert.ok(BATTLE_LUFS > AMBIENCE_LUFS && BATTLE_DUCK_RATIO < 8, "heard under the narrator, more than the ambience");
    assert.equal(periodSfxPrompt("kilic", "orta"), undefined, "swords are recordings, never MOSS");
  });

  await scenario("battle bed by age: swords, then muskets, volleys and cannon, then rifles, machine guns and shells", () => {
    // Owner, 26 Oct 2026: "top ve tüfek seslerini de bul, kaydet; başka bir video yapıldığında otomatik onu kullansın".
    assert.deepEqual(["44 BC", "1389", "1453", "1815", "1899", "1916", "1942", ""].map(armsOf), ["kilic", "kilic", "barut", "barut", "barut", "modern", "modern", undefined]);
    const w = [{ start: 0, end: 60, kind: "yakin" as const }, { start: 70, end: 90, kind: "uzak" as const }];
    const kinds = (arms: "barut" | "modern") => new Set(battleEvents(w, "x", arms).map((e) => e.what));
    assert.deepEqual([...kinds("barut")].sort(), ["kilic", "misket", "nara", "top_atisi"], "a gunpowder battle still clashes");
    assert.deepEqual([...kinds("modern")].sort(), ["makineli", "nara", "patlama", "top_atisi", "tufek"], "no swords in a modern war");
    // Owner, after the first gunpowder bed: "top ve tüfek sesleri az, çok kılıç sesi var" — gunfire leads.
    const barut = battleEvents(w, "x", "barut");
    const guns = barut.filter((e) => e.what === "misket" || e.what === "top_atisi").length;
    assert.ok(guns >= 3 * barut.filter((e) => e.what === "kilic").length, `gunfire ${guns} vs swords`);
    // A volley: a line of muskets within VOLLEY_SPREAD_S, side by side.
    const muskets = barut.filter((e) => e.what === "misket");
    const volley = muskets.find((e, i) => muskets.slice(i, i + VOLLEY_SHOTS).every((m) => m.t - e.t <= VOLLEY_SPREAD_S));
    assert.ok(volley, "at least one volley in a minute of gunpowder battle");
    const shots = battleEvents(w, "x", "modern").filter((e) => e.t < 60 && e.what === "tufek").length / 59.5;
    assert.ok(shots > BED_RATES.modern.yakin.tufek! * 0.5 && shots < BED_RATES.modern.yakin.tufek! * 1.6, `rifles: ${shots.toFixed(1)}/s`);
    assert.ok(battleEvents(w, "x", "modern").every((e) => w.some((x) => e.t >= x.start + 0.5 && e.t < x.end)), "nothing outside a battle");
    // An open-bolt gun: its bolt slams 30 ms before the first shot; the burst is still found.
    const rate = 8000;
    const burst = Float32Array.from({ length: rate * 2 }, (_, i) => {
      const t = i / rate;
      if (t >= 0.47 && t < 0.5) return 0.003 * Math.sin(i);
      return 0.0002 * Math.sin(i) + (t >= 0.5 && t < 0.9 ? 0.7 * Math.exp(-40 * ((t - 0.5) % 0.07)) * Math.sin(i * 1.3) : 0);
    });
    assert.equal(splitHits(burst, rate, 3).length, 1, "the bolt does not hide the burst");
    assert.ok(Math.abs(splitHits(burst, rate, 3)[0]!.from / rate - 0.49) < 0.03);
    // The library (scripts/v3/sfx-barut.ts): every age's weapons, single shots and cannon each one blow.
    const sfxDir = path.join(__dirname, "..", "public", "sfx");
    const lib = battleLibrary(sfxDir);
    if (lib.tufek.length) {
      assert.ok(lib.tufek.length >= 8 && lib.misket.length >= 6 && lib.makineli.length >= 6 && lib.top_atisi.length >= 6 && lib.patlama.length >= 3, JSON.stringify(Object.fromEntries(Object.entries(lib).map(([k, v]) => [k, Array.isArray(v) ? v.length : v]))));
      for (const f of [...lib.tufek, ...lib.misket, ...lib.top_atisi]) {
        const { samples, sampleRate } = readWavPcm16(readFileSync(f));
        assert.deepEqual(impactProblems(samples, sampleRate), [], path.basename(f));
      }
      assert.deepEqual(sfxLibraryFiles(sfxDir, "top_atisi"), lib.top_atisi, "a single cannon shot is a recording too");
    }
    assert.ok(!battleCredit("modern", true).includes("StillNorthMedia") && battleCredit("barut", true).includes("StillNorthMedia") && battleCredit("barut", true).includes("Free Firearm"));
  });

  await scenario("VoxCPM voices: style per emotion, description with accent, engine choice and the off switch", async () => {
    assert.equal(voxcpmText("Retreat!", "korkmus"), "(scared, trembling voice)Retreat!");
    assert.equal(voxcpmText("The die is cast.", "notr"), "The die is cast.", "a neutral line has no instruction");
    const general = { saglayici: "kokoro" as const, perde: 0, hiz: 1, exaggeration: 0, cfg: 0, sicaklik: 0, dil: "en" as const, kokoro_ses: "am_fenrir", tarif: "booming, gruff man: a general, a soldier, a pasha who loves a fight" };
    assert.equal(voxcpmDescription(general), "booming, gruff man, American English accent, clear studio recording");
    assert.equal(voxcpmDescription({ ...general, kokoro_ses: "bm_george", tarif: "older British-accented man: an emperor" }), "older man, British English accent, clear studio recording");
    assert.equal(voxcpmDescription({ ...general, voxcpm_tarif: "a raspy old Roman senator" }), "a raspy old Roman senator", "an explicit description wins");
    const owner = { saglayici: "chatterbox" as const, referans: "owner-a", perde: -2.5, hiz: 0.92, exaggeration: 0.45, cfg: 0.5, sicaklik: 0.7 };
    assert.deepEqual([...voxcpmLanguages({})], [], "off unless the owner turns it on");
    assert.deepEqual([...voxcpmLanguages({ ATOLYE_V3_TTS_EN: "voxcpm", ATOLYE_V3_TTS_TR: "kokoro" })], ["en"]);
    const on = new Set(["en", "tr"] as const);
    assert.equal(chooseEngine(general, "en", on, false), "voxcpm");
    assert.equal(chooseEngine(owner, "tr", on, false), "voxcpm", "the owner's recording is cloned");
    assert.equal(chooseEngine(general, "en", new Set(), false), "kokoro", "not turned on: the voice's own engine");
    assert.equal(chooseEngine(general, "en", on, true), "kokoro", "after a failure: the voice's own engine for the whole run");
    assert.equal(chooseEngine({ ...general, tarif: undefined }, "en", on, false), "kokoro", "nothing to clone or design from");
    // The English narrator is the owner's own voice through Chatterbox, even with VoxCPM on for English (4 Dec 2026).
    assert.equal(chooseEngine({ ...owner, referans: "owner-uzun", dil: "en", sabit_motor: true }, "en", on, false), "chatterbox", "a pinned engine stays");
    const map = JSON.parse(readFileSync("content/v3/voices.json", "utf8")) as { sesler: Record<string, { saglayici: string; referans?: string; sabit_motor?: boolean }> };
    assert.deepEqual([map.sesler["en-anlatici"]!.saglayici, map.sesler["en-anlatici"]!.referans, map.sesler["en-anlatici"]!.sabit_motor], ["chatterbox", "owner-uzun", true], "the Shorts narrator is the owner's 31 s clone");
    assert.ok(REFERENCE_TEXT.en.length > 40 && REFERENCE_TEXT.tr.length > 40);
    // The credits name the engines that voiced the lines, not the language's old default.
    assert.equal(voiceCredit(["voxcpm", "voxcpm"], "en"), "VoxCPM2 (OpenBMB, Apache-2.0), synthesized locally");
    assert.equal(voiceCredit(["voxcpm", "kokoro"], "en"), "Kokoro-82M (hexgrad, Apache-2.0), VoxCPM2 (OpenBMB, Apache-2.0), synthesized locally", "after a failure both engines are named");
    assert.match(voiceCredit(["chatterbox"], "tr"), /^Chatterbox Multilingual 0\.1\.7 \(Resemble AI, MIT\); karakter sesleri owner'ın kendi sesinden yerelde klonlandı\. .*Perth filigranı/);
    assert.doesNotMatch(voiceCredit(["voxcpm"], "tr"), /Perth/);
  });

  await scenario("stage directions are never spoken; VoxCPM gets them as its acting instruction", () => {
    assert.deepEqual(splitDirections("(steps up to the river, dramatic pause) If I cross, there's no turning back."), { speech: "If I cross, there's no turning back.", directions: ["steps up to the river, dramatic pause"] });
    assert.deepEqual(splitDirections("He should listen to the Senate! (puffing up) Or at least, to me."), { speech: "He should listen to the Senate! Or at least, to me.", directions: ["puffing up"] });
    assert.deepEqual(splitDirections("[aside] Very bold."), { speech: "Very bold.", directions: ["aside"] });
    assert.deepEqual(splitDirections("No directions here."), { speech: "No directions here.", directions: [] });
    assert.equal(splitDirections("(sighs) ").speech, "", "a line of only a direction says nothing");
    assert.equal(voxcpmText("Retreat is a bold strategy!", "korkmus", ["off map, panicked"]), "(scared, trembling voice, off map, panicked)Retreat is a bold strategy!");
    assert.equal(voxcpmText("The die is cast.", "notr", ["raising hand"]), "(raising hand)The die is cast.");
  });

  await scenario("a voiced line whose signal sticks is caught (Guadalcanal: Abe's last line was 3.3 s of a full-scale constant)", () => {
    const wav = (samples: number[], rate = 48000) => {
      const data = Buffer.alloc(samples.length * 2);
      samples.forEach((x, i) => data.writeInt16LE(x, i * 2));
      const head = Buffer.alloc(44);
      head.write("RIFF", 0, "ascii"); head.writeUInt32LE(36 + data.length, 4); head.write("WAVE", 8, "ascii");
      head.write("fmt ", 12, "ascii"); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
      head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
      head.write("data", 36, "ascii"); head.writeUInt32LE(data.length, 40);
      return Buffer.concat([head, data]);
    };
    const speech = Array.from({ length: 48000 }, (_, i) => Math.round(12000 * Math.sin(i * 0.05) * Math.sin(i * 0.0007)));
    const broken = [...speech.slice(0, 12000), ...Array.from({ length: 160000 }, () => 32767)];
    assert.ok(stuckSeconds(wav(speech)) <= STUCK_MAX_S, "speech passes");
    assert.ok(Math.abs(stuckSeconds(wav(broken)) - 160000 / 48000) < 0.01, "the stuck stretch is measured in seconds");
    assert.ok(stuckSeconds(wav(Array.from({ length: 48000 }, () => 0))) <= STUCK_MAX_S, "silence is not a stuck signal");
    assert.equal(stuckSeconds(Buffer.from("not a wav")), 0);
  });

  await scenario("the ear finds a stuck stretch in the mix before delivery; speech and silence pass", () => {
    const rate = 8000;
    const speechLike = (n: number, seed: number) => Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin(i * 0.31 + seed) * Math.abs(Math.sin(i * 0.0021)) + 0.05 * Math.sin(i * 1.7));
    const mix = new Float32Array(rate * 10);
    mix.set(speechLike(rate * 4, 1), 0);
    mix.fill(0.9, rate * 4, rate * 7); // 3 s of a loud constant
    mix.set(speechLike(rate * 3, 2), rate * 7);
    const found = brokenStretches(mix, rate);
    assert.equal(found.length, 1);
    assert.ok(Math.abs(found[0]!.start - 4) <= 0.25 && Math.abs(found[0]!.end - 7) <= 0.25, JSON.stringify(found));
    assert.deepEqual(brokenStretches(speechLike(rate * 6, 3), rate), []);
    assert.deepEqual(brokenStretches(new Float32Array(rate * 3), rate), [], "silence is not broken");
    const blip = new Float32Array(rate * 3); blip.fill(0.9, rate, rate + rate / 2); // half a second: under BROKEN_MIN_S
    assert.deepEqual(brokenStretches(blip, rate), []);
  });

  await scenario("the ear hears a horn where a noise belongs (owner, 13 Nov 2026: \"savaş borazanı sesi ... hala videonun bazı yerlerinde\"): a held swelling tone and a horn call are refused; a struck bell, a splash, a jingle and a wind bed are not", () => {
    const rate = 8000;
    let seed = 7;
    const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
    const tone = (s: number, f: (t: number) => number) => Float32Array.from({ length: Math.round(rate * s) }, (_, i) => f(i / rate));
    const sin = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);
    // MOSS's modern "small desk bell ringing twice" (Guadalcanal 35 s): 441 Hz and 1031 Hz held for 3 s, swelling to 2.5 s.
    const deskBell = tone(3, (t) => (0.3 + 0.7 * Math.min(1, t / 2.5)) * (0.75 + 0.25 * sin(2, t)) * (0.3 * sin(441, t) + 0.05 * sin(1031, t)) + 0.003 * noise());
    const bad = hornProblems(deskBell, rate);
    assert.equal(bad.length, 1, bad.join(" | "));
    assert.match(bad[0]!, /^borazan gibi: 44[01] Hz'lik ton 3,0 sn tutuyor \(0,0–3,0 sn, en yüksek yeri 2,\d sn'de\)$/);
    // "war drums and a bronze horn call" (22 Oct): a steady call on the harmonics of 198 Hz.
    const call = tone(3, (t) => 0.2 * sin(396, t) + 0.18 * sin(594, t) + 0.1 * sin(792, t) + 0.02 * noise());
    assert.ok(hornProblems(call, rate).length >= 1, "a held horn call");
    const held = heldTones(call, rate)[0]!;
    assert.ok(held.share > HORN_SHARE && held.end - held.start >= HORN_MIN_S, JSON.stringify(held));
    // A struck bell rings twice and dies away each time (the library's own bell passes).
    const struck = tone(3, (t) => [0, 0.8].reduce((a, at) => a + (t >= at ? Math.exp(-(t - at) / 0.15) * (0.4 * sin(523, t - at) + 0.2 * sin(1310, t - at)) : 0), 0) + 0.002 * noise());
    assert.deepEqual(hornProblems(struck, rate), [], "a struck bell decays");
    // Water: bursts of noise, no line held at all.
    const splash = tone(3, (t) => Math.exp(-((t % 0.9) / 0.25)) * 0.5 * noise());
    assert.deepEqual(heldTones(splash, rate), []);
    // A cartoon jingle (the Kenney "hata"): five notes of 0.15 s, none held for a second.
    const jingle = tone(0.8, (t) => 0.4 * sin([461, 418, 371, 332, 297, 262][Math.min(5, Math.floor(t / 0.15))]!, t));
    assert.deepEqual(hornProblems(jingle, rate), []);
    // An ambience bed: wind (low-passed noise) with a faint whistle 25 dB down — a place, not a horn.
    let lp = 0;
    const wind = tone(20, (t) => (lp = 0.97 * lp + 0.03 * noise()) * 3 + 0.004 * sin(620, t));
    assert.deepEqual(hornProblems(wind, rate), []);
    assert.ok(HORN_LOW_HZ >= 200, "a rumble under 200 Hz is the place's ground, not a horn");
  });

  await scenario("the ear hears a tick (owner, 12 Nov 2026: \"arkada bazı yerlerde cızıltı\"): a dropped sample and a line cut at silence are found and mended; a gunshot, hiss, a square wave and a soft onset are not ticks", () => {
    const rate = 48000;
    const pad = Math.round(0.04 * rate);
    // A voiced line as Tts writes it: 40 ms of digital silence, a vowel that starts and stops loud (the trim cut
    // mid-sound), 40 ms of silence; FFmpeg's silenceremove put one sample at 0 80 ms in (the junction it keeps).
    const vowelAt = (i: number) => (0.3 * Math.sin((2 * Math.PI * 150 * i) / rate) + 0.08 * Math.sin((2 * Math.PI * 900 * i) / rate) + 0.25);
    const n = Math.round(0.5 * rate);
    const line = new Float32Array(pad + n + pad);
    for (let i = 0; i < n; i++) line[pad + i] = vowelAt(i);
    const drop = pad + Math.round(0.04 * rate);
    const clean = Float32Array.from(line);
    line[drop] = 0;
    const found = ticks(line, rate);
    assert.deepEqual(found.map((t) => t.kind).sort(), ["dusme", "kenar", "kenar"], JSON.stringify(found));
    assert.ok(Math.abs(found.find((t) => t.kind === "dusme")!.t - drop / rate) < 1e-6);
    assert.deepEqual(ticks(clean, rate).map((t) => t.kind), ["kenar", "kenar"], "a line cut at silence ticks even without a drop");
    const fixed = declickClip(line, rate);
    assert.equal(fixed.repaired, 1);
    assert.deepEqual(ticks(fixed.samples, rate), [], "nothing left to hear");
    assert.equal(fixed.samples.length, line.length, "the line keeps its length (lip sync and timing)");
    assert.ok(Math.abs(fixed.samples[drop]! - clean[drop]!) < 0.01, `the dropped sample is back on its wave (${fixed.samples[drop]} vs ${clean[drop]})`);
    const mid = pad + Math.round(0.25 * rate);
    assert.equal(fixed.samples[mid], line[mid], "the voice between its ends is untouched");
    assert.equal(line[drop], 0, "the clip itself is not changed (a copy)");
    // Not ticks: a gunshot's crack inside a bed, hiss, a square wave (Kenney's error buzz), a line that fades in and out.
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
    const bed = Float32Array.from({ length: rate }, (_, i) => 0.05 * Math.sin((2 * Math.PI * 110 * i) / rate));
    for (let i = 0; i < 2400; i++) bed[20000 + i]! += 0.9 * Math.exp(-i / 300) * rnd();
    // (each faded at its own ends: a signal's first and last samples meet silence too)
    const faded = (x: Float32Array) => fadeClipEdges(x, rate, 0.01, 0.02);
    assert.deepEqual(ticks(faded(bed), rate), [], "a gunshot moves its neighbours too");
    assert.deepEqual(ticks(faded(Float32Array.from({ length: rate }, () => 0.2 * rnd())), rate), [], "hiss is not a tick");
    assert.deepEqual(ticks(faded(Float32Array.from({ length: rate }, (_, i) => (Math.floor((i * 440 * 2) / rate) % 2 ? 0.5 : -0.5))), rate), [], "a square wave is not a tick");
    const soft = fadeClipEdges(clean, rate, 0.01, 0.02);
    assert.deepEqual(ticks(soft, rate), [], "a line that fades in and out of silence");
    assert.equal(soft[pad]!, 0, "the fade starts from nothing at the first sound");
    assert.equal(soft[pad + n - 1]!, 0, "and ends in nothing at the last");
    // A wave touching zero on its way through is not silence; a long quiet tail is not a tick either.
    const crossing = Float32Array.from({ length: rate / 10 }, (_, i) => Math.round(1000 * Math.sin((2 * Math.PI * 200 * i) / rate)) / 1000);
    assert.deepEqual(ticks(faded(crossing), rate), []);
  });

  await scenario("SSML narration tags (ses-222): XML tags never reach TTS raw, breaks/prosody/emphasis/sub translate to pauses, tempo and acting cues while plain lines stay identical", () => {
    const plain = splitDirections("(whispers) Cross the river now.");
    assert.deepEqual(plain, { speech: "Cross the river now.", directions: ["whispers"] });
    assert.equal("speed" in plain, false, "plain lines add no speed key");

    const ssml = splitDirections('<speak><prosody rate="slow" pitch="low">Wait<break time="600ms"/>for the signal</prosody>, then <emphasis level="strong">strike</emphasis> <sub alias="the Fourteenth Legion">XIV</sub>!</speak>');
    assert.equal(ssml.speech, "Wait… for the signal, then strike the Fourteenth Legion!");
    assert.equal(ssml.speed, 0.92);
    assert.ok(ssml.directions.includes("dramatic pause") && ssml.directions.includes("slower pace") && ssml.directions.includes("lower, deeper voice") && ssml.directions.includes("emphasized delivery"), JSON.stringify(ssml.directions));
    assert.equal(parseSsmlNarration('<prosody rate="112%">March!</prosody>').speed, 1.12);
  });

  await scenario("royalty-free music license verification (ses-225): vague 'royalty-free', NC/ND and unattributed CC-BY beds are rejected; ACE-Step, CC0 and attributed CC-BY pass", () => {
    assert.equal(musicLicenseProblem(composedTrack("/tmp/a.wav", "epic")), undefined, "ACE-Step local bed passes");
    assert.equal(musicLicenseProblem({ title: "atolye-bed-01", license: "CC0-1.0", attribution: null }), undefined);
    assert.equal(musicLicenseProblem({ title: "duck", license: "CC-BY-4.0", attribution: '"duck" Kevin MacLeod' }), undefined);
    assert.match(musicLicenseProblem({ title: "mystery", license: "Royalty-Free" }) ?? "", /doğrulanmadı \(UNKNOWN\)/);
    assert.match(musicLicenseProblem({ title: "nc", license: "CC BY-NC 4.0", attribution: "Author" }) ?? "", /doğrulanmadı \(NC\)/);
    assert.match(musicLicenseProblem({ title: "no-credit", license: "CC-BY-4.0", attribution: "" }) ?? "", /zorunlu atıf/);
    assert.match(musicLicenseProblem({ title: "missing", license: null }) ?? "", /belirtilmemiş/);
    const pool = [
      track("epic", "armies"),
      { ...track("epic", "shady"), license: "Royalty-free platform pack" },
      { ...track("epic", "uncredited"), attribution: null },
    ];
    assert.deepEqual(verifiedMusicTracks(pool, {}).map((t) => t.title), ["armies"]);
  });

  console.log(`V3 mix smoke: PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
