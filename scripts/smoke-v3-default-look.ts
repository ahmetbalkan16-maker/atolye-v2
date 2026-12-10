/**
 * V3 smoke: every drawn character gets a face of their own (DefaultLook) and a native vertical Short draws them larger
 * (Format.figureScaleFor) — owner, 4 Dec 2026: "karakterler çok basit geliyor ... biraz daha gerçekçi gözüksün". Pure.
 * Run: npx tsx scripts/smoke-v3-default-look.ts
 */
import assert from "node:assert/strict";
import { crowdCast, toRenderCast } from "../src/lib/v3/costumes/CastMapper";
import { ageOf, bareLegs, defaultFace, faceFor, isFemale, ORIGIN_TONES, originOf, periodYear, SKIN_TONES, SOCIAL_CLASSES, socialClassOf } from "../src/lib/v3/costumes/DefaultLook";
import type { CastEntry, Episode } from "../src/lib/v3/episode/EpisodeTypes";
import { CLASS_FABRIC_NOTES, ERA_MATERIAL_LIMITS, SUMPTUARY_LAW_NOTES, writingPrompt } from "../src/lib/v3/script/ScriptPrompts";
import { figureScaleFor, SHORT_FIGURE_SCALE } from "../src/lib/v3/render/Format";
import { extraMember, isUniformCrowdExtra, secondHandColors } from "../remotion-v3/src/character/extras";

let scenarios = 0;
function scenario(name: string, fn: () => void) {
  fn();
  scenarios++;
  console.log(`PASS: ${name}`);
}

const costume = (o: Record<string, unknown> = {}) => ({ giysi: "tunik", renkler: { ana: "#b38b4a", ikincil: "#f6e7c1", ic: "#fff7e0", sus: "#a67c3c" }, ayakkabi: "kahve-mest", ...o }) as CastEntry["kostum"];
const entry = (o: Partial<CastEntry> & { id: string }): CastEntry => ({ ad: o.id, rol: "", kostum_paketi: "p", renk: "#333", ses_id: "en-gundelik", konusma_tarzi: "", gorunur: true, kostum: costume(), ...o });

scenario("the tulip Short's three invented characters each get a full face, and not the same one", () => {
  const cast = [
    entry({ id: "koopman", rol: "Speculative tulip merchant", ses_id: "en-kurnaz", kostum: costume({ sakal: "short-brown-goatee" }) }),
    entry({ id: "hortulanus", rol: "Tulip grower", ses_id: "en-gundelik", kostum: costume({ sakal: "short-sandy-beard" }) }),
    entry({ id: "madam", rol: "Amsterdam housewife", ses_id: "en-kadin-genc", kostum: costume({ giysi: "elbise", sac: { stil: "orgu", renk: "#d8b083" } }) }),
  ];
  const looks = toRenderCast(cast, "kukla").map((m) => m.costume.look!);
  for (const l of looks) {
    assert.ok(l.faceShape && l.skin && l.nose && l.age, JSON.stringify(l));
    assert.equal(l.eyes, "detayli", "assert.equal(l.eyes, \"detayli\")");
  }
  assert.equal(new Set(looks.map((l) => JSON.stringify(l))).size, 3, "no two alike");
  assert.equal(looks[2]!.age, "genc", "a young woman's voice");
  assert.equal(looks[2]!.browColor, "#d8b083", "brows in her hair's colour");
  assert.ok(["oval", "yuvarlak"].includes(looks[2]!.faceShape!), "a soft face for a woman");
});

scenario("the same character keeps the same face in every scene and every run", () => {
  const c = { id: "koopman", rol: "merchant", ses_id: "en-kurnaz" };
  assert.deepEqual(defaultFace(c), defaultFace({ ...c }), "assert.deepEqual(defaultFace(c), defaultFace({ ...c }))");
});

