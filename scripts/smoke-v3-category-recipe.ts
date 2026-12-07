/**
 * V3 smoke: the category recipe drives the writer prompt and the map rules (owner, 30 Nov 2026, after the Eiffel Short:
 * "her konu kendi türünün videosunu üretsin"). Offline: no model call, no network, no spend, deterministic.
 * Run: npx tsx scripts/smoke-v3-category-recipe.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Episode } from "../src/lib/v3/episode/EpisodeTypes";
import type { KategoriTarifi } from "../src/lib/v3/research/CategorySelector";
import { loadRecipe, loadRecipeIfAny, mapModeOf, pickStructure, recipeExtras, recipeIds, validateRecipe } from "../src/lib/v3/research/CategoryRecipe";
import { briefMapMode } from "../src/lib/v3/script/CategoryPrompts";
import { chapterBrief, chapterPrompt, outlinePrompt } from "../src/lib/v3/script/LongForm";
import { keepOpeningOnMap, mapProblems, shareProblems } from "../src/lib/v3/script/MapRules";
import { firstFrameNameNumber, openingScreenChecks } from "../src/lib/v3/script/ShortOpening";
import { type ScriptBrief, writingPrompt } from "../src/lib/v3/script/ScriptPrompts";

const contentRoot = join(process.cwd(), "content", "v3");
let scenarios = 0;

function scenario(name: string, run: () => void): void {
  run();
  scenarios++;
  console.log(`PASS: ${name}`);
}

const ids = recipeIds(contentRoot);
const NON_WAR = ["tarih-olay", "ekonomi", "siyaset", "bilim", "uzay", "icatlar"] as const;
const NO_MAP = ["ekonomi", "bilim", "uzay", "icatlar"] as const;
const GEO = ["tarih-olay", "siyaset"] as const;
const recipe = (id: string): KategoriTarifi => loadRecipe(contentRoot, id);
const brief = (over: Partial<ScriptBrief> & Pick<ScriptBrief, "hedefSureSn" | "dil">): ScriptBrief => ({ konu: "Eiffel Tower sale", donem: "1925", ton: "mizahi", ...over });
const withRecipe = (id: string, over: Partial<ScriptBrief> & Pick<ScriptBrief, "hedefSureSn" | "dil">): ScriptBrief => brief({ kategori: id, kategoriTarifi: recipe(id), ...over });

scenario("every recipe validates: id equals the file name, tokens known, a non-war recipe has its English twin, humour dose and two structures", () => {
  assert.deepEqual([...ids].sort(), ["bilim", "ekonomi", "icatlar", "siyaset", "tarih-olay", "tarih-savas", "uzay"]);
  for (const id of ids) assert.deepEqual(validateRecipe(JSON.parse(readFileSync(join(contentRoot, "kategoriler", `${id}.json`), "utf8")), id), [], id);
  assert.equal(loadRecipeIfAny(contentRoot, "tarif.schema"), undefined);
  assert.equal(loadRecipeIfAny(contentRoot, "no-such-category"), undefined);
  assert.equal(loadRecipeIfAny(contentRoot, undefined), undefined);
});

scenario("validateRecipe refuses an unsound recipe and names the fault", () => {
  const good = JSON.parse(readFileSync(join(contentRoot, "kategoriler", "ekonomi.json"), "utf8")) as Record<string, unknown>;
  const faults = (change: (r: Record<string, unknown>) => void, file = "ekonomi"): string => {
    const r = JSON.parse(JSON.stringify(good)) as Record<string, unknown>;
    change(r);
    return validateRecipe(r, file).join(" | ");
  };
  assert.match(faults(() => undefined, "bilim"), /"id" is "ekonomi", must equal the file name/);
  assert.match(faults((r) => { delete r.en; }), /"en" \(the English twin\) is required/);
  assert.match(faults((r) => { r.structures = [(r.structures as unknown[])[0]]; }), /needs at least two structures/);
  assert.match(faults((r) => { r.kartlar = ["sayac", "kesme"]; }), /kartlar token "kesme"/);
  assert.match(faults((r) => { r.kartlar = ["sayac", "grafik"]; }), /kartlar token "grafik"/);
  assert.equal(faults((r) => { r.kartlar = ["sayac", "chart", "scale", "orbit"]; }), "", "the category cards are accepted");
  assert.match(faults((r) => { r.gecisler = ["kesme"]; }), /gecisler token "kesme"/);
  assert.match(faults((r) => { delete r.humorDose; }), /"humorDose" \(high\|medium\) is required/);
  assert.match(faults((r) => { r.muzikRuhHali = "teshir"; }), /music beds/);
  assert.match(faults((r) => { (r.gorsel as Record<string, unknown>).kaynakOnceligi = ["NASA"]; }), /kaynakOnceligi token "NASA"/);
  assert.match(faults((r) => { (r.harita as Record<string, unknown>).kullan = "belki"; }), /harita.kullan/);
  const war = JSON.parse(readFileSync(join(contentRoot, "kategoriler", "tarih-savas.json"), "utf8")) as Record<string, unknown>;
  war.humorDose = "high";
  assert.match(validateRecipe(war, "tarih-savas").join(" | "), /war recipe must say "humorDose": "today"/);
  assert.throws(() => loadRecipe(contentRoot, "no-such-category"), /bulunamadı/);
});

scenario("the map mode follows the recipe: war = her-zaman or savasKontrolleri or no recipe; cografya-gerekirse = geo; hayir = none", () => {
  assert.equal(mapModeOf(undefined), "war");
  assert.equal(mapModeOf(recipe("tarih-savas")), "war");
  for (const id of GEO) assert.equal(mapModeOf(recipe(id)), "geo", id);
  for (const id of NO_MAP) assert.equal(mapModeOf(recipe(id)), "none", id);
  const odd = { ...recipe("ekonomi"), kaliteOlcutleri: { savasKontrolleri: true } } as KategoriTarifi;
  assert.equal(mapModeOf(odd), "war");
  assert.equal(briefMapMode(brief({ hedefSureSn: 60, dil: "en" })), "war");
  assert.equal(briefMapMode(withRecipe("ekonomi", { hedefSureSn: 60, dil: "en" })), "none");
  // A recipe that belongs to another category than the brief's `kategori` is ignored: the old behaviour.
  assert.equal(briefMapMode(brief({ hedefSureSn: 60, dil: "en", kategori: "tarih-savas", kategoriTarifi: recipe("ekonomi") })), "war");
});

/** The writer prompts of a brief in both languages, a Short and a long video. */
function prompts(make: (dil: "tr" | "en", hedefSureSn: number) => ScriptBrief): { tr60: string; en60: string; tr170: string; en170: string; tr1500: string; en1500: string } {
  const p = (dil: "tr" | "en", s: number) => writingPrompt(make(dil, s), []);
  return { tr60: p("tr", 60), en60: p("en", 60), tr170: p("tr", 170), en170: p("en", 170), tr1500: p("tr", 1500), en1500: p("en", 1500) };
}

