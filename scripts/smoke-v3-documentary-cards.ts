/**
 * V3 smoke: category videos told like documentaries, and info cards on a ground that fits the topic (owner, 3 Dec 2026:
 * "her kategori videosu belgesel gibi olsun ama bizim sisteme uygun"; about a wheat-price chart over an Ottoman sultan's
 * camp: "arkadaki resim de konuya uygun olması lazım, bu fotodaki gibi saçma bir şey olmasın"). Checked: every recipe
 * validates and a non-war recipe carries its documentary rules and card backdrop; the writer prompt has the documentary
 * paragraph in the right language for economy, science and space while the war and no-recipe prompts have none; the
 * Director gives a card on a drawn set its category's backdrop and leaves a card over a period picture, a map, or no recipe
 * on "scene" (war plans unchanged); the quality gate's "Kart zemini konuya uygun" row passes and fails accordingly.
 * Offline, no model, no network. Run: npx tsx scripts/smoke-v3-documentary-cards.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { toRenderCast } from "../src/lib/v3/costumes/CastMapper";
import { cardBackdropCheck, cardBackdropFor, buildRenderPlan, infoCardsOf, topicPictureBehind } from "../src/lib/v3/director/Director";
import { qcChecks } from "../src/lib/v3/council/QualityGate";
import type { Episode } from "../src/lib/v3/episode/EpisodeTypes";
import { CARD_BACKDROPS, type V3CardBackdrop, type V3RenderPlan } from "../src/lib/v3/render/RenderPlanTypes";
import { cardBackdropOf } from "../src/lib/v3/research/CategoryMedia";
import { loadRecipe, recipeDocumentary, recipeIds, validateRecipe } from "../src/lib/v3/research/CategoryRecipe";
import { type ScriptBrief, writingPrompt } from "../src/lib/v3/script/ScriptPrompts";
import { buildTimeline, type LineAudio } from "../src/lib/v3/timeline/Timeline";
import { cardPalette } from "../remotion-v3/src/scene/CardBackdrop";

const contentRoot = join(process.cwd(), "content", "v3");
let scenarios = 0;
function scenario(name: string, run: () => void): void {
  try {
    run();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
  console.log(`PASS: ${name}`);
}

const NON_WAR = ["ekonomi", "siyaset", "bilim", "uzay", "tarih-olay", "icatlar"] as const;
const WANT: Record<(typeof NON_WAR)[number], V3CardBackdrop> = { ekonomi: "newsprint", siyaset: "paper", bilim: "notebook", uzay: "stars", "tarih-olay": "paper", icatlar: "notebook" };
const raw = (id: string) => JSON.parse(readFileSync(join(contentRoot, "kategoriler", `${id}.json`), "utf8")) as Record<string, unknown>;

scenario("every recipe validates; a non-war recipe carries documentary rules and a card backdrop, war carries neither", () => {
  for (const id of recipeIds(contentRoot)) assert.deepEqual(validateRecipe(raw(id), id), [], id);
  for (const id of NON_WAR) {
    const r = loadRecipe(contentRoot, id);
    assert.equal(cardBackdropOf(r), WANT[id], `${id}: backdrop`);
    const d = recipeDocumentary(r)!;
    assert.ok(d.structure.length >= 4 && d.structure.length === d.en.structure.length, `${id}: beats in both languages`);
    assert.match(d.structure[0]!, /Soğuk açılış/, `${id}: the Turkish text opens cold`);
    assert.match(d.en.structure[0]!, /^Cold open/, `${id}: the English twin opens cold`);
    assert.ok(d.structure.at(-1)!.startsWith("Kapanış sorusu") && d.en.structure.at(-1)!.startsWith("Closing question"), `${id}: ends on the closing question`);
    assert.match(d.en.evidenceLines + d.en.reenactment, /source/i, `${id}: sourced`);
    assert.match(d.en.reenactment, /never presented as/, `${id}: staged speech is never a real quote`);
  }
  const war = loadRecipe(contentRoot, "tarih-savas");
  assert.equal(recipeDocumentary(war), undefined, "assert.equal(recipeDocumentary(war), undefined)");
  assert.equal(cardBackdropOf(war), undefined, "assert.equal(cardBackdropOf(war), undefined)");
  assert.equal(cardBackdropOf(undefined), undefined, "assert.equal(cardBackdropOf(undefined), undefined)");
  assert.deepEqual(CARD_BACKDROPS, ["scene", "paper", "stars", "notebook", "newsprint"], "assert.deepEqual(CARD_BACKDROPS, [\"scene\", \"paper\", \"stars\", \"notebook\", \"newsprint\"])");
});

scenario("the validator refuses an unsound documentary block or backdrop, and any of them on a war recipe", () => {
  const eco = () => raw("ekonomi");
  const bad = (edit: (r: Record<string, unknown>) => void, id = "ekonomi"): string => {
    const r = id === "ekonomi" ? eco() : raw(id);
    edit(r);
    return validateRecipe(r, id).join(" | ");
  };
  assert.match(bad((r) => delete r.documentary), /"documentary".*is required/);
  assert.match(bad((r) => delete r.cardBackdrop), /"cardBackdrop" is required/);
  assert.match(bad((r) => (r.cardBackdrop = "scene")), /"cardBackdrop" is required/);
  assert.match(bad((r) => (r.cardBackdrop = "marble")), /"cardBackdrop" is required/);
  assert.match(bad((r) => ((r.documentary as { structure: string[] }).structure = ["a", "b", "c"])), /documentary\.structure must be 4 to 7 beats/);
  assert.match(bad((r) => ((r.documentary as { en: { structure: string[] } }).en.structure = ["a", "b", "c", "d"])), /as many beats/);
  assert.match(bad((r) => ((r.documentary as { evidenceLines: string }).evidenceLines = "")), /documentary\.evidenceLines/);
  assert.match(bad((r) => delete (r.documentary as { en?: unknown }).en), /documentary\.en must be an object/);
  assert.match(bad((r) => (r.documentary = { ...(raw("ekonomi").documentary as object) }), "tarih-savas"), /war recipe must not carry "documentary"/);
  assert.match(bad((r) => (r.cardBackdrop = "paper"), "tarih-savas"), /war recipe must not carry "cardBackdrop"/);
});

scenario("the writer prompt carries the documentary paragraph in its own language for economy, science and space; war and no recipe carry none", () => {
  const brief = (kategori: string | undefined, dil: "en" | "tr", sure = 60): ScriptBrief => ({ konu: "Test topic", donem: "1929", ton: "mizahi", dil, hedefSureSn: sure, ...(kategori ? { kategori, kategoriTarifi: loadRecipe(contentRoot, kategori) } : {}) });
  for (const id of ["ekonomi", "bilim", "uzay", "icatlar"] as const) {
    const d = recipeDocumentary(loadRecipe(contentRoot, id))!;
    const en = writingPrompt(brief(id, "en"), []);
    assert.ok(en.includes("DOCUMENTARY TELLING"), `${id}/en: heading`);
    assert.ok(en.includes(`1) ${d.en.structure[0]}`) && en.includes(`5) ${d.en.structure[4]}`), `${id}/en: the English beats in order`);
    assert.ok(en.includes(`Evidence lines: ${d.en.evidenceLines}`) && en.includes(`Re-enactment: ${d.en.reenactment}`), `${id}/en: both rules`);
    assert.ok(!en.includes(d.structure[0]!) && !en.includes("BELGESEL ANLATIMI"), `${id}/en: no Turkish text in an English prompt`);
    assert.ok(en.includes("A Short compresses this"), `${id}/en: a Short compresses it`);
    const tr = writingPrompt(brief(id, "tr"), []);
    assert.ok(tr.includes("BELGESEL ANLATIMI"), `${id}/tr: heading`);
    assert.ok(tr.includes(`1) ${d.structure[0]}`) && tr.includes(`Kanıt satırları: ${d.evidenceLines}`) && tr.includes(`Yeniden canlandırma: ${d.reenactment}`), `${id}/tr: the Turkish text`);
    assert.ok(!tr.includes(d.en.structure[0]!) && !tr.includes("DOCUMENTARY TELLING"), `${id}/tr: no English text in a Turkish prompt`);
    const long = writingPrompt(brief(id, "en", 600), []);
    assert.ok(long.includes("each chapter takes its own part") && !long.includes("A Short compresses this"), `${id}: a long video is told chapter by chapter`);
  }
  for (const dil of ["en", "tr"] as const)
    for (const sure of [60, 600])
      for (const id of ["tarih-savas", undefined]) {
        const p = writingPrompt(brief(id, dil, sure), []);
        assert.ok(!p.includes("DOCUMENTARY TELLING") && !p.includes("BELGESEL ANLATIMI") && !p.includes("Evidence lines:") && !p.includes("Kanıt satırları:"), `${id ?? "no recipe"}/${dil}/${sure}: the war prompt has no documentary paragraph`);
      }
});

// --- the Director --------------------------------------------------------------------------------------------------

const castMember = { kostum_paketi: "", renk: "#b3263a", konusma_tarzi: "test", gorunur: true } as const;
function episode(cards: unknown[]): Episode {
  return {
    id: "doc-cards",
    baslik: "Wheat",
    konu: "Wheat prices",
    donem: "1569",
    hedef_sure_sn: 60,
    ton: "mizahi",
    kaynaklar: [{ id: "src", kunye: "Fixture", url: "https://example.com/fixture" }],
    oyuncu_kadrosu: [
      { id: "anlatici", ad: "Narrator", rol: "narrator", kostum_paketi: "", renk: "#1d1b26", ses_id: "anlatici", konusma_tarzi: "samimi", gorunur: false },
      { ...castMember, id: "baker", ad: "Baker", rol: "baker", ses_id: "baker" },
    ],
    sahneler: [
      {
        id: "s1",
        sure_hedef: 14,
        mekan: "Camp",
        arka_plan_sorgusu: { tr: "kamp", en: "camp" },
        ortam: { zaman: "gun", manzara: "cadir_ici", uslup: "osmanli" },
        duygu: "merak",
        muzik_ruh_hali: "merak",
        satirlar: [
          { karakter: "anlatici", metin: "Here is the number everybody argued about.", duygu: "notr", kaynak: ["src"] },
          { karakter: "baker", metin: "A loaf costs twice what it did.", duygu: "saskin" },
          { karakter: "anlatici", metin: "It moved slowly and then it jumped.", duygu: "notr", kaynak: ["src"] },
        ],
        bilgi_kartlari: cards,
      },
    ],
  } as unknown as Episode;
}
const chartCard = { tur: "chart", satir: 0, bitis_satir: 2, baslik: "Wheat price", style: "line", unit: "akce", source: "Fixture, 1560-1569", points: [{ label: "1560", value: 10 }, { label: "1569", value: 24 }] };
const audio = (d: number): LineAudio => ({ file: "x.wav", duration: d, visemes: [{ t: 0, v: "B" }, { t: d - 0.1, v: "X" }], words: [], lipSync: "rms" });

function planOf(opts: { cardBackdrop?: V3CardBackdrop; background?: { src: string; kind: "set" | "archival" | "drawn" }; inserts?: { src: string; caption?: string }[] }): V3RenderPlan {
  const ep = episode([chartCard]);
  const tl = buildTimeline(ep, [[audio(3), audio(2.5), audio(3)]]);
  return buildRenderPlan({
    episode: ep,
    timeline: tl,
    cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"),
    accessories: [],
    backgrounds: [opts.background ?? { src: "", kind: "drawn", drawn: { zaman: "gun", manzara: "cadir_ici", uslup: "osmanli", tohum: 3 } } as never],
    ...(opts.inserts ? { inserts: [opts.inserts[0]] } : {}),
    ...(opts.cardBackdrop ? { cardBackdrop: opts.cardBackdrop } : {}),
    fps: 30,
    width: 1920,
    height: 1080,
    showCaptions: false,
    endCard: false,
  });
}
const cardsOf = (p: V3RenderPlan) => p.shots.flatMap((s) => s.infoCards ?? []);

scenario("a card on a drawn set gets its category's backdrop", () => {
  for (const id of NON_WAR) {
    const plan = planOf({ cardBackdrop: cardBackdropOf(loadRecipe(contentRoot, id))! });
    const [card] = cardsOf(plan);
    assert.ok(card, `${id}: the card reached the plan`);
    assert.equal(card.backdrop, WANT[id], `${id}: the backdrop`);
  }
  // A scene set drawn from a library picture ("set") is a stage too, not a picture of the topic.
  assert.equal(cardsOf(planOf({ cardBackdrop: "newsprint", background: { src: "bg/camp.png", kind: "set" } }))[0]!.backdrop, "newsprint", "assert.equal(cardsOf(planOf({ cardBackdrop: \"newsprint\", background: { src: \"bg/camp.png\", kind: \"set\" } }))[0]!.backdrop, \"newsprint\")");
});

scenario("a card over a period picture, a map or a plain ground keeps the scene", () => {
  const archive = planOf({ cardBackdrop: "newsprint", background: { src: "bg/period.jpg", kind: "archival" } });
  assert.equal(cardsOf(archive)[0]!.backdrop, "newsprint", "a data card never sits on a picture, even a period one (the owner's wheat chart over a sultan's camp)");
  const card = { start: 30, end: 120, kind: "liste" as const };
  const base = { background: { src: "", kind: "drawn" as const } };
  assert.equal(topicPictureBehind(base, card), false, "assert.equal(topicPictureBehind(base, card), false)");
  assert.equal(topicPictureBehind({ ...base, inserts: [{ src: "bg/p.jpg", start: 100, end: 200 } as never] }, card), true, "a period picture cut in over the card");
  assert.equal(topicPictureBehind({ ...base, inserts: [{ src: "bg/p.jpg", start: 120, end: 200 } as never] }, card), false, "a picture that begins when the card ends is not behind it");
  assert.equal(topicPictureBehind({ ...base, geoMap: {} as never }, card), true, "a map is the topic itself");
  assert.equal(topicPictureBehind({ background: { src: "bg/fotograf-zemin.png", kind: "archival" } }, card), false, "the plain dark ground of a photo scene is no picture");
  assert.equal(topicPictureBehind({ background: { src: "bg/harita-zemin.png", kind: "archival" } }, card), false, "assert.equal(topicPictureBehind({ background: { src: \"bg/harita-zemin.png\", kind: \"archival\" } }, card), false)");
  assert.equal(cardBackdropFor({ ...base, geoMap: {} as never }, card, "stars"), "scene", "assert.equal(cardBackdropFor({ ...base, geoMap: {} as never }, card, \"stars\"), \"scene\")");
  assert.equal(cardBackdropFor(base, card, "stars"), "stars", "assert.equal(cardBackdropFor(base, card, \"stars\"), \"stars\")");
  assert.equal(cardBackdropFor(base, card, "scene"), "scene", "assert.equal(cardBackdropFor(base, card, \"scene\"), \"scene\")");
  assert.equal(cardBackdropFor(base, card, undefined), "scene", "assert.equal(cardBackdropFor(base, card, undefined), \"scene\")");
  // A text card over a period picture keeps it; a data card takes the category ground even there.
  const period = { background: { src: "bg/period.jpg", kind: "archival" as const } };
  assert.equal(cardBackdropFor(period, card, "paper"), "scene", "assert.equal(cardBackdropFor(period, card, \"paper\"), \"scene\")");
  assert.equal(cardBackdropFor(period, { ...card, kind: "chart" }, "paper"), "paper", "assert.equal(cardBackdropFor(period, { ...card, kind: \"chart\" }, \"paper\"), \"paper\")");
  assert.equal(cardBackdropFor({ ...base, geoMap: {} as never }, { ...card, kind: "orbit" }, "stars"), "stars", "assert.equal(cardBackdropFor({ ...base, geoMap: {} as never }, { ...card, kind: \"orbit\" }, \"stars\"), \"stars\")");
  assert.equal(cardBackdropFor(period, { ...card, kind: "chart" }, undefined), "scene", "war/no recipe unchanged");
});

scenario("war and no recipe: the plan is what it was (no backdrop field, cards exactly as infoCardsOf made them)", () => {
  const war = loadRecipe(contentRoot, "tarih-savas");
  assert.equal(cardBackdropOf(war), undefined, "assert.equal(cardBackdropOf(war), undefined)");
  const wanted = cardBackdropOf(war);
  const plan = planOf({ ...(wanted ? { cardBackdrop: wanted } : {}) });
  const bare = planOf({});
  assert.equal(JSON.stringify(plan), JSON.stringify(bare), "a war recipe adds nothing to the plan");
  assert.ok(!JSON.stringify(plan).includes("backdrop"), "no backdrop key anywhere in the plan");
  const lines = [0, 1, 2].map((i) => ({ lineIndex: i, start: i * 90, end: i * 90 + 80 }));
  const direct = infoCardsOf(episode([chartCard]).sahneler[0]!, lines, 30, 1000);
  assert.ok(direct.length === 1 && direct.every((c) => !("backdrop" in c)), "infoCardsOf itself never sets a backdrop");
});

scenario("the quality gate row: a card on a drawn set must carry its category's ground, a card over a topic picture passes", () => {
  const good = cardBackdropCheck(planOf({ cardBackdrop: "newsprint" }));
  assert.equal(good.ok, true, good.text);
  assert.match(good.text, /^Kart zemini konuya uygun: 1 kart, zeminler: newsprint/);
  const none = cardBackdropCheck(planOf({}));
  assert.equal(none.ok, false, "a chart over the drawn set with the scene dimmed behind it fails");
  assert.match(none.text, /1 kart konuyla ilgisiz sahne zemininin üstünde: s1 .*\(chart\)/);
  const archive = cardBackdropCheck(planOf({ background: { src: "bg/period.jpg", kind: "archival" } }));
  assert.equal(archive.ok, false, "a chart over a period picture with the scene behind it fails (data cards need their own ground)");
  assert.equal(cardBackdropCheck({ shots: [], fps: 30 }).ok, true, "no cards pass");
  const [row] = qcChecks(`- [ ] ${none.text}`, false).checks;
  assert.deepEqual([row!.stage, row!.area, row!.weight, row!.ok], ["kurgu", "tempo", 2, false], "assert.deepEqual([row!.stage, row!.area, row!.weight, row!.ok], [\"kurgu\", \"tempo\", 2, false])");
  assert.equal(qcChecks(`- [x] ${good.text}`, false).unknownRows.length, 0, "the gate knows the row");
});

scenario("the renderer's palette: ink on the three paper grounds, light lettering on the scene and the star field", () => {
  for (const b of ["paper", "notebook", "newsprint"] as const) assert.equal(cardPalette(b).light, true, b);
  for (const b of ["stars", "scene", undefined] as const) assert.equal(cardPalette(b).light, false, String(b));
  assert.equal(cardPalette(undefined).ink, "#ffffff", "a card with no backdrop keeps its white lettering");
  assert.equal(cardPalette(undefined).halo, "rgba(10,8,14,0.85)", "assert.equal(cardPalette(undefined).halo, \"rgba(10,8,14,0.85)\")");
});

console.log(`PASS (${scenarios} scenarios)`);
