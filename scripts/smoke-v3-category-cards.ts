/**
 * V3 smoke: the category info cards `chart`, `scale` and `orbit` (owner decisions 30 Nov 2026, plan 13): the validator
 * accepts a sound card and refuses each unsound one, the writer prompt describes a card only for the categories whose
 * recipe lists it (war and no-recipe prompts stay as they were), recipes accept the kinds, the Director carries the card
 * to the render plan and the renderer's pure layout puts marks where the data says. Offline, no model, no network.
 * Run: npx tsx scripts/smoke-v3-category-cards.ts
 */
import assert from "node:assert/strict";
import { infoCardsOf } from "../src/lib/v3/director/Director";
import { scaleBases, scaleUsesLog } from "../src/lib/v3/episode/CardUnits";
import { INFO_CARD_KINDS, type Episode, type SceneInfoCard } from "../src/lib/v3/episode/EpisodeTypes";
import { validateEpisode } from "../src/lib/v3/episode/EpisodeValidator";
import { loadRecipe, RECIPE_CARD_TOKENS, validateRecipe } from "../src/lib/v3/research/CategoryRecipe";
import { type ScriptBrief, writingPrompt } from "../src/lib/v3/script/ScriptPrompts";
import { boxOverlap, chartPlan, fitLabel, formatChartValue, labelBox, niceTicks, orbitLabels, orbitPlan, pointAlong, scalePlan, wobblyPath } from "../remotion-v3/src/scene/cardLayout";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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

const episodeWith = (card: unknown): Episode =>
  ({
    id: "card-smoke",
    baslik: "Card smoke",
    konu: "Card smoke",
    donem: "1929",
    hedef_sure_sn: 60,
    ton: "mizahi",
    kaynaklar: [{ id: "src", kunye: "Fixture", url: "https://example.com/fixture" }],
    oyuncu_kadrosu: [{ id: "anlatici", ad: "Narrator", rol: "narrator", kostum_paketi: "", renk: "#1d1b26", ses_id: "anlatici", konusma_tarzi: "samimi", gorunur: false }],
    sahneler: [
      {
        id: "s1",
        sure_hedef: 12,
        mekan: "Study",
        arka_plan_sorgusu: { tr: "calisma odasi", en: "study" },
        duygu: "merak",
        muzik_ruh_hali: "merak",
        satirlar: [
          { karakter: "anlatici", metin: "Here is the number everybody argued about.", duygu: "notr", kaynak: ["src"] },
          { karakter: "anlatici", metin: "It moved slowly and then it fell.", duygu: "notr", kaynak: ["src"] },
        ],
        bilgi_kartlari: [card],
      },
    ],
  }) as unknown as Episode;

const cardErrors = (card: unknown): string => validateEpisode(episodeWith(card)).errors.filter((e) => e.path.includes("bilgi_kartlari")).map((e) => `${e.path}: ${e.message}`).join(" | ");

const points = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `${1920 + i}`, value: i + 1 }));
const chart = (over: Record<string, unknown> = {}) => ({ tur: "chart", satir: 0, baslik: "Wheat price", style: "line", unit: "USD", source: "USDA", points: points(5), ...over });
const scale = (over: Record<string, unknown> = {}) => ({ tur: "scale", satir: 0, baslik: "Sizes", items: [{ label: "Earth", size: 12742, unit: "km" }, { label: "Moon", size: 3474, unit: "km" }], ...over });
const orbit = (over: Record<string, unknown> = {}) => ({ tur: "orbit", satir: 0, baslik: "Coast", center: { label: "Earth" }, bodies: [{ label: "Parking orbit", radius: 1 }, { label: "Moon", radius: 6 }], path: "transfer", craft: "Apollo 13", ...over });

