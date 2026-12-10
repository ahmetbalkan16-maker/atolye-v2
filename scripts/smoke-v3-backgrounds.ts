/**
 * V3 smoke: background judge (vision model picks a fitting Commons image) and the background contract. Fake
 * providers only (no network).
 * Run: npx tsx scripts/smoke-v3-backgrounds.ts
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AIProvider, AIProviderGenerateOptions, AIProviderResult } from "../src/lib/ai/providers/AIProvider";
import { ancientPlace, designFor, LANDSCAPE_NEGATIVE, landscapeOnly, MATTE_MOMENT_PLANES, MATTE_SET_PLANES, MAX_SET_EXAMPLES, momentDesign, periodLook, periodNavyLook, periodNegatives, periodRewritePrompt, periodShipLook, readPeriodRewrite, rememberSetExample, setExamples, setRewriteKind } from "../src/lib/v3/backgrounds/BackgroundDesigner";
import type { EpisodeScene } from "../src/lib/v3/episode/EpisodeTypes";
import { type CandidateVerdict, earlierShipQuestion, englishTitle, fitScore, judgePrompt, MAX_JUDGED, MIN_FALLBACK_SUBJECT, MIN_FIT_SCORE, laterEraQuestion, looksEnglish, namedPlaceCheck, namedPlaces, namedShipCheck, namedShips, namedSubjectCheck, namedSubjects, namedTopicLift, parseLaterEra, parseVerdict, passes, periodFallback, presentDay, PRESENT_DAY_FROM, periodWordsCheck, pickBackground, type SceneForJudge, titleTopicWords, unreadableVerdicts, VERDICT_RETRY_TOKENS, VERDICT_TOKENS } from "../src/lib/v3/backgrounds/BackgroundJudge";
import { gradeAnswer } from "../src/lib/v3/council/BrainExam";
import { CLIP_POOL, clipQuery, orderByClip } from "../src/lib/v3/backgrounds/ClipRanker";
import { cleanObjectName, type CommonsCandidate, EXTMETADATA, freeLocalFile, politeFetch, stripHtml, USER_AGENT, userAgentFor, wikiFilesByTitles, yearOf } from "../src/lib/v3/backgrounds/CommonsProvider";
import { aliasQueries, europeanaLicense, findPeriodCandidates, insertCaption, keepShareAlike, reserveSubjectSlots, periodEndYear, periodRank, sourceName } from "../src/lib/v3/backgrounds/HistorySources";
import { judgeLicense, shownLicenceProblem } from "../src/lib/v3/backgrounds/LicenseFilter";
import { wordBudget } from "../src/lib/v3/script/ScriptPrompts";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
}

/** Answers by file title found in the prompt; a title mapped to an Error throws. */
class FakeJudge implements AIProvider {
  readonly calls: { prompt: string; options?: AIProviderGenerateOptions }[] = [];
  constructor(private readonly answers: Record<string, string | Error>) {}
  async generate(prompt: string, options?: AIProviderGenerateOptions): Promise<AIProviderResult> {
    this.calls.push({ prompt, ...(options ? { options } : {}) });
    const key = Object.keys(this.answers).find((k) => prompt.includes(`FILE (from Wikimedia Commons, may be wrong): ${k}.jpg`));
    const a = key ? this.answers[key]! : "";
    if (a instanceof Error) throw a;
    return { content: a, finishReason: "stop", refused: false, complete: true, truncated: false };
  }
}

function candidate(name: string): CommonsCandidate {
  return {
    title: `File:${name}.jpg`,
    url: `https://upload.example/${name}.jpg`,
    downloadUrl: `https://upload.example/3840px-${name}.jpg`,
    previewUrl: `https://upload.example/960px-${name}.jpg`,
    description: "",
    width: 3000,
    height: 2000,
    mime: "image/jpeg",
    descriptionUrl: `https://commons.example/${name}`,
    credit: { title: name, author: "x", license: "CC0", attributionRequired: false },
  };
}

const SCENE: SceneForJudge = { konu: "Rumeli Hisarı'nın inşası", donem: "1452", mekan: "Boğaz kıyısı", tr: "Rumeli Hisarı bugün", en: "Rumelihisarı fortress", anlatim: "Hisar bugün hâlâ ayakta." };
const preview = async (c: CommonsCandidate) => Buffer.from(`img:${c.title}`);
const verdict = (puan: number | string, gosterilen = "hisar") => JSON.stringify({ puan, gosterilen, sorun: "-" });