scenario("war: the prompt is the no-category prompt plus exactly its own opening block (nothing else moved)", () => {
  const none = prompts((dil, s) => brief({ hedefSureSn: s, dil }));
  const war = prompts((dil, s) => withRecipe("tarih-savas", { hedefSureSn: s, dil }));
  for (const k of Object.keys(none) as (keyof typeof none)[]) {
    const marker = k.startsWith("tr") ? "\n\nKATEGORİYE ÖZGÜ AÇILIŞ — tarih-savas" : "\n\nCATEGORY-SPECIFIC OPENING — tarih-savas";
    const start = war[k].indexOf(marker);
    assert.ok(start > 0, `${k}: war's opening block missing`);
    const end = war[k].indexOf("\n\nCAST / KADRO", start);
    assert.ok(end > start, `${k}: block end`);
    assert.equal(war[k].slice(0, start) + war[k].slice(end), none[k], `${k}: war prompt differs from the no-category prompt outside its opening block`);
    // The war machinery stays asked of war and of a brief with no category.
    for (const text of [war[k], none[k]]) {
      assert.ok(text.includes("at least one per episode"), `${k}: MAPS ask`);
      assert.ok(text.includes("75–80% of the") || text.includes("75–80%"), `${k}: long-video map share`);
      assert.ok(!text.includes("RED LINE"), `${k}: war and no-category carry no new tone block`);
      assert.ok(!text.includes("SCENE MIX AND TONE") && !text.includes("SAHNE KARIŞIMI VE TON"), `${k}: no category style block for war`);
    }
  }
  assert.ok(war.tr60.includes("SHORT PAYLARI (en çok izlenen"), "war Short shares (tr)");
  assert.ok(war.en60.includes("SHARES OF A SHORT (the most-watched history Shorts are map stories"), "war Short shares (en)");
  assert.ok(war.en170.includes("about 90% (85–95%) of the"), "war Short map share");
});