scenario("INFO_CARD_KINDS lists the three category cards and the recipe tokens are all drawn kinds", () => {
  for (const k of ["chart", "scale", "orbit"]) assert.ok((INFO_CARD_KINDS as readonly string[]).includes(k), k);
  for (const k of RECIPE_CARD_TOKENS) assert.ok((INFO_CARD_KINDS as readonly string[]).includes(k), `${k} is a recipe token the renderer does not draw`);
});

scenario("the validator accepts a sound chart, scale and orbit card", () => {
  assert.equal(cardErrors(chart()), "", "assert.equal(cardErrors(chart()), \"\")");
  assert.equal(cardErrors(chart({ style: "bar", unit: undefined, source: undefined })), "", "assert.equal(cardErrors(chart({ style: \"bar\", unit: undefined, source: undefined })), \"\")");
  assert.equal(cardErrors(scale()), "", "assert.equal(cardErrors(scale()), \"\")");
  assert.equal(cardErrors(scale({ items: [{ label: "Sand", size: 0.5, unit: "mm" }, { label: "Cell", size: 20, unit: "µm" }, { label: "Virus", size: 100, unit: "nm" }] })), "", "mixed length units convert");
  assert.equal(cardErrors(orbit()), "", "assert.equal(cardErrors(orbit()), \"\")");
  assert.equal(cardErrors(orbit({ path: "ellipse", eccentricity: 0.7, bodies: [{ label: "Comet", radius: 5 }], craft: undefined })), "", "assert.equal(cardErrors(orbit({ path: \"ellipse\", eccentricity: 0.7, bodies: [{ label: \"Comet\", radius: 5 }], craft: undefined })), \"\")");
});

scenario("chart: 2..12 points, finite numbers, labels of at most 40 characters, a known style", () => {
  assert.match(cardErrors(chart({ points: points(1) })), /points: 2–12 nokta/);
  assert.match(cardErrors(chart({ points: points(13) })), /points: 2–12 nokta/);
  assert.equal(cardErrors(chart({ points: points(2) })), "", "assert.equal(cardErrors(chart({ points: points(2) })), \"\")");
  assert.equal(cardErrors(chart({ points: points(12) })), "", "assert.equal(cardErrors(chart({ points: points(12) })), \"\")");
  assert.match(cardErrors(chart({ points: [{ label: "a", value: 1 }, { label: "b", value: Number.NaN }] })), /points\[1\]\.value/);
  assert.match(cardErrors(chart({ points: [{ label: "a", value: 1 }, { label: "b", value: Number.POSITIVE_INFINITY }] })), /points\[1\]\.value/);
  assert.match(cardErrors(chart({ points: [{ label: "a", value: 1 }, { label: "b", value: "7" }] })), /points\[1\]\.value/);
  assert.match(cardErrors(chart({ points: [{ label: "x".repeat(41), value: 1 }, { label: "b", value: 2 }] })), /points\[0\]\.label/);
  assert.match(cardErrors(chart({ style: "area" })), /style/);
  assert.match(cardErrors(chart({ unit: "x".repeat(17) })), /unit/);
  assert.match(cardErrors(chart({ source: "x".repeat(61) })), /source/);
});

scenario("scale: 2..4 items, positive finite sizes, comparable units", () => {
  assert.match(cardErrors(scale({ items: [{ label: "a", size: 1, unit: "km" }] })), /items: 2–4 öğe/);
  assert.match(cardErrors(scale({ items: Array.from({ length: 5 }, (_, i) => ({ label: `i${i}`, size: i + 1, unit: "km" })) })), /items: 2–4 öğe/);
  assert.match(cardErrors(scale({ items: [{ label: "a", size: 0, unit: "km" }, { label: "b", size: 1, unit: "km" }] })), /items\[0\]\.size/);
  assert.match(cardErrors(scale({ items: [{ label: "a", size: Number.NaN, unit: "km" }, { label: "b", size: 1, unit: "km" }] })), /items\[0\]\.size/);
  assert.match(cardErrors(scale({ items: [{ label: "a", size: 5, unit: "km" }, { label: "b", size: 1, unit: "kg" }] })), /aynı birimde/, "a length against a mass is not a scale");
  assert.equal(cardErrors(scale({ items: [{ label: "a", size: 5, unit: "kg" }, { label: "b", size: 1, unit: "kg" }] })), "", "a shared non-length unit is comparable");
  assert.match(cardErrors(scale({ items: [{ label: "x".repeat(41), size: 5, unit: "km" }, { label: "b", size: 1, unit: "km" }] })), /items\[0\]\.label/);
});

