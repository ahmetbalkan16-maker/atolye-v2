/**
 * V3 smoke: the second pass of "the brains that see a fault fix it" (owner, 4 Dec 2026). Three findings that only reported
 * now act in the retouch round: text over text (LayoutRepair), a period picture the search did not find (PictureWiden) and
 * the sound findings with a deterministic fix (SoundRepair). No model, no network, no GPU, no FFmpeg.
 * Run: npx tsx scripts/smoke-v3-brain-intervention-2.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { layoutFaults } from "../src/lib/v3/council/LayoutCheck";
import { applyLayoutFixes, layoutFixLine, MAX_LAYOUT_FIXES, planLayoutFixes } from "../src/lib/v3/council/LayoutRepair";
import { applyPictureWiden, mainArticle, MAX_WIDENED_PER_ROUND, planPictureWiden, widenedTerms } from "../src/lib/v3/council/PictureWiden";
import { planRetouch, retouchDebate, withDirector } from "../src/lib/v3/council/RetouchBrain";
import { applySoundFix, BED_TRIM_RETOUCH_MAX_DB, correctedTarget, deeperBedCut, LOUDNESS_RANGE, MAX_RETAKES_PER_ROUND, planSoundFixes, readSoundState, retakeKey, soundFixLine, soundFixStep, VOICE_LIFT_MAX_DB, voiceLift } from "../src/lib/v3/council/SoundRepair";
import { assertEpisode } from "../src/lib/v3/episode/EpisodeValidator";
import type { Episode, EpisodeScene, SceneLine } from "../src/lib/v3/episode/EpisodeTypes";
import type { EpisodeTimeline } from "../src/lib/v3/timeline/Timeline";
import { BED_TRIM_MAX_DB, mixGraph } from "../src/lib/v3/mix/Mixer";
import { lineKeys, type LineKeyParts, type VoiceProfile } from "../src/lib/v3/tts/Tts";
import type { V3LayoutBox } from "../src/lib/v3/render/RenderPlanTypes";

let scenarios = 0;
function scenario(name: string, fn: () => void) {
  try {
    fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
}

const base = assertEpisode(JSON.parse(readFileSync(path.join("content", "v3", "ornekler", "rubicon-an.json"), "utf8")));
const night: EpisodeScene = { ...base.sahneler[1]!, kalabalik: undefined };
const line = (karakter: string, metin: string): SceneLine => ({ karakter, metin, duygu: "notr" });

/** One scene of five lines, three seconds each (0, 3, 6, 9, 12 s): the clock the faults are placed on. */
function fiveLineScene(extra: Partial<EpisodeScene> = {}): { episode: Episode; timeline: EpisodeTimeline } {
  const sc: EpisodeScene = {
    ...night,
    id: "s1-pazar",
    satirlar: [line("anlatici", "Amsterdam, 1637."), line("caesar", "Hmm."), line("legionary", "Right."), line("caesar", "Sold."), line("anlatici", "It all fell apart.")],
    ...extra,
  };
  const episode: Episode = { ...base, soru: "How did one tulip cost more than a house?", sahneler: [sc] };
  const timeline = {
    lines: sc.satirlar.map((l, i) => ({ sceneIndex: 0, lineIndex: i, speaker: l.karakter, start: i * 3, end: i * 3 + 2.8 })),
    scenes: [{ sceneIndex: 0, start: 0, end: 15 }],
    duration: 15,
  } as unknown as EpisodeTimeline;
  return { episode, timeline };
}

const box = (tur: V3LayoutBox["tur"], ad: string, x: number, y: number, w: number, h: number): V3LayoutBox => ({ tur, ad, x, y, w, h });
/** Probes every 15 frames (0.5 s) from `from` to `to` seconds at 30 fps with the same boxes. */
function probes(from: number, to: number, ogeler: V3LayoutBox[]) {
  const kareler = [];
  for (let f = Math.round(from * 30); f < Math.round(to * 30); f += 15) kareler.push({ kare: f, ogeler });
  return { fps: 30, width: 1080, height: 1920, every: 15, kareler };
}

