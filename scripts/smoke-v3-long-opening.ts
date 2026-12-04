import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import type { Episode } from "../src/lib/v3/episode/EpisodeTypes";
import type { PackCatalogEntry } from "../src/lib/v3/costumes/CostumePackLoader";
import { type KategoriTarifi, kategoriYukle } from "../src/lib/v3/research/CategorySelector";
import { longOpeningChecks, longOpeningProblems } from "../src/lib/v3/script/LongOpening";
import { writingPrompt } from "../src/lib/v3/script/ScriptPrompts";
import { qcRowCheck } from "../src/lib/v3/council/QualityGate";
import type { EpisodeTimeline } from "../src/lib/v3/timeline/Timeline";

const root = process.cwd();
const contentRoot = join(root, "content", "v3");
const categories = ["bilim", "ekonomi", "siyaset", "tarih-olay", "tarih-savas", "uzay", "icatlar"] as const;
const scriptsCatalog: PackCatalogEntry[] = [];
let passed = 0;

function scenario(name: string, run: () => void): void {
  run();
  passed++;
  console.log(`✓ ${name}`);
}

function recipe(id: (typeof categories)[number]): KategoriTarifi {
  return kategoriYukle(contentRoot, id);
}

function openerLine(id: (typeof categories)[number]): string {
  const lines: Record<(typeof categories)[number], string> = {
    bilim: "One failed test could kill 100 volunteers.",
    ekonomi: "A price shock could destroy 100 families' savings.",
    siyaset: "One vote could erase 100 years of rights.",
    "tarih-olay": "One wrong order could kill 100 people.",
    "tarih-savas": "One flank can trap 1,000 soldiers.",
    uzay: "One leak could kill 100 astronauts.",
    icatlar: "One bad spark could burn down 100 workshops.",
  };
  return lines[id];
}

function episodeFor(id: (typeof categories)[number], opts: { map?: boolean; delayed?: boolean; hook?: string } = {}): Episode {
  const mapOpener = opts.map ?? id === "tarih-savas";
  const first = {
    karakter: "anlatici",
    metin: opts.hook ?? openerLine(id),
    duygu: "notr",
    kaynak: ["source-1"],
  };
  const action = {
    karakter: "lead",
    metin: "The live demonstration starts to move while the camera reveals the result.",
    duygu: "kararli",
    hareket: "gir",
    jest: "isaret_et",
    kaynak: ["source-1"],
  };
  const lines = opts.delayed ? [first, { ...action, hareket: undefined, jest: undefined }, action] : [first, action];
  const scene = {
    id: "opening",
    sure_hedef: 12,
    mekan: "opening site",
    arka_plan_sorgusu: { tr: "açılış", en: "category evidence or moment" },
    duygu: "gerilim",
    muzik_ruh_hali: "tense",
    ...(mapOpener ? { harita: { genislik_km: 80, merkez: [28, 41], savaslar: [{ satir: opts.delayed ? 2 : 0 }] } } : {}),
    satirlar: lines,
  };
  return {
    id: `smoke-${id}`,
    baslik: "A verified opening",
    konu: "The opening test",
    donem: "2020",
    hedef_sure_sn: 600,
    ton: "ciddi",
    kaynaklar: [{ id: "source-1", kunye: "Test source" }],
    oyuncu_kadrosu: [
      { id: "anlatici", ad: "Narrator", rol: "Narrator", kostum_paketi: "", renk: "#ffffff", ses_id: "narrator", konusma_tarzi: "clear", gorunur: false },
      { id: "lead", ad: "Lead", rol: "Lead", kostum_paketi: "test", renk: "#123456", ses_id: "lead", konusma_tarzi: "direct", gorunur: true },
    ],
    sahneler: [scene],
  } as unknown as Episode;
}

function timelineFor(episode: Episode, actionAt = 0.4): EpisodeTimeline {
  const lines = episode.sahneler.flatMap((scene, sceneIndex) => scene.satirlar.map((_line, lineIndex) => ({
    sceneIndex,
    lineIndex,
    speaker: scene.satirlar[lineIndex]!.karakter,
    start: lineIndex === 0 ? 0.4 : actionAt,
    end: (lineIndex === 0 ? 0.4 : actionAt) + 1,
    file: "",
    duration: 1,
    visemes: [],
    words: [],
    lipSync: "rhubarb" as const,
  })));
  return { lines, scenes: [{ sceneIndex: 0, start: 0.3, end: 20 }], duration: 20 };
}