const FORBIDDEN_MAP_ASKS = [
  "at least one per episode",
  "75–80%",
  "SHARES OF A SHORT (the most-watched",
  "SHORT PAYLARI (en çok izlenen",
  "about 90% (85–95%)",
  "A topic about states and wars needs map scenes all through it",
  "MAPS — wherever the story moves",
];

scenario("ekonomi, bilim, uzay: no prompt asks for a map; the map schema and the battle blocks are gone, info cards stay", () => {
  for (const id of NO_MAP) {
    const all = prompts((dil, s) => withRecipe(id, { hedefSureSn: s, dil }));
    for (const [k, text] of Object.entries(all)) {
      for (const ask of FORBIDDEN_MAP_ASKS) assert.ok(!text.includes(ask), `${id} ${k}: still says "${ask}"`);
      assert.ok(!text.includes('"harita": {"merkez"'), `${id} ${k}: map schema present`);
      assert.ok(!text.includes("CLOSE BATTLE MAP"), `${id} ${k}: battle map block present`);
      assert.ok(text.includes("INFO CARDS"), `${id} ${k}: info cards missing`);
      assert.ok(text.includes("SCENE KIND BY SCALE — this category uses NO map scenes"), `${id} ${k}: scale block`);
    }
    assert.ok(all.en60.includes("SHARES OF A SHORT (this category: map none)"), `${id}: Short shares`);
    assert.ok(all.tr60.includes("bu kategoride harita yok"), `${id}: Short shares (tr)`);
    assert.ok(all.en60.includes("REAL PICTURES"), `${id}: Short pictures without a map scene`);
  }
});

scenario("tarih-olay, siyaset: maps allowed, never required (no 'at least one', no 75–80%, no 90% share)", () => {
  for (const id of GEO) {
    const all = prompts((dil, s) => withRecipe(id, { hedefSureSn: s, dil }));
    for (const [k, text] of Object.entries(all)) {
      for (const ask of FORBIDDEN_MAP_ASKS) assert.ok(!text.includes(ask), `${id} ${k}: still says "${ask}"`);
      assert.ok(text.includes("OPTIONAL"), `${id} ${k}: optional-map rule missing`);
      assert.ok(text.includes('"harita": {"merkez"'), `${id} ${k}: map schema should stay available for a journey`);
    }
    assert.ok(all.en60.includes("SHARES OF A SHORT (this category: map optional)"), `${id}: Short shares`);
  }
});

