/**
 * V3 smoke: the brains that see a fault also fix it (owner, 4 Dec 2026: "her beyine bak; müdahale etmesi gerekirken
 * müdahale etmeyen, görmesi gerekirken görmeyen beyinler artık halletsinler"). Scenarios use the tulip Short's evidence
 * shape: six "anlatılan ekranda görünmüyor" findings, the counter card "1 bid" under "no one bought", two characters at one
 * spot. No model, no network, no GPU.
 * Run: npx tsx scripts/smoke-v3-brain-intervention.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { COINCIDENT_X } from "../src/lib/v3/director/Director";
import { BRAIN_NAMES, CouncilLog } from "../src/lib/v3/council/Council";
import { planRetouch, retouchDebate, withDirector } from "../src/lib/v3/council/RetouchBrain";
import { applyShowFixes, lineKeywords, MAX_PER_ROUND, planShowTold, showFixStep, toldNumber } from "../src/lib/v3/council/ShowTold";
import { cardContradictions, closingSpeakerMismatch, coincidentBlocking, reviewScriptData } from "../src/lib/v3/council/ScriptDataCheck";
import { qcRowCheck } from "../src/lib/v3/council/QualityGate";
import { assertEpisode } from "../src/lib/v3/episode/EpisodeValidator";
import type { Episode, EpisodeScene, SceneLine } from "../src/lib/v3/episode/EpisodeTypes";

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
// The Rubicon night scene without its crowd (whose move names line numbers of the original lines).
const night: EpisodeScene = { ...base.sahneler[1]!, kalabalik: undefined };

const line = (karakter: string, metin: string): SceneLine => ({ karakter, metin, duygu: "notr" });
const NARRATOR_LINES = [
  "How Did One Tulip Cost More Than a House?",
  "By 1634, speculators rushed in, prices soared, and contracts traded for bulbs no one ever saw.",
  "At the peak, a Semper Augustus bulb sold for over 10 times a skilled worker's yearly wage.",
  "February 1637: the auctioneer kept lowering prices. Still, no one bought.",
  "Most contracts went unpaid.",
  "The Dutch economy stayed rich.",
];

/** The tulip Short's shape on the Rubicon sample's valid cast: narrator lines in scenes with a stage, none shown. */
function tulipLike(): { episode: Episode; misses: { sceneIndex: number; lineIndex: number }[] } {
  const scenes: EpisodeScene[] = NARRATOR_LINES.map((text, i) => ({
    ...night,
    id: `s${i + 1}-tulip`,
    mekan: "A busy Dutch tavern, tulip bulbs on the tables",
    arka_plan_sorgusu: { ...night.arka_plan_sorgusu, wiki: "Tulip mania", en: "Dutch tavern, 1630s" },
    sahne_duzeni: [{ karakter: "caesar", x: 0.3, yon: "sag" }, { karakter: "legionary", x: 0.7, yon: "sol" }],
    satirlar: [line("anlatici", text), line("caesar", "Hmm."), line("legionary", "Right.")],
  }));
  return { episode: { ...base, donem: "1634–1637", sahneler: scenes }, misses: scenes.map((_, i) => ({ sceneIndex: i, lineIndex: 0 })) };
}

scenario("the six told-but-unshown narrator lines each get a visual after the retouch step", () => {
  const { episode, misses } = tulipLike();
  const fixes = planShowTold(episode, misses, { short: true });
  assert.equal(fixes.length, 6, "six findings, six fixes");
  const fixed = assertEpisode(applyShowFixes(episode, fixes));
  for (const m of misses) {
    const sc = fixed.sahneler[m.sceneIndex]!;
    const pic = sc.gorseller?.find((g) => g.satir === m.lineIndex);
    assert.ok(pic, `${sc.id}#0 has a period picture`);
    assert.ok(pic!.an && pic!.ara?.length && pic!.en.length <= 120, "search words and a painted fallback");
  }
  const p3 = fixed.sahneler[1]!.gorseller![0]!;
  assert.match(`${p3.en} ${p3.ara!.join(" ")}`, /1634/, "the year of the line is in the search");
  assert.equal(fixed.sahneler.every((s) => !s.yazi_karti?.length), true, "a Short gets pictures only (Director drops a full-screen word card in a vertical frame)");
  assert.equal(showFixStep(fixes), "gorsel", "a picture is searched in the gorsel step");
});