scenario("orbit: a centre, 1..3 bodies, a known path; a transfer needs two clearly different orbits and no eccentricity", () => {
  assert.match(cardErrors(orbit({ center: undefined })), /center/);
  assert.match(cardErrors(orbit({ path: "spiral" })), /path/);
  assert.match(cardErrors(orbit({ bodies: [] })), /bodies: 1–3/);
  assert.match(cardErrors(orbit({ bodies: [{ label: "a", radius: 1 }, { label: "b", radius: 2 }, { label: "c", radius: 3 }, { label: "d", radius: 4 }] })), /bodies: 1–3/);
  assert.match(cardErrors(orbit({ bodies: [{ label: "a", radius: 1 }, { label: "b", radius: 2 }, { label: "c", radius: 3 }] })), /tam iki cisim/);
  assert.match(cardErrors(orbit({ bodies: [{ label: "a", radius: 1 }, { label: "b", radius: 1.05 }] })), /en az %10/);
  assert.match(cardErrors(orbit({ bodies: [{ label: "a", radius: -1 }, { label: "b", radius: 2 }] })), /bodies\[0\]\.radius/);
  assert.match(cardErrors(orbit({ eccentricity: 0.3 })), /yalnız elips/);
  assert.match(cardErrors(orbit({ path: "ellipse", eccentricity: 0.95, bodies: [{ label: "a", radius: 1 }] })), /eccentricity/);
});

scenario("units: lengths convert to metres, other units must match, the log scale starts above a ratio of 50", () => {
  const km = scaleBases([{ size: 1, unit: "km" }, { size: 5, unit: "m" }]);
  assert.deepEqual("bases" in km ? km.bases : null, [1000, 5], "assert.deepEqual(\"bases\" in km ? km.bases : null, [1000, 5])");
  const au = scaleBases([{ size: 1, unit: "AU" }, { size: 1, unit: "ly" }]);
  assert.ok("bases" in au && au.bases[1]! / au.bases[0]! > 60_000, "a light year is about 63,000 AU");
  assert.ok("problem" in scaleBases([{ size: 1, unit: "kg" }, { size: 1, unit: "m" }]), "assert.ok(\"problem\" in scaleBases([{ size: 1, unit: \"kg\" }, { size: 1, unit: \"m\" }]))");
  assert.equal(scaleUsesLog([1, 50]), false, "assert.equal(scaleUsesLog([1, 50]), false)");
  assert.equal(scaleUsesLog([1, 50.5]), true, "assert.equal(scaleUsesLog([1, 50.5]), true)");
});