scenario("English prompts carry no Turkish recipe text and no mixed labels; Turkish prompts carry no English recipe text", () => {
  for (const id of NON_WAR) {
    const r = recipe(id);
    const x = recipeExtras(r);
    const en = prompts((dil, s) => withRecipe(id, { hedefSureSn: s, dil: "en" }));
    const tr = prompts((dil, s) => withRecipe(id, { hedefSureSn: s, dil: "tr" }));
    const turkish = [r.acilis.aciklama, r.acilis.video, r.acilis.shorts, r.sahneTarifi, r.gorsel?.gorselKaynakNotu, ...x.structures!.map((s) => s.tr)].filter((s): s is string => !!s);
    for (const [k, text] of Object.entries(en)) {
      for (const t of turkish) assert.ok(!text.includes(t), `${id} ${k}: Turkish recipe text in an English prompt: ${t.slice(0, 50)}`);
      for (const label of ["Sahne akışı", "Görsel kaynağı", "İlk kare", "Uzun video:", "KATEGORİYE", "SAHNE KARIŞIMI", "KIRMIZI ÇİZGİ", "Shorts:"]) assert.ok(!text.includes(label), `${id} ${k}: Turkish label "${label}" in an English prompt`);
    }
    assert.ok(en.en60.includes(x.en!.opening.shorts) && en.en1500.includes(x.en!.opening.video), `${id}: English opening twin missing`);
    assert.ok(en.en60.includes(x.en!.imageSourceNote) && en.en60.includes(x.en!.toneNote) && en.en60.includes(x.en!.sceneRecipe), `${id}: English style twin missing`);
    for (const [k, text] of Object.entries(tr)) {
      for (const t of [x.en!.opening.video, x.en!.sceneRecipe, x.en!.toneNote, x.en!.imageSourceNote]) assert.ok(!text.includes(t), `${id} ${k}: English recipe text in a Turkish prompt`);
    }
    assert.ok(tr.tr60.includes(r.acilis.shorts!) && tr.tr1500.includes(r.acilis.video!), `${id}: Turkish opening missing`);
  }
});

scenario("each category's structures differ, the topic's hash picks one deterministically, and the pick reaches the prompt", () => {
  for (const id of NON_WAR) {
    const r = recipe(id);
    const list = recipeExtras(r).structures!;
    assert.ok(list.length >= 2, id);
    assert.equal(new Set(list.map((s) => s.name)).size, list.length, `${id}: names repeat`);
    assert.equal(new Set(list.map((s) => s.en)).size, list.length, `${id}: English texts repeat`);
    assert.equal(new Set(list.map((s) => JSON.stringify(s.example))).size, list.length, `${id}: skeletons repeat`);
    // The same topic always lands on the same structure; across topics every structure gets used.
    const topics = ["Eiffel Tower sale", "Tulip mania", "Berlin Wall", "Penicillin", "Apollo 13", "Chernobyl", "Zimmermann telegram", "Voyager", "Weimar inflation", "Marconi radio", "Caesar and the pirates", "Cuban missile crisis"];
    const picks = topics.map((t) => pickStructure(r, t)!.index);
    assert.deepEqual(picks, topics.map((t) => pickStructure(r, t)!.index), `${id}: pick not deterministic`);
    assert.equal(new Set(picks).size, list.length, `${id}: not every structure is reachable (${picks.join(",")})`);
    // Two topics on two structures give two different writer prompts, each carrying its own structure's text and skeleton.
    const a = topics.find((t) => pickStructure(r, t)!.index === 0)!;
    const b = topics.find((t) => pickStructure(r, t)!.index === 1)!;
    const pa = writingPrompt(withRecipe(id, { konu: a, hedefSureSn: 600, dil: "en" }), []);
    const pb = writingPrompt(withRecipe(id, { konu: b, hedefSureSn: 600, dil: "en" }), []);
    assert.ok(pa.includes(list[0]!.en) && !pa.includes(list[1]!.en), `${id}: structure 0 text`);
    assert.ok(pb.includes(list[1]!.en) && !pb.includes(list[0]!.en), `${id}: structure 1 text`);
    assert.ok(pa.includes(JSON.stringify(list[0]!.example)), `${id}: skeleton 0`);
    assert.notEqual(pa, pb);
  }
  assert.equal(pickStructure(undefined, "x"), undefined);
});