for (const id of categories) {
  const c = recipe(id);
  scenario(`${id}: long prompt consumes only its long opening recipe`, () => {
    const prompt = writingPrompt({ konu: "A sample", donem: "2020", hedefSureSn: 600, ton: "ciddi", dil: "tr", kategori: id, kategoriTarifi: c }, scriptsCatalog);
    assert.ok(prompt.includes(c.acilis.video!), `${id} long recipe absent`);
    assert.ok(prompt.includes("En geç 8. saniyede kategoriye uygun gerçek bir görsel hamle"), "assert.ok(prompt.includes(\"En geç 8. saniyede kategoriye uygun gerçek bir görsel hamle\"))");
    assert.equal(prompt.includes("Savaş açılışı harita üzerinde olur."), id === "tarih-savas", "assert.equal(prompt.includes(\"Savaş açılışı harita üzerinde olur.\"), id === \"tarih-savas\")");
  });
  scenario(`${id}: Short prompt preserves its Short opening and excludes long-only 8s rule`, () => {
    const prompt = writingPrompt({ konu: "A sample", donem: "2020", hedefSureSn: 60, ton: "ciddi", dil: "tr", kategori: id, kategoriTarifi: c }, scriptsCatalog);
    assert.ok(prompt.includes(c.acilis.shorts!), `${id} Short recipe absent`);
    assert.equal(prompt.includes("En geç 8. saniyede kategoriye uygun gerçek bir görsel hamle"), false, "assert.equal(prompt.includes(\"En geç 8. saniyede kategoriye uygun gerçek bir görsel hamle\"), false)");
    assert.equal(prompt.includes("Savaş açılışı harita üzerinde olur."), id === "tarih-savas", "assert.equal(prompt.includes(\"Savaş açılışı harita üzerinde olur.\"), id === \"tarih-savas\")");
  });
  scenario(`${id}: category-appropriate long opener passes`, () => {
    const ep = episodeFor(id);
    assert.deepEqual(longOpeningProblems(ep, c), [], "assert.deepEqual(longOpeningProblems(ep, c), [])");
    assert.ok(longOpeningChecks(ep, timelineFor(ep), c).every((x) => x.ok), "assert.ok(longOpeningChecks(ep, timelineFor(ep), c).every((x) => x.ok))");
  });
  scenario(`${id}: an approximate count in the hook is not mistaken for a date`, () => {
    const ep = episodeFor(id, { hook: "Around 100 people could lose everything." });
    assert.deepEqual(longOpeningProblems(ep, c), [], "assert.deepEqual(longOpeningProblems(ep, c), [])");
  });
  scenario(`${id}: date opener is rejected before the hook`, () => {
    const ep = episodeFor(id, { hook: "In 1492, one mistake could kill 100 people." });
    assert.match(longOpeningProblems(ep, c).join(" "), /opens on a date\/time/);
    assert.equal(longOpeningChecks(ep, timelineFor(ep), c)[0]!.ok, false, "assert.equal(longOpeningChecks(ep, timelineFor(ep), c)[0]!.ok, false)");
  });
  scenario(`${id}: background-first hook is rejected`, () => {
    const ep = episodeFor(id, { hook: "After he arrived, one mistake could kill 100 people." });
    assert.match(longOpeningProblems(ep, c).join(" "), /gives background before the hook/);
  });
  scenario(`${id}: opener in the wrong visual mode is rejected`, () => {
    const wrongMode = episodeFor(id, { map: id !== "tarih-savas" });
    assert.match(longOpeningProblems(wrongMode, c).join(" "), /opening (must begin on its battle map|uses a battle-map frame)/);
  });
  scenario(`${id}: delayed visual action is rejected by script and timeline QC`, () => {
    const ep = episodeFor(id, { delayed: true });
    const problems = longOpeningProblems(ep, c).join(" ");
    assert.match(problems, /first visible action comes after/);
    const qc = longOpeningChecks(ep, timelineFor(ep, 8.1), c);
    assert.equal(qc[2]!.ok, false, "assert.equal(qc[2]!.ok, false)");
  });
}

scenario("Long-video opening QC row is recognized by the quality gate", () => {
  const row = qcRowCheck("- [ ] Uzun video açılışı: gerçek görsel hamle YOK", false);
  assert.ok(row?.known, "assert.ok(row?.known)");
  assert.equal(row?.area, "kanca", "assert.equal(row?.area, \"kanca\")");
  assert.equal(row?.weight, 3, "assert.equal(row?.weight, 3)");
});

scenario("Short rules keep their existing first-action boundary", () => {
  const source = readFileSync(join(root, "src", "lib", "v3", "script", "ShortOpening.ts"), "utf8");
  assert.match(source, /export const FIRST_ACTION_BY_S = 8/);
  assert.match(source, /BACKSTORY FIRST/);
});

console.log(`PASS ${passed} long-opening scenarios`);