scenario("the writer prompt describes chart, scale and orbit only for the categories that list them; war and no-recipe prompts carry none", () => {
  const brief = (kategori: string | undefined, dil: "en" | "tr", sure = 60): ScriptBrief => ({ konu: "Test topic", donem: "1929", ton: "mizahi", dil, hedefSureSn: sure, ...(kategori ? { kategori, kategoriTarifi: loadRecipe(contentRoot, kategori) } : {}) });
  const has = (text: string, kind: string) => text.includes(`{"tur": "${kind}"`);
  const expected: Record<string, string[]> = { ekonomi: ["chart"], bilim: ["scale"], icatlar: ["chart", "scale"], uzay: ["scale", "orbit"], siyaset: ["chart"], "tarih-olay": [] };
  for (const [id, kinds] of Object.entries(expected))
    for (const dil of ["en", "tr"] as const) {
      const prompt = writingPrompt(brief(id, dil), []);
      for (const k of ["chart", "scale", "orbit"]) assert.equal(has(prompt, k), kinds.includes(k), `${id}/${dil}: ${k}`);
      assert.equal(prompt.includes("kart biçimleri") || prompt.includes("Card formats for this category"), kinds.length > 0, `${id}/${dil}: the formats line`);
    }
  for (const dil of ["en", "tr"] as const)
    for (const sure of [60, 600]) {
      for (const id of ["tarih-savas", undefined]) {
        const prompt = writingPrompt(brief(id, dil, sure), []);
        for (const k of ["chart", "scale", "orbit"]) assert.ok(!has(prompt, k), `${id ?? "no recipe"}/${dil}/${sure}: war prompt names ${k}`);
        assert.ok(!prompt.includes("Card formats for this category") && !prompt.includes("kart biçimleri"), `${id ?? "no recipe"}/${dil}/${sure}`);
      }
    }
});

scenario("recipes list the new kinds where the plan wants them and validate; the war recipe is untouched", () => {
  const kartlar = (id: string) => loadRecipe(contentRoot, id).kartlar ?? [];
  assert.ok(kartlar("ekonomi").includes("chart"));
  assert.ok(kartlar("bilim").includes("scale"));
  assert.ok(kartlar("uzay").includes("scale") && kartlar("uzay").includes("orbit"));
  assert.ok(kartlar("siyaset").includes("chart"));
  assert.ok(kartlar("icatlar").includes("chart") && kartlar("icatlar").includes("scale"));
  assert.deepEqual(kartlar("tarih-savas"), ["guc", "sayac"]);
  for (const id of ["ekonomi", "bilim", "uzay", "siyaset", "tarih-savas", "tarih-olay", "icatlar"]) assert.deepEqual(validateRecipe(JSON.parse(readFileSync(join(contentRoot, "kategoriler", `${id}.json`), "utf8")), id), [], id);
  const faults = validateRecipe({ ...JSON.parse(readFileSync(join(contentRoot, "kategoriler", "ekonomi.json"), "utf8")), kartlar: ["sayac", "grafik"] }, "ekonomi").join(" | ");
  assert.match(faults, /kartlar token "grafik"/, "the old planned names are gone");
});

scenario("the Director puts the cards on the shot with their data", () => {
  const lines = [0, 1].map((i) => ({ lineIndex: i, start: i * 90, end: i * 90 + 80 }));
  const cards = infoCardsOf({ bilgi_kartlari: [chart() as unknown as SceneInfoCard, scale({ items: [{ label: "Moon", size: 3474, unit: "km" }, { label: "Sun", size: 1.39e6, unit: "km" }] }) as unknown as SceneInfoCard, orbit() as unknown as SceneInfoCard] }, lines, 30, 1000);
  assert.deepEqual(cards.map((c) => c.kind), ["chart", "scale", "orbit"], "assert.deepEqual(cards.map((c) => c.kind), [\"chart\", \"scale\", \"orbit\"])");
  assert.equal(cards[0]!.points!.length, 5, "assert.equal(cards[0]!.points!.length, 5)");
  assert.equal(cards[0]!.chartStyle, "line", "assert.equal(cards[0]!.chartStyle, \"line\")");
  assert.equal(cards[0]!.unit, "USD", "assert.equal(cards[0]!.unit, \"USD\")");
  assert.deepEqual(cards[1]!.scaleItems!.map((m) => [m.label, m.base, m.text]), [["Moon", 3_474_000, "3,474 km"], ["Sun", 1.39e9, "1,390,000 km"]], "assert.deepEqual(cards[1]!.scaleItems!.map((m) => [m.label, m.base, m.text]), [[\"Moon\", 3_474_000, \"3,474 km\"], [\"Sun\", 1.39e9, \"1,390,000 km\"]])");
  assert.equal(cards[2]!.orbit!.path, "transfer", "assert.equal(cards[2]!.orbit!.path, \"transfer\")");
  assert.equal(cards[2]!.orbit!.bodies.length, 2, "assert.equal(cards[2]!.orbit!.bodies.length, 2)");
});