scenario("L1 a place card printed over a speech balloon in the hook moves to the next line that starts after the overlap, and the episode still validates", () => {
  const { episode: ep, timeline } = fiveLineScene({ yazi_karti: [{ metin: "Amsterdam", alt_metin: "1637", stil: "yer_tarih", satir: 0 }] });
  // The card's box is named by its text (the probe's name), the balloon by the spoken words.
  const faults = layoutFaults(probes(0, 2.5, [box("baslik", "Amsterdam1637", 60, 80, 400, 120), box("balon", "Welcome to the market!", 100, 100, 500, 90)]));
  assert.equal(faults.length, 1);
  assert.equal(faults[0]!.tur, "ustuste");
  assert.deepEqual(faults[0]!.kutular!.map((b) => b.tur).sort(), ["balon", "baslik"], "the fault names its two boxes");
  const plan = planLayoutFixes(ep, faults, timeline);
  assert.equal(plan.acik.length, 0);
  assert.equal(plan.fixes.length, 1);
  const fix = plan.fixes[0]!;
  assert.equal(fix.oge.oge, "yazi_karti");
  assert.equal(fix.yeniSatir, 1, "line 1 starts at 3 s, after the overlap that ended at 2.5 s");
  const fixed = assertEpisode(applyLayoutFixes(ep, plan.fixes));
  assert.equal(fixed.sahneler[0]!.yazi_karti![0]!.satir, 1);
  assert.match(layoutFixLine(fix), /1\. → 2\. satır/);
  // The same fix applied twice changes nothing more (it is put into two script files, each once).
  assert.deepEqual(applyLayoutFixes(fixed, plan.fixes), fixed);
  // A round opens by itself from the render step; the debate names the fix.
  const round = planRetouch({ round: 0, likenesses: [], sets: [], yerlesim: plan.fixes });
  assert.equal(round?.adim, "render");
  assert.ok(retouchDebate(round!).some((d) => d.rol === "Kalite beyni" && d.metin.includes("Amsterdam")));
  assert.equal(withDirector(round, 0, { ozet: "x", duzeltmeler: [] } as never)?.yerlesim?.length, 1, "kept when AYAS adds nothing");
});

scenario("L2 a word card over an info card's title: the title card (later or equal) gives way, never the info card's rows", () => {
  const { episode: ep, timeline } = fiveLineScene({
    yazi_karti: [{ metin: "CRISIS", stil: "kelime", satir: 1 }],
    bilgi_kartlari: [{ tur: "sayac", satir: 1, bitis_satir: 2, baslik: "Price of one bulb", deger: 5000, baslangic: 0, etiket: "guilders" }],
  });
  const faults = layoutFaults(probes(3, 5.5, [box("kapak", "CRISIS", 200, 800, 600, 200), box("kart", "Price of one bulb", 150, 760, 700, 100)]));
  assert.equal(faults.length, 1);
  const plan = planLayoutFixes(ep, faults, timeline);
  assert.equal(plan.fixes.length, 1, JSON.stringify(plan.acik));
  assert.equal(plan.fixes[0]!.oge.oge, "yazi_karti", "the word card moves; the info card stays put");
  const fixed = assertEpisode(applyLayoutFixes(ep, plan.fixes));
  assert.equal(fixed.sahneler[0]!.yazi_karti![0]!.satir, 2, "now on a line that starts after 5.5 s: line 2 starts at 6");
  assert.equal(fixed.sahneler[0]!.bilgi_kartlari![0]!.satir, 1);
});