scenario("a real person's likeness from the portrait is kept exactly as it is", () => {
  const yuz = { sekil: "uzun" as const, ten: "#c58c5e", burun: "kemerli" as const };
  assert.deepEqual(faceFor({ id: "mehmed", yuz }), yuz, "assert.deepEqual(faceFor({ id: \"mehmed\", yuz }), yuz)");
  const [m] = toRenderCast([entry({ id: "mehmed", kostum: costume({ yuz }) })], "kukla");
  assert.deepEqual(m!.costume.look, { faceShape: "uzun", skin: "#c58c5e", nose: "kemerli" }, "assert.deepEqual(m!.costume.look, { faceShape: \"uzun\", skin: \"#c58c5e\", nose: \"kemerli\" })");
});

scenario("gender and age are read from the dress, the voice, the beard and the role", () => {
  assert.equal(isFemale({ id: "a", kostum: { giysi: "elbise" } }), true, "assert.equal(isFemale({ id: \"a\", kostum: { giysi: \"elbise\" } }), true)");
  assert.equal(isFemale({ id: "a", ses_id: "en-kadin-genc" }), true, "assert.equal(isFemale({ id: \"a\", ses_id: \"en-kadin-genc\" }), true)");
  assert.equal(isFemale({ id: "a", rol: "the queen's envoy", kostum: { giysi: "tunik", sakal: "x" } }), false, "a beard wins over a word in the role");
  assert.equal(ageOf({ id: "a", ses_id: "en-yasli-temkinli" }), "yasli", "assert.equal(ageOf({ id: \"a\", ses_id: \"en-yasli-temkinli\" }), \"yasli\")");
  assert.equal(ageOf({ id: "a", rol: "a young apprentice" }), "genc", "assert.equal(ageOf({ id: \"a\", rol: \"a young apprentice\" }), \"genc\")");
  assert.equal(ageOf({ id: "a", rol: "yaşlı bahçıvan" }), "yasli", "assert.equal(ageOf({ id: \"a\", rol: \"yaşlı bahçıvan\" }), \"yasli\")");
  assert.equal(ageOf({ id: "a", kostum: { giysi: "tunik", sakal: "x" } }), "orta", "assert.equal(ageOf({ id: \"a\", kostum: { giysi: \"tunik\", sakal: \"x\" } }), \"orta\")");
  assert.equal(defaultFace({ id: "a", ses_id: "en-yasli-temkinli" }).kas_renk, "#8f8a84", "grey brows for the old");
});

scenario("faces spread over shapes, noses and the common skin tones; never a boxy shape on an invented face", () => {
  const faces = Array.from({ length: 60 }, (_, i) => defaultFace({ id: `figurant-${i}` }));
  assert.ok(new Set(faces.map((f) => f.ten)).size >= 3, "assert.ok(new Set(faces.map((f) => f.ten)).size >= 3)");
  assert.ok(new Set(faces.map((f) => f.burun)).size >= 3, "assert.ok(new Set(faces.map((f) => f.burun)).size >= 3)");
  assert.ok(faces.every((f) => SKIN_TONES.includes(f.ten as (typeof SKIN_TONES)[number])), "assert.ok(faces.every((f) => SKIN_TONES.includes(f.ten as (typeof SKIN_TONES)[number])))");
  assert.ok(faces.every((f) => f.sekil !== "uzun" && f.sekil !== "genis"), "assert.ok(faces.every((f) => f.sekil !== \"uzun\" && f.sekil !== \"genis\"))");
});

scenario("crowd groups get faces too", () => {
  const ep = { sahneler: [{ id: "s1", kalabalik: [{ ad: "townsfolk", kostum_paketi: "p", kostum: costume() }] }] } as unknown as Episode;
  const [g] = crowdCast(ep, "kukla");
  assert.ok(g!.costume.look?.skin, "assert.ok(g!.costume.look?.skin)");
});