scenario("chart layout: round ticks, marks in order, a bar starts at zero, a line stays inside the plot, long series letter only the extremes", () => {
  const t = niceTicks(0.38, 1.04);
  assert.ok(t.lo <= 0.38 && t.hi >= 1.04 && t.ticks.length >= 3 && t.ticks.length <= 8, JSON.stringify(t));
  const box = { x: 100, y: 200, w: 800, h: 400 };
  const bars = chartPlan([{ label: "a", value: 3 }, { label: "b", value: 1200 }], "bar", box);
  assert.ok(bars.marks.every((m) => m.baseY === bars.floorY), "bars stand on the floor when all values are positive");
  assert.ok(bars.marks[1]!.y < bars.marks[0]!.y, "the larger bar is taller");
  const line = chartPlan(points(12).map((p, i) => ({ ...p, value: [5, 9, 2, 14, 7, 7, 1, 20, 3, 8, 11, 6][i]! })), "line", box);
  assert.ok(line.marks.every((m) => m.y > box.y && m.y < box.y + box.h), "a line never touches the plot's frame");
  assert.ok(line.marks.every((m, i, a) => i === 0 || m.x > a[i - 1]!.x), "assert.ok(line.marks.every((m, i, a) => i === 0 || m.x > a[i - 1]!.x))");
  assert.deepEqual(line.lettered, [0, 6, 7, 11], "first, lowest, highest and last of twelve");
  assert.equal(chartPlan(points(6), "line", box).lettered.length, 6, "a short series letters every point");
  const flat = chartPlan([{ label: "a", value: 4 }, { label: "b", value: 4 }], "line", box);
  assert.ok(Number.isFinite(flat.marks[0]!.y) && flat.ticks.length >= 2, "a flat series still has a range");
  const neg = chartPlan([{ label: "a", value: -5 }, { label: "b", value: 10 }], "bar", box);
  assert.ok(neg.marks[0]!.y > neg.marks[0]!.baseY, "a negative bar hangs below the zero line");
  assert.equal(formatChartValue(1_200_000), "1.2M", "assert.equal(formatChartValue(1_200_000), \"1.2M\")");
  assert.equal(formatChartValue(1_000_000), "1M", "assert.equal(formatChartValue(1_000_000), \"1M\")");
  assert.equal(formatChartValue(12.5, "%"), "12.5%", "assert.equal(formatChartValue(12.5, \"%\"), \"12.5%\")");
  assert.equal(formatChartValue(0.39, "USD"), "0.39 USD", "assert.equal(formatChartValue(0.39, \"USD\"), \"0.39 USD\")");
  assert.equal(fitLabel("abcdefghij", 50, 20), "abcd…", "assert.equal(fitLabel(\"abcdefghij\", 50, 20), \"abcd…\")");
  assert.equal(fitLabel("ab", 50, 20), "ab", "assert.equal(fitLabel(\"ab\", 50, 20), \"ab\")");
  assert.equal(wobblyPath([{ x: 0, y: 0 }, { x: 10, y: 0 }], 3, 1), wobblyPath([{ x: 0, y: 0 }, { x: 10, y: 0 }], 3, 1), "the wobble is deterministic");
});