scenario("L3 when only an info card can move, its span and rows shift together; when no line is left, a title card is dropped but an info card never", () => {
  const info = { tur: "liste" as const, satir: 1, bitis_satir: 2, baslik: "Why it fell", maddeler: [{ metin: "Credit dried up", satir: 1 }, { metin: "Buyers walked away", satir: 2 }] };
  const { episode: ep, timeline } = fiveLineScene({ bilgi_kartlari: [info] });
  const faults = layoutFaults(probes(3, 6, [box("kart", "Why it fell", 150, 700, 700, 100), box("kapak", "Opening cover title", 150, 720, 700, 100)]));
  // The second box is the episode's cover (no card carries that text): the info card is the one data element.
  const plan = planLayoutFixes(ep, faults, timeline);
  assert.equal(plan.fixes.length, 1, JSON.stringify(plan.acik));
  assert.equal(plan.fixes[0]!.oge.oge, "bilgi_karti");
  const shifted = assertEpisode(applyLayoutFixes(ep, plan.fixes)).sahneler[0]!.bilgi_kartlari![0]!;
  const d = plan.fixes[0]!.yeniSatir! - 1;
  assert.ok(d >= 1);
  assert.equal(shifted.satir, 1 + d);
  assert.equal(shifted.bitis_satir, 2 + d);
  assert.deepEqual(shifted.maddeler!.map((m) => m.satir), [1 + d, 2 + d], "the rows' lines move with the card");
  // A card on the last line with the overlap running to the scene's end has nowhere to go: dropped.
  const last = fiveLineScene({ yazi_karti: [{ metin: "THE END", stil: "bilgi", satir: 4 }] });
  const lateFaults = layoutFaults(probes(12, 14, [box("baslik", "THE END", 700, 80, 300, 100), box("balon", "It all fell apart.", 650, 90, 400, 90)]));
  const late = planLayoutFixes(last.episode, lateFaults, last.timeline);
  assert.equal(late.fixes.length, 1);
  assert.equal(late.fixes[0]!.yeniSatir, undefined);
  assert.equal(applyLayoutFixes(last.episode, late.fixes).sahneler[0]!.yazi_karti!.length, 0);
});

scenario("L4 a card that only repeats the other box's words is dropped, not moved", () => {
  const { episode: ep, timeline } = fiveLineScene({
    yazi_karti: [{ metin: "Tulip Mania", stil: "bilgi", satir: 0 }],
    bilgi_kartlari: [{ tur: "liste", satir: 0, bitis_satir: 1, baslik: "Tulip Mania", maddeler: [{ metin: "1634 boom", satir: 0 }, { metin: "1637 bust", satir: 1 }] }],
  });
  const faults = layoutFaults(probes(0, 2.5, [box("kapak", "TULIP MANIA", 200, 300, 600, 200), box("kart", "Tulip Mania", 150, 280, 700, 100)]));
  const plan = planLayoutFixes(ep, faults, timeline);
  assert.equal(plan.fixes.length, 1);
  assert.equal(plan.fixes[0]!.yeniSatir, undefined, "dropped");
  assert.match(plan.fixes[0]!.neden, /aynı yazıyı/);
  assert.equal(assertEpisode(applyLayoutFixes(ep, plan.fixes)).sahneler[0]!.yazi_karti!.length, 0);
});

scenario("L5 a box no data element draws stays a reported fault, not a guess", () => {
  const { episode: ep, timeline } = fiveLineScene();
  const faults = layoutFaults(probes(0, 2.5, [box("balon", "Welcome to the market!", 100, 100, 500, 90), box("hud", "legend", 120, 110, 400, 80)]));
  const plan = planLayoutFixes(ep, faults, timeline);
  assert.equal(plan.fixes.length, 0);
  assert.equal(plan.acik.length, 1);
  assert.match(plan.acik[0]!.neden, /veri öğesine bağlanamadı/);
  // An edge fault carries no boxes and is not touched; a fault before the first scene (the cover) cannot be placed.
  assert.equal(planLayoutFixes(ep, [{ tur: "kenar", from: 1, to: 2, ayrinti: "x" }], timeline).fixes.length, 0);
  const cover = { ...timeline, scenes: [{ sceneIndex: 0, start: 3.5, end: 18 }] } as unknown as EpisodeTimeline;
  const onCover = planLayoutFixes(ep, layoutFaults(probes(0, 2, [box("kapak", "Title", 100, 100, 400, 100), box("kapak", "Title again", 110, 110, 400, 100)])), cover);
  assert.equal(onCover.fixes.length, 0);
  assert.match(onCover.acik[0]!.neden, /sahneye bağlanamadı/);
});

scenario("L6 fixes are capped per round and an element is fixed once", () => {
  const cards = Array.from({ length: 8 }, (_, i) => ({ metin: `Card ${i}`, stil: "bilgi" as const, satir: 0 }));
  const { episode: ep, timeline } = fiveLineScene({ yazi_karti: cards.slice(0, 1) });
  assert.ok(MAX_LAYOUT_FIXES >= 1);
  const twice = layoutFaults({ ...probes(0, 2.5, [box("baslik", "Card 0", 60, 80, 400, 120), box("balon", "Welcome to the market!", 100, 100, 500, 90)]) });
  const plan = planLayoutFixes(ep, [...twice, ...twice], timeline);
  assert.equal(plan.fixes.length, 1, "the same card is not fixed twice");
});