scenario("a native vertical Short draws its characters larger; a long video and the other Short layouts do not", () => {
  assert.equal(figureScaleFor(true, "dogal"), SHORT_FIGURE_SCALE, "assert.equal(figureScaleFor(true, \"dogal\"), SHORT_FIGURE_SCALE)");
  assert.ok(SHORT_FIGURE_SCALE > 1 && SHORT_FIGURE_SCALE <= 1.4, "assert.ok(SHORT_FIGURE_SCALE > 1 && SHORT_FIGURE_SCALE <= 1.4)");
  assert.equal(figureScaleFor(false, "dogal"), 1, "assert.equal(figureScaleFor(false, \"dogal\"), 1)");
  assert.equal(figureScaleFor(true, "dikey"), 1, "assert.equal(figureScaleFor(true, \"dikey\"), 1)");
  assert.equal(figureScaleFor(true, "dondur"), 1, "assert.equal(figureScaleFor(true, \"dondur\"), 1)");
});

scenario("a character's people sets their skin range: the script's koken first, else read from the role and name", () => {
  const range = (o: string): readonly string[] => ORIGIN_TONES[o as keyof typeof ORIGIN_TONES].map((i) => SKIN_TONES[i]!);
  for (let i = 0; i < 20; i++) {
    assert.ok(range("sahra-alti-afrika").includes(defaultFace({ id: `m${i}`, koken: "sahra-alti-afrika" }).ten!), "assert.ok(range(\"sahra-alti-afrika\").includes(defaultFace({ id: `m${i}`, koken: \"sahra-alti-afrika\" }).ten!))");
    assert.ok(range("kuzey-avrupa").includes(defaultFace({ id: `d${i}`, rol: "Dutch merchant" }).ten!), "assert.ok(range(\"kuzey-avrupa\").includes(defaultFace({ id: `d${i}`, rol: \"Dutch merchant\" }).ten!))");
    assert.ok(range("amerika-yerli").includes(defaultFace({ id: `i${i}`, rol: "Inca noble" }).ten!), "assert.ok(range(\"amerika-yerli\").includes(defaultFace({ id: `i${i}`, rol: \"Inca noble\" }).ten!))");
  }
  assert.equal(originOf({ koken: "Orta-Dogu ", rol: "Dutch merchant" }), "orta-dogu", "the script's koken wins over the role");
  assert.equal(originOf({ koken: "mars", rol: "Roman legionary" }), "akdeniz", "an unknown koken falls back to the role");
  assert.equal(originOf({ rol: "Carthaginian general", ad: "Hannibal" }), "kuzey-afrika", "assert.equal(originOf({ rol: \"Carthaginian general\", ad: \"Hannibal\" }), \"kuzey-afrika\")");
  assert.equal(originOf({ rol: "Spanish conquistador", ad: "Pizarro" }), "akdeniz", "assert.equal(originOf({ rol: \"Spanish conquistador\", ad: \"Pizarro\" }), \"akdeniz\")");
  assert.equal(originOf({ rol: "Osmanlı yeniçerisi" }), "orta-dogu", "assert.equal(originOf({ rol: \"Osmanlı yeniçerisi\" }), \"orta-dogu\")");
  assert.equal(originOf({ rol: "Romalı lejyoner" }), "akdeniz", "assert.equal(originOf({ rol: \"Romalı lejyoner\" }), \"akdeniz\")");
});