scenario("a long video gets a one-word card for a told number, a picture for the rest", () => {
  const { episode, misses } = tulipLike();
  const fixes = planShowTold(episode, misses, { short: false });
  const fixed = assertEpisode(applyShowFixes(episode, fixes));
  const card = fixed.sahneler[2]!.yazi_karti?.[0];
  assert.deepEqual([card?.stil, card?.metin, card?.satir], ["kelime", "10 times", 0], "the number is the card");
  assert.equal(fixed.sahneler[2]!.gorseller, undefined, "one full-screen visual per line, never two");
  assert.ok(fixed.sahneler[4]!.gorseller?.some((g) => g.satir === 0), "a line with no number gets a picture");
  assert.equal(toldNumber("It happened in 1637."), undefined, "a bare year is no told number");
  assert.equal(toldNumber("Rome fields 86,000 men."), "86,000 men");
});

scenario("caps: nothing stacked, a scene keeps a line clear, a round is bounded", () => {
  const { episode } = tulipLike();
  const sc = episode.sahneler[0]!;
  // Already shown lines are left alone.
  const shown: Episode = { ...episode, sahneler: [{ ...sc, gorseller: [{ satir: 0, en: "x" }] }, { ...episode.sahneler[1]!, yazi_karti: [{ metin: "WORD", stil: "kelime", satir: 0 }] }, ...episode.sahneler.slice(2)] };
  const f = planShowTold(shown, [{ sceneIndex: 0, lineIndex: 0 }, { sceneIndex: 1, lineIndex: 0 }], { short: true });
  assert.deepEqual(f, [], "a line with a picture or a card is not covered twice");
  // A character's own line is acted by the speaker, not covered.
  assert.deepEqual(planShowTold(episode, [{ sceneIndex: 0, lineIndex: 1 }], { short: true }), []);
  // A scene of two lines keeps one clear; at most two per scene.
  const many: Episode = { ...episode, sahneler: [{ ...sc, satirlar: [line("anlatici", "The river ran red."), line("anlatici", "Nobody crossed the river that night."), line("anlatici", "Then the army came.")] }] };
  const g = planShowTold(many, [0, 1, 2].map((lineIndex) => ({ sceneIndex: 0, lineIndex })), { short: true });
  assert.equal(g.length, 2, "two new visuals at most in one scene, the third line stays clear");
  // A round adds at most MAX_PER_ROUND.
  const wide: Episode = { ...episode, sahneler: [...episode.sahneler, ...episode.sahneler.map((s) => ({ ...s, id: `${s.id}-b` }))] };
  assert.equal(planShowTold(wide, wide.sahneler.map((_, sceneIndex) => ({ sceneIndex, lineIndex: 0 })), { short: true }).length, MAX_PER_ROUND);
  // A full scene (8 pictures) takes no more; a photo scene is all pictures already.
  const full: Episode = { ...episode, sahneler: [{ ...sc, satirlar: Array.from({ length: 10 }, (_, i) => line("anlatici", `Line number ${i} about the river.`)), gorseller: Array.from({ length: 8 }, (_, i) => ({ satir: i + 1, en: `p${i}` })) }] };
  assert.deepEqual(planShowTold(full, [{ sceneIndex: 0, lineIndex: 0 }], { short: true }), []);
  assert.equal(lineKeywords("Caesar crossed the Rubicon in 49 BC with the Thirteenth").names.includes("Rubicon"), true);
});

scenario("the retouch plan carries the fixes: a round opens by itself, from gorsel (picture) or render (card only)", () => {
  const { episode, misses } = tulipLike();
  const pics = planShowTold(episode, misses, { short: true });
  const round = planRetouch({ round: 0, likenesses: [], sets: [], gosterme: pics });
  assert.equal(round?.adim, "gorsel");
  assert.equal(round?.gosterme?.length, 6);
  const cards = planRetouch({ round: 0, likenesses: [], sets: [], gosterme: planShowTold(episode, [{ sceneIndex: 2, lineIndex: 0 }], { short: false }) });
  assert.equal(cards?.adim, "render", "a word card needs no picture search");
  assert.equal(planRetouch({ round: 2, likenesses: [], sets: [], gosterme: pics }), undefined, "the round cap still holds");
  assert.equal(planRetouch({ round: 0, likenesses: [], sets: [] }), undefined);
  const debate = retouchDebate(round!);
  assert.ok(debate.some((d) => d.rol === "Kurgu beyni" && /görsel|kart/.test(d.metin)), "the debate names the fix");
  assert.ok(debate.at(-1)!.metin.includes("6 satıra görsel"));
  // AYAS's fixes ride in the same round and keep the picture fixes.
  const withAyas = withDirector(round, 0, { ozet: "x", duzeltmeler: [{ tur: "satir", sahne: "s1-tulip", satir: 0, talimat: "shorter", neden: "n" }], yeniden: [] });
  assert.equal(withAyas?.gosterme?.length, 6);
  assert.equal(withAyas?.adim, "ses", "the earlier step (a rewritten line is voiced again) wins");
});