scenario("P1 an empty picture search gets a widened second search list within the validator's limits, and `an` stays the fallback", () => {
  const { episode } = fiveLineScene();
  const sc: EpisodeScene = {
    ...episode.sahneler[0]!,
    mekan: "Amsterdam tavern",
    arka_plan_sorgusu: { ...episode.sahneler[0]!.arka_plan_sorgusu, en: "Dutch tulip market painting", wiki: "Tulip mania", ara: ["tulip mania 1637"], an: "Dutch traders around a table of bulbs, 1630s" },
    gorseller: [{ satir: 3, en: "Semper Augustus bulb", an: "A striped tulip" }],
  };
  const ep: Episode = { ...episode, konu: "Tulip mania", donem: "1634–1637", sahneler: [sc, { ...sc, id: "s2-borsa", arka_plan_sorgusu: { ...sc.arka_plan_sorgusu, wiki: "Tulip mania" } }] };
  const fixes = planPictureWiden(ep, [{ sahne: "s1-pazar" }, { sahne: "s1-pazar", satir: 3 }]);
  assert.equal(fixes.length, 2);
  const [main, moment] = fixes as [(typeof fixes)[number], (typeof fixes)[number]];
  assert.ok(main.ara.length >= 1 && main.ara.length <= 3 && main.ara.every((a) => a.length <= 80));
  assert.ok(main.ara.some((a) => /17th century|1634/.test(a)), `the period is in the broader words: ${main.ara.join(" | ")}`);
  assert.ok(!main.ara.includes("tulip mania 1637"), "an already-searched term is not repeated");
  assert.equal(main.wiki, undefined, "the scene's article is already the episode's main one");
  assert.ok(moment.ara.length >= 1, "the moment picture is widened with the scene's article and the period");
  const fixed = assertEpisode(applyPictureWiden(ep, fixes));
  assert.deepEqual(fixed.sahneler[0]!.arka_plan_sorgusu.ara, main.ara);
  assert.equal(fixed.sahneler[0]!.arka_plan_sorgusu.en, "Dutch tulip market painting", "en is the judge's subject: untouched");
  assert.equal(fixed.sahneler[0]!.arka_plan_sorgusu.an, "Dutch traders around a table of bulbs, 1630s", "the designed picture stays the fallback");
  assert.deepEqual(fixed.sahneler[0]!.gorseller![0]!.ara, moment.ara);
  assert.equal(fixed.sahneler[0]!.gorseller![0]!.an, "A striped tulip");
  // The round opens from "gorsel".
  assert.equal(planRetouch({ round: 0, likenesses: [], sets: [], genisletme: fixes })?.adim, "gorsel");
  // A second widening never repeats the first one's words.
  const again = planPictureWiden(fixed, [{ sahne: "s1-pazar" }]);
  for (const f of again) for (const a of f.ara.filter((x) => !fixed.sahneler[0]!.arka_plan_sorgusu.ara!.includes(x))) assert.ok(!main.ara.includes(a), `${a} was searched in round 1`);
});

scenario("P2 a scene whose own article found nothing falls back to the episode's main article; unknown scenes and file pictures are skipped", () => {
  const { episode } = fiveLineScene();
  const mk = (id: string, wiki: string | undefined): EpisodeScene => ({ ...episode.sahneler[0]!, id, mekan: "Haarlem", arka_plan_sorgusu: { ...episode.sahneler[0]!.arka_plan_sorgusu, en: "Haarlem tulip fields", ...(wiki ? { wiki } : {}), ara: undefined } });
  const ep: Episode = { ...episode, konu: "Tulip mania", donem: "1637", sahneler: [mk("a", "Tulip mania"), mk("b", "Tulip mania"), mk("c", "Haarlem")] };
  assert.equal(mainArticle(ep), "Tulip mania", "two scenes search it first");
  const w = widenedTerms(ep, ep.sahneler[2]!, ep.sahneler[2]!.arka_plan_sorgusu);
  assert.equal(w.wiki, "Tulip mania", "the main article becomes the page");
  const fix = planPictureWiden(ep, [{ sahne: "c" }])[0]!;
  assert.ok(fix.ara.includes("Haarlem"), "the scene's own article stays searchable as a plain word");
  assert.equal(fix.wiki, "Tulip mania");
  assert.equal(planPictureWiden(ep, [{ sahne: "nope" }, { sahne: "c", satir: 99 }]).length, 0);
  const withFile: Episode = { ...ep, sahneler: [{ ...ep.sahneler[0]!, arka_plan_sorgusu: { ...ep.sahneler[0]!.arka_plan_sorgusu, dosya: "x.jpg", lisans: "CC0", yazar: "me" } }] };
  assert.equal(planPictureWiden(withFile, [{ sahne: "a" }]).length, 0, "a given file is not searched");
  assert.equal(planPictureWiden(ep, [{ sahne: "a" }, { sahne: "b" }, { sahne: "c" }, { sahne: "a", satir: 0 }], { maxPerRound: 2 }).length, 2);
  assert.ok(MAX_WIDENED_PER_ROUND >= 1);
});