scenario("tone: a dose line per category, the red line in every non-war prompt (both languages); war's prompt untouched", () => {
  const dose: Record<string, string> = { "tarih-olay": "high", ekonomi: "high", siyaset: "high", bilim: "medium", uzay: "medium", icatlar: "medium" };
  for (const id of NON_WAR) {
    assert.equal(recipeExtras(recipe(id)).humorDose, dose[id], id);
    const en = writingPrompt(withRecipe(id, { hedefSureSn: 600, dil: "en" }), []);
    const tr = writingPrompt(withRecipe(id, { hedefSureSn: 600, dil: "tr" }), []);
    assert.ok(en.includes(`TONE — humour dose: ${dose[id]!.toUpperCase()}.`), `${id}: English dose line`);
    assert.ok(en.includes("never joke about real victims") && en.includes("the perpetrator's arrogance") && en.includes("never bent for a joke"), `${id}: English red line`);
    assert.ok(tr.includes(`mizah dozu: ${dose[id] === "high" ? "YÜKSEK" : "ORTA"}.`) && tr.includes("gerçek kurbanlarla"), `${id}: Turkish dose and red line`);
    const other = dose[id] === "high" ? "MEDIUM" : "HIGH";
    assert.ok(!en.includes(`humour dose: ${other}`), `${id}: wrong dose also present`);
  }
  assert.equal(recipeExtras(recipe("tarih-savas")).humorDose, "today");
});

scenario("cards, transitions and music lean of the recipe reach the writer; only cards the renderer draws are named", () => {
  const en = writingPrompt(withRecipe("ekonomi", { hedefSureSn: 600, dil: "en" }), []);
  assert.ok(en.includes("Info cards to prefer in this category") && en.includes("guc (two amounts side by side: before and after, big against small)"), "ekonomi cards");
  assert.ok(en.includes('Scene "gecis": lean on kes, kaydir.') && en.includes('"muzik_ruh_hali" leans toward "tense"'), "ekonomi transitions and music");
  const uzay = writingPrompt(withRecipe("uzay", { hedefSureSn: 60, dil: "en" }), []);
  assert.ok(uzay.includes('"muzik_ruh_hali" leans toward "calm"') && uzay.includes("NASA image"), "uzay sources");
  for (const id of NON_WAR) for (const k of recipe(id).kartlar ?? []) assert.ok(["sayac", "liste", "sema", "guc", "chart", "scale", "orbit"].includes(k), `${id}: ${k} is not drawn yet`);
});

/** An Eiffel-like Short: a hotel-room swindle opened on its period picture; nothing of it is a war. */
function eiffelEpisode(): Episode {
  return {
    id: "eiffel-test", baslik: "x", soru: "Why Did a Con Man Sell the Eiffel Tower Twice?", konu: "Eiffel Tower sale", donem: "1925", hedef_sure_sn: 60, ton: "mizahi", kaynaklar: [],
    oyuncu_kadrosu: [
      { id: "anlatici", ad: "Narrator", rol: "", kostum_paketi: "", renk: "#333333", ses_id: "en-anlatici", konusma_tarzi: "x", gorunur: false },
      { id: "lustig", ad: "Victor Lustig", rol: "Con man", kostum_paketi: "", renk: "#b3263a", ses_id: "a", konusma_tarzi: "x", gorunur: true },
    ],
    sahneler: [
      {
        id: "s1", sure_hedef: 60, mekan: "A Paris hotel room", duygu: "merak", muzik_ruh_hali: "x", ara_goruntu_satir: 0,
        arka_plan_sorgusu: { tr: "x", en: "Eiffel Tower 1889" },
        satirlar: [
          { karakter: "anlatici", metin: "He sold the Eiffel Tower. Twice.", duygu: "notr" },
          { karakter: "anlatici", metin: "The first buyer paid in cash.", duygu: "notr" },
          { karakter: "lustig", metin: "It is a bargain, gentlemen!", duygu: "kararli", jest: "isaret_et" },
          { karakter: "anlatici", metin: "He pocketed the money.", duygu: "notr" },
        ],
      },
    ],
  } as unknown as Episode;
}