scenario("scale layout: linear circles are proportional, a huge ratio goes logarithmic, everything stands on one line inside the box", () => {
  const box = { x: 100, y: 200, w: 1600, h: 440 };
  const item = (label: string, base: number) => ({ label, base, text: `${base}` });
  const lin = scalePlan([item("Earth", 12742), item("Moon", 3474), item("Mars", 6779)], box, 20);
  assert.equal(lin.log, false, "assert.equal(lin.log, false)");
  assert.ok(Math.abs(lin.marks[1]!.r / lin.marks[0]!.r - 3474 / 12742) < 1e-9, "diameters follow the sizes");
  const log = scalePlan([item("Sand", 5e-4), item("Cell", 2e-5), item("Virus", 1e-7)], box, 20);
  assert.equal(log.log, true, "assert.equal(log.log, true)");
  assert.ok(log.marks[0]!.r > log.marks[1]!.r && log.marks[1]!.r > log.marks[2]!.r && log.marks[2]!.r >= 20, "ordered by size, never under the smallest radius");
  for (const plan of [lin, log]) {
    const bottoms = plan.marks.map((m) => Math.round(m.cy + m.r));
    assert.equal(new Set(bottoms).size, 1, "one baseline");
    assert.ok(plan.marks.every((m) => m.cx - m.r >= box.x - 1 && m.cx + m.r <= box.x + box.w + 1 && m.cy - m.r >= box.y - 1), "inside the box");
    assert.ok(plan.marks.every((m, i, a) => i === 0 || m.cx - m.r >= a[i - 1]!.cx + a[i - 1]!.r), "circles do not overlap");
  }
  const same = scalePlan([item("A", 5), item("B", 5)], box, 20);
  assert.equal(same.marks[0]!.r, same.marks[1]!.r, "assert.equal(same.marks[0]!.r, same.marks[1]!.r)");
});

scenario("orbit layout: a transfer arc leaves the inner orbit and arrives on the outer one; an ellipse keeps its focus at the centre", () => {
  const centre = { x: 500, y: 500 };
  const tr = orbitPlan({ bodies: [{ label: "Parking", radius: 1 }, { label: "Moon", radius: 6 }], path: "transfer" }, centre, 300);
  const dist = (p: { x: number; y: number }) => Math.hypot(p.x - centre.x, p.y - centre.y);
  const first = tr.path[0]!;
  const last = tr.path[tr.path.length - 1]!;
  assert.ok(Math.abs(dist(first) - 50) < 0.01 && first.x > centre.x, "starts at the inner radius, on the right");
  assert.ok(Math.abs(dist(last) - 300) < 0.01 && last.x < centre.x, "ends at the outer radius, on the left");
  assert.ok(tr.path.every((p) => dist(p) >= 49.9 && dist(p) <= 300.1), "the arc stays between the two orbits");
  assert.deepEqual(tr.rings.map((r) => Math.round(r.r)), [50, 300], "assert.deepEqual(tr.rings.map((r) => Math.round(r.r)), [50, 300])");
  assert.deepEqual(tr.bodies.map((b) => b.label), ["Parking", "Moon"], "assert.deepEqual(tr.bodies.map((b) => b.label), [\"Parking\", \"Moon\"])");
  const swapped = orbitPlan({ bodies: [{ label: "Moon", radius: 6 }, { label: "Parking", radius: 1 }], path: "transfer" }, centre, 300);
  assert.ok(Math.abs(dist(swapped.path[0]!) - 50) < 0.01, "the inner orbit is the start whatever the order given");
  const el = orbitPlan({ bodies: [{ label: "Comet", radius: 5 }, { label: "Earth", radius: 1 }], path: "ellipse", eccentricity: 0.6 }, centre, 300);
  const perigee = dist(el.path[0]!);
  const apogee = dist(el.path[36]!);
  assert.ok(Math.abs(apogee / perigee - (1 + 0.6) / (1 - 0.6)) < 0.02, `apogee over perigee follows the eccentricity: ${apogee / perigee}`);
  assert.deepEqual(el.bodies.map((b) => b.label), ["Earth"], "the travelling body is the craft, not a standing mark");
  assert.ok(el.path.every((p) => dist(p) <= 300.1), "the ellipse fits the room");
  const mid = pointAlong(tr.path, 0.5);
  assert.ok(mid.y < centre.y && dist(mid) > 50 && dist(mid) < 300, "halfway along is on the arc, above the axis, between the two orbits");
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
  assert.ok(near(pointAlong(tr.path, 0), tr.path[0]!), "t = 0 is the start");
  assert.ok(near(pointAlong(tr.path, 2), tr.path[tr.path.length - 1]!), "t is clamped to the end");
});