const lines = Array.from({ length: 6 }, (_, i) => ({ sceneIndex: i < 3 ? 0 : 1, lineIndex: i % 3, start: i * 4, end: i * 4 + 3.8 }));
const ids = ["s1-a", "s2-b"];

scenario("S1 a click left in a voiced line becomes a line to voice again, from the ses step; a loudness miss only mixes again", () => {
  const p = planSoundFixes({ tikKalan: [4], satirlar: lines, sahneIdleri: ids });
  assert.deepEqual(p.fix!.tekrar, [{ sahne: "s2-b", satir: 1, neden: "tık kaldı" }]);
  assert.equal(soundFixStep(p.fix!), "ses");
  const round = planRetouch({ round: 0, likenesses: [], sets: [], ses: p.fix! });
  assert.equal(round?.adim, "ses");
  assert.ok(retouchDebate(round!).some((d) => d.rol === "Ses beyni" && d.metin.includes("s2-b#2")));
  // The state keeps the take count per line; the TTS cache key of a retaken line differs, the first take's never does.
  const state = applySoundFix(undefined, p.fix!);
  assert.deepEqual(state.tekrar, { [retakeKey("s2-b", 1)]: 1 });
  const voice: VoiceProfile = { saglayici: "voxcpm", perde: 0, hiz: 1, exaggeration: 0.5, cfg: 0.5, sicaklik: 0.8 };
  const parts: LineKeyParts = { model: "m", speech: "Sold.", voice, provider: "voxcpm", boost: 0, speed: 1, refHash: "", language: "en", emotion: "notr", directions: [] };
  assert.deepEqual(lineKeys({ ...parts, retake: 0 }), lineKeys(parts), "no retake: the key every earlier run made");
  assert.notEqual(lineKeys({ ...parts, retake: 1 }).cache, lineKeys(parts).cache, "a new take is a new file");
  assert.notEqual(lineKeys({ ...parts, retake: 1 }).take, lineKeys(parts).take, "and a new seed");
  assert.notEqual(lineKeys({ ...parts, retake: 2 }).cache, lineKeys({ ...parts, retake: 1 }).cache);
  const loud = planSoundFixes({ seviye: { lufs: -16.4, truePeakDb: -2 }, satirlar: lines, sahneIdleri: ids });
  assert.equal(loud.fix!.hedefLufs, -11.6, "−14 − (−16.4 − −14) = −11.6");
  assert.equal(soundFixStep(loud.fix!), "miks");
  assert.equal(planSoundFixes({ seviye: { lufs: -14.3, truePeakDb: -1.6 }, satirlar: lines, sahneIdleri: ids }).fix, undefined, "within the bar: nothing to do");
});