scenario("keepOpeningOnMap and the opening-picture / first-move rows are war's: off for a category with its own opening picture", () => {
  const eiffel = eiffelEpisode();
  const mapOpening = { ...eiffel, sahneler: [{ ...eiffel.sahneler[0]!, harita: { merkez: [2.29, 48.85], genislik_km: 30 } }] } as unknown as Episode;
  // War keeps its first two lines on the moving map; a category that is not war leaves its opening alone.
  const war = keepOpeningOnMap(mapOpening, 60, "war");
  assert.equal(war.fixes.length, 1);
  assert.equal(war.episode.sahneler[0]!.ara_goruntu_satir, 3);
  for (const mode of ["geo", "none"] as const) {
    const kept = keepOpeningOnMap(mapOpening, 60, mode);
    assert.equal(kept.fixes.length, 0, mode);
    assert.equal(kept.episode, mapOpening, mode);
  }
  assert.equal(keepOpeningOnMap(mapOpening, 60).fixes.length, 1, "the default is war");
  const lineStart = (_si: number, li: number): number => li * 3;
  const pictures = [{ start: 0.5, end: 4 }];
  const warRows = openingScreenChecks(eiffel, lineStart, pictures, 2, "war");
  assert.equal(warRows.length, 2);
  assert.equal(warRows[1]!.ok, false, "war: a real picture over the question and stakes lines is a fault");
  assert.ok(warRows[0]!.text.startsWith("Açılışta ilk hamle:"));
  assert.equal(openingScreenChecks(eiffel, lineStart, pictures, 2).length, 2, "the default is war");
  for (const mode of ["geo", "none"] as const) {
    const rows = openingScreenChecks(eiffel, lineStart, pictures, 2, mode);
    assert.equal(rows.length, 3, `${mode}: the opening-picture row is war's; the map and name-number rows are not`);
    assert.ok(rows[0]!.text.startsWith("Açılışta ilk olay:") && !rows[0]!.text.includes("ilk hamle"), `${mode}: neutral wording`);
    assert.equal(rows[0]!.ok, true, `${mode}: the swindle acts on screen by 8 s`);
    assert.ok(rows[1]!.text.startsWith("İlk 12 sn harita:") && rows[2]!.text.startsWith("İlk kare ad ve sayı:"));
  }
  // Channel decision, 7 Dec 2026, outside war: no map before 12 s, a known name and a number in the first frames.
  const fridge = {
    soru: "Why were early fridges deadly?",
    sahneler: [
      { id: "s1", satirlar: [{ karakter: "anlatici", metin: "Why were early fridges deadly?" }, { karakter: "anlatici", metin: "A 1922 fridge cost $714, more than a Ford Model T." }], yazi_karti: [{ metin: "1922 fridge: $714", alt_metin: "Ford Model T: $476", satir: 1 }] },
      { id: "s2", satirlar: [{ karakter: "anlatici", metin: "In Berlin, a family died." }, { karakter: "anlatici", metin: "Then Einstein read about it." }], harita: { genislik_km: 900 } },
    ],
  };
  const at = (si: number, li: number): number => si * 6 + li * 3;
  const fr = openingScreenChecks(fridge, at, [], 2, "none", { names: ["Ford", "Einstein", "Berlin"] });
  assert.equal(fr[1]!.ok, false, "a map at 6 s");
  assert.match(fr[1]!.text, /VAR — 6\.0 sn'de/);
  assert.equal(fr[2]!.ok, true, "Ford and $714 on the stakes line's card");
  assert.deepEqual(firstFrameNameNumber({ ...fridge, sahneler: [{ ...fridge.sahneler[0]!, yazi_karti: [] }] }, ["Ford"]), {}, "the bare question has neither");
  const late = openingScreenChecks(fridge, (si, li) => si * 14 + li * 3, [], 2, "geo", { names: ["Ford"] });
  assert.equal(late[1]!.ok, true, "the map from 14 s");
  assert.equal(openingScreenChecks(fridge, at, [], 2, "war").length, 2, "war keeps its map opening and two rows");
  // The production script hands the category's mode to that gate and reads the recipe for Shorts too.
  const script = readFileSync(join(process.cwd(), "scripts", "atolye-v3.ts"), "utf8");
  assert.ok(script.includes("realPictureWindows(plan), OPENING_PICTURE_FLOOR, openingMapMode, { names: episodeNames(episode) })"), "atolye-v3 passes the map mode and the names");
  assert.ok(!script.includes("const openingCategoryId = !shorts"), "atolye-v3 reads kategori-cozumu.json for Shorts as well");
});

scenario("the map-share and route asks of the repair rounds are war's: a category without maps is asked for its pictures only", () => {
  const eiffel = eiffelEpisode();
  const warAsks = shareProblems(eiffel, true, "war").join(" | ");
  assert.match(warAsks, /map scenes take 0% of this Short/);
  for (const mode of ["geo", "none"] as const) {
    const asks = shareProblems(eiffel, true, mode).join(" | ");
    assert.ok(!/map scenes take/.test(asks), `${mode}: a map share was asked`);
    assert.match(asks, /asks 0 real picture moments/, `${mode}: pictures are still asked`);
    assert.match(asks, /"gorseller"/);
  }
  assert.match(shareProblems(eiffel, true).join(" "), /map scenes take 0%/, "the default is war");
  // A long chapter on the stage is no fault for a category that is not war.
  const stage = { sahneler: [{ id: "a", sure_hedef: 120, satirlar: [] }] } as unknown as Episode;
  assert.match(shareProblems(stage, false, "war").join(" "), /character scenes take 100%/);
  assert.deepEqual(shareProblems(stage, false, "none"), []);
  // "The story sails and marches between places but no map shows the route" is asked of war alone.
  const voyage = { sahneler: [{ id: "a", mekan: "A ship", satirlar: [{ karakter: "anlatici", metin: "The fleet sailed north." }, { karakter: "anlatici", metin: "Then the army marched inland." }], ortam: {} }], oyuncu_kadrosu: [] } as unknown as Episode;
  assert.ok(mapProblems(voyage, { mode: "war" }).some((p) => /no map shows the route/.test(p)));
  assert.ok(mapProblems(voyage).some((p) => /no map shows the route/.test(p)), "the default is war");
  for (const mode of ["geo", "none"] as const) assert.ok(!mapProblems(voyage, { mode }).some((p) => /no map shows the route/.test(p)), mode);
});

scenario("a long video's later chapters keep the category's map mode, tone and cards but not its opening block", () => {
  const base = withRecipe("ekonomi", { hedefSureSn: 1500, dil: "en" });
  const chapter = chapterBrief(base, { sure_sn: 120 });
  assert.equal(chapter.mapMode, "none");
  assert.equal(chapter.kategoriTarifi, undefined);
  assert.equal(chapter.categoryContinuation?.id, "ekonomi");
  assert.equal(briefMapMode(chapter), "none");
  const outline = { header: { id: "x", baslik: "x", konu: "x", donem: "x", oyuncu_kadrosu: [{ id: "anlatici", ad: "N", rol: "", gorunur: false }], kaynaklar: [] }, bolumler: [{ id: "b1", baslik: "One", ozet: "o", sure_sn: 120 }, { id: "b2", baslik: "Two", ozet: "o", sure_sn: 120, baglanti: "x" }] } as never;
  const second = chapterPrompt(base, [], outline, 1);
  assert.ok(!second.includes("CATEGORY-SPECIFIC OPENING") && !second.includes("Structure for THIS video"), "no opening block or structure in chapter 2");
  assert.ok(second.includes("TONE — humour dose: HIGH.") && second.includes("RED LINE"), "tone and red line carry on");
  assert.ok(!second.includes("on the map (wide or close)") && second.includes("no map scene"), "chapter map share replaced");
  const first = chapterPrompt(base, [], outline, 0);
  assert.ok(first.includes("CATEGORY-SPECIFIC OPENING") && first.includes("Structure for THIS video"), "chapter 1 carries the opening and the structure");
  assert.ok(outlinePrompt(base, []).includes("Structure for THIS video"), "the outline is written under the structure");
  // War's chapters are untouched by all of it.
  const war = withRecipe("tarih-savas", { hedefSureSn: 1500, dil: "en" });
  const warSecond = chapterPrompt(war, [], outline, 1);
  assert.ok(warSecond.includes("on the map (wide or close)") && !warSecond.includes("RED LINE"), "war chapter keeps its map share");
});

console.log(`PASS (${scenarios} scenarios)`);