scenario("orbit labels: the craft's name never lies over a body label, a mark or the centre, at the arc's start, middle and end", () => {
  const W = 1920;
  const H = 1080;
  const u = H / 1080;
  const centre = { x: W / 2, y: H * 0.56 };
  const frame = { w: W, h: H };
  // The fixture still (uzay.json, s1): a Trans-lunar coast, the craft ends on the Moon.
  const spec = { center: "Earth", craft: "Apollo 13", path: "transfer" as const, bodies: [{ label: "Low Earth orbit", radius: 1 }, { label: "Moon", radius: 6 }] };
  const plan = orbitPlan(spec, centre, Math.min(W * 0.4, H * 0.3));
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const craft = pointAlong(plan.path, t);
    const labels = orbitLabels(plan, spec, craft, u, frame);
    assert.ok(labels.craft, "the craft is named");
    const box = labelBox(labels.craft!);
    for (const b of labels.bodies) assert.equal(boxOverlap(box, labelBox(b)), 0, `craft label clear of "${b.text}" at t=${t}`);
    const centreLabel = labelBox({ text: spec.center, x: centre.x, y: centre.y + 76 * u, anchor: "middle", size: 30 });
    assert.equal(boxOverlap(box, centreLabel), 0, `craft label clear of the centre's name at t=${t}`);
    for (const body of plan.bodies) {
      const r = (body === plan.bodies[0] ? 15 : 22) * u;
      assert.equal(boxOverlap(box, { x0: body.x - r, y0: body.y - r, x1: body.x + r, y1: body.y + r }), 0, `craft label clear of a body's mark at t=${t}`);
    }
    assert.ok(box.x0 >= 0 && box.x1 <= W && box.y0 >= 0 && box.y1 <= H, "inside the frame");
  }
  // Same inputs, same places (a pure function of the frame).
  assert.deepEqual(orbitLabels(plan, spec, pointAlong(plan.path, 1), u, frame), orbitLabels(plan, spec, pointAlong(plan.path, 1), u, frame));
  // The end of the arc is the Moon's own place: outward alone would have drawn both labels there.
  const end = orbitLabels(plan, spec, pointAlong(plan.path, 1), u, frame);
  assert.ok(Math.hypot(end.craft!.x - end.bodies[1]!.x, end.craft!.y - end.bodies[1]!.y) > 0, "the craft label is not on the Moon label's spot");
  // A craft named like a body is not drawn twice.
  const same = orbitLabels(plan, { ...spec, craft: "moon" }, pointAlong(plan.path, 1), u, frame);
  assert.equal(same.craft, null, "one label for one name");
  // An ellipse's travelling body is the craft, labelled once, clear of the standing bodies all the way round.
  const eSpec = { center: "Sun", path: "ellipse" as const, eccentricity: 0.6, bodies: [{ label: "Comet", radius: 5 }, { label: "Earth", radius: 1 }, { label: "Mars", radius: 2 }] };
  const ePlan = orbitPlan(eSpec, centre, Math.min(W * 0.4, H * 0.3));
  for (let i = 0; i <= 20; i++) {
    const l = orbitLabels(ePlan, eSpec, pointAlong(ePlan.path, (i / 20) * 0.999), u, frame);
    assert.ok(l.craft && l.bodies.length === 2, "one craft label, two body labels");
    for (const b of l.bodies) assert.equal(boxOverlap(labelBox(l.craft!), labelBox(b)), 0, `ellipse craft label clear of "${b.text}" at step ${i}`);
  }
});

console.log(`PASS (${scenarios} scenarios)`);