scenario("S2 the narrator not clear over the beds after the mixer's own cut is cut deeper, up to a cap; a stuck stretch inside a line re-voices it, one outside is reported", () => {
  const p = planSoundFixes({ balans: { farkLu: 5.5, yakinPay: 0.3, konusmaSn: 20 }, bedTrimDb: 3, satirlar: lines, sahneIdleri: ids });
  assert.equal(p.fix!.kisDb, 3 + Math.ceil(8 + 1 - 5.5), "the cut grows by what the median is short of the target plus one dB");
  assert.equal(soundFixStep(p.fix!), "miks");
  assert.equal(deeperBedCut({ farkLu: 9, yakinPay: 0.05, konusmaSn: 20 }, 0, 0), undefined, "a passing margin is never cut");
  assert.equal(deeperBedCut({ farkLu: 2, yakinPay: 0.9, konusmaSn: 20 }, 9, 0), BED_TRIM_RETOUCH_MAX_DB, "capped");
  assert.ok(BED_TRIM_RETOUCH_MAX_DB > BED_TRIM_MAX_DB, "the retouch round may cut deeper than the mixer's own pass");
  assert.equal(deeperBedCut({ farkLu: 2, yakinPay: 0.9, konusmaSn: 20 }, BED_TRIM_RETOUCH_MAX_DB, 0), undefined, "no room left");
  const stuck = planSoundFixes({ bozuk: [{ start: 8.5, end: 11 }, { start: 60, end: 62 }], satirlar: lines, sahneIdleri: ids });
  assert.deepEqual(stuck.fix!.tekrar.map((x) => `${x.sahne}#${x.satir}`), ["s1-a#2"], "8.5–11 s lies in the line 8–11.8 s");
  assert.equal(stuck.acik.length, 1, "the stretch outside every line has no safe fix");
  assert.match(stuck.acik[0]!, /satırın içinde değil/);
  // A line that was already given its takes is not re-voiced forever.
  const spent = planSoundFixes({ tikKalan: [4], satirlar: lines, sahneIdleri: ids, durum: { tekrar: { [retakeKey("s2-b", 1)]: 2 } } });
  assert.equal(spent.fix, undefined);
  assert.match(spent.acik[0]!, /yeni kayıt denendi/);
  // A round's caps.
  const many = planSoundFixes({ tikKalan: [0, 1, 2, 3, 4, 5], satirlar: lines, sahneIdleri: ids });
  assert.equal(many.fix!.tekrar.length, Math.min(6, MAX_RETAKES_PER_ROUND));
});

scenario("S3 sound fixes build on earlier rounds and an unreadable state file means no state", () => {
  const r1 = applySoundFix(undefined, { tekrar: [], kisDb: 6, hedefLufs: -12 });
  const r2 = planSoundFixes({ seviye: { lufs: -12.9, truePeakDb: -2 }, balans: { farkLu: 6, yakinPay: 0.2, konusmaSn: 10 }, bedTrimDb: 6, satirlar: lines, sahneIdleri: ids, durum: r1 });
  assert.equal(r2.fix!.hedefLufs, -13.1, "the miss is measured under the target the mix aimed at: −12 − (−12.9 − −14)");
  assert.equal(r2.fix!.kisDb, 9, "6 dB applied, 3 more (8 + 1 − 6)");
  assert.deepEqual(applySoundFix(r1, r2.fix!), { tekrar: {}, kisDb: 9, hedefLufs: -13.1 });
  assert.equal(readSoundState("nope"), undefined);
  assert.deepEqual(readSoundState({ tekrar: { "a#1": 2, "b#2": "x" }, kisDb: 99, hedefLufs: -30 }), { tekrar: { "a#1": 2 } }, "out-of-range numbers are dropped");
  assert.equal(correctedTarget(undefined, -14), undefined);
  assert.equal(correctedTarget({ lufs: -30, truePeakDb: -3 }, -14), LOUDNESS_RANGE.max, "clamped to the range");
  assert.equal(correctedTarget({ lufs: -14, truePeakDb: 0.4 }, -14), -15.9, "over the true-peak ceiling the target comes down by the excess and half a dB");
});

scenario("S4 the mixer's graph is unchanged by the new settings (they act on the trim and the loudness target only)", () => {
  const g = (trim?: number) => mixGraph({ beds: ["[2:a]anull[m0]"], ambience: [], duration: 10 }, trim === undefined ? {} : { bedTrimDb: trim });
  assert.deepEqual(g(), g(0));
  assert.ok(g(8).some((l) => l.includes("volume=-8dB")), "a deeper cut than the mixer's own 6 dB is expressible");
});

