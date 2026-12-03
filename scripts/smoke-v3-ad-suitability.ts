/**
 * V3 smoke: the advertiser-friendly check of the Video Quality Gate and the "same structure as the last videos" measure
 * (owner, 30 Nov 2026: nothing that blocks monetisation is published, even if the owner asks). Pure, no network, no
 * model. Run: npx tsx scripts/smoke-v3-ad-suitability.ts
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { adChecks, adFindings, adFold, loadAdRules, parseAdRules } from "../src/lib/v3/council/AdSuitability";
import { GATE_AREAS, scoreGate, type GateCheck } from "../src/lib/v3/council/QualityGate";
import { compareStructure, recentStructures, SAME_STRUCTURE, sceneShapes, sequenceSimilarity, structureCheck } from "../src/lib/v3/council/StructureSimilarity";
import type { Episode } from "../src/lib/v3/episode/EpisodeTypes";
import type { ProductionOrder } from "../src/lib/v3/orders/ProductionOrders";
import { approvePublish, monetizationBlockers } from "../src/lib/v3/publish/PublishApproval";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  scenarios++;
  console.log(`  ✓ ${name}`);
}

const contentRoot = path.join(process.cwd(), "content", "v3");
const rules = loadAdRules(contentRoot);

type Line = { karakter: string; metin: string; sfx?: string; balon?: string; serit?: string };
type SceneSpec = { id: string; duygu?: string; harita?: boolean; kip?: string; bilgi?: boolean; sorgu?: { en?: string; tasarim?: string; an?: string }; gorseller?: { en: string; an?: string }[]; satirlar: Line[]; yazi?: string };

const episodeOf = (scenes: SceneSpec[]): Episode =>
  ({
    id: "t",
    baslik: "Test",
    konu: "Test",
    donem: "1500",
    hedef_sure_sn: 60,
    ton: "mizahi",
    kaynaklar: [],
    oyuncu_kadrosu: [
      { id: "anlatici", ad: "Narrator", rol: "narrator", kostum_paketi: "", renk: "#fff", ses_id: "n", konusma_tarzi: "", gorunur: false },
      { id: "ali", ad: "Ali", rol: "king", kostum_paketi: "p", renk: "#f00", ses_id: "a", konusma_tarzi: "", gorunur: true },
      { id: "veli", ad: "Veli", rol: "vizier", kostum_paketi: "p", renk: "#0f0", ses_id: "v", konusma_tarzi: "", gorunur: true },
    ],
    sahneler: scenes.map((s) => ({
      id: s.id,
      sure_hedef: 10,
      mekan: "x",
      arka_plan_sorgusu: { tr: "x", en: s.sorgu?.en ?? "a quiet town square, drawn", ...(s.sorgu?.tasarim ? { tasarim: s.sorgu.tasarim } : {}), ...(s.sorgu?.an ? { an: s.sorgu.an } : {}) },
      duygu: s.duygu ?? "merak",
      muzik_ruh_hali: "x",
      ...(s.harita ? { harita: { merkez: [0, 0], genislik_km: 100 } } : {}),
      ...(s.kip ? { kip: s.kip } : {}),
      ...(s.bilgi ? { bilgi_kartlari: [{ tur: "liste", satir: 0, baslik: "Facts" }] } : {}),
      ...(s.gorseller ? { gorseller: s.gorseller.map((g, i) => ({ satir: i, en: g.en, ...(g.an ? { an: g.an } : {}) })) } : {}),
      ...(s.yazi ? { yazi_karti: [{ metin: s.yazi, stil: "bilgi" }] } : {}),
      satirlar: s.satirlar.map((l) => ({ duygu: "notr", ...l })),
    })),
  }) as unknown as Episode;

const clean = (): SceneSpec[] => [
  { id: "s1", satirlar: [{ karakter: "anlatici", metin: "In 1453 the sultan's cannon fired at the walls of Constantinople." }, { karakter: "ali", metin: "Is the wall still standing?", sfx: "boing" }] },
  { id: "s2", harita: true, sorgu: { en: "Hanging Gardens of Babylon, period engraving" }, satirlar: [{ karakter: "anlatici", metin: "His bloodline ruled for two hundred years." }] },
];

async function main(): Promise<void> {
const only = (found: { rule: string; place: string; phrase: string }[], id: string) => found.filter((f) => f.rule === id);

await scenario("the rules file loads and every pattern compiles; a broken one fails loudly", () => {
  assert.ok(rules.rules.length >= 4);
  assert.ok(rules.rules.every((r) => r.patterns.length > 0));
  assert.throws(() => parseAdRules({ rules: [{ id: "x", label: "x", surfaces: ["screen"], patterns: ["(unclosed"] }], victimJoke: { id: "v", label: "k", humourPatterns: ["a"], victimPatterns: ["b"] } }), /V3_AD_RULES_INVALID/);
  assert.throws(() => parseAdRules({ rules: [], victimJoke: undefined }), /V3_AD_RULES_INVALID/);
  assert.throws(() => loadAdRules(path.join(os.tmpdir(), "no-such-folder-v3")), /V3_AD_RULES_MISSING/);
  assert.equal(adFold("İDAM ıslak Şişli"), "idam islak sisli");
});

await scenario("clean content finds nothing, every check passes and the gate score does not move", () => {
  const episode = episodeOf(clean());
  assert.deepEqual(adFindings(rules, episode, { basliklar: ["How Did a Cannon Break Constantinople?"], kapakBasliklari: ["THE BIG GUN"] }), []);
  const checks = adChecks(rules, episode, { basliklar: ["How Did a Cannon Break Constantinople?"], kapakBasliklari: ["THE BIG GUN"] });
  assert.ok(checks.length >= 5 && checks.every((c) => c.ok && c.block === "monetization"));
  const base: GateCheck[] = GATE_AREAS.map((area) => ({ stage: "kurgu", area, ok: true, text: area }));
  const before = scoreGate([...base, { stage: "kurgu", area: "final", ok: false, weight: 1, text: "x" }]);
  const after = scoreGate([...base, { stage: "kurgu", area: "final", ok: false, weight: 1, text: "x" }, ...checks]);
  assert.equal(after.total, before.total, "ad checks that pass cost nothing");
  assert.deepEqual(after.areas.map((a) => a.score), before.areas.map((a) => a.score));
  assert.equal(after.verdict, before.verdict);
  assert.deepEqual(after.blockers, before.blockers);
});

await scenario("an execution SHOWN on screen is a blocker, one the narrator only TELLS is not", () => {
  const told = episodeOf([{ id: "s1", satirlar: [{ karakter: "anlatici", metin: "At dawn the traitor was beheaded and the crowd went home." }] }]);
  assert.deepEqual(adFindings(rules, told), [], "told, never shown");
  const shown = episodeOf([{ id: "s1", gorseller: [{ en: "Public execution of the traitor, period engraving" }], satirlar: [{ karakter: "anlatici", metin: "A grim morning." }] }]);
  const f = only(adFindings(rules, shown), "execution-on-screen");
  assert.equal(f.length, 1);
  assert.match(f[0]!.place, /s1 görsel 1/);
  const card = episodeOf([{ id: "s1", yazi: "THE GALLOWS", satirlar: [{ karakter: "anlatici", metin: "x" }] }]);
  assert.equal(only(adFindings(rules, card), "execution-on-screen").length, 1, "a title card is on the screen");
  const bubble = episodeOf([{ id: "s1", satirlar: [{ karakter: "ali", metin: "Off we go.", balon: "Torture time!" }] }]);
  assert.equal(only(adFindings(rules, bubble), "execution-on-screen").length, 1, "a speech bubble is on the screen");
  const turkish = episodeOf([{ id: "s1", sorgu: { en: "x", tasarim: "Darağacı ve idam sahnesi" }, satirlar: [{ karakter: "anlatici", metin: "x" }] }]);
  assert.equal(only(adFindings(rules, turkish), "execution-on-screen").length, 1, "Turkish wording is read folded");
  const checks = adChecks(rules, shown);
  assert.equal(checks.filter((c) => !c.ok).length, 1);
  assert.equal(scoreGate(checks).blockers.length, 1);
  assert.match(scoreGate(checks).blockers[0]!, /^REKLAM: Reklam uygunluğu — .*s1 görsel 1/);
  assert.equal(scoreGate(checks).verdict, "engelli");
});

await scenario("blood, gore and wounded bodies on screen are found; a negation, a bloodline and a historical name are not", () => {
  const blood = episodeOf([{ id: "s1", sorgu: { en: "x", an: "A battlefield with bloodied bodies and a bleeding knight" }, satirlar: [{ karakter: "anlatici", metin: "x" }] }]);
  assert.equal(only(adFindings(rules, blood), "gore-on-screen").length, 1);
  const wounded = episodeOf([{ id: "s1", gorseller: [{ en: "wounded soldiers in a field hospital" }], satirlar: [{ karakter: "anlatici", metin: "x" }] }]);
  assert.equal(only(adFindings(rules, wounded), "gore-on-screen").length, 1);
  const negated = episodeOf([{ id: "s1", sorgu: { en: "x", tasarim: "A tent at night, no blood, no gore, nothing graphic" }, satirlar: [{ karakter: "anlatici", metin: "x" }] }]);
  assert.deepEqual(adFindings(rules, negated), [], "the designer's own 'no blood' is not a finding");
  const names = episodeOf([{ id: "s1", sorgu: { en: "Hanging Gardens of Babylon; Bloody Sunday memorial; royal blood line" }, satirlar: [{ karakter: "anlatici", metin: "Blood and iron, said Bismarck." }] }]);
  assert.deepEqual(adFindings(rules, names), [], "narration may tell it; names and bloodlines are not gore");
});

await scenario("a gory cover or title is found on the cover surface only", () => {
  const episode = episodeOf(clean());
  assert.equal(only(adFindings(rules, episode, { kapakBasliklari: ["BLOODBATH AT DAWN"] }), "gory-cover").length, 1);
  assert.equal(only(adFindings(rules, episode, { basliklar: ["The Corpses of Constantinople"] }), "gory-cover").length, 1);
  const set = episodeOf([{ id: "s1", sorgu: { en: "a dead bodies lying in a street, gruesome" }, satirlar: [{ karakter: "ali", metin: "Hello." }, { karakter: "veli", metin: "Hi." }] }]);
  const f = adFindings(rules, set);
  assert.equal(only(f, "gory-cover").length, 1, "the set the cover is drawn on counts as the cover");
  assert.equal(only(f, "gore-on-screen").length, 1);
});

await scenario("a joke aimed at real victims is found: a humour line next to a victim word, and only that", () => {
  const joke = episodeOf([{ id: "s1", satirlar: [{ karakter: "anlatici", metin: "The massacre left thousands dead." }, { karakter: "ali", metin: "Well, that went badly.", sfx: "boing" }] }]);
  const f = only(adFindings(rules, joke), "victim-joke");
  assert.equal(f.length, 1);
  assert.match(f[0]!.phrase, /massacre/);
  const sameLine = episodeOf([{ id: "s1", satirlar: [{ karakter: "ali", metin: "Haha, what a funny famine!" }] }]);
  assert.equal(only(adFindings(rules, sameLine), "victim-joke").length, 1);
  const komik = episodeOf([{ id: "s1", duygu: "komik", satirlar: [{ karakter: "anlatici", metin: "Thousands of victims." }, { karakter: "ali", metin: "Oops.", balon: "Oops!" }] }]);
  assert.equal(only(adFindings(rules, komik), "victim-joke").length, 1, "a joke bubble in a comic scene");
  const victimOnly = episodeOf([{ id: "s1", satirlar: [{ karakter: "anlatici", metin: "The massacre left thousands dead." }, { karakter: "ali", metin: "A terrible day." }] }]);
  assert.deepEqual(adFindings(rules, victimOnly), [], "a serious victim line is not a joke");
  const jokeOnly = episodeOf([{ id: "s1", satirlar: [{ karakter: "ali", metin: "Is the wall still standing?", sfx: "boing" }, { karakter: "veli", metin: "No." }] }]);
  assert.deepEqual(adFindings(rules, jokeOnly), [], "a joke at the king's expense is the owner's own style");
  const far = episodeOf([{ id: "s1", satirlar: [{ karakter: "anlatici", metin: "The massacre left thousands dead." }, { karakter: "ali", metin: "Grim." }, { karakter: "veli", metin: "Indeed.", sfx: "boing" }] }]);
  assert.deepEqual(adFindings(rules, far), [], "two lines away is not near");
});

await scenario("financial, medical and legal advice is found in the narrator's voice only", () => {
  const advice = (text: string, who = "anlatici") => episodeOf([{ id: "s1", satirlar: [{ karakter: who, metin: text }] }]);
  for (const text of ["You should invest in bitcoin right now.", "Buy gold now, before it is too late.", "This herb can cure cancer.", "You must stop taking your medication.", "You should sue the bank.", "Hemen yatırım yapmalısın."]) assert.equal(only(adFindings(rules, advice(text)), "advice").length, 1, text);
  assert.deepEqual(adFindings(rules, advice("You should invest in bitcoin right now.", "ali")), [], "a character's line is drama, not the narrator's advice");
  for (const text of ["Merchants invested in tulip bulbs and lost everything.", "The doctor told the king to take the waters.", "He sued the crown and lost.", "Gold was bought by the ton in Venice."]) assert.deepEqual(adFindings(rules, advice(text)), [], text);
});

await scenario("PublishApproval refuses a monetisation blocker even with the director's 'yine de yükle'; other blockers keep the override", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  const order = (engeller: string[]): ProductionOrder => ({ id: "o1", konu: "x", donem: "1500", sure: "60sn", dil: "en", ton: "mizahi", kaynak: "ayas", olusturuldu: "2026-11-30T09:00:00Z", durum: "teslim", video: "D:/x/final.mp4", kalite: { karar: "engelli", puan: 9, engeller, zayif: [] } });
  const bad = order(["REKLAM: Reklam uygunluğu — İnfaz ya da işkence ekranda gösteriliyor: 1 bulgu"]);
  assert.deepEqual(monetizationBlockers(bad).length, 1);
  assert.throws(() => approvePublish(bad, [], false, now), /YOUTUBE_MONETIZATION_BLOCKED/);
  assert.throws(() => approvePublish(bad, [], false, now, { zorla: true }), /YOUTUBE_MONETIZATION_BLOCKED: .*yine de yükle.*REKLAM/);
  assert.equal(bad.yayin, undefined);
  const mixed = order(["TARİH: Tarih doğrulaması: hata", "REKLAM: x"]);
  assert.throws(() => approvePublish(mixed, [], false, now, { zorla: true }), /YOUTUBE_MONETIZATION_BLOCKED/, "one monetisation blocker among others still stops it");
  const history = order(["TARİH: Tarih doğrulaması: hata"]);
  assert.throws(() => approvePublish(history, [], false, now), /YOUTUBE_QUALITY_BLOCKED/);
  assert.equal(approvePublish(history, [], false, now, { zorla: true }).yayin?.durum, "onaylandi", "a historical blocker is still the director's to override");
});

await scenario("the gate wiring: the producer adds the ad checks, a missing rules file blocks, the structure row is a warning", () => {
  const producer = readFileSync(path.join(process.cwd(), "scripts", "atolye-v3.ts"), "utf8");
  assert.match(producer, /adChecks\(loadAdRules\(paths\.contentRoot\), episode, youtube\?\.paket\)/);
  assert.match(producer, /block: "monetization", text: `Reklam uygunluğu: denetim yapılamadı/);
  assert.match(producer, /structureCheck\(sceneShapes\(episode\), earlier\.sequences, earlier\.unreadable\)/);
});

await scenario("scene shapes and the order similarity: identical 1, disjoint low, one change small", () => {
  const e = episodeOf([{ id: "a", harita: true, satirlar: [] }, { id: "b", satirlar: [] }, { id: "c", bilgi: true, satirlar: [] }, { id: "d", kip: "fotograf", satirlar: [] }]);
  assert.deepEqual(sceneShapes(e), ["map", "scene", "card", "picture"]);
  assert.equal(sequenceSimilarity(["map", "scene"], ["map", "scene"]), 1);
  assert.equal(sequenceSimilarity(["map", "map", "map", "map"], ["scene", "scene", "scene", "scene"]), 0);
  assert.equal(sequenceSimilarity(["map", "scene", "map", "scene", "map"], ["map", "scene", "map", "scene", "scene"]), 0.8);
  assert.equal(sequenceSimilarity([], []), 1);
});

await scenario("the structure row: at 0.8 and over a warning (weight 2, no blocker), under it fine, too few videos unmeasured", () => {
  const mine = ["map", "scene", "map", "scene", "map", "card"];
  const same = Array.from({ length: 5 }, () => [...mine]);
  const c = compareStructure(mine, same);
  assert.equal(c.mean, 1);
  const warn = structureCheck(mine, same);
  assert.equal(warn.ok, false);
  assert.equal(warn.weight, 2);
  assert.equal(warn.block, undefined, "a warning, never a blocker");
  assert.match(warn.text, /AYNI.*%100/);
  const r = scoreGate([warn]);
  assert.equal(r.blockers.length, 0);
  assert.equal(r.areas.find((a) => a.area === "hikaye")!.score, 8, "the gate score shows it");
  assert.ok(compareStructure(mine, same).mean! >= SAME_STRUCTURE);
  const different = Array.from({ length: 5 }, () => ["scene", "scene", "picture", "picture", "card", "scene"]);
  assert.equal(structureCheck(mine, different).ok, true);
  const few = structureCheck(mine, same.slice(0, 2));
  assert.equal(few.unmeasured, true);
  assert.equal(scoreGate([few]).areas.find((a) => a.area === "hikaye")!.score, undefined, "not measured scores nothing");
});

await scenario("recentStructures reads the last 5 delivered videos of the same kind, not itself, not older ones", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "v3-yapi-"));
  const orders = path.join(root, "_kutuphane", "siparisler");
  mkdirSync(orders, { recursive: true });
  const put = (id: string, sure: string, bitis: string, scenes: SceneSpec[], extra: Partial<ProductionOrder> = {}) => {
    const dir = path.join(root, "bolumler", id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "episode.json"), JSON.stringify(episodeOf(scenes)));
    const order: ProductionOrder = { id, konu: id, donem: "1500", sure, dil: "en", ton: "mizahi", kaynak: "ayas", olusturuldu: bitis, bitis, durum: "teslim", video: path.join(dir, "final.mp4"), cikti: dir, ...extra };
    writeFileSync(path.join(orders, `${id}.json`), JSON.stringify(order));
    return dir;
  };
  const mapOnly: SceneSpec[] = [{ id: "a", harita: true, satirlar: [] }, { id: "b", harita: true, satirlar: [] }];
  for (let i = 1; i <= 7; i++) put(`short-${i}`, "60sn", `2026-11-0${i}T10:00:00Z`, mapOnly);
  put("long-1", "20dk", "2026-11-08T10:00:00Z", [{ id: "a", satirlar: [] }]);
  put("failed", "60sn", "2026-11-09T10:00:00Z", mapOnly, { durum: "hata" });
  const me = put("me", "60sn", "2026-11-10T10:00:00Z", mapOnly);
  const r = await recentStructures(root, "short", { exceptDir: me });
  assert.equal(r.sequences.length, 5, "the last five only");
  assert.deepEqual(r.sequences[0], ["map", "map"]);
  assert.equal(r.unreadable, 0);
  const longs = await recentStructures(root, "uzun");
  assert.deepEqual(longs.sequences, [["scene"]], "long videos are compared with long videos");
  writeFileSync(path.join(root, "bolumler", "short-7", "episode.json"), "{ not json");
  const broken = await recentStructures(root, "short", { exceptDir: me });
  assert.equal(broken.unreadable, 1, "an unreadable episode is counted, not hidden");
  assert.equal(broken.sequences.length, 4);
  // The row over real data: seven map-only Shorts, an eighth made the same way.
  const row = structureCheck(["map", "map"], r.sequences);
  assert.equal(row.ok, false);
});

console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