scenario("a social class leans the skin inside the people's range: halk weathered, asil pale, esnaf and none unchanged", () => {
  const index = (t: string) => SKIN_TONES.indexOf(t as (typeof SKIN_TONES)[number]);
  assert.equal(socialClassOf({ sinif: " Asil " }), "asil", "case and spaces are forgiven");
  assert.equal(socialClassOf({ sinif: "king" }), undefined, "an unknown class is no class");
  for (let i = 0; i < 40; i++) {
    const id = `k${i}`;
    const whole = ORIGIN_TONES["akdeniz"];
    const halk = index(defaultFace({ id, koken: "akdeniz", sinif: "halk" }).ten!);
    const asil = index(defaultFace({ id, koken: "akdeniz", sinif: "asil" }).ten!);
    assert.ok(halk >= whole[2]! && whole.includes(halk as never), `halk stays in the darker half of its people's range: ${halk}`);
    assert.ok(asil <= whole[1]! && whole.includes(asil as never), `asil stays in the paler half of its people's range: ${asil}`);
    assert.equal(defaultFace({ id, koken: "akdeniz", sinif: "esnaf" }).ten, defaultFace({ id, koken: "akdeniz" }).ten, "esnaf is the whole range, as before");
    assert.equal(defaultFace({ id, sinif: "nonsense" }).ten, defaultFace({ id }).ten, "an unknown class changes nothing");
  }
  const tones = (s: string) => new Set(Array.from({ length: 60 }, (_, i) => defaultFace({ id: `z${i}`, koken: "akdeniz", sinif: s }).ten!));
  assert.ok(Math.max(...[...tones("asil")].map(index)) < Math.min(...[...tones("halk")].map(index)), "the classes separate");
  const cast = [entry({ id: "lord", koken: "akdeniz", sinif: "asil" }), entry({ id: "farmer", koken: "akdeniz", sinif: "halk" })];
  const skins = toRenderCast(cast, "kukla").map((m) => index(m.costume.look!.skin!));
  assert.ok(skins[0]! <= 2 && skins[1]! >= 3, `the cast mapper hands the class on: ${skins.join(",")}`);
});

scenario("every social class has cloth notes and the writer's cast rules carry them with the era's material limits", () => {
  assert.deepEqual(Object.keys(CLASS_FABRIC_NOTES).sort(), [...SOCIAL_CLASSES].sort(), "a note per class, none extra");
  assert.match(CLASS_FABRIC_NOTES.halk, /no silk/, "commoners wear no silk");
  assert.match(CLASS_FABRIC_NOTES.asil, /silk/, "nobles do");
  assert.match(ERA_MATERIAL_LIMITS, /synthetic dyes/, "the era's limit is stated");
  const prompt = writingPrompt({ konu: "Eiffel Tower sale", donem: "1925", ton: "mizahi", hedefSureSn: 600, dil: "en" }, []);
  assert.ok(prompt.includes(CLASS_FABRIC_NOTES.halk) && prompt.includes(CLASS_FABRIC_NOTES.asil), "the class cloth notes reach the writer");
  assert.ok(prompt.includes(ERA_MATERIAL_LIMITS), "the era limits reach the writer");
});

scenario("whole words only: Hannibal is not Han China, a hunter not a Hun, a romantic poet not a Roman", () => {
  assert.equal(originOf({ ad: "Hannibal" }), undefined, "assert.equal(originOf({ ad: \"Hannibal\" }), undefined)");
  assert.equal(originOf({ rol: "hunter" }), undefined, "assert.equal(originOf({ rol: \"hunter\" }), undefined)");
  assert.equal(originOf({ rol: "romantic poet" }), undefined, "assert.equal(originOf({ rol: \"romantic poet\" }), undefined)");
  assert.equal(originOf({ rol: "animal trainer" }), undefined, "assert.equal(originOf({ rol: \"animal trainer\" }), undefined)");
  assert.equal(originOf({ ad: "Rusty" }), undefined, "assert.equal(originOf({ ad: \"Rusty\" }), undefined)");
  assert.equal(originOf({ rol: "Hunlar" }), "orta-asya", "assert.equal(originOf({ rol: \"Hunlar\" }), \"orta-asya\")");
});