scenario("S5 the bed cut spent, the voices are lifted over every bed (owner, 7 Dec 2026, fridge Short: the narrator too quiet; 10 dB of music cut gave 5.6 -> 8.0 LU)", () => {
  const fridge = { farkLu: 8, yakinPay: 0.32, konusmaSn: 61.6 };
  const p = planSoundFixes({ balans: fridge, bedTrimDb: 0, satirlar: lines, sahneIdleri: ids, durum: { tekrar: {}, kisDb: BED_TRIM_RETOUCH_MAX_DB } });
  assert.equal(p.fix!.kisDb, undefined, "no room left in the bed cut");
  assert.equal(p.fix!.anlaticiDb, 2, "only the close moments fail: 2 dB");
  assert.equal(soundFixStep(p.fix!), "miks");
  assert.match(soundFixLine(p.fix!), /2 dB kaldırılacak/);
  assert.equal(voiceLift({ farkLu: 5, yakinPay: 0.4, konusmaSn: 9 }, 0), 4, "short of the target: what it lacks plus one");
  assert.equal(voiceLift({ farkLu: 2, yakinPay: 0.9, konusmaSn: 9 }, 5), VOICE_LIFT_MAX_DB, "capped");
  assert.equal(voiceLift({ farkLu: 2, yakinPay: 0.9, konusmaSn: 9 }, VOICE_LIFT_MAX_DB), undefined, "spent");
  assert.equal(voiceLift({ farkLu: 9, yakinPay: 0.1, konusmaSn: 9 }, 0), undefined, "a passing margin is never lifted");
  const spent = planSoundFixes({ balans: fridge, satirlar: lines, sahneIdleri: ids, durum: { tekrar: {}, kisDb: BED_TRIM_RETOUCH_MAX_DB, anlaticiDb: VOICE_LIFT_MAX_DB } });
  assert.equal(spent.fix, undefined);
  assert.match(spent.acik[0]!, /yükseltildi/);
  assert.deepEqual(applySoundFix({ tekrar: {}, kisDb: 10 }, p.fix!), { tekrar: {}, kisDb: 10, anlaticiDb: 2 });
  assert.deepEqual(readSoundState({ tekrar: {}, anlaticiDb: 3 }), { tekrar: {}, anlaticiDb: 3 });
  assert.deepEqual(readSoundState({ tekrar: {}, anlaticiDb: 40 }), { tekrar: {} }, "out of range dropped");
  const g = (lift?: number) => mixGraph({ beds: ["[2:a]anull[m0]"], ambience: [], duration: 10 }, lift === undefined ? {} : { voiceLiftDb: lift });
  assert.deepEqual(g(), g(0), "0 is the unlifted graph, byte for byte");
  assert.ok(g(4)[0]!.startsWith("[0:a]aformat=channel_layouts=stereo,volume=4dB"), "the voices are lifted before they key the ducks");
});

scenario("R1 one round can carry all three fixes beside the older ones and starts from the earliest step", () => {
  const { episode: ep, timeline } = fiveLineScene({ yazi_karti: [{ metin: "Amsterdam", alt_metin: "1637", stil: "yer_tarih", satir: 0 }] });
  const layout = planLayoutFixes(ep, layoutFaults(probes(0, 2.5, [box("baslik", "Amsterdam1637", 60, 80, 400, 120), box("balon", "Welcome to the market!", 100, 100, 500, 90)])), timeline).fixes;
  const wide = planPictureWiden({ ...ep, konu: "Tulip mania", donem: "1637" }, [{ sahne: "s1-pazar" }]);
  const ses = planSoundFixes({ seviye: { lufs: -17, truePeakDb: -3 }, satirlar: lines, sahneIdleri: ids }).fix!;
  const all = planRetouch({ round: 0, likenesses: [], sets: [], yerlesim: layout, genisletme: wide, ses })!;
  assert.equal(all.adim, "gorsel", "gorsel comes before render and miks");
  assert.equal(all.yerlesim!.length, 1);
  assert.equal(all.ses?.hedefLufs, -11);
  assert.equal(planRetouch({ round: 0, likenesses: [], sets: [], yerlesim: layout, ses })!.adim, "render");
  assert.equal(planRetouch({ round: 0, likenesses: [], sets: [], ses: { tekrar: [{ sahne: "s1-a", satir: 0, neden: "tık kaldı" }] }, yerlesim: layout })!.adim, "ses");
  assert.equal(planRetouch({ round: 2, likenesses: [], sets: [], yerlesim: layout }), undefined, "the round limit holds");
  assert.equal(planRetouch({ round: 0, likenesses: [], sets: [], yerlesim: [], genisletme: [] }), undefined, "nothing to do, no round");
});

console.log(`PASS (${scenarios} scenarios)`);
