/**
 * V3 smoke: every drawn character gets a face of their own (DefaultLook) and a native vertical Short draws them larger
 * (Format.figureScaleFor) — owner, 4 Dec 2026: "karakterler çok basit geliyor ... biraz daha gerçekçi gözüksün". Pure.
 * Run: npx tsx scripts/smoke-v3-default-look.ts
 */
import assert from "node:assert/strict";
import { crowdCast, toRenderCast } from "../src/lib/v3/costumes/CastMapper";
import { ageOf, defaultFace, faceFor, isFemale, SKIN_TONES } from "../src/lib/v3/costumes/DefaultLook";
import type { CastEntry, Episode } from "../src/lib/v3/episode/EpisodeTypes";
import { figureScaleFor, SHORT_FIGURE_SCALE } from "../src/lib/v3/render/Format";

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
    assert.equal(l.eyes, "detayli");
  }
  assert.equal(new Set(looks.map((l) => JSON.stringify(l))).size, 3, "no two alike");
  assert.equal(looks[2]!.age, "genc", "a young woman's voice");
  assert.equal(looks[2]!.browColor, "#d8b083", "brows in her hair's colour");
  assert.ok(["oval", "yuvarlak"].includes(looks[2]!.faceShape!), "a soft face for a woman");
});

scenario("the same character keeps the same face in every scene and every run", () => {
  const c = { id: "koopman", rol: "merchant", ses_id: "en-kurnaz" };
  assert.deepEqual(defaultFace(c), defaultFace({ ...c }));
});

scenario("a real person's likeness from the portrait is kept exactly as it is", () => {
  const yuz = { sekil: "uzun" as const, ten: "#c58c5e", burun: "kemerli" as const };
  assert.deepEqual(faceFor({ id: "mehmed", yuz }), yuz);
  const [m] = toRenderCast([entry({ id: "mehmed", kostum: costume({ yuz }) })], "kukla");
  assert.deepEqual(m!.costume.look, { faceShape: "uzun", skin: "#c58c5e", nose: "kemerli" });
});

scenario("gender and age are read from the dress, the voice, the beard and the role", () => {
  assert.equal(isFemale({ id: "a", kostum: { giysi: "elbise" } }), true);
  assert.equal(isFemale({ id: "a", ses_id: "en-kadin-genc" }), true);
  assert.equal(isFemale({ id: "a", rol: "the queen's envoy", kostum: { giysi: "tunik", sakal: "x" } }), false, "a beard wins over a word in the role");
  assert.equal(ageOf({ id: "a", ses_id: "en-yasli-temkinli" }), "yasli");
  assert.equal(ageOf({ id: "a", rol: "a young apprentice" }), "genc");
  assert.equal(ageOf({ id: "a", rol: "yaşlı bahçıvan" }), "yasli");
  assert.equal(ageOf({ id: "a", kostum: { giysi: "tunik", sakal: "x" } }), "orta");
  assert.equal(defaultFace({ id: "a", ses_id: "en-yasli-temkinli" }).kas_renk, "#8f8a84", "grey brows for the old");
});

scenario("faces spread over shapes, noses and the common skin tones; never a boxy shape on an invented face", () => {
  const faces = Array.from({ length: 60 }, (_, i) => defaultFace({ id: `figurant-${i}` }));
  assert.ok(new Set(faces.map((f) => f.ten)).size >= 3);
  assert.ok(new Set(faces.map((f) => f.burun)).size >= 3);
  assert.ok(faces.every((f) => SKIN_TONES.includes(f.ten as (typeof SKIN_TONES)[number])));
  assert.ok(faces.every((f) => f.sekil !== "uzun" && f.sekil !== "genis"));
});

scenario("crowd groups get faces too", () => {
  const ep = { sahneler: [{ id: "s1", kalabalik: [{ ad: "townsfolk", kostum_paketi: "p", kostum: costume() }] }] } as unknown as Episode;
  const [g] = crowdCast(ep, "kukla");
  assert.ok(g!.costume.look?.skin);
});

scenario("a native vertical Short draws its characters larger; a long video and the other Short layouts do not", () => {
  assert.equal(figureScaleFor(true, "dogal"), SHORT_FIGURE_SCALE);
  assert.ok(SHORT_FIGURE_SCALE > 1 && SHORT_FIGURE_SCALE <= 1.4);
  assert.equal(figureScaleFor(false, "dogal"), 1);
  assert.equal(figureScaleFor(true, "dikey"), 1);
  assert.equal(figureScaleFor(true, "dondur"), 1);
});

console.log(`V3 default-look smoke: PASS (${scenarios} scenarios)`);