scenario("the period's first year, BC as negative", () => {
  assert.equal(periodYear("331 BC"), -331, "assert.equal(periodYear(\"331 BC\"), -331)");
  assert.equal(periodYear("21 June 217 BC"), -217, "a day of the month is not the year");
  assert.equal(periodYear("11 November 1940"), 1940, "assert.equal(periodYear(\"11 November 1940\"), 1940)");
  assert.equal(periodYear("12–15 November 1942"), 1942, "assert.equal(periodYear(\"12–15 November 1942\"), 1942)");
  assert.equal(periodYear("November–December 1638"), 1638, "assert.equal(periodYear(\"November–December 1638\"), 1638)");
  assert.equal(periodYear("217 BC"), -217, "assert.equal(periodYear(\"217 BC\"), -217)");
  assert.equal(periodYear("MÖ 44"), -44, "assert.equal(periodYear(\"MÖ 44\"), -44)");
  assert.equal(periodYear("1634–1637"), 1634, "assert.equal(periodYear(\"1634–1637\"), 1634)");
  assert.equal(periodYear("Victorian era"), undefined, "assert.equal(periodYear(\"Victorian era\"), undefined)");
});

scenario("ancient tunics go over bare legs drawn in the skin; a 17th-century tunic and ancient trousers do not", () => {
  assert.equal(bareLegs("tunik", "217 BC"), true, "assert.equal(bareLegs(\"tunik\", \"217 BC\"), true)");
  assert.equal(bareLegs("tunik", "1634–1637"), false, "assert.equal(bareLegs(\"tunik\", \"1634–1637\"), false)");
  assert.equal(bareLegs("cubbe", "217 BC"), false, "assert.equal(bareLegs(\"cubbe\", \"217 BC\"), false)");
  assert.equal(bareLegs("tunik", "unknown"), false, "assert.equal(bareLegs(\"tunik\", \"unknown\"), false)");
  assert.equal(bareLegs("tunik", "11 November 1940"), false, "a date in 1940 is not the year 11");
  const ancient = toRenderCast([entry({ id: "legionary", rol: "Roman legionary" })], "kukla", "217 BC")[0]!.costume;
  assert.equal(ancient.legColor, ancient.look!.skin, "legs in the legionary's own skin");
  assert.equal(toRenderCast([entry({ id: "koopman", rol: "Dutch merchant" })], "kukla", "1634–1637")[0]!.costume.legColor, undefined, "assert.equal(toRenderCast([entry({ id: \"koopman\", rol: \"Dutch merchant\" })], \"kukla\", \"1634–1637\")[0]!.costume.legColor, undefined)");
});

scenario("second-hand clothing logic (10 Dec 2026): civilian crowd extras wear weathered, mismatched handed-down colours while military formations stay uniform", () => {
  assert.match(CLASS_FABRIC_NOTES.halk, /second-hand handed-down/, "commoner cloth notes carry second-hand logic");
  const prompt = writingPrompt({ konu: "Medieval market", donem: "1350", ton: "mizahi", hedefSureSn: 600, dil: "en" }, []);
  assert.ok(prompt.includes(SUMPTUARY_LAW_NOTES), "sumptuary law notes reach the writer");
  const [townMember] = toRenderCast([entry({ id: "town", kostum: costume({ giysi: "tunik" }) })], "kukla", "1350");
  const [armyMember] = toRenderCast([entry({ id: "army", kostum: costume({ giysi: "uniforma" }) })], "kukla", "1815");
  assert.equal(isUniformCrowdExtra(townMember!, { grip: false }), false);
  assert.equal(isUniformCrowdExtra(townMember!, { grip: true }), true, "an army block with grip stays uniform");
  assert.equal(isUniformCrowdExtra(armyMember!, { grip: false }), true, "uniforma garment stays uniform");
  const variants = new Set([11, 207, 943, 4128].map((seed) => JSON.stringify(extraMember(townMember!, { seed }).costume.colors)));
  assert.ok(variants.size >= 3, "civilian extras get distinct handed-down garment shades");
  assert.deepEqual(extraMember(armyMember!, { seed: 943 }).costume.colors, armyMember!.costume.colors, "military uniform colours are untouched");
  assert.deepEqual(secondHandColors(townMember!.costume.colors, 555), secondHandColors(townMember!.costume.colors, 555), "deterministic per extra seed");
});

console.log(`V3 default-look smoke: PASS (${scenarios} scenarios)`);