async function main() {
  await scenario("A the best candidate at or above the bar wins; the image goes to the judge as base64", async () => {
    const judge = new FakeJudge({ "kran-santiye": verdict(2, "vinç"), "rumelihisari-bugun": verdict(9), "bellini": verdict(9), "harita": verdict(7) });
    const pick = await pickBackground(["kran-santiye", "rumelihisari-bugun", "bellini", "harita"].map(candidate), SCENE, judge, preview);
    assert.equal(pick.chosen?.title, "File:rumelihisari-bugun.jpg", "eşit puanda arama sırasında önce gelen seçilir");
    assert.equal(pick.verdict?.puan, 9);
    assert.equal(pick.verdicts.length, 4);
    assert.deepEqual(judge.calls[1]!.options?.images, [Buffer.from("img:File:rumelihisari-bugun.jpg").toString("base64")]);
    assert.ok(judge.calls[1]!.options?.jsonSchema, "puan şeması gönderilir");
    assert.ok(judge.calls[0]!.prompt.includes("Rumelihisarı fortress") && judge.calls[0]!.prompt.includes("Hisar bugün hâlâ ayakta."));
  });

  await scenario("B nothing at or above the bar: no image is picked (the caller uses a set)", async () => {
    const judge = new FakeJudge({ a: verdict(MIN_FIT_SCORE - 1), b: verdict(3) });
    const pick = await pickBackground(["a", "b"].map(candidate), SCENE, judge, preview);
    assert.equal(pick.chosen, undefined);
    assert.deepEqual(pick.verdicts.map((v) => v.puan), [MIN_FIT_SCORE - 1, 3]);
  });

  await scenario("C an unreadable answer, a judge error or a failed preview scores 0 and never wins", async () => {
    const judge = new FakeJudge({ okunmaz: "üzgünüm, göremiyorum", hata: new Error("ollama kapalı"), iyi: verdict(8) });
    const lines: string[] = [];
    const before = unreadableVerdicts();
    const pick = await pickBackground(["okunmaz", "hata", "onizlemesiz", "iyi"].map(candidate), SCENE, judge, async (c) => {
      if (c.title.includes("onizlemesiz")) throw new Error("COMMONS_PREVIEW_404");
      return preview(c);
    }, (s) => lines.push(s));
    assert.deepEqual(pick.verdicts.map((v) => v.puan), [0, 0, 0, 8]);
    assert.equal(pick.chosen?.title, "File:iyi.jpg");
    assert.equal(lines.length, 3, "okunamayan yanıt, hata ve önizleme hatası loglanır");
    assert.equal(judge.calls.length, 4, "okunamayan yanıt bir kez daha sorulur; önizlemesi inmeyen aday modele gitmez");
    assert.deepEqual([judge.calls[0]!.options?.maxTokens, judge.calls[1]!.options?.maxTokens], [VERDICT_TOKENS, VERDICT_RETRY_TOKENS]);
    assert.equal(pick.verdicts[0]!.okunamadi, true, "the judge's fault is marked, not passed off as the image's");
    assert.equal(pick.verdicts[1]!.okunamadi, undefined, "a thrown error is a different fault");
    assert.equal(unreadableVerdicts() - before, 1);
  });

  await scenario("C2 a model that thinks first: the second, larger budget gets the answer", async () => {
    const thinker: AIProvider = { generate: async (_p, o) => ({ content: (o?.maxTokens ?? 0) > VERDICT_TOKENS ? verdict(9) : "", finishReason: "length", refused: false, complete: false, truncated: true }) };
    const pick = await pickBackground(["bellini"].map(candidate), SCENE, thinker, preview);
    assert.equal(pick.verdicts[0]!.puan, 9);
    assert.equal(pick.verdicts[0]!.okunamadi, undefined);
    const blank = { ...pick.verdicts[0]!, puan: 0, okunamadi: true as const };
    assert.deepEqual(gradeAnswer({ id: "x", mod: "set", gorsel: "x.png", kaynak: "", sahne: SCENE, beklenen: { puanMax: 5 }, neden: "" }, blank), { dogru: false, neden: "okunamayan yanıt" }, "a blank answer never passes a must-fail question");
  });

  await scenario("D only the first MAX_JUDGED candidates in search order are judged", async () => {
    const names = Array.from({ length: MAX_JUDGED + 3 }, (_, i) => `aday-${i}`);
    const judge = new FakeJudge({ [`aday-${MAX_JUDGED + 1}`]: verdict(10) });
    const pick = await pickBackground(names.map(candidate), SCENE, judge, preview);
    assert.equal(judge.calls.length, 2 * MAX_JUDGED, "only the first MAX_JUDGED are judged (each blank answer asked twice)");
    assert.equal(pick.chosen, undefined);
  });

  await scenario("E verdict parsing: fenced JSON and string scores read, out-of-range and missing scores do not", () => {
    assert.equal(parseVerdict('```json\n{"puan": "8", "gosterilen": "kale", "sorun": "yok"}\n```')?.puan, 8);
    assert.equal(parseVerdict('{"puan": 7.6, "gosterilen": "", "sorun": ""}')?.puan, 8);
    assert.equal(parseVerdict('{"puan": 11}'), undefined);
    assert.equal(parseVerdict('{"gosterilen": "kale"}'), undefined);
    assert.equal(parseVerdict("puan: 9"), undefined);
  });

  await scenario("F Turkish word budget is the measured rate of finished video (1.8 words/s)", () => {
    assert.equal(wordBudget({ konu: "x", donem: "1452", hedefSureSn: 300, ton: "mizahi", dil: "tr" }), 540);
  });

  await scenario("G period rule: a photo of the place as it stands today never wins, however well it shows the subject", async () => {
    const judge = new FakeJudge({
      "rumelihisari-2013": JSON.stringify({ puan: 10, donem: 0, modern: true, tur: "fotograf", gosterilen: "hisar, arabalar", sorun: "günümüz" }),
      "gravur-1838": JSON.stringify({ puan: 9, donem: 6, modern: false, tur: "eser", gosterilen: "gravür", sorun: "geç tasvir" }),
      "harita-1430": JSON.stringify({ puan: 9, donem: 10, modern: false, tur: "harita", gosterilen: "Buondelmonti", sorun: "-" }),
      "temiz-ama-modern": JSON.stringify({ puan: 9, donem: 8, modern: true, tur: "fotograf", gosterilen: "x", sorun: "vapur" }),
    });
    const pick = await pickBackground(["rumelihisari-2013", "gravur-1838", "temiz-ama-modern", "harita-1430"].map(candidate), SCENE, judge, preview);
    assert.equal(pick.chosen?.title, "File:harita-1430.jpg");
    assert.equal(passes(pick.verdicts[0]!), false, "konu 10 ama dönem 0");
    assert.equal(passes(pick.verdicts[2]!), false, "modern öğe varsa geçmez");
    assert.ok(judge.calls[0]!.prompt.includes("MADE IN (metadata, may be missing or wrong): unknown"));
    const none = await pickBackground(["rumelihisari-2013"].map(candidate), SCENE, new FakeJudge({ "rumelihisari-2013": JSON.stringify({ puan: 10, donem: 1, modern: true }) }), preview);
    assert.equal(none.chosen, undefined, "uygun dönem görseli yoksa hiçbir şey seçilmez");
  });

  await scenario("H verdict fields: donem, modern and tur are read; old answers without them still parse", () => {
    const v = parseVerdict('{"puan": 8, "donem": "9", "modern": false, "tur": "eser", "gosterilen": "minyatür", "sorun": "-"}')!;
    assert.deepEqual([v.puan, v.donem, v.modern, v.tur], [8, 9, false, "eser"]);
    assert.equal(parseVerdict('{"puan": 8, "donem": 14}')?.donem, undefined, "aralık dışı dönem puanı yok sayılır");
    const old = parseVerdict('{"puan": 8, "gosterilen": "", "sorun": ""}')!;
    assert.equal(passes({ title: "x", ...old }), true);
    assert.equal(fitScore({ title: "x", puan: 9, donem: 4, gosterilen: "", sorun: "" }), 4);
    assert.ok(judgePrompt(SCENE, candidate("a"), "set").includes("drawn background"));
    assert.match(judgePrompt(SCENE, candidate("a"), "set"), /flat cartoon with clean dark outlines/);
  });

  await scenario("H2 set style: flat bright cartoon, never a painting; later-era religious buildings banned by period", () => {
    const scene = { arka_plan_sorgusu: { tr: "Roma sokağı", en: "Roman street" }, mekan: "a street in Rome" } as unknown as EpisodeScene;
    const rome = designFor(scene, { donem: "49 BC" });
    assert.match(rome.prompt, /^flat 2D vector cartoon background, bold clean dark outlines, flat bright saturated colors/);
    assert.ok(!/smooth gradients/.test(rome.prompt));
    assert.match(rome.negative, /painterly/);
    assert.match(rome.negative, /bell tower/);
    assert.match(rome.negative, /minaret/);
    const istanbul = designFor(scene, { donem: "1453" });
    assert.ok(!/bell tower|minaret/.test(istanbul.negative), "1453'te kiliseler ve minareler vardı");
    assert.deepEqual(periodNegatives("Sezar dönemi"), []);
    // The Taranto Short (11 Nov 2026): 1940 battleships came out as square-riggers; 1453 and 1815 may still have sails.
    assert.match(periodNegatives("11 November 1940").join(", "), /sailing ship.*rigging/);
    assert.ok(!/sailing ship/.test(periodNegatives("1815").join(", ")) && !/sailing ship/.test(istanbul.negative));
    const taranto = momentDesign("Swordfish torpedo bombers attack Italian battleships in Taranto harbour", { donem: "11 November 1940" });
    assert.match(taranto.prompt2, /grey steel warships .* no sails/);
    assert.match(taranto.negative, /square-rigged/);
    assert.equal(periodShipLook("Japanese admirals study a map", "1941"), undefined, "no ships named, no ship look");
    assert.equal(periodShipLook("The Ottoman fleet sails", "1571"), undefined);
    // The same Short dressed "Japanese admirals" in army khaki: navy people get navy uniforms, from 1850 on.
    assert.match(momentDesign("Japanese admirals study the Taranto raid over a harbour map", { donem: "1941" }).prompt2, /navy uniforms — dark navy-blue or white.*never army khaki/);
    assert.equal(periodNavyLook("Army generals study a map", "1941"), undefined, "no navy people named");
    assert.equal(periodNavyLook("The admiral of the Ottoman fleet prays", "1571"), undefined, "before navies dressed apart");
    assert.ok(!taranto.prompt2.includes("navy uniforms"), "ships alone do not dress anyone");
    // SDXL drew the 49 BC Corfinium as a medieval castle five times: ancient sets get the look of their time and no castles.
    assert.match(rome.negative, /castle keep, turrets, conical tower roofs/);
    assert.ok(rome.prompt2.includes("terracotta-tiled roofs") && rome.prompt2.includes("as they were in 49 BC"));
    assert.ok(!istanbul.prompt2.includes("Ancient-world") && !/castle/.test(istanbul.negative));
    assert.equal(periodLook("MS 500"), undefined);
  });

  await scenario("I years and ranking: period end from the episode, image year from metadata, period works judged first", () => {
    assert.equal(periodEndYear("1452"), 1452);
    assert.equal(periodEndYear("1451–1453"), 1453);
    assert.equal(periodEndYear("Kurtuluş Savaşı (1919-1922)"), 1922);
    assert.equal(periodEndYear("MÖ 44"), -44);
    assert.equal(periodEndYear("Sezar dönemi"), undefined);
    assert.equal(yearOf("circa 1838"), 1838);
    assert.equal(yearOf("2013-09-21 14:02"), 2013);
    assert.equal(yearOf(""), undefined);
    assert.deepEqual([1430, undefined, 1838, 2006].map((y) => periodRank(y, 1452)), [0, 1, 1, 2]);
    assert.deepEqual([1920, 1960].map((y) => periodRank(y, 1922)), [0, 2]);
  });

  await scenario("J other names: Wikipedia redirects give the old spellings worth a search, not the near-duplicates", () => {
    const q = aliasQueries("Rumelihisarı", ["Rumeli Hisari", "Rumeli Hisarı", "Rumelihisari", "Rumelia Fortress", "Rumeli Hizari", "Rumeli Hisar", "Roumeli Hissar Castle", "Rumeli Fortress"]);
    assert.equal(q[0], "Roumeli Hissar");
    assert.ok(!q.includes("Rumeli Hisari") && !q.includes("Rumelihisari"), JSON.stringify(q));
    assert.ok(q.length <= 2);
    const met = { ...candidate("x"), source: "met" as const, year: 1480, credit: { title: "Sultan Mehmed II", author: "Gentile Bellini — The Metropolitan Museum of Art", license: "CC0", attributionRequired: false } };
    assert.equal(insertCaption(met, "en"), "Sultan Mehmed II, Gentile Bellini, 1480 · Source: The Met");
    assert.equal(insertCaption({ ...candidate("Rumelihisarı (8393629929)"), credit: { title: "Rumelihisarı (8393629929)", author: "Wikimedia Commons", license: "CC BY 2.0", attributionRequired: true } }, "tr"), "Rumelihisarı · Kaynak: Wikimedia Commons");
    const boulanger = { ...candidate("x"), year: 1854, credit: { title: "Gustave Boulanger, Jules-César arrivé au Rubicon, 1854, Musée Picardie", author: "Gustave Boulanger", license: "Public domain", attributionRequired: false } };
    assert.equal(insertCaption(boulanger, "en"), "Gustave Boulanger, Jules-César arrivé au Rubicon, 1854, Musée Picardie · Source: Wikimedia Commons", "artist and year are not repeated");
  });

  await scenario("K artwork names: a flattened multilingual name gives way to the file name; QuickStatements keep the English title", () => {
    const garbled = 'Italian: Cicerone denuncia CatilinaCicero Denounces Catilinetitle denuncia Catilina" denuncia Catilina" Denounces Catiline"';
    assert.equal(cleanObjectName(garbled, "File:Cicero_Denounces_Catiline_in_the_Roman_Senate_by_Cesare_Maccari.png"), "Cicero Denounces Catiline in the Roman Senate by Cesare Maccari");
    assert.equal(cleanObjectName('title QS:P1476,en:"The Sultan Mehmet II" label QS:Len,"x"', "File:a.jpg"), "The Sultan Mehmet II");
    assert.equal(cleanObjectName("Jules-César arrivé au Rubicon", "File:Boulanger.jpg"), "Jules-César arrivé au Rubicon", "a clean name stays");
    assert.equal(cleanObjectName(garbled), garbled, "without a file name nothing better is known");
    // The real Commons field after its tags are stripped: hidden labels per language, English among them.
    const labels = 'Italian: Cicerone denuncia Catilina Cicero Denounces Catiline title QS:P1476,it:"Cicerone denuncia Catilina" label QS:Lit,"Cicerone denuncia Catilina" label QS:Len,"Cicero Denounces Catiline"';
    assert.equal(cleanObjectName(labels, "File:x.png"), "Cicero Denounces Catiline", "the English label wins");
    const noEnglish = 'Italian: Cicerone denuncia Catilina title QS:P1476,it:"Cicerone denuncia Catilina" label QS:Lit,"Cicerone denuncia Catilina"';
    assert.equal(cleanObjectName(noEnglish, "File:Cicero_Denounces_Catiline_by_Cesare_Maccari.png"), "Cicero Denounces Catiline by Cesare Maccari", "no English: the file name");
  });

  await scenario("L CLIP pre-ranking only reorders: best score first, unscored keep their place after, beyond the pool unchanged", () => {
    const c = ["a", "b", "c", "d", "e", "f"];
    assert.deepEqual(orderByClip(c, [0.1, 0.3, null, 0.3, 0.2]), ["b", "d", "e", "a", "c", "f"], "ties keep search order; f was beyond the pool");
    assert.deepEqual(orderByClip(c, []), c, "no scores: search order");
    assert.deepEqual(orderByClip(c, [null, null]), c);
    assert.equal(orderByClip(c, [0.5, 0.1, 0.2, 0.3, 0.4, 0.6]).length, c.length, "nothing is dropped");
    assert.equal(clipQuery({ en: "Roman Senate painting", mekan: "Roman Senate, Rome" }), "Roman Senate painting. Roman Senate, Rome.");
    assert.ok(CLIP_POOL > MAX_JUDGED, "the judge sees the best of a larger pool");
  });

  await scenario("M a set the judge itself calls medieval or shows with a church cross fails the period for antiquity; a denial does not", () => {
    const v = { title: "set", puan: 8, donem: 10, gosterilen: "Taş kuleli ve surlarla çevrili tepelik bir Orta Çağ/Antik yerleşimi", sorun: "" };
    const checked = periodWordsCheck(v, "49 BC");
    assert.equal(checked.donem, 3);
    assert.ok(!passes(checked) && checked.sorun.includes("Orta Çağ") && checked.sonrakiCag === "Orta Çağ");
    assert.equal(periodWordsCheck({ ...v, gosterilen: "Kulenin tepesinde haç var" }, "MÖ 44").donem, 3);
    assert.equal(periodWordsCheck({ ...v, gosterilen: "Roma kasabası", sorun: "kilise yok, modern öğe yok" }, "49 BC").donem, 10, "a denial is no fault");
    assert.equal(periodWordsCheck({ ...v, gosterilen: "A walled town without any church towers" }, "49 BC").donem, 10);
    assert.equal(periodWordsCheck({ ...v, gosterilen: "Caesar's army crossing the river" }, "49 BC").donem, 10, "crossing is not a cross");
    assert.equal(periodWordsCheck(v, "1453").donem, 10, "the Middle Ages are fine in 1453");
    assert.equal(periodWordsCheck({ ...v, gosterilen: "minareli bir şehir" }, "MS 500").donem, 3);
    assert.equal(periodWordsCheck({ ...v, gosterilen: "minareli bir şehir" }, "1453").donem, 10);
  });

  await scenario("N an antiquity set the judge passes is asked once more about crosses and churches; a yes fails the period", async () => {
    assert.ok(laterEraQuestion("49 BC")!.includes("bell tower") && laterEraQuestion("MS 500")!.includes("minaret") && !laterEraQuestion("MS 500")!.includes("church"));
    assert.equal(laterEraQuestion("1453"), undefined);
    assert.equal(parseLaterEra('{"var": true, "ne": "cross on a small tower"}'), "cross on a small tower");
    assert.equal(parseLaterEra('{"var": false, "ne": "none"}'), undefined);
    assert.equal(parseLaterEra("bozuk"), undefined, "an unreadable answer is no penalty");
    const asked: string[] = [];
    const judge: AIProvider = {
      generate: async (prompt, o) => {
        const img = Buffer.from(o?.images?.[0] ?? "", "base64").toString();
        if (prompt.includes("Is there anywhere in it")) {
          asked.push(img);
          return { content: img.includes("hacli") ? '{"var": true, "ne": "cross on a tower"}' : '{"var": false, "ne": "none"}', finishReason: "stop", refused: false, complete: true, truncated: false };
        }
        return { content: JSON.stringify({ puan: img.includes("zayif") ? 4 : 9, donem: 10, modern: false, tur: "cizim", gosterilen: "Roma kasabası", sorun: "" }), finishReason: "stop", refused: false, complete: true, truncated: false };
      },
    };
    const roman: SceneForJudge = { ...SCENE, donem: "49 BC", konu: "Rubicon", mekan: "Corfinium" };
    const pick = await pickBackground(["hacli", "zayif", "temiz"].map(candidate), roman, judge, preview, () => {}, { mode: "set" });
    assert.equal(pick.chosen?.title, "File:temiz.jpg");
    assert.equal(pick.verdicts[0]!.donem, 3);
    assert.ok(pick.verdicts[0]!.sorun.includes("cross on a tower") && pick.verdicts[0]!.sonrakiCag === "cross on a tower");
    assert.equal(pick.verdicts[2]!.sonrakiCag, undefined);
    assert.deepEqual(asked.map((x) => x.replace("img:File:", "")), ["hacli.jpg", "zayif.jpg", "temiz.jpg"], "every readable set is asked: a failing one may still become the best attempt");
  });

  await scenario("N2 Guadalcanal (12 Nov 2026): a designed moment of 1942 with a sailing ship fails the period, asked plainly; the painter is told steel first", async () => {
    assert.ok(earlierShipQuestion("12–15 November 1942")!.includes("sails"));
    assert.equal(earlierShipQuestion("1805"), undefined, "a period of sailing ships is not asked");
    const judge: AIProvider = {
      generate: async (prompt, o) => {
        const img = Buffer.from(o?.images?.[0] ?? "", "base64").toString();
        if (prompt.includes("sailing ship or an old wooden warship")) return { content: img.includes("yelkenli") ? '{"var": true, "ne": "three-masted ships burning"}' : '{"var": false, "ne": "none"}', finishReason: "stop", refused: false, complete: true, truncated: false };
        // The scoring answer passes both, as it passed the square-riggers of Hiei's end with period 10/10.
        return { content: JSON.stringify({ puan: 7, donem: 10, modern: false, tur: "eser", gosterilen: "yanan savaş gemileri", sorun: "" }), finishReason: "stop", refused: false, complete: true, truncated: false };
      },
    };
    const naval: SceneForJudge = { ...SCENE, donem: "12–15 November 1942", konu: "Naval Battle of Guadalcanal", mekan: "Ironbottom Sound" };
    const pick = await pickBackground(["yelkenli", "celik"].map(candidate), naval, judge, preview, () => {}, { mode: "an" });
    assert.equal(pick.chosen?.title, "File:celik.jpg");
    assert.ok(pick.verdicts[0]!.donem! <= 2 && pick.verdicts[0]!.sorun.includes("three-masted"), JSON.stringify(pick.verdicts[0]));
    const hiei = momentDesign("Battleship Hiei burns under air attack north of Savo Island", { donem: "12–15 November 1942" });
    assert.ok(hiei.prompt.startsWith("Grey steel warships with funnels and gun turrets, no sails: Battleship Hiei"), hiei.prompt);
    assert.ok(!momentDesign("Caesar crosses the Rubicon", { donem: "49 BC" }).prompt.startsWith("Grey steel"));
  });

  await scenario("O a place drawn in a later era is rewritten for its period without castle words; the last resort is its countryside", () => {
    const p = periodRewritePrompt("A walled hilltop town with stone towers", "Corfinium, Italy", "49 BC", ["cross on a tower", "medieval castle keep"]);
    assert.ok(p.includes("as it looked in 49 BC") && p.includes("cross on a tower; medieval castle keep") && p.includes('{"tasarim"'));
    const good = "A small ancient Italic hill town: whitewashed stone houses with terracotta tile roofs, a low wall of large fitted stones with a simple arched gate.";
    assert.equal(readPeriodRewrite(JSON.stringify({ tasarim: good })), good);
    assert.equal(readPeriodRewrite(JSON.stringify({ tasarim: "An ancient town with stone towers and walls of fitted stones" })), undefined, "a castle word again is refused");
    assert.equal(readPeriodRewrite(JSON.stringify({ tasarim: "town" })), undefined);
    assert.equal(readPeriodRewrite("bozuk"), undefined);
    const land = landscapeOnly("Corfinium, Italy", "49 BC");
    assert.ok(land.includes("countryside near Corfinium, Italy in 49 BC") && !/building/.test(land), "SDXL reads 'no buildings' as buildings");
    assert.match(LANDSCAPE_NEGATIVE.join(","), /buildings, houses, town/);
    const ancient = ancientPlace("Corfinium, Italy", "49 BC")!;
    assert.ok(ancient.includes("terracotta tile roofs") && readPeriodRewrite(JSON.stringify({ tasarim: ancient })) === ancient, "the fallback wording passes its own check");
    assert.equal(ancientPlace("Istanbul", "1453"), undefined);
  });

  await scenario("O2 a set description the judge passed becomes the setting brain's worked example; a failing one is rewritten with the closest (Taranto proposal, 12 Nov 2026)", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-set-ornek-"));
    try {
      const deck = "The flight deck of a grey steel aircraft carrier at sea in 1940: biplane torpedo bombers parked with folded wings, an island superstructure with a funnel";
      assert.equal(await rememberSetExample(root, "Taranto", `HMS Illustrious flight deck ${deck} 11 November 1940`, deck), true);
      assert.equal(await rememberSetExample(root, "Taranto", "HMS Illustrious flight deck 1940", `${deck} `), false, "the same example is kept once");
      assert.equal(await rememberSetExample(root, "Taranto", "kısa", "a deck"), false, "too short to show anyone");
      const harbour = "Mar Grande harbour of Taranto in 1940: grey steel battleships at anchor behind anti-torpedo nets, low white port buildings";
      await rememberSetExample(root, "Taranto", `Taranto harbour ${harbour} 11 November 1940`, harbour);
      const failing = "The deck of a carrier at night with planes";
      const got = await setExamples(root, `HMS Eagle flight deck ${failing} 11 November 1940`, failing);
      assert.ok(got.includes(deck), "the similar place's passed description is offered");
      assert.ok(got.length <= MAX_SET_EXAMPLES);
      assert.equal((await setExamples(root, `HMS Illustrious flight deck ${deck} 11 November 1940`, deck)).includes(deck), false, "a place is never its own example");
      assert.deepEqual(await setExamples(root, "Roman Senate marble hall 49 BC", "A marble hall"), [], "nothing similar: no example");
      // When a set is rewritten before its second round.
      assert.equal(setRewriteKind([], 2), undefined);
      assert.equal(setRewriteKind([{ donem: 2 }, { donem: 8 }], 0), "donem", "a later-era drawing is always rewritten");
      assert.equal(setRewriteKind([{ donem: 8 }], 0), undefined, "a missed subject without examples keeps its description");
      assert.equal(setRewriteKind([{ donem: 8 }], 1), "ornek");
      const p = periodRewritePrompt(failing, "HMS Eagle", "11 November 1940", ["no carrier deck visible"], got, false);
      assert.ok(p.includes("The history judge rejected its drawings: no carrier deck visible") && !p.includes("later era:"));
      assert.ok(p.includes("passed before") && p.includes(`- "${deck}"`) && p.includes('{"tasarim"'));
      const plain = periodRewritePrompt("A walled hilltop town with stone towers", "Corfinium, Italy", "49 BC", ["cross on a tower"]);
      assert.ok(plain.includes("came out from a later era: cross on a tower.\nRewrite the description"), "without examples the prompt is as before");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  await scenario("P subject photo (no set could be drawn): exactly this place's remains or a period object, never an unrelated photo", async () => {
    const roman: SceneForJudge = { ...SCENE, konu: "Rubicon", donem: "49 BC", mekan: "Corfinium, Italy", tr: "Corfinium", en: "Corfinium ruins" };
    const p = judgePrompt(roman, candidate("corfinium-walls"), "konu");
    assert.ok(p.includes("No picture made in 49 BC exists") && p.includes("another town's ruins") && p.includes("never shown") && p.includes("remains or objects of 49 BC"));
    assert.ok(!judgePrompt(roman, candidate("x"), "arsiv").includes("No picture made in"), "the period-image rubric is unchanged");
    const judge = new FakeJudge({ "corfinium-walls": JSON.stringify({ puan: 9, donem: 8, modern: false, tur: "fotograf", gosterilen: "Corfinium surları", sorun: "-" }), "rimini-beach": JSON.stringify({ puan: 2, donem: 1, modern: true, tur: "fotograf", gosterilen: "plaj", sorun: "ilgisiz" }) });
    const pick = await pickBackground(["rimini-beach", "corfinium-walls"].map(candidate), roman, judge, preview, () => {}, { mode: "konu" });
    assert.equal(pick.chosen?.title, "File:corfinium-walls.jpg");
    const none = await pickBackground(["rimini-beach"].map(candidate), roman, judge, preview, () => {}, { mode: "konu" });
    assert.equal(none.chosen, undefined, "an unrelated photo is never chosen");
    // Corfinium's Roman ruins today: subject 10, period 9, "modern" for a house far off — a subject photo still passes.
    const ruins = { title: "Morroni", puan: 10, donem: 9, modern: true, gosterilen: "kalıntılar", sorun: "" };
    assert.ok(passes(ruins, true) && !passes(ruins));
    const judge2 = new FakeJudge({ morroni: JSON.stringify({ puan: 10, donem: 9, modern: true, tur: "fotograf", gosterilen: "Corfinium kalıntıları", sorun: "-" }) });
    assert.equal((await pickBackground(["morroni"].map(candidate), roman, judge2, preview, () => {}, { mode: "konu" })).chosen?.title, "File:morroni.jpg");
    assert.equal((await pickBackground(["morroni"].map(candidate), roman, judge2, preview, () => {}, { mode: "arsiv" })).chosen, undefined, "a period image must have nothing modern");
  });

  await scenario("P1 a story of our own times: a photo taken in 2026 is a period picture, its jets and clothes are not modern (2026 Iran war Short)", async () => {
    const war: SceneForJudge = { ...SCENE, konu: "2026 Iran war", donem: "2026", mekan: "Persian Gulf", tr: "Epic Fury", en: "US jets launch Operation Epic Fury" };
    const p = judgePrompt(war, candidate("epic-fury"), "arsiv");
    assert.ok(p.includes("THIS STORY HAPPENS IN OUR OWN TIMES (2026)") && p.includes("are NOT modern elements here"));
    assert.ok(!judgePrompt(SCENE, candidate("x"), "arsiv").includes("OUR OWN TIMES"), "an older period keeps its rubric");
    assert.ok(presentDay("2026") && presentDay("1991") && !presentDay("1942") && !presentDay("49 BC") && !presentDay(""));
    assert.equal(PRESENT_DAY_FROM, 1990);
    const judge = new FakeJudge({ "epic-fury": JSON.stringify({ puan: 8, donem: 9, modern: true, tur: "fotograf", gosterilen: "uçak gemisinde jetler", sorun: "-" }), "beirut": JSON.stringify({ puan: 2, donem: 9, modern: true, tur: "fotograf", gosterilen: "enkaz", sorun: "başka yer" }) });
    assert.equal((await pickBackground(["beirut", "epic-fury"].map(candidate), war, judge, preview, () => {}, { mode: "arsiv" })).chosen?.title, "File:epic-fury.jpg", "the modern flag alone fails nothing in our own times");
    assert.equal((await pickBackground(["beirut"].map(candidate), war, judge, preview, () => {}, { mode: "arsiv" })).chosen, undefined, "an unrelated photo still never passes");
    // The same Short's designed hook moment: missiles over Iranian cities at night, 9/10 and 10/10, failed on "modern" alone.
    for (const mode of ["an", "set"] as const) assert.ok(judgePrompt(war, candidate("x"), mode).includes("OUR OWN TIMES (2026)") && !judgePrompt(SCENE, candidate("x"), mode).includes("OUR OWN TIMES"), mode);
    const drawn: AIProvider = {
      async generate(prompt: string): Promise<AIProviderResult> {
        const content = prompt.includes("sails") ? JSON.stringify({ var: false, ne: "" }) : JSON.stringify({ puan: 9, donem: 10, modern: true, tur: "eser", gosterilen: "şehre inen füzeler", sorun: "-" });
        return { content, finishReason: "stop", refused: false, complete: true, truncated: false };
      },
    } as AIProvider;
    assert.equal((await pickBackground(["missiles"].map(candidate), war, drawn, preview, () => {}, { mode: "an" })).chosen?.title, "File:missiles.jpg", "a drawn 2026 moment is not failed for being modern");
    assert.equal((await pickBackground(["missiles"].map(candidate), SCENE, drawn, preview, () => {}, { mode: "an" })).chosen, undefined, "an older period still refuses anything modern");
  });

  await scenario("P2 no set passes: a drawing of the right period stands in, never a modern, later-era or unrelated one (owner, 22 Oct 2026)", () => {
    const v = (x: Partial<CandidateVerdict>): CandidateVerdict => ({ title: "t", puan: 4, donem: 10, tur: "cizim", gosterilen: "", sorun: "", ...x });
    assert.ok(periodFallback(v({})), "the Rubicon's marble hall for the Senate: subject 4, period 10");
    assert.ok(!periodFallback(v({ donem: 3 })), "wooden houses at a river: not of the period");
    assert.ok(!periodFallback(v({ puan: 2 })), "another kind of place");
    assert.ok(!periodFallback(v({ modern: true })));
    assert.ok(!periodFallback(v({ sonrakiCag: "cross on a tower" })));
    assert.ok(!periodFallback(v({ okunamadi: true, puan: 0, donem: 0 })));
    assert.ok(!periodFallback(undefined));
    assert.equal(MIN_FALLBACK_SUBJECT, 4);
  });

  await scenario("Q a period image of antiquity that passes is asked about later buildings; a yes drops it (Canaletto's 1742 Forum)", async () => {
    const asked: string[] = [];
    const judge: AIProvider = {
      generate: async (prompt, o) => {
        const img = Buffer.from(o?.images?.[0] ?? "", "base64").toString();
        if (prompt.includes("Is there anywhere in it")) {
          asked.push(img);
          return { content: img.includes("canaletto") ? '{"var": true, "ne": "bell tower behind the columns"}' : '{"var": false, "ne": "none"}', finishReason: "stop", refused: false, complete: true, truncated: false };
        }
        return { content: JSON.stringify({ puan: img.includes("zayif") ? 3 : 9, donem: 8, modern: false, tur: "eser", gosterilen: "Forum", sorun: "" }), finishReason: "stop", refused: false, complete: true, truncated: false };
      },
    };
    const roman: SceneForJudge = { ...SCENE, donem: "49 BC", konu: "Rubicon", mekan: "Rome", tr: "Forum", en: "Roman Forum" };
    const pick = await pickBackground(["canaletto", "zayif", "lorrain"].map(candidate), roman, judge, preview);
    assert.equal(pick.chosen?.title, "File:lorrain.jpg");
    assert.equal(pick.verdicts[0]!.sonrakiCag, "bell tower behind the columns");
    assert.deepEqual(asked.map((x) => x.replace("img:File:", "")), ["canaletto.jpg", "lorrain.jpg"], "only passing period images are asked");
  });

  await scenario("W an article's files: Commons first, then the Wikipedia's own free uploads (Lloyd Mathews' portrait); local fair use and shared files from the wiki are not taken", async () => {
    // Answers seeded in the JSON cache by address, as Wikimedia would give them (no network).
    const cacheDir = mkdtempSync(path.join(os.tmpdir(), "v3-wiki-dosyalari-"));
    const ask = (api: string, titles: readonly string[]) =>
      `${api}?${new URLSearchParams({
        action: "query",
        format: "json",
        titles: titles.join("|"),
        prop: "imageinfo",
        iiprop: "url|size|mime|extmetadata",
        iiextmetadatafilter: EXTMETADATA,
        iiurlwidth: "3840",
      })}`;
    const seed = (url: string, json: unknown) => writeFileSync(path.join(cacheDir, `${createHash("sha256").update(url).digest("hex").slice(0, 24)}.json`), JSON.stringify(json));
    const info = (name: string, license: string, repo?: string, more: Record<string, string> = {}) => ({
      title: `File:${name}`,
      ...(repo ? { imagerepository: repo } : {}),
      imageinfo: [{ url: `https://upload.wikimedia.org/x/${name}`, descriptionurl: `https://x/File:${name}`, mime: "image/jpeg", width: 1304, height: 1794, extmetadata: { LicenseShortName: { value: license }, DateTimeOriginal: { value: "circa 1890's" }, ...Object.fromEntries(Object.entries(more).map(([k, value]) => [k, { value }])) } }],
    });
    const titles = ["File:Lloyd_mathews.JPG", "File:Poster.jpg", "File:Zanzibar_palace.jpg", "File:Rejected_on_commons.jpg"];
    const norm = titles.filter((t) => t.includes("_")).map((t) => ({ from: t, to: t.replace(/_/g, " ") }));
    seed(ask("https://commons.wikimedia.org/w/api.php", titles), {
      query: {
        normalized: norm,
        pages: {
          "-1": { title: "File:Lloyd mathews.JPG", missing: "" },
          "-2": { title: "File:Poster.jpg", missing: "" },
          "7": info("Zanzibar palace.jpg", "CC BY-SA 4.0"),
          "8": info("Rejected on commons.jpg", "All rights reserved"),
        },
      },
    });
    const rest = ["File:Lloyd_mathews.JPG", "File:Poster.jpg", "File:Rejected_on_commons.jpg"];
    seed(ask("https://en.wikipedia.org/w/api.php", rest), {
      query: {
        normalized: rest.filter((t) => t.includes("_")).map((t) => ({ from: t, to: t.replace(/_/g, " ") })),
        pages: { "1": info("Lloyd mathews.JPG", "PD-US", "local", { License: "pd", Copyrighted: "False" }), "2": info("Poster.jpg", "Fair use", "local"), "3": info("Rejected on commons.jpg", "CC BY 4.0", "shared") },
      },
    });
    const got = await wikiFilesByTitles(cacheDir, titles);
    assert.deepEqual(got.map((c) => [c.title, c.credit.license]), [["File:Lloyd mathews.JPG", "PD-US"], ["File:Zanzibar palace.jpg", "CC BY-SA 4.0"]], "the article's order; fair use and Commons' own rejected file stay out");
    assert.equal(got[0]!.source, "wikipedia");
    // Everything found on Commons: the wiki is not asked (nothing is seeded for it).
    seed(ask("https://commons.wikimedia.org/w/api.php", ["File:Zanzibar_palace.jpg"]), { query: { normalized: [{ from: "File:Zanzibar_palace.jpg", to: "File:Zanzibar palace.jpg" }], pages: { "7": info("Zanzibar palace.jpg", "CC BY-SA 4.0") } } });
    assert.deepEqual((await wikiFilesByTitles(cacheDir, ["File:Zanzibar_palace.jpg"])).map((c) => c.title), ["File:Zanzibar palace.jpg"]);
    rmSync(cacheDir, { recursive: true, force: true });
  });

  await scenario("V Wikimedia requests fired together still go one a second (Waterloo, 6 Nov 2026: eight previews at once, four lost to 429s)", async () => {
    const real = globalThis.fetch;
    const at: number[] = [];
    globalThis.fetch = (async () => (at.push(Date.now()), new Response("ok", { status: 200 }))) as typeof fetch;
    try {
      await Promise.all([1, 2, 3].map((i) => politeFetch(`https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${i}.jpg/500px-${i}.jpg`)));
    } finally {
      globalThis.fetch = real;
    }
    const sorted = [...at].sort((a, b) => a - b);
    assert.equal(sorted.length, 3);
    assert.ok(sorted[1]! - sorted[0]! >= 950 && sorted[2]! - sorted[1]! >= 950, `spaced: ${sorted.map((t) => t - sorted[0]!).join(", ")} ms`);
    // A rate limit holds the next caller too, for its Retry-After, not only the call that met it.
    const hits: { u: string; t: number }[] = [];
    globalThis.fetch = (async (u: string | URL | Request) => (hits.push({ u: String(u), t: Date.now() }), hits.length === 1 ? new Response("", { status: 429, headers: { "retry-after": "2" } }) : new Response("ok", { status: 200 }))) as typeof fetch;
    try {
      const first = politeFetch("https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/x.jpg/500px-x.jpg", 2);
      while (!hits.length) await new Promise((r) => setTimeout(r, 10));
      await new Promise((r) => setTimeout(r, 20));
      const second = politeFetch("https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/y.jpg/500px-y.jpg", 2);
      await Promise.all([first, second]);
    } finally {
      globalThis.fetch = real;
    }
    const later = hits.find((h) => h.u.includes("/y.jpg"))!;
    assert.ok(later.t - hits[0]!.t >= 1_900, `the second caller waited out the limit: ${later.t - hits[0]!.t} ms`);
  });

  await scenario("W the contact goes to Wikimedia only, from the local setting (owner, 11 Nov 2026: 'onaylıyorum'; Gallipoli's 429 waits)", async () => {
    const env = { ATOLYE_V3_WIKIMEDIA_CONTACT: "owner@example.org" };
    assert.equal(userAgentFor("https://upload.wikimedia.org/a.jpg", env), "AtolyeV3/0.1 (personal documentary studio; owner@example.org)");
    assert.ok(userAgentFor("https://en.wikipedia.org/w/api.php", env).includes("owner@example.org"));
    assert.ok(userAgentFor("https://www.wikidata.org/wiki/Q1", env).includes("owner@example.org"));
    for (const other of ["https://nominatim.openstreetmap.org/search", "https://api.artic.edu/x", "https://evilwikipedia.org/x", "https://wikipedia.org.example.com/x", "not a url"]) assert.equal(userAgentFor(other, env), USER_AGENT, other);
    assert.equal(userAgentFor("https://upload.wikimedia.org/a.jpg", {}), USER_AGENT, "no setting, no contact");
    assert.equal(userAgentFor("https://upload.wikimedia.org/a.jpg", { ATOLYE_V3_WIKIMEDIA_CONTACT: "a@b.c); x\r\nInjected: 1" }), "AtolyeV3/0.1 (personal documentary studio; a@b.c x Injected: 1)", "nothing breaks out of the header");
    // politeFetch sends it.
    const real = globalThis.fetch;
    const prev = process.env.ATOLYE_V3_WIKIMEDIA_CONTACT;
    const sent: string[] = [];
    process.env.ATOLYE_V3_WIKIMEDIA_CONTACT = "owner@example.org";
    globalThis.fetch = (async (_u: string | URL | Request, init?: RequestInit) => (sent.push(String((init?.headers as Record<string, string>)["User-Agent"])), new Response("ok", { status: 200 }))) as typeof fetch;
    try {
      await politeFetch("https://commons.wikimedia.org/w/api.php?x=1");
      await politeFetch("https://collectionapi.metmuseum.org/x");
    } finally {
      globalThis.fetch = real;
      if (prev === undefined) delete process.env.ATOLYE_V3_WIKIMEDIA_CONTACT;
      else process.env.ATOLYE_V3_WIKIMEDIA_CONTACT = prev;
    }
    assert.deepEqual(sent, ["AtolyeV3/0.1 (personal documentary studio; owner@example.org)", USER_AGENT]);
  });

  await scenario("X licence names, not free text: BY-SA is recognised but kept off screen without the owner's yes; 'no restrictions' and a stray 'attribution' are no licence (owner, 12 Nov 2026)", () => {
    assert.deepEqual(judgeLicense("CC BY-SA 4.0"), { ok: true, family: "CC-BY-SA", attributionRequired: true });
    assert.deepEqual(judgeLicense("cc-by-sa-3.0"), { ok: true, family: "CC-BY-SA", attributionRequired: true });
    const family = (s: string) => {
      const v = judgeLicense(s);
      return v.ok ? v.family : v.reason;
    };
    assert.deepEqual(["CC BY 2.0", "by 4.0", "Attribution", "cc0 1.0", "pdm 1.0", "PD-US", "Public domain", "GFDL", "No restrictions"].map(family), ["CC-BY", "CC-BY", "CC-BY", "CC0", "PD", "PD", "PD", "UNKNOWN", "UNKNOWN"], "Flickr Commons' 'no restrictions' is a statement, not a licence");
    assert.deepEqual(judgeLicense(undefined, "Attribution required; see the source"), { ok: false, reason: "UNKNOWN" }, "a usage-terms sentence is not CC BY");
    assert.deepEqual(judgeLicense("CC BY 4.0", "Attribution-NonCommercial"), { ok: false, reason: "NC" }, "the terms can still refuse");
    const credit = (license: string, author = "Someone") => ({ assetId: "a", kind: "image" as const, title: "t", author, license, attributionRequired: true });
    assert.match(shownLicenceProblem(credit("CC BY-SA 4.0"), {}) ?? "", /BY-SA/);
    assert.equal(shownLicenceProblem(credit("CC BY-SA 4.0"), { ATOLYE_V3_BYSA_IZIN: "1" }), undefined, "the owner's yes");
    assert.match(shownLicenceProblem(credit("bölümde belirtilmedi", "bölüm dosyası"), {}) ?? "", /kabul edilmiyor/, "an episode-given file without a licence");
    assert.equal(shownLicenceProblem(credit("CC BY 4.0"), {}), undefined);
    assert.equal(shownLicenceProblem(credit("Atölye'nin kendi çizimi", "Atölye (kodla çizilen sahne)"), {}), undefined, "our own drawing");
    const sa = { ...candidate("Siege map"), credit: { title: "Siege map", author: "x", license: "CC BY-SA 4.0", attributionRequired: true } };
    assert.equal(keepShareAlike(sa, "screen", {}), false);
    assert.equal(keepShareAlike(sa, "reference", {}), true, "a costume reference is only looked at");
    assert.equal(keepShareAlike(sa, "screen", { ATOLYE_V3_BYSA_IZIN: "1" }), true);
    assert.equal(keepShareAlike(candidate("pd"), "screen", {}), true);
  });

  await scenario("Y search without the network: BY-SA stays off screen, NonFree and 'no restrictions' never pass, Openverse only CC0/PD from institutions, a Wikipedia's own upload needs a machine-readable PD/CC0 field", async () => {
    const cacheDir = mkdtempSync(path.join(os.tmpdir(), "v3-lisans-"));
    const seed = (url: string, json: unknown) => writeFileSync(path.join(cacheDir, `${createHash("sha256").update(url).digest("hex").slice(0, 24)}.json`), JSON.stringify(json));
    const meta = (license: string, more: Record<string, string> = {}) => ({ LicenseShortName: { value: license }, ...Object.fromEntries(Object.entries(more).map(([k, value]) => [k, { value }])) });
    const page = (name: string, i: number, m: Record<string, { value: string }>) => ({ title: `File:${name}`, index: i, imageinfo: [{ url: `https://upload.wikimedia.org/x/${name}`, thumburl: `https://upload.wikimedia.org/x/3840px-${name}`, descriptionurl: `https://commons.wikimedia.org/wiki/File:${name}`, mime: "image/jpeg", width: 2000, height: 1500, extmetadata: m }] });
    const commonsSearch = (q: string) =>
      `https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: `filetype:bitmap ${q}`, gsrnamespace: "6", gsrlimit: "12", prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiextmetadatafilter: EXTMETADATA, iiurlwidth: "3840" })}`;
    seed(commonsSearch("Zanzibar harbour"), {
      query: {
        pages: {
          "1": page("Map BY-SA.jpg", 1, meta("CC BY-SA 4.0")),
          "2": page("Harbour 1890.jpg", 2, meta("Public domain")),
          "3": page("Poster nonfree.jpg", 3, meta("Public domain", { NonFree: "true" })),
          "4": page("Flickr commons.jpg", 4, meta("No restrictions")),
        },
      },
    });
    seed(`https://api.openverse.org/v1/images/?${new URLSearchParams({ q: "Zanzibar harbour", license: "cc0,pdm", page_size: "8", mature: "false" })}`, {
      results: [
        { id: "a", title: "Holiday snap", creator: null, url: "https://live.staticflickr.com/a.jpg", thumbnail: "https://api.openverse.org/a/thumb", license: "cc0", source: "flickr", width: 2000, height: 1500 },
        { id: "b", title: "Zanzibar harbour, 1895", creator: null, url: "https://ids.si.edu/b.jpg", thumbnail: "https://api.openverse.org/b/thumb", foreign_landing_url: "https://collections.si.edu/b", license: "pdm", license_version: "1.0", source: "smithsonian_national_museum_of_african_art", width: 2000, height: 1500 },
        { id: "c", title: "Dhow", creator: "R. Roe", url: "https://images.nypl.org/c.jpg", thumbnail: "https://api.openverse.org/c/thumb", license: "by", license_version: "4.0", source: "nypl", width: 2000, height: 1500 },
      ],
    });
    const real = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error("no network in a smoke");
    }) as typeof fetch;
    try {
      const shown = await findPeriodCandidates(cacheDir, { query: "Zanzibar harbour" }, undefined, { env: {} });
      assert.deepEqual(shown.candidates.map((c) => c.title), ["Openverse smithsonian_national_museum_of_african_art: Zanzibar harbour, 1895", "File:Harbour 1890.jpg"], "no BY-SA, no NonFree, no 'no restrictions', no Flickr, no CC BY via Openverse");
      assert.ok(shown.report.some((r) => /CC BY-SA: 1 aday/.test(r)), shown.report.join(" | "));
      const ov = shown.candidates[0]!;
      assert.deepEqual([ov.credit.author, ov.credit.license, ov.credit.attributionRequired, ov.provider], ["unknown — Smithsonian Institution", "Public domain", false, "Smithsonian Institution"]);
      assert.equal(insertCaption(ov, "en"), "Zanzibar harbour, 1895 · Source: Smithsonian Institution via Openverse", "the real source, no 'unknown' author");
      const refs = await findPeriodCandidates(cacheDir, { query: "Zanzibar harbour" }, undefined, { use: "reference", env: {} });
      assert.ok(refs.candidates.some((c) => c.title === "File:Map BY-SA.jpg"), "a reference may be BY-SA");
      const yes = await findPeriodCandidates(cacheDir, { query: "Zanzibar harbour" }, undefined, { env: { ATOLYE_V3_BYSA_IZIN: "1" } });
      assert.ok(yes.candidates.some((c) => c.title === "File:Map BY-SA.jpg"), "the owner's yes");
    } finally {
      globalThis.fetch = real;
    }
    // A Wikipedia's own uploads: PD/CC0 by name and by a machine field, never NonFree; a local CC BY would be on Commons.
    assert.equal(freeLocalFile({ extmetadata: meta("PD-US", { License: "pd" }) }), true);
    assert.equal(freeLocalFile({ extmetadata: meta("Public domain", { Copyrighted: "False" }) }), true);
    assert.equal(freeLocalFile({ extmetadata: meta("PD-US") }), false, "no machine-readable field");
    assert.equal(freeLocalFile({ extmetadata: meta("Public domain", { License: "pd", NonFree: "true" }) }), false);
    assert.equal(freeLocalFile({ extmetadata: meta("CC BY 4.0", { License: "cc-by-4.0" }) }), false);
    // Captions name the museum the picture came from, and a Wikipedia's own file as Wikipedia.
    const aic = { ...candidate("x"), source: "aic" as const, credit: { title: "The Harbour", author: "Winslow Homer — Art Institute of Chicago", license: "CC0", attributionRequired: false } };
    assert.equal(insertCaption(aic, "en"), "The Harbour, Winslow Homer · Source: Art Institute of Chicago");
    assert.equal(sourceName({ ...candidate("x"), source: "cleveland" }), "Cleveland Museum of Art");
    assert.equal(sourceName({ ...candidate("x"), source: "wikipedia", descriptionUrl: "https://en.wikipedia.org/wiki/File:Lloyd_mathews.JPG" }), "Wikipedia");
    assert.equal(sourceName({ ...candidate("x"), source: "wikipedia", descriptionUrl: "https://commons.wikimedia.org/wiki/File:x.jpg" }), "Wikimedia Commons");
    rmSync(cacheDir, { recursive: true, force: true });
  });

  await scenario("Z the OpenStreetMap servers get the contact only with their own yes; mirrors never", () => {
    const env = { ATOLYE_V3_WIKIMEDIA_CONTACT: "owner@example.org" };
    assert.equal(userAgentFor("https://nominatim.openstreetmap.org/search", env), USER_AGENT);
    const yes = { ...env, ATOLYE_V3_OSM_CONTACT: "1" };
    for (const u of ["https://nominatim.openstreetmap.org/search", "https://overpass-api.de/api/interpreter", "https://overpass-api.openhistoricalmap.org/api/interpreter"]) assert.ok(userAgentFor(u, yes).includes("owner@example.org"), u);
    for (const u of ["https://overpass.kumi.systems/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://api.artic.edu/x"]) assert.equal(userAgentFor(u, yes), USER_AGENT, u);
  });

  await scenario("Z2 a credit drops Commons' hidden template copy (Unknown author read twice on Guadalcanal)", () => {
    assert.equal(stripHtml('Unknown author<span style="display: none;">Unknown author</span>'), "Unknown author");
    assert.equal(stripHtml('<div class="fn value">\nUnknown author<span style="display: none;">Unknown author</span> or not provided</div>'), "Unknown author or not provided");
    assert.equal(stripHtml('<a href="x">Winslow Homer</a> <span>(1836)</span>'), "Winslow Homer (1836)");
  });

  await scenario("Z3 a photo of a named ship the scene never names is not its picture (Washington over the first night)", () => {
    assert.deepEqual(namedShips("USS Washington (BB-56) firing during the Second Naval Battle of Guadalcanal"), ["Washington"]);
    assert.deepEqual(namedShips("File:USS_Atlanta_(CL-51)_underway_at_sea.jpg"), ["Atlanta"]);
    assert.deepEqual(namedShips("Japanese training ship Hiei"), [], "no navy prefix, no claim");
    const firstNight = { anlatim: "Atlanta is wrecked and later scuttled. Hours after the fight, a Japanese sub torpedoes the damaged Juneau.", tr: "", en: "night melee off Savo", mekan: "Ironbottom Sound" };
    const v = { title: "USS Washington (BB-56) firing during the Second Naval Battle of Guadalcanal", puan: 9, donem: 10, gosterilen: "", sorun: "" };
    assert.equal(namedShipCheck(v, firstNight).puan, 2);
    assert.equal(passes(namedShipCheck(v, firstNight)), false);
    assert.equal(namedShipCheck({ ...v, title: "USS Atlanta (CL-51) underway at sea" }, firstNight).puan, 9, "the ship the scene names passes");
    assert.equal(namedShipCheck(v, { ...firstNight, anlatim: "The next night Washington catches Kirishima." }).puan, 9);
  });

  await scenario("Z5 the wide search: the subject's Commons category, Wikidata's depictions, other Wikipedias and Europeana, titles put into English (owner, 21 Nov 2026: \"bütün ülkelerin resmi kaynaklarına baksın\")", async () => {
    assert.equal(europeanaLicense("http://creativecommons.org/publicdomain/mark/1.0/"), "Public domain");
    assert.equal(europeanaLicense("http://creativecommons.org/publicdomain/zero/1.0/"), "CC0");
    assert.equal(europeanaLicense("http://creativecommons.org/licenses/by-sa/4.0/"), "CC BY-SA 4.0");
    assert.equal(europeanaLicense("http://rightsstatements.org/vocab/InC/1.0/"), undefined, "in copyright: never");
    const cacheDir = mkdtempSync(path.join(os.tmpdir(), "v3-genis-"));
    const img = (name: string, license: string) => ({ title: `File:${name}`, imageinfo: [{ url: `https://upload.wikimedia.org/x/${name}`, descriptionurl: `https://commons.wikimedia.org/wiki/File:${name}`, mime: "image/jpeg", width: 2000, height: 1400, extmetadata: { LicenseShortName: { value: license }, DateTimeOriginal: { value: "1597" } } }] });
    const files: Record<string, string> = { "Sylvestre Ducar decapite Flaminius.jpg": "Public domain", "Fresco Schlacht Trasimeno.jpg": "CC BY-SA 4.0", "Vatican map Trasimeno.jpg": "Public domain", "Battaglia it.jpg": "Public domain" };
    const answer = (u: URL): unknown => {
      const p = u.searchParams;
      if (u.hostname === "query.wikidata.org") return { results: { bindings: [{ image: { value: "http://commons.wikimedia.org/wiki/Special:FilePath/Vatican%20map%20Trasimeno.jpg" } }] } };
      if (u.hostname === "www.wikidata.org") return { entities: { Q207250: { claims: { P373: [{ mainsnak: { datavalue: { value: "Battle of Lake Trasimene" } } }] }, sitelinks: { enwiki: { title: "Battle of Lake Trasimene" }, itwiki: { title: "Battaglia del lago Trasimeno" }, commonswiki: { title: "Category:x" } } } } };
      if (u.hostname === "api.europeana.eu")
        return {
          items: [
            { title: ["Battaglia del Trasimeno, incisione"], year: ["1780"], rights: ["http://creativecommons.org/publicdomain/mark/1.0/"], dataProvider: ["Biblioteca Nazionale"], edmIsShownBy: ["https://example.org/a.jpg"], guid: "https://www.europeana.eu/item/1" },
            { title: ["Photo"], rights: ["http://rightsstatements.org/vocab/InC/1.0/"], edmIsShownBy: ["https://example.org/b.jpg"] },
          ],
        };
      if (p.get("list") === "categorymembers") return { query: { categorymembers: p.get("cmtype") === "file" ? [{ title: "File:Sylvestre Ducar decapite Flaminius.jpg" }, { title: "File:Fresco Schlacht Trasimeno.jpg" }] : [] } };
      if (p.get("prop") === "pageprops") return { query: { pages: { "1": { pageprops: { wikibase_item: "Q207250" } } } } };
      if (p.get("prop") === "images") return { query: { pages: { "1": { images: u.hostname.startsWith("it.") ? [{ title: "File:Battaglia it.jpg" }] : [] } } } };
      if (p.get("prop") === "imageinfo") return { query: { pages: Object.fromEntries((p.get("titles") ?? "").split("|").filter((t) => files[t.replace(/^File:/, "")]).map((t, i) => [String(i), img(t.replace(/^File:/, ""), files[t.replace(/^File:/, "")]!)])) } };
      return {};
    };
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL) => new Response(JSON.stringify(answer(new URL(String(input)))), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
    try {
      const wide = await findPeriodCandidates(cacheDir, { wiki: "Battle of Lake Trasimene", query: "Lake Trasimene battle" }, -217, { env: {} });
      const titles = wide.candidates.map((c) => c.title);
      for (const t of ["File:Sylvestre Ducar decapite Flaminius.jpg", "File:Vatican map Trasimeno.jpg", "File:Battaglia it.jpg", "Europeana: Battaglia del Trasimeno, incisione"]) assert.ok(titles.includes(t), `${t} in ${titles.join(" | ")}`);
      assert.ok(!titles.includes("File:Fresco Schlacht Trasimeno.jpg"), "CC BY-SA stays off the screen without the owner's yes");
      for (const r of [/Commons kategorisi "Battle of Lake Trasimene": 2/, /Wikidata eserleri Q207250: 1/, /Wikipedia it "Battaglia del lago Trasimeno": 1/, /Europeana "Lake Trasimene battle": 1/]) assert.ok(wide.report.some((x) => r.test(x)), `${r} in ${wide.report.join(" | ")}`);
      // The subject's own pictures are marked, the searches' are not; they keep three of the judge's eight looks.
      assert.deepEqual(wide.candidates.filter((c) => c.subject).map((c) => c.title).sort(), ["File:Battaglia it.jpg", "File:Sylvestre Ducar decapite Flaminius.jpg", "File:Vatican map Trasimeno.jpg"]);
      const misty = Array.from({ length: 10 }, (_, i) => ({ title: `lake ${i}`, subject: false }));
      const own = [{ title: "fresco", subject: true }, { title: "plate", subject: true }, { title: "painting", subject: true }, { title: "fourth", subject: true }];
      const order = reserveSubjectSlots([...misty, ...own], 8).map((c) => c.title);
      assert.deepEqual(order.slice(0, 8), ["lake 0", "lake 1", "lake 2", "lake 3", "lake 4", "fresco", "plate", "painting"], "three of the subject's own inside the first eight, the rest in order");
      assert.deepEqual(order.slice(8), ["lake 5", "lake 6", "lake 7", "lake 8", "lake 9", "fourth"]);
      assert.deepEqual(reserveSubjectSlots([own[0]!, ...misty], 8).map((c) => c.title).slice(0, 2), ["fresco", "lake 0"], "already inside: unchanged");
      const eu = wide.candidates.find((c) => c.source === "europeana")!;
      assert.deepEqual([eu.year, eu.credit.license, eu.provider, sourceName(eu)], [1780, "Public domain", "Biblioteca Nazionale", "Biblioteca Nazionale via Europeana"]);
      const narrow = await findPeriodCandidates(cacheDir, { wiki: "Battle of Lake Trasimene", query: "Lake Trasimene battle" }, -217, { env: {}, wide: false });
      assert.ok(!narrow.candidates.some((c) => c.title.includes("Sylvestre")), "wide: false asks only the English article and the searches");
    } finally {
      globalThis.fetch = real;
      rmSync(cacheDir, { recursive: true, force: true });
    }
    // The plate in English: a foreign title is translated by the local model, an English one is not asked.
    assert.equal(looksEnglish("Sylvestre Ducar decapite Flaminius (Trasimene)"), true, "no function word, no accent: read as English (names only)");
    assert.equal(looksEnglish("Battaglia del lago Trasimeno (Galleria delle carte geografiche)"), false);
    assert.equal(looksEnglish("Lake George, Free Study"), true);
    let asked = 0;
    const known: Record<string, string> = { "Battaglia del lago Trasimeno (Galleria delle carte geografiche)": "The Battle of Lake Trasimene (Gallery of Maps)", "Alfred Rethel Hannibalszug 6": "Hannibal's March, Alfred Rethel" };
    const model = {
      generate: async (prompt: string) => {
        asked++;
        const title = /TITLE: (.*)/.exec(prompt)?.[1] ?? "";
        return { content: JSON.stringify({ en: known[title] ?? title }), finishReason: "stop" as const, refused: false, complete: true, truncated: false };
      },
    };
    assert.equal(await englishTitle(model, "File:Battaglia del lago Trasimeno (Galleria delle carte geografiche).jpg"), "The Battle of Lake Trasimene (Gallery of Maps)");
    // A German compound has no foreign function word and no accent (the final round's s2 plate stayed "Hannibalszug").
    assert.equal(await englishTitle(model, "File:Alfred Rethel Hannibalszug 6.jpg"), "Hannibal's March, Alfred Rethel");
    // An English title comes back the same and is not used; one with an English function word is not even asked.
    assert.equal(await englishTitle(model, "Lake George, Free Study"), undefined);
    assert.equal(asked, 3);
    assert.equal(await englishTitle(model, "The Plains Where Flaminius Was Defeated by Hannibal"), undefined);
    assert.equal(asked, 3);
    const c = { title: "File:Battaglia.jpg", source: "commons" as const, url: "u", downloadUrl: "u", previewUrl: "u", description: "", width: 1, height: 1, mime: "image/jpeg", descriptionUrl: "https://commons.wikimedia.org/wiki/File:Battaglia.jpg", credit: { title: "Battaglia del lago Trasimeno", author: "Ignazio Danti", license: "Public domain", sourceUrl: "x", attributionRequired: false } };
    assert.equal(insertCaption(c, "en", "The Battle of Lake Trasimene (Gallery of Maps)"), "The Battle of Lake Trasimene (Gallery of Maps), Ignazio Danti · Source: Wikimedia Commons");
  });

  await scenario("Z4 a painting of a named place the scene never names is not its picture (Lake George over Lake Trasimene, 21 Nov 2026)", async () => {
    assert.deepEqual(namedPlaces("Lake George, Free Study"), ["George"]);
    assert.deepEqual(namedPlaces("File:Souvenir_of_the_Environs_of_Lake_Nemi.jpg"), ["Nemi"]);
    assert.deepEqual(namedPlaces("Battle of Lake Trasimene, engraving"), ["Trasimene"]);
    assert.deepEqual(namedPlaces("A misty lake at dawn"), [], "no named place, no claim");
    const hook = { konu: "Lake Trasimene (21 June 217 BC)", anlatim: "Hannibal is about to spring history's biggest ambush.", tr: "", en: "Lake Trasimene shore, dawn, thick mist", mekan: "Lake Trasimene shore, dawn, thick mist" };
    const v = { title: "Lake George, Free Study", puan: 8, donem: 7, gosterilen: "a calm lake and distant mountains", sorun: "" };
    assert.equal(namedPlaceCheck(v, hook).puan, 2);
    assert.equal(passes(namedPlaceCheck(v, hook)), false);
    assert.equal(namedPlaceCheck({ ...v, title: "The Battle of Lake Trasimene" }, hook).puan, 8, "the place the scene names passes");
    // Through pickBackground (archive mode): the judge's 8/10 for Lake George no longer picks it.
    const judge = { generate: async () => ({ content: JSON.stringify({ puan: 8, donem: 7, gosterilen: "a calm lake", sorun: "", modern: false, tur: "eser" }), finishReason: "stop" as const, refused: false, complete: true, truncated: false }) };
    const pick = await pickBackground([{ title: "Lake George, Free Study" }], { ...hook, donem: "217 BC" }, judge, async () => Buffer.from("x"));
    assert.equal(pick.chosen, undefined);
    assert.match(pick.verdicts[0]!.sorun, /eserdeki yer sahnede yok: George/);
  });

  await scenario("Z4b a photo of a town the archive bracketed is not another town's picture (Washington ballroom over Paris, 30 Nov 2026)", async () => {
    const mayflower = "File:Ballroom, Mayflower Hotel, (Washington, D.C.) LCCN2016825089.jpg";
    assert.deepEqual(namedPlaces(mayflower), ["Washington"]);
    assert.deepEqual(namedPlaces("USS Washington (BB-56) firing"), [], "a code in brackets is no town");
    assert.deepEqual(namedPlaces("Lake George (1872)"), ["George"], "a year in brackets is no town");
    assert.deepEqual(namedPlaces("The Battle of Lake Trasimene (Gallery of Maps)"), ["Trasimene"], "a collection in brackets is no town");
    assert.deepEqual(namedPlaces("Portrait of a lady (detail)"), [], "a lower-case note is no town");
    const hotel = { konu: "Victor Lustig's 1925 Eiffel Tower scam in Paris.", anlatim: "Lustig gathers five scrap dealers in a grand hotel.", tr: "", en: "Luxury hotel conference room, Paris", mekan: "Luxury hotel conference room, Paris" };
    const v = { title: mayflower, puan: 8, donem: 10, gosterilen: "1920'li yıllarda süslü bir otel balo salonu", sorun: "" };
    assert.equal(namedPlaceCheck(v, hotel).puan, 2);
    assert.match(namedPlaceCheck(v, hotel).sorun, /eserdeki yer sahnede yok: Washington/);
    assert.equal(namedPlaceCheck({ ...v, title: "File:Salon, Hôtel de Crillon (Paris).jpg" }, hotel).puan, 8, "the town the scene names passes");
  });

  await scenario("Z4c a multi-word place name is read by its name word, past San/Saint/Rio de (Dec 2026)", async () => {
    assert.deepEqual(namedPlaces("Mount Saint Helens eruption"), ["Helens"], "the Saint is no name");
    assert.deepEqual(namedPlaces("Lake of the Woods, Ontario"), ["Woods"]);
    assert.deepEqual(namedPlaces("Cape St. Vincent, 1797"), ["Vincent"], "St. before the name is skipped");
    assert.deepEqual(namedPlaces("Harbour (San Francisco)"), ["Francisco"]);
    assert.deepEqual(namedPlaces("Bay (Rio de Janeiro, Brazil)"), ["Janeiro"]);
    assert.deepEqual(namedPlaces("Quay (the Hague)"), ["Hague"]);
    const scene = { konu: "The 1980 eruption", anlatim: "Mount St. Helens erupts.", tr: "", en: "volcano", mekan: "volcano" };
    const v = { title: "Mount Saint Helens eruption", puan: 8, donem: 7, gosterilen: "a volcano", sorun: "" };
    assert.equal(namedPlaceCheck(v, scene).puan, 8, "St. Helens in the scene is Saint Helens in the title");
    assert.equal(namedPlaceCheck({ ...v, title: "Mount Saint Helens eruption (San Francisco)" }, scene).puan, 2, "the bracketed town the scene never names");
  });

  await scenario("Z5 a painting of another person or event is not its picture (Caesar's Senate over Trasimene's, 21 Nov 2026)", async () => {
    assert.deepEqual(namedSubjects("The Last Senate of Julius Caesar"), ["Julius Caesar"]);
    assert.deepEqual(namedSubjects("File:Lodovico_Pogliaghi_-_Vespasian_brings_Senate_money.jpg"), ["Vespasian"], "the artist before the dash is no subject");
    assert.deepEqual(namedSubjects("Cicero Denounces Catiline in Roman Senate by Cesare Maccari"), ["Cicero"], "nor the one after 'by'");
    assert.deepEqual(namedSubjects("Spurius Cassius accused by father", "Lodovico Pogliaghi"), ["Spurius Cassius"]);
    assert.deepEqual(namedSubjects("Alfred Rethel Hannibalszug", "Alfred Rethel"), [], "no slot, no claim");
    assert.deepEqual(namedSubjects("In the Firing Line, Anzac - Chunuk Bahr and Walker's Ridge"), [], "a place named after someone is no person");
    assert.deepEqual(namedSubjects("Siege of Constantinople BnF MS Fr 9087"), ["Constantinople"], "archive codes are no names");
    const senate = { konu: "Lake Trasimene (21 June 217 BC)", mekan: "Rome, the Senate house", tr: "", en: "Roman Senate in panic", anlatim: "In Rome, the praetor told the crowd: we have been defeated in a great battle.", kisiler: "Hannibal, Flaminius, Maharbal" };
    const v = { title: "The Last Senate of Julius Caesar", puan: 9, donem: 8, gosterilen: "the Senate after Hannibal's defeat", sorun: "" };
    for (const title of [v.title, "Lodovico Pogliaghi - Vespasian brings Senate money", "Cicero Denounces Catiline in Roman Senate by Cesare Maccari", "Morte di Giulio Cesare"]) assert.equal(namedSubjectCheck({ ...v, title }, senate).puan, 2, title);
    assert.equal(namedSubjectCheck({ ...v, title: "The Roman Senate" }, senate).puan, 9, "no name, no claim");
    // The episode's cast and a stem count as the scene's; one name of the scene's is enough.
    assert.equal(namedSubjectCheck({ ...v, title: "File:Morte di Flaminio.jpg" }, senate).puan, 9);
    assert.equal(namedSubjectCheck({ ...v, title: "The Fall of Konstantinople" }, { ...senate, anlatim: "Constantinople fell." }).puan, 9, "one letter off");
    assert.equal(namedSubjectCheck({ ...v, title: "The Death of Paulus Aemilius at the Battle of Cannae" }, { ...senate, konu: "The Battle of Cannae (216 BC)" }).puan, 9);
    // Through pickBackground (archive mode), with the artist from the credit.
    const judge = { generate: async () => ({ content: JSON.stringify({ puan: 9, donem: 8, gosterilen: "the Senate", sorun: "", modern: false, tur: "eser" }), finishReason: "stop" as const, refused: false, complete: true, truncated: false }) };
    const pick = await pickBackground([{ title: "The Last Senate of Julius Caesar", credit: { author: "Raffaele Giannetti" } }, { title: "Roman Senate session", credit: { author: "Cesare Maccari" } }], { ...senate, donem: "217 BC" }, judge, async () => Buffer.from("x"));
    assert.equal(pick.chosen?.title, "Roman Senate session");
    assert.match(pick.verdicts[0]!.sorun, /eserdeki kişi\/olay sahnede yok: Julius Caesar/);
  });

  await scenario("Z6 a period work whose title names the scene's subject is lifted from a near miss (Tulip Mania allegory, 4 Dec 2026)", async () => {
    const crash = { konu: "How did one tulip cost more than a house", mekan: "Haarlem tavern, evening", tr: "Lale çılgınlığının çöküşü", en: "Tulip mania crash 1637", anlatim: "Then, in February 1637, the tulip mania collapsed overnight." };
    const title = "File:Allegory of Tulip Mania by Jan Brueghel II.jpg";
    assert.deepEqual(titleTopicWords(title, crash, "Jan Brueghel II"), ["tulip", "mania"], "the picture-kind word and the artist do not count");
    const v = { title, puan: 6, donem: 7, modern: false, tur: "eser", gosterilen: "lale çılgınlığını simgeleyen maymunlu iç mekan", sorun: "" };
    assert.equal(passes(v), false);
    const lifted = namedTopicLift(v, crash, "Jan Brueghel II");
    assert.equal(lifted.puan, MIN_FIT_SCORE);
    assert.equal(passes(lifted), true);
    assert.match(lifted.sorun, /başlığı sahnenin konusunu adlandırıyor: tulip, mania/);
    // Only a near miss of the period, nothing modern, two of the scene's words.
    assert.equal(namedTopicLift({ ...v, puan: 4 }, crash).puan, 4, "an unrelated picture stays out");
    assert.equal(namedTopicLift({ ...v, donem: 6 }, crash).puan, 6, "a later depiction stays out");
    assert.equal(namedTopicLift({ ...v, modern: true }, crash).puan, 6, "a modern picture stays out");
    assert.equal(namedTopicLift({ ...v, sonrakiCag: "minaret" }, crash).puan, 6);
    assert.equal(namedTopicLift({ ...v, title: "File:Still life with tulips.jpg" }, crash).puan, 6, "one shared word is no claim");
    assert.equal(namedTopicLift({ ...v, puan: 9 }, crash).puan, 9, "a passing score is left alone");
    // Through pickBackground (archive mode): the allegory is now picked; another person's picture is still refused first.
    const judge = { generate: async () => ({ content: JSON.stringify({ puan: 6, donem: 7, gosterilen: "maymunlu iç mekan", sorun: "", modern: false, tur: "eser" }), finishReason: "stop" as const, refused: false, complete: true, truncated: false }) };
    const pick = await pickBackground([{ title: "The Death of Johann Sebastian Bach, tulip mania", credit: { author: "x" } }, { title, credit: { author: "Jan Brueghel II" } }], { ...crash, donem: "1636-1637" }, judge, async () => Buffer.from("x"));
    assert.equal(pick.chosen?.title, title);
    assert.equal(pick.verdicts[0]!.puan, 2);
  });

  await scenario("Z7 matte-painting depth-plane composition (10 Dec 2026): stage sets keep flat 2D outlines across 3 depth planes, painted moments get aerial depth", () => {
    const sc = { arka_plan_sorgusu: { tr: "Orta Çağ meydanı", en: "Medieval town square" }, mekan: "town square" } as unknown as EpisodeScene;
    const set = designFor(sc, { donem: "1380" });
    assert.ok(set.prompt2.includes(MATTE_SET_PLANES), "stage set prompt2 includes 3-plane 2D matte composition");
    assert.ok(!/smooth gradients/.test(set.prompt) && !/smooth gradients/.test(set.prompt2));
    const moment = momentDesign("Merchants unload grain sacks on a stone quay at dusk", { donem: "1380" });
    assert.ok(moment.prompt2.includes(MATTE_MOMENT_PLANES), "moment painting prompt2 includes matte depth planes");
  });

  console.log(`V3 backgrounds smoke: PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