const cardEpisode = (etiket: string, deger: number, text = "February 1637: the auctioneer kept lowering prices. Still, no one bought."): Episode => ({
  ...base,
  sahneler: [{ ...night, id: "s4-cokus", satirlar: [line("anlatici", text), line("caesar", "Maybe I should have planted potatoes.")], bilgi_kartlari: [{ tur: "sayac", satir: 1, deger, etiket }] }],
});

scenario("a counter above zero under 'no one bought' is a finding and a fix (card taken off)", () => {
  const ep = cardEpisode("Bids for tulips, Haarlem, Feb 1637", 1);
  const found = cardContradictions(ep);
  assert.equal(found.length, 1);
  assert.match(found[0]!.cumle, /no one bought/);
  const log = new CouncilLog();
  const r = reviewScriptData(ep, log);
  const f = log.findings.find((x) => x.baslik === "kart anlatımla çelişiyor");
  assert.ok(f && f.beyin === "kurgu" && f.onem === "eksik" && f.yer === "s4-cokus#1", "a council finding with the place");
  assert.equal(r.fixes.length, 1);
  const fixed = assertEpisode(applyShowFixes(ep, r.fixes));
  assert.equal(fixed.sahneler[0]!.bilgi_kartlari?.length, 0, "the wrong number is off the screen");
  assert.equal(cardContradictions(fixed).length, 0);
  assert.equal(planRetouch({ round: 0, likenesses: [], sets: [], gosterme: r.fixes })?.adim, "render", "no picture to search: render only");
  // Does not fire on agreeing or unrelated cards.
  assert.equal(cardContradictions(cardEpisode("Bids for tulips", 1, "Dozens of merchants made bids that morning.")).length, 0);
  assert.equal(cardContradictions(cardEpisode("Dead at Cannae", 50000, "No one expected Rome to fall.")).length, 0, "a count of the dead under a 'no one' line about something else");
  assert.equal(cardContradictions(cardEpisode("No bids, Haarlem", 1)).length, 0, "a label that says none agrees");
});

scenario("the QC row for it is known to the quality gate and scores truth", () => {
  const row = qcRowCheck("- [ ] Kart–anlatım tutarlılığı: 1 sayaç anlatımla çelişiyor — s4-cokus#1", true);
  assert.ok(row?.known, "no 'unknown row' fallback");
  assert.deepEqual([row!.stage, row!.area, row!.ok], ["senaryo", "dogruluk", false]);
});

scenario("two standing characters at one x are a finding; seated or mounted ones are not", () => {
  const stacked: Episode = { ...base, sahneler: [{ ...night, sahne_duzeni: [{ karakter: "caesar", x: 0.5, yon: "sag" }, { karakter: "legionary", x: 0.5 + COINCIDENT_X / 2 }] }] };
  assert.deepEqual(coincidentBlocking(stacked), [{ sahne: night.id, karakterler: ["caesar", "legionary"] }]);
  const log = new CouncilLog();
  reviewScriptData(stacked, log);
  assert.ok(log.findings.some((x) => x.baslik === "iki karakter aynı yerde duruyor" && x.beyin === "kalite"));
  const mounted: Episode = { ...base, sahneler: [{ ...night, sahne_duzeni: [{ karakter: "caesar", x: 0.5, binek: "at" }, { karakter: "legionary", x: 0.5 }] }] };
  assert.deepEqual(coincidentBlocking(mounted), []);
  assert.deepEqual(coincidentBlocking(base), [], "the sample's own blocking is clean");
});

scenario("a closing scene that names a character who never speaks while another says the line is a finding", () => {
  const closing: EpisodeScene = { ...night, id: "s7-kapanis", mekan: "Pompey in his garden, tulips everywhere", satirlar: [line("caesar", "Will tulips ever be worth a house again?")] };
  const ep: Episode = { ...base, sahneler: [base.sahneler[0]!, closing] };
  assert.deepEqual(closingSpeakerMismatch(ep), { sahne: "s7-kapanis", adli: "Pompey", konusan: "Julius Caesar" });
  const log = new CouncilLog();
  reviewScriptData(ep, log);
  assert.ok(log.findings.some((x) => x.baslik.startsWith("kapanış satırı") && x.beyin === "kurgu"));
  assert.equal(closingSpeakerMismatch({ ...ep, sahneler: [base.sahneler[0]!, { ...closing, satirlar: [line("pompey", "Never.")] }] }), undefined, "the named character speaks");
  assert.equal(closingSpeakerMismatch(base), undefined);
});

scenario("every finding names a real brain", () => {
  const log = new CouncilLog();
  reviewScriptData(cardEpisode("Bids for tulips", 1), log);
  for (const f of log.findings) assert.ok(f.beyin in BRAIN_NAMES);
});

console.log(`PASS (${scenarios} scenarios)`);
