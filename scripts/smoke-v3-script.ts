/**
 * V3 smoke: script engine and the $1-per-video budget. Fake providers only (no network, no spend).
 * Run: npx tsx scripts/smoke-v3-script.ts
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AIProvider, AIProviderGenerateOptions, AIProviderResult } from "../src/lib/ai/providers/AIProvider";
import type { PackCatalogEntry } from "../src/lib/v3/costumes/CostumePackLoader";
import { applyParts, partOrders, partProblems } from "../src/lib/v3/costumes/PartDesigner";
import type { Episode } from "../src/lib/v3/episode/EpisodeTypes";
import { infoboxFacts, parseInfobox, wikitextToPlain } from "../src/lib/v3/research/Infobox";
import { articleExcerpt, articleSource, castCandidates, castExcerpt, copiesWikipedia, factPrompt, fetchInfoboxFacts, normalizeForMatch, readTopic, researchDepth, researchTopic, resolveTopic, sourceId, topicPhrase, topicPrompt, verifyFacts, webSkipReason, wikidataFacts, wikidataItemIds, wikidataSource, wikidataTime } from "../src/lib/v3/research/SourceResearch";
import { cleanUrl, htmlToText, isPrimarySourceUrl, privateAddress, readSearchAnswer, reputableScore, robotsAllows, safePageFetch, webQueries, webRefusal, webSearchCostUsd, webSearchPrompt, webSourceId } from "../src/lib/v3/research/WebResearch";
import { applyFactCheck, callsByName, changesPerson, confirmSupport, COPY_RUN_WORDS, copiedFromSources, correctionSupported, denseNarratorLines, dialogueSceneRatio, extractJson, FACT_CHECK_RETRY_MAX_TOKENS, MAX_LENGTH_DROPS, rewriteMaxTokens, knownNames, ScriptError, sceneShortfalls, unresolvedErrors, writerMaxTokens, writeScript } from "../src/lib/v3/script/ScriptEngine";
import { ANTAGONIST_HUMOUR_RULE, bankFactLines, CONDENSE_RULE, EVIDENCE_CHARS, factCheckPrompt, isShortBrief, lengthPrompt, RESOURCE_SCARCITY_RULE, SUMPTUARY_LAW_NOTES, UNIFORM_LETHALITY_RULE, wordBudget, writingPrompt } from "../src/lib/v3/script/ScriptPrompts";
import { closingSpeaker, closingText, ensureClosingLine, mainCharacter } from "../src/lib/v3/script/ClosingLine";
import { bankSourcesOnly, carryShortfall, chapterBrief, chapterCount, chapterProblems, CHAPTER_CARRY_MAX, isLongForm, prefixScenes, readOutline, withChapterCard } from "../src/lib/v3/script/LongForm";
import { clipSummary, fixFieldLimits, normalizeDraft, shortStrengthLabel } from "../src/lib/v3/script/DraftNormalizer";
import { knownRemedy } from "../src/lib/v3/council/RepairBrain";
import { sideColours, tooClose } from "../src/lib/v3/script/SideColours";
import { mapSpeakers } from "../src/lib/v3/maps/MapSpeakers";
import { clearBattleCards, fitBattleMap, resolveTactics, siegeOrder } from "../src/lib/v3/maps/Tactics";
import { aimPlanesAtShips, aimShipsAtEnemy, directBattleMaps, livenStillMaps, mapProblems, markOnePicture, openOpeningMap, vehicleStepProblems, vehiclesOnToldLine } from "../src/lib/v3/script/MapRules";
import { STATE_COLOURS, TOLD_WORDS } from "../src/lib/v3/maps/MapBuilder";
import { addToldCrowds, crowdProblems, toldGroups } from "../src/lib/v3/script/CrowdRules";
import { AMOUNT_COLOURS, addToldStrengths, namesSide, toldAmountCard, toldNumbers, toldStrengthCard } from "../src/lib/v3/script/ToldNumbers";
import { throatClearingOpening, validateEpisode } from "../src/lib/v3/episode/EpisodeValidator";
import { opensWithQuestion, questionFaults, questionFirst, questionNumberClash, questionProblems, questionTags, questionTitleFaults, questionVideoTitle } from "../src/lib/v3/script/QuestionTitle";
import { dateOpener, HOOK_FOLLOW_MAX_WORDS, hookAnchor, hookAnchorProblems, type HookFollowFault, hookFollowFaults, hookFollowLine, hookFollowProblems, splitHookFollow } from "../src/lib/v3/script/HookFollow";
import { actionLines, backstoryPhrases, backstoryProblems, openingBeforeAction, openingScreenChecks } from "../src/lib/v3/script/ShortOpening";
import { slopHits, slopProblems } from "../src/lib/v3/script/SlopCheck";
import { NEWS_RUN_MIN, newsRuns, SATIRE_MAX_ASKS, satireProblems } from "../src/lib/v3/script/SatireCheck";
import { misconceptionHits, misconceptionProblems } from "../src/lib/v3/script/MisconceptionCheck";
import { datedMoments, LINE_MAX_WORDS, longLineProblems, storyTimeProblems, storyYear, typedAndSpokenProblems } from "../src/lib/v3/script/StoryRules";
import { cachedDiscountUsd, cachedTokensOf, fellBackChecks, V3Budget, V3BudgetError, videoCapUsd } from "../src/lib/v3/script/V3Budget";
import { OpenAITextProvider } from "../src/lib/v3/script/OpenAIText";
import { voxcpmLanguages } from "../src/lib/v3/tts/Voxcpm";
import { loadV3Settings, v3Secret } from "../src/lib/v3/V3Paths";
import { inventedPeople } from "../src/lib/v3/research/CastCheck";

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

class FakeProvider implements AIProvider {
  readonly calls: { prompt: string; options?: AIProviderGenerateOptions }[] = [];
  constructor(private readonly answers: string[], private readonly usage = { promptTokens: 1000, completionTokens: 500 }) {}
  async generate(prompt: string, options?: AIProviderGenerateOptions): Promise<AIProviderResult> {
    this.calls.push({ prompt, ...(options ? { options } : {}) });
    const content = this.answers.shift() ?? "";
    return { content, finishReason: "stop", refused: false, complete: true, truncated: false, usage: { ...this.usage, totalTokens: this.usage.promptTokens + this.usage.completionTokens } };
  }
}

const CATALOG: PackCatalogEntry[] = [{ pack: "ottoman-1453", title: "Osmanlı 1453", items: { head: ["padisah-kavugu"], beard: ["sakal-genc"], hand: ["kilic"] } }];

function episode(): Episode {
  const costume = { giysi: "kaftan" as const, renkler: { ana: "#b3263a", ikincil: "#e8b23a", ic: "#f3d27a", sus: "#e8b23a" }, bas: "padisah-kavugu", ayakkabi: "sari-mest" };
  return {
    id: "rumeli-hisari",
    baslik: "Boğazkesen",
    konu: "Rumeli Hisarı'nın inşası",
    donem: "1452",
    hedef_sure_sn: 30,
    ton: "mizahi",
    kaynaklar: [{ id: "avunduk-2008", kunye: "Avunduk, Rumelihisarı, TDVİA 35, 2008" }],
    oyuncu_kadrosu: [
      { id: "anlatici", ad: "Anlatıcı", rol: "anlatıcı", kostum_paketi: "", renk: "#333333", ses_id: "anlatici", konusma_tarzi: "sakin", gorunur: false },
      { id: "mehmed", ad: "II. Mehmed", rol: "padişah", kostum_paketi: "ottoman-1453", renk: "#b3263a", ses_id: "mehmed", konusma_tarzi: "kararlı", gorunur: true, kostum: costume },
      { id: "halil", ad: "Çandarlı Halil", rol: "vezir", kostum_paketi: "ottoman-1453", renk: "#2f6b3a", ses_id: "halil", konusma_tarzi: "temkinli", gorunur: true, kostum: { giysi: "cubbe", renkler: { ana: "#2f6b3a", ikincil: "#e8b23a", ic: "#f3d27a", sus: "#e8b23a" }, ayakkabi: "kahve-mest" } },
      { id: "zaganos", ad: "Zağanos Paşa", rol: "komutan", kostum_paketi: "ottoman-1453", renk: "#7a1f2b", ses_id: "zaganos", konusma_tarzi: "coşkulu", gorunur: true, kostum: { giysi: "zirh", renkler: { ana: "#7a1f2b", ikincil: "#3b2a22", ic: "#2f3a56", sus: "#e1ad3e" }, ayakkabi: "kahve-cizme" } },
    ],
    sahneler: [
      {
        id: "s1-kanca",
        sure_hedef: 12,
        mekan: "Boğaz kıyısı",
        arka_plan_sorgusu: { tr: "Rumeli Hisarı", en: "Rumeli Fortress" },
        ortam: { zaman: "gun", manzara: "sahil", uslup: "osmanli" },
        duygu: "merak",
        muzik_ruh_hali: "gizemli",
        satirlar: [
          { karakter: "anlatici", metin: "Bir kale dört ayda biter mi?", duygu: "notr", kaynak: ["avunduk-2008"] },
          { karakter: "anlatici", metin: "Hisar 1452 yazında tamamlandı.", duygu: "notr", kaynak: ["avunduk-2008"] },
        ],
      },
      {
        id: "s2-divan",
        sure_hedef: 18,
        mekan: "Edirne Sarayı",
        arka_plan_sorgusu: { tr: "Edirne Sarayı", en: "Edirne Palace" },
        ortam: { zaman: "gun", manzara: "saray_ici", uslup: "osmanli" },
        duygu: "komik",
        muzik_ruh_hali: "hafif",
        satirlar: [
          { karakter: "mehmed", metin: "Boğazı keseceğiz!", duygu: "kararli", jest: "isaret_et", kurgu: true },
          { karakter: "halil", metin: "Sultanım, Bizans buna kızar.", duygu: "korkmus", kurgu: true },
          { karakter: "anlatici", metin: "Kule ustaları kırk gün çalıştı.", duygu: "notr" },
        ],
      },
    ],
  };
}

const validJson = () => JSON.stringify(episode());

async function main() {
  await scenario("A a paid call inside the cap goes out and is booked at its reported usage", async () => {
    const openai = new FakeProvider(["merhaba"]);
    const budget = new V3Budget({ providers: { openai } });
    const { used } = await budget.generate("deneme", { provider: "openai", model: "gpt-4.1" }, "istem", { maxTokens: 2000 });
    assert.equal(used.provider, "openai");
    assert.equal(openai.calls.length, 1);
    assert.equal(openai.calls[0]!.options?.model, "gpt-4.1");
    // 1000 in × $2/M + 500 out × $8/M = $0.006
    assert.equal(budget.spentUsd, 0.006);
    assert.equal(budget.capUsd, 1);
  });

  await scenario("A2 the prompt head OpenAI read from its cache is booked at its own price (9 Nov 2026: more writing exams for the same $1)", async () => {
    const cachedReply = (cached: number) => ({ generate: async () => ({ content: "ok", finishReason: "stop" as const, refused: false, complete: true, truncated: false, usage: { promptTokens: 10_000, completionTokens: 500, totalTokens: 10_500, cachedPromptTokens: cached } }) });
    const budget = new V3Budget({ providers: { openai: cachedReply(8_000) } });
    await budget.generate("cirak-yaz", { provider: "openai", model: "gpt-4.1" }, "istem", { maxTokens: 2000 });
    // 2000 in × $2/M + 8000 cached × $0.50/M + 500 out × $8/M = $0.012 (full price would be $0.024).
    assert.equal(budget.spentUsd, 0.012);
    assert.equal(budget.ledger[0]!.cachedTokens, 8_000);
    // A model without a known cached price is booked at full price; more cached than sent is capped.
    const other = new V3Budget({ providers: { openai: cachedReply(50_000) } });
    await other.generate("x", { provider: "openai", model: "gpt-4.1" }, "istem", { maxTokens: 2000 });
    assert.equal(other.spentUsd, 0.009, "at most the whole prompt is cached");
    assert.equal(cachedDiscountUsd("openai", "gpt-unknown", 1_000_000), 0);
    assert.equal(cachedDiscountUsd("openai", "gpt-4.1-2025-04-14", 1_000_000), 1.5, "a dated snapshot priced as its model");
    // The provider that reports it reads OpenAI's own field.
    const keyBefore = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "sk-test";
    try {
      const fake = (async () => new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "x" } }], usage: { prompt_tokens: 3000, completion_tokens: 10, total_tokens: 3010, prompt_tokens_details: { cached_tokens: 2048 } } }), { status: 200 })) as unknown as typeof fetch;
      const r = await new OpenAITextProvider(fake).generate("p", { model: "gpt-4.1", maxTokens: 20 });
      assert.deepEqual([r.content, cachedTokensOf(r), r.usage?.promptTokens], ["x", 2048, 3000]);
    } finally {
      if (keyBefore === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = keyBefore;
    }
  });

  await scenario("B a call that would cross the cap is never made: the free local model writes instead", async () => {
    const openai = new FakeProvider(["pahalı"]);
    const ollama = new FakeProvider(["yerel"]);
    const budget = new V3Budget({ capUsd: 0.01, providers: { openai, ollama }, fallback: { provider: "ollama" } });
    const { result, used } = await budget.generate("senaryo", { provider: "openai", model: "gpt-4.1" }, "istem", { maxTokens: 3000 });
    assert.equal(openai.calls.length, 0);
    assert.equal(used.provider, "ollama");
    assert.equal(result.content, "yerel");
    assert.equal(budget.ledger[0]!.fellBackFrom, "openai/gpt-4.1");
    assert.equal(budget.spentUsd, 0);
  });

  await scenario("B2 a fact check the cap sent to the free model is found in the ledger (13 Nov 2026 audit: fellBackFrom was read by nobody)", async () => {
    const budget = new V3Budget({ capUsd: 0.01, providers: { openai: new FakeProvider([]), ollama: new FakeProvider(["a", "b", "c", "d", "e"]) }, fallback: { provider: "ollama" } });
    for (const step of ["senaryo", "dogrulama", "dogrulama-3-tekrar", "dogrulama-rotus", "dogrulamax"]) await budget.generate(step, { provider: "openai", model: "gpt-4.1" }, "istem", { maxTokens: 3000 });
    const fell = fellBackChecks([...budget.ledger, { step: "dogrulama-2", provider: "openai", model: "gpt-4.1", ceilingUsd: 0.01, costUsd: 0.01, reason: "WITHIN_RESERVED_CAP" }]);
    assert.deepEqual(fell.gate.map((e) => e.step), ["dogrulama", "dogrulama-3-tekrar"], "the history gate's checks; a paid one and the script itself are not");
    assert.deepEqual(fell.other.map((e) => e.step), ["dogrulama-rotus"]);
    assert.deepEqual(fellBackChecks([{ step: "dogrulama" }, {}]).gate, [], "a ledger read from maliyet.json may hold anything");
    // Every paid step of the production adds to the video's maliyet.json, the script step and the chief included (the
    // script step's repair retries each got a fresh cap and wrote only their own spend).
    const producer = readFileSync(path.join(process.cwd(), "scripts", "atolye-v3.ts"), "utf8");
    const writes = [...producer.matchAll(/writeJson\(f\("maliyet\.json"\), \{([^\n]*)\}\)/g)].map((m) => m[1]!);
    assert.ok(writes.length >= 5, `${writes.length} maliyet.json writes`);
    for (const w of writes) assert.match(w, /toplamUsd: \w+\.toplamUsd \+ [\w.]+\.spentUsd, adimlar: \[\.\.\.\w+\.adimlar, /, w);
    assert.ok(!/scriptBudget\(paths, (capUsd|0\.05)\)/.test(producer), "no paid step starts from the whole cap");
  });

  await scenario("C without a fallback the over-cap call stops the run before spending", async () => {
    const openai = new FakeProvider(["pahalı"]);
    const budget = new V3Budget({ capUsd: 0.01, providers: { openai } });
    await assert.rejects(budget.generate("senaryo", { provider: "openai", model: "gpt-4.1" }, "istem", { maxTokens: 3000 }), (e: unknown) => e instanceof V3BudgetError && e.code === "V3_BUDGET_EXCEEDED" && e.name === "V3BudgetError");
    assert.equal(openai.calls.length, 0);
  });

  await scenario("C5 no paid script round is spent where it cannot help (owner, 21 Nov 2026: \"bir daha boşu boşuna harcanan birşey istemiyorum\")", async () => {
    // 1) Field-room slips by rule: a label cut, a number moved to its bound; a spoken line, a lookup key and a line index never.
    const ep = { a: [{ ad: "x".repeat(50), sayi: "15,000 killed, 6,000 captured", metin: "y".repeat(300), wiki: "w".repeat(200), genislik_km: 1, satir: 99 }] };
    const fixes = fixFieldLimits(ep, [
      { code: "ALAN_UZUN", path: "$.a[0].ad", message: "en fazla 40 karakter" },
      { code: "ALAN_UZUN", path: "$.a[0].sayi", message: "en fazla 24 karakter" },
      { code: "ALAN_UZUN", path: "$.a[0].metin", message: "en fazla 240 karakter" },
      { code: "ALAN_UZUN", path: "$.a[0].wiki", message: "en fazla 120 karakter" },
      { code: "ALAN_SAYI", path: "$.a[0].genislik_km", message: "3..40000 arası sayı bekleniyor" },
      { code: "ALAN_SAYI", path: "$.a[0].satir", message: "0..5 arası sayı bekleniyor" },
    ]);
    assert.equal(fixes.length, 3, fixes.join(" | "));
    assert.deepEqual([ep.a[0]!.ad.length <= 40, ep.a[0]!.sayi, ep.a[0]!.metin.length, ep.a[0]!.wiki.length, ep.a[0]!.genislik_km, ep.a[0]!.satir], [true, "15,000 killed", 300, 200, 3, 99]);
    // 2) A repair round that fixed nothing is the last: the same unusable draft is not paid for three times.
    const broken = JSON.parse(validJson());
    delete broken.sahneler[0].mekan;
    const same = new FakeProvider([JSON.stringify(broken), JSON.stringify(broken), JSON.stringify(broken), JSON.stringify(broken)]);
    const b1 = new V3Budget({ providers: { openai: same } });
    const logs1: string[] = [];
    await assert.rejects(writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: b1, log: (m) => logs1.push(m) }), (e: unknown) => e instanceof ScriptError && e.code === "V3_SCRIPT_INVALID");
    assert.equal(b1.ledger.map((e) => e.step).join(","), "senaryo,onarim-1");
    assert.ok(logs1.some((m) => /onarım turu 1 ilerlemedi .* başka onarım turu ödenmedi/.test(m)), logs1.join("\n"));
    // 3) A dropped length round is tried once more, told why; a second drop ends the rounds.
    const flat = new FakeProvider([validJson(), validJson(), validJson(), validJson(), JSON.stringify({ iddialar: [] })]);
    const b2 = new V3Budget({ providers: { openai: flat } });
    const logs2: string[] = [];
    await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 50, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: b2, log: (m) => logs2.push(m), maxRepairs: 0 });
    assert.equal(b2.ledger.filter((e) => e.step.startsWith("uzunluk-")).length, MAX_LENGTH_DROPS);
    assert.ok(flat.calls[2]!.prompt.includes("your previous revision was not used because it came back with 21 spoken words"), "the retry is told why");
    assert.ok(logs2.some((m) => m.includes("2 uzunluk turu kullanılmadı — başka uzunluk turu ödenmedi")), logs2.join("\n"));
    // 4) A pass that cannot finish is not begun: no call at all when the draft and one rewrite do not fit what is left.
    const none = new FakeProvider([validJson()]);
    const b3 = new V3Budget({ capUsd: 0.12, providers: { openai: none } });
    await assert.rejects(writeScript({ brief: { konu: "x", donem: "217 BC", hedefSureSn: 180, ton: "mizahi", dil: "en" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: b3 }), (e: unknown) => e instanceof V3BudgetError && e.code === "V3_BUDGET_EXCEEDED" && /senaryo geçişi/.test(e.message));
    assert.deepEqual([none.calls.length, b3.spentUsd], [0, 0]);
  });

  await scenario("C4 an empty OpenAI account stops the topic step as credit, not as a topic Wikipedia lacks (Lake Trasimene Short, 21 Nov 2026)", () => {
    const producer = readFileSync(path.join(process.cwd(), "scripts", "atolye-v3.ts"), "utf8");
    const call = producer.slice(producer.indexOf("topic = await resolveTopic("), producer.indexOf("konu çözümü yapılamadı"));
    assert.match(call, /insufficient_quota\|credit_balance_exhausted\|billing_hard_limit[^\n]*throw e/, "the catch rethrows an empty account");
    assert.equal(knownRemedy({ step: "senaryo", error: "OpenAI request failed: 429 insufficient_quota credit_balance_exhausted", attempt: 1, optional: false, env: {} })?.neden.includes("kredi"), true);
  });

  await scenario("C3 a too-long strength label or summary is cut by the normalizer, never by paid repair rounds (Lake Trasimene Short, 21 Nov 2026: six rounds lost to them)", async () => {
    assert.equal(shortStrengthLabel("15,000 killed, 6,000 captured"), "15,000 killed");
    assert.equal(shortStrengthLabel("about 50,000 (Livy) or more"), "about 50,000");
    assert.equal(shortStrengthLabel("1,500 lost"), "1,500 lost");
    assert.ok(shortStrengthLabel("approximately 25,000 legionaries and allies").length <= 24);
    assert.equal(clipSummary(`${"A".repeat(200)}. ${"B".repeat(150)}.`, 300), `${"A".repeat(200)}.`);
    assert.ok(clipSummary("word ".repeat(80), 300).length <= 300);
    const draft = JSON.parse(validJson()) as Record<string, unknown> & { sahneler: Record<string, unknown>[] };
    draft.konu = `Hannibal ambushes the consul Flaminius on the north shore of Lake Trasimene. ${"The Romans march into the mist and are trapped between the hills and the lake. ".repeat(4)}`;
    const norm = normalizeDraft({ ...draft, sahneler: [{ ...draft.sahneler[0], harita: { guc: [{ satir: 0, taraflar: [{ ad: "A", renk: "#111111", sayi: "1,500 lost" }, { ad: "B", renk: "#222222", sayi: "15,000 killed, 6,000 captured" }] }] }, bilgi_kartlari: [{ tur: "guc", satir: 0, taraflar: [{ ad: "A", renk: "#111111", sayi: "50,000 men of Hannibal's army" }, { ad: "B", renk: "#222222", sayi: "25,000" }] }] }] }, CATALOG);
    const v = norm.value as { konu: string; sahneler: { harita: { guc: { taraflar: { sayi: string }[] }[] }; bilgi_kartlari: { taraflar: { sayi: string }[] }[] }[] };
    assert.ok(v.konu.length <= 300 && v.konu.endsWith("."), v.konu);
    assert.equal(v.sahneler[0]!.harita.guc[0]!.taraflar[1]!.sayi, "15,000 killed");
    assert.equal(v.sahneler[0]!.bilgi_kartlari[0]!.taraflar[0]!.sayi, "50,000 men of Hannibal's");
    assert.equal(norm.fixes.filter((f) => /sayi|konu/.test(f)).length, 3);
    // Through writeScript: a draft whose only slip is its summary needs no repair round.
    const writer = new FakeProvider([JSON.stringify({ ...JSON.parse(validJson()), konu: draft.konu }), JSON.stringify({ iddialar: [] })]);
    const b = new V3Budget({ providers: { openai: writer } });
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: b });
    assert.equal(out.repairs, 0);
    assert.equal(b.ledger.map((e) => e.step).join(","), "senaryo,dogrulama");
  });

  await scenario("C2 the writer stops at the cap instead of writing on the local model, and a round rewriting a big script gets room for it (Lake Trasimene Short, 21 Nov 2026)", async () => {
    // noFallback: the same over-cap call that B sends to the free model stops here.
    const openai = new FakeProvider(["pahalı"]);
    const ollama = new FakeProvider(["yerel"]);
    const budget = new V3Budget({ capUsd: 0.01, providers: { openai, ollama }, fallback: { provider: "ollama" } });
    await assert.rejects(budget.generate("senaryo", { provider: "openai", model: "gpt-4.1" }, "istem", { maxTokens: 3000, noFallback: true }), (e: unknown) => e instanceof V3BudgetError && e.code === "V3_BUDGET_EXCEEDED");
    assert.deepEqual([openai.calls.length, ollama.calls.length], [0, 0]);
    // writeScript asks it for its own calls; the flag never reaches the provider's request.
    const tight = new V3Budget({ capUsd: 0.01, providers: { openai: new FakeProvider([]), ollama: new FakeProvider([validJson()]) }, fallback: { provider: "ollama" } });
    await assert.rejects(writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: tight }), (e: unknown) => e instanceof V3BudgetError && e.code === "V3_BUDGET_EXCEEDED");
    // Room: never below the first draft's, the rewritten script's ~2 characters a token × 1.35, at most 16,000.
    const brief = { konu: "x", donem: "217 BC", hedefSureSn: 180, ton: "mizahi", dil: "en" } as const;
    assert.equal(rewriteMaxTokens(brief, "{}"), writerMaxTokens(brief));
    assert.equal(rewriteMaxTokens(brief, "x".repeat(20_000)), 13_500, "the Trasimene script's 21,000 characters no longer fit 11,780");
    assert.equal(rewriteMaxTokens(brief, "x".repeat(60_000)), 16_000);
    // A repair round of a long cut draft is asked with that room; the first draft keeps its own.
    const writer = new FakeProvider([`{"id":"${"a".repeat(30_000)}`, validJson(), JSON.stringify({ iddialar: [] })]);
    const b3 = new V3Budget({ providers: { openai: writer } });
    await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: b3 });
    assert.equal(b3.ledger.map((e) => e.step).join(","), "senaryo,onarim-1,dogrulama");
    assert.deepEqual(writer.calls.slice(0, 2).map((c) => c.options?.maxTokens), [5_000, 16_000]);
    assert.ok(writer.calls.every((c) => !("noFallback" in (c.options ?? {}))));
  });

  await scenario("D a model missing from the price table is never called", async () => {
    const openai = new FakeProvider(["?"]);
    const budget = new V3Budget({ providers: { openai } });
    await assert.rejects(budget.generate("senaryo", { provider: "openai", model: "gpt-9-turbo" }, "istem", { maxTokens: 100 }), (e: unknown) => e instanceof V3BudgetError && e.code === "V3_BUDGET_UNKNOWN_PRICE");
    assert.equal(openai.calls.length, 0);
  });

  await scenario("E JSON is found inside fences and chatter, braces inside strings do not confuse it", () => {
    assert.deepEqual(extractJson('İşte:\n```json\n{"a":"{x}","b":[1,{"c":2}]}\n```\nbitti'), { a: "{x}", b: [1, { c: 2 }] });
    assert.throws(() => extractJson('{"a": 1, "b": '), (e: unknown) => e instanceof ScriptError && e.code === "V3_SCRIPT_JSON_CUT");
    assert.throws(() => extractJson("yok"), (e: unknown) => e instanceof ScriptError && e.code === "V3_SCRIPT_NO_JSON");
  });

  await scenario("F write → repair → fact-check: a wrong line is corrected, a disputed one hedged, an unsupported one reported", async () => {
    const broken = JSON.parse(validJson());
    delete broken.sahneler[0].mekan;
    const check = JSON.stringify({
      iddialar: [
        { sahne: "s1-kanca", satir: 1, karar: "yanlis", gerekce: "yaz sonu", yeni_metin: "Hisar 1452 Ağustosunda tamamlandı.", dayanak: "Rumeli Hisarı Ağustos 1452'de tamamlandı" },
        { sahne: "s2-divan", satir: 2, karar: "tartismali", yeni_metin: "Rivayete göre kule ustaları kırk gün çalıştı." },
        { sahne: "s1-kanca", satir: 0, karar: "kaynaksiz", kaynak_onerisi: "Runciman 1965" },
        { sahne: "s9", satir: 0, karar: "yanlis", yeni_metin: "x" },
      ],
      genel_not: "kostümler uygun",
    });
    // A 14 s brief (a Short: its words aim at 85% of it) fits the fixture's 21 words, so no revision round runs here
    // (see L and M for those).
    const openai = new FakeProvider([JSON.stringify(broken), validJson(), check, JSON.stringify({ iliski: "celisir", neden: "x" })]);
    const budget = new V3Budget({ providers: { openai } });
    const out = await writeScript({ brief: { konu: "Rumeli Hisarı Ağustos 1452'de tamamlandı", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget });
    assert.equal(out.repairs, 1);
    assert.equal(out.lengthRounds, 0);
    assert.ok(openai.calls[1]!.prompt.includes("mekan"), "onarım istemi hatayı söylemeli");
    assert.equal(out.validation.ok, true);
    assert.equal(out.episode.sahneler[0]!.satirlar[1]!.metin, "Hisar 1452 Ağustosunda tamamlandı.");
    assert.equal(out.episode.sahneler[1]!.satirlar[2]!.rivayet, true);
    assert.equal(out.factCheck.uygulanan, 2);
    assert.deepEqual(out.factCheck.iddialar.map((c) => c.sonuc), ["duzeltildi", "rivayet_eklendi", "rapor", "bulunamadi"]);
    assert.equal(budget.ledger.map((e) => e.step).join(","), "senaryo,onarim-1,dogrulama,dogrulama-dayanak");
    assert.ok(budget.spentUsd > 0 && budget.spentUsd < 1);
  });

  await scenario("G an unreadable fact-check answer marks the episode unchecked instead of passing it", async () => {
    const openai = new FakeProvider([validJson(), "üzgünüm, yapamam", '{"iddialar": [{"sahne": "s1-kanca", "satir": 1, "kar']);
    const budget = new V3Budget({ providers: { openai } });
    const logged: string[] = [];
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget, log: (s) => logged.push(s) });
    assert.equal(out.factCheck.durum, "okunamadi");
    assert.equal(out.validation.ok, true);
    // 13 Nov 2026 audit: an unreadable answer is asked once more, with room for a long script's claims.
    assert.equal(budget.ledger.map((e) => e.step).join(","), "senaryo,dogrulama,dogrulama-tekrar");
    assert.deepEqual(openai.calls.slice(1).map((c) => c.options?.maxTokens), [3_000, FACT_CHECK_RETRY_MAX_TOKENS]);
    assert.equal(openai.calls[2]!.prompt, openai.calls[1]!.prompt, "the same question, asked again");
    assert.ok(logged.some((l) => /tarih doğrulamasının yanıtı okunamadı/.test(l)));
    // The second look reads: the episode is checked after all.
    const again = new FakeProvider([validJson(), '{"iddialar": [{"sahne": "s1-kanca", "satir": 1, "kar', JSON.stringify({ iddialar: [] })]);
    const b2 = new V3Budget({ providers: { openai: again } });
    const ok = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: b2 });
    assert.equal(ok.factCheck.durum, "tamam");
    assert.equal(b2.ledger.map((e) => e.step).join(","), "senaryo,dogrulama,dogrulama-tekrar");
  });

  await scenario("G1 a land unit standing in the water is asked off it in the repair round when the land test is given (owner, 20 Nov 2026, the Lake Trasimene Short), and the writer is taught fog, \"suya\" and the ambush's map", async () => {
    const wet = episode() as unknown as { sahneler: Record<string, unknown>[] };
    wet.sahneler[0] = {
      ...wet.sahneler[0],
      mekan: "Close map: the Bosphorus shore",
      harita: {
        merkez: [29.05, 41.08],
        genislik_km: 16,
        birlikler: [
          { taraf: "Ottomans", ad: "Janissaries", tur: "piyade", renk: "#c0392b", amblem: "hilal", sayi: 4, yerler: [{ satir: 0, kume: [29.05, 41.1] }, { satir: 1, kume: [29.05, 40.9] }] },
          { taraf: "Byzantines", ad: "Garrison", tur: "piyade", renk: "#6a3d8f", amblem: "kartal", sayi: 3, yerler: [{ satir: 0, kume: [29.07, 41.1] }] },
        ],
      },
    };
    const draft = JSON.stringify(wet);
    // North of 41°N is land, south of it the sea.
    const onLand = (p: readonly [number, number]) => p[1] > 41;
    const run = async (land?: typeof onLand) => {
      const openai = new FakeProvider([draft, draft, JSON.stringify({ iddialar: [] })]);
      await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai } }), maxRepairs: 1, ...(land ? { onLand: land } : {}) });
      return openai.calls.map((c) => c.prompt);
    };
    const asked = await run(onLand);
    assert.ok(asked[1]?.includes('"Janissaries" stands in the water on line 1') && asked[1].includes('"suya": true'), asked[1]?.slice(0, 400));
    assert.ok(!(await run()).some((p) => p.includes("stands in the water")), "no land test: not asked");
    const prompt = writingPrompt({ konu: "Lake Trasimene", donem: "MÖ 217", hedefSureSn: 150, ton: "mizahi", dil: "en" }, CATALOG);
    for (const want of ["AN AMBUSH'S CLOSE MAP", "ONE LONG THIN COLUMN", "BLOCKED by a unit across the road", '"sis": {"satir"', '"suya": true', "Never fog for mood alone"]) assert.ok(prompt.includes(want), want);
  });

  await scenario("G2 an unchecked script still has the order compared fact by fact (the history gate is not skipped)", async () => {
    const order = "Rumeli Hisarı (1452): II. Mehmed Boğazkesen'i dört ayda yaptırır; Çandarlı Halil Paşa savaşa karşı çıkar, Zağanos Paşa savaşı ister; hisar Ağustos 1452'de biter ve Bizans'ın Karadeniz yolu kesilir.";
    const swapped = JSON.parse(validJson());
    swapped.sahneler[0].satirlar[0].metin = "Zağanos Paşa hisarı dört ayda bitirir.";
    const fidelity = JSON.stringify({ olgular: [{ olgu: "II. Mehmed Boğazkesen'i dört ayda yaptırır", sahne: "s1-kanca", satir: 0, karar: "celisir", gerekce: "hisarı yaptıran Mehmed", yeni_metin: "Mehmed hisarı dört ayda bitirtir." }] });
    const openai = new FakeProvider([JSON.stringify(swapped), "???", "!!!", fidelity]);
    const budget = new V3Budget({ providers: { openai } });
    const out = await writeScript({ brief: { konu: order, donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget });
    assert.equal(budget.ledger.map((e) => e.step).join(","), "senaryo,dogrulama,dogrulama-tekrar,dogrulama-siparis");
    assert.equal(out.factCheck.durum, "okunamadi", "still unchecked: QC raises it");
    assert.equal(out.episode.sahneler[0]!.satirlar[0]!.metin, "Mehmed hisarı dört ayda bitirtir.", "the order's deed back to Mehmed");
    assert.equal(out.factCheck.uygulanan, 1);
  });

  await scenario("H a correction too long for a line is reported, not written", () => {
    const res = applyFactCheck(episode(), [{ sahne: "s1-kanca", satir: 0, karar: "yanlis", yeni_metin: "a".repeat(300) }]);
    assert.equal(res.applied, 0);
    assert.equal(res.claims[0]!.sonuc, "gecersiz_metin");
  });

  // The history gate (owner, 9 Nov 2026, after the Cannae Short was stopped for swapped deeds: "evet durdur ve bu
  // durdurmayı sonraki videolar için sisteme ekle").
  const ORDER = "Rumeli Hisarı (1452): II. Mehmed Boğazkesen'i dört ayda yaptırır; Çandarlı Halil Paşa savaşa karşı çıkar, Zağanos Paşa savaşı ister; hisar Ağustos 1452'de biter ve Bizans'ın Karadeniz yolu kesilir.";
  const gateBrief = { konu: ORDER, donem: "1452", hedefSureSn: 14, ton: "mizahi" as const, dil: "tr" as const };
  const gateModels = { writer: { provider: "openai" as const, model: "gpt-4.1" }, checker: { provider: "openai" as const, model: "gpt-4.1" } };

  await scenario("H2 the order is compared fact by fact: a deed given back to its person is applied, a rewritten joke is not", async () => {
    const swapped = JSON.parse(validJson());
    swapped.sahneler[0].satirlar[0].metin = "Zağanos Paşa hisarı dört ayda bitirir.";
    const fidelity = JSON.stringify({ olgular: [
      { olgu: "II. Mehmed Boğazkesen'i dört ayda yaptırır", sahne: "s1-kanca", satir: 0, karar: "celisir", gerekce: "hisarı yaptıran Mehmed", yeni_metin: "Mehmed hisarı dört ayda bitirtir." },
      { olgu: "Çandarlı Halil Paşa savaşa karşı çıkar", sahne: "s2-divan", satir: 1, karar: "celisir", yeni_metin: "Sultanım, bu iş olmaz." },
      { olgu: "hisar Ağustos 1452'de biter", sahne: "s1-kanca", satir: 1, karar: "ayni" },
    ] });
    const openai = new FakeProvider([JSON.stringify(swapped), JSON.stringify({ iddialar: [] }), fidelity]);
    const budget = new V3Budget({ providers: { openai } });
    const out = await writeScript({ brief: gateBrief, catalog: CATALOG, ...gateModels, budget });
    assert.equal(out.episode.sahneler[0]!.satirlar[0]!.metin, "Mehmed hisarı dört ayda bitirtir.", "the deed back to Mehmed");
    assert.equal(out.episode.sahneler[1]!.satirlar[1]!.metin, "Sultanım, Bizans buna kızar.", "Halil's joke keeps its words");
    assert.equal(budget.ledger.map((e) => e.step).join(","), "senaryo,dogrulama,dogrulama-siparis");
    assert.deepEqual(out.factCheck.iddialar.map((c) => [c.denetim, c.sonuc]), [["siparis", "duzeltildi"]]);
    assert.ok(openai.calls[1]!.prompt.includes("THE OWNER'S ORDER") && openai.calls[1]!.prompt.includes(ORDER), "the fact check reads the order");
    assert.ok(openai.calls[2]!.prompt.includes('s2-divan #1 Çandarlı Halil [invented wording]: "Sultanım, Bizans buna kızar."'), openai.calls[2]!.prompt.slice(0, 600));
    // A bare topic has no facts to compare: no fidelity call.
    const bare = new FakeProvider([validJson(), JSON.stringify({ iddialar: [] })]);
    const b2 = new V3Budget({ providers: { openai: bare } });
    await writeScript({ brief: { ...gateBrief, konu: "Rumeli Hisarı" }, catalog: CATALOG, ...gateModels, budget: b2 });
    assert.equal(b2.ledger.map((e) => e.step).join(","), "senaryo,dogrulama");
    assert.equal(changesPerson("Maharbal's cavalry closes the rear.", "Hasdrubal's cavalry hits the Roman rear.", knownNames("Hasdrubal's cavalry hits the Roman rear; Maharbal speaks", [{ ad: "Maharbal" }])), true, "the Cannae swap");
    assert.equal(changesPerson("Now that's what I call a group hug.", "The trap's shut—no Roman's getting out now.", knownNames("Hasdrubal's cavalry hits the Roman rear", [{ ad: "Maharbal" }])), false, "a rewritten joke names no other person");
  });

  await scenario("H3 a character's invented line told wrong is never patched alone; a sourced line may go to the one history gives it to, the bubble following", () => {
    // Cannae (9 Nov 2026): one-line corrections of the Hannibal–Maharbal exchange made it worse in two runs of six.
    const kept = applyFactCheck(episode(), [{ sahne: "s2-divan", satir: 1, karar: "yanlis", yeni_metin: "Zağanos Paşa: Sultanım, hemen saldıralım!" }]);
    assert.equal(kept.claims[0]!.sonuc, "sahne");
    assert.equal(kept.episode.sahneler[1]!.satirlar[1]!.metin, "Sultanım, Bizans buna kızar.", "the exchange is left to a new draft");
    assert.deepEqual(unresolvedErrors(kept.claims).map((c) => c.sonuc), ["sahne"]);
    const sourced = () => {
      const ep = episode();
      for (const l of ep.sahneler[1]!.satirlar) delete (l as { kurgu?: boolean }).kurgu;
      return ep;
    };
    const ep = sourced();
    (ep.sahneler[1]!.satirlar[1] as { balon?: string }).balon = "Bizans kızar.";
    const res = applyFactCheck(ep, [{ sahne: "s2-divan", satir: 1, karar: "yanlis", yeni_metin: "Zağanos Paşa: \"Sultanım, hemen saldıralım!\"" }]);
    const line = res.episode.sahneler[1]!.satirlar[1]! as { karakter: string; metin: string; balon?: string };
    assert.deepEqual([line.karakter, line.metin, line.balon], ["zaganos", "Sultanım, hemen saldıralım!", "Sultanım, hemen saldıralım!"]);
    assert.equal(res.claims[0]!.karakter, "zaganos");
    const byId = applyFactCheck(sourced(), [{ sahne: "s2-divan", satir: 1, karar: "yanlis", karakter: "mehmed", yeni_metin: "Boğazı keseceğiz, Halil!" }]);
    assert.equal(byId.episode.sahneler[1]!.satirlar[1]!.karakter, "mehmed");
    assert.equal(validateEpisode(byId.episode).ok, true);
    // A correction calling its own speaker by name goes to the one its reason names (Cannae: "Hannibal, let's march
    // on Rome now!" had been written for Hannibal's own line).
    const self = applyFactCheck(sourced(), [{ sahne: "s2-divan", satir: 0, karar: "yanlis", gerekce: "boğazı kesmeyi Zağanos Paşa istedi, Mehmed değil", yeni_metin: "Mehmed, boğazı hemen keselim!" }]);
    assert.equal(self.episode.sahneler[1]!.satirlar[0]!.karakter, "zaganos");
    assert.equal(callsByName("So, Hannibal, let's march on Rome!", "Hannibal"), true);
    assert.equal(callsByName("Hannibal marches on Rome.", "Hannibal"), false, "a name in a sentence is not an address");
    assert.equal(callsByName("You know how to win, Varro.", "Gaius Terentius Varro"), true);
  });

  await scenario("H4 a wrong line the corrections cannot fix stops the script before any costume; a second look may fix it", async () => {
    // The order states the fact the corrections rest on (a correction without a `dayanak` is not applied, see H5).
    const told = "Rumeli Hisarı 1452 yazında dört ayda tamamlandı";
    const tooLong = JSON.stringify({ iddialar: [{ sahne: "s1-kanca", satir: 1, karar: "yanlis", gerekce: "hisar Ağustos'ta değil", yeni_metin: "a".repeat(300), dayanak: told }] });
    const contradicts = JSON.stringify({ iliski: "celisir", neden: "x" });
    const openai = new FakeProvider([validJson(), tooLong, contradicts, tooLong, contradicts]);
    const budget = new V3Budget({ providers: { openai } });
    await assert.rejects(writeScript({ brief: { ...gateBrief, konu: told }, catalog: CATALOG, ...gateModels, budget }), (e: unknown) => e instanceof ScriptError && e.code === "V3_SCRIPT_HISTORY" && /tarih hatası düzeltilemedi/.test(e.message) && /s1-kanca #1/.test(e.message) && e.reasons?.length === 1);
    assert.equal(budget.ledger.map((e) => e.step).join(","), "senaryo,dogrulama,dogrulama-dayanak,dogrulama-2,dogrulama-dayanak");
    const fixedSecond = JSON.stringify({ iddialar: [{ sahne: "s1-kanca", satir: 1, karar: "yanlis", yeni_metin: "Hisar 1452 yazında tamamlandı.", dayanak: `"${told}."` }] });
    const again = new FakeProvider([validJson(), tooLong, contradicts, fixedSecond, contradicts]);
    const out = await writeScript({ brief: { ...gateBrief, konu: told }, catalog: CATALOG, ...gateModels, budget: new V3Budget({ providers: { openai: again } }) });
    assert.equal(out.episode.sahneler[0]!.satirlar[1]!.metin, "Hisar 1452 yazında tamamlandı.");
    assert.deepEqual(out.factCheck.iddialar.map((c) => c.sonuc), ["rapor", "duzeltildi"]);
    // A character's line told wrong stops at once, with who said what, for the next draft's writer.
    const exchange = new FakeProvider([validJson(), JSON.stringify({ iddialar: [{ sahne: "s2-divan", satir: 1, karar: "yanlis", gerekce: "savaşa karşı çıkan Halil'di; burada savaşı istiyor" }] })]);
    const b3 = new V3Budget({ providers: { openai: exchange } });
    await assert.rejects(writeScript({ brief: { ...gateBrief, konu: "Rumeli Hisarı" }, catalog: CATALOG, ...gateModels, budget: b3 }), (e: unknown) => e instanceof ScriptError && e.code === "V3_SCRIPT_HISTORY" && e.reasons?.[0] === "s2-divan #1 (Çandarlı Halil: \"Sultanım, Bizans buna kızar.\"): savaşa karşı çıkan Halil'di; burada savaşı istiyor");
    assert.equal(b3.ledger.map((e) => e.step).join(","), "senaryo,dogrulama", "no second look patches an exchange");
    assert.deepEqual(unresolvedErrors([{ sahne: "s9", satir: 0, karar: "yanlis", sonuc: "bulunamadi" }]), [], "the checker's slip of index never stops a video");
  });

  await scenario("H5 a correction only from the checker's memory is not applied (Gallipoli, 10 Nov 2026: 'I order you to die' moved to August); one a verified fact backs is", async () => {
    const bank = { kaynaklar: [], olgular: [{ metin: "Rumeli Hisarı was completed in the summer of 1452, in four months.", kaynak: "wikipedia-rumelihisari" }], alintilar: [{ metin: "x", kaynak: "wikipedia-rumelihisari", alinti: "The fortress was completed on 31 August 1452." }] };
    const memory = { sahne: "s1-kanca", satir: 1, karar: "yanlis" as const, gerekce: "it was said later, in August", yeni_metin: "Later, in August, the hisar is done." };
    const original = episode().sahneler[0]!.satirlar[1]!.metin;
    const res = applyFactCheck(episode(), [memory], { support: { bank, order: "Rumeli Hisarı" } });
    assert.equal(res.applied, 0);
    assert.equal(res.claims[0]!.sonuc, "dayanaksiz");
    assert.equal(res.episode.sahneler[0]!.satirlar[1]!.metin, original, "the written line stays");
    assert.deepEqual(unresolvedErrors(res.claims), [], "an unsupported claim is reported, never a stop");
    // A dayanak that is not in the bank (the checker's own sentence) or is only a few words is not a support.
    assert.equal(applyFactCheck(episode(), [{ ...memory, dayanak: "The order was given in August 1915 at Chunuk Bair." }], { support: { bank } }).claims[0]!.sonuc, "dayanaksiz");
    assert.equal(applyFactCheck(episode(), [{ ...memory, dayanak: "in four months" }], { support: { bank } }).claims[0]!.sonuc, "dayanaksiz");
    // Copied from a fact (with the "[source-id]" it was shown), from a research quote, or from the order: applied.
    for (const dayanak of ["- [wikipedia-rumelihisari] Rumeli Hisarı was completed in the summer of 1452, in four months.", "completed on 31 August 1452", "“Rumeli Hisarı 1452 yazında dört ayda tamamlandı”"]) {
      const ok = applyFactCheck(episode(), [{ ...memory, dayanak }], { support: { bank, order: "Rumeli Hisarı 1452 yazında dört ayda tamamlandı. Kısa bir video." } });
      assert.equal(ok.claims[0]!.sonuc, "duzeltildi", dayanak);
      assert.equal(ok.episode.sahneler[0]!.satirlar[1]!.metin, memory.yeni_metin);
    }
    assert.equal(correctionSupported(undefined, { bank }), false);
    // Order-fidelity claims rest on the order itself; callers without support (old ones, the council) keep the old way.
    assert.equal(applyFactCheck(episode(), [{ ...memory, denetim: "siparis" }], { support: { bank } }).claims[0]!.sonuc, "duzeltildi");
    assert.equal(applyFactCheck(episode(), [memory]).claims[0]!.sonuc, "duzeltildi");
    // In the script step: the unsupported correction is kept out and the video goes on.
    const openai = new FakeProvider([validJson(), JSON.stringify({ iddialar: [memory] })]);
    const budget = new V3Budget({ providers: { openai } });
    const out = await writeScript({ brief: { ...gateBrief, konu: "Rumeli Hisarı" }, catalog: CATALOG, ...gateModels, budget });
    assert.equal(out.episode.sahneler[0]!.satirlar[1]!.metin, original);
    assert.deepEqual(out.factCheck.iddialar.map((c) => c.sonuc), ["dayanaksiz"]);
    assert.equal(budget.ledger.map((e) => e.step).join(","), "senaryo,dogrulama", "no second look for an unsupported claim");
    assert.ok(factCheckPrompt("{}", "en").includes('"dayanak"'));
    // A real fact that says nothing on the line (Zanzibar, measured 11 Nov 2026: "the Glasgow was sunk" given to erase
    // "it fires back") is asked once more; only "celisir" lets the rewrite in, an unreadable answer does not.
    const real = { ...memory, dayanak: "Rumeli Hisarı was completed in the summer of 1452, in four months." };
    const ask = (answer: string) => {
      const fake = new FakeProvider([answer]);
      return { fake, run: confirmSupport(episode(), [real, memory], { bank }, { budget: new V3Budget({ providers: { openai: fake } }), checker: gateModels.checker }) };
    };
    for (const [answer, iliski, sonuc] of [[JSON.stringify({ iliski: "sessiz", neden: "the fact does not say" }), "sessiz", "dayanaksiz"], ["???", "okunamadi", "dayanaksiz"], [JSON.stringify({ iliski: "celisir" }), "celisir", "duzeltildi"]] as const) {
      const { fake, run } = ask(answer);
      const confirmed = await run;
      assert.equal(fake.calls.length, 1, "only the claim with a real fact is asked");
      assert.ok(fake.calls[0]!.prompt.includes(original) && fake.calls[0]!.prompt.includes(real.dayanak));
      assert.equal(confirmed[0]!.dayanak_iliskisi, iliski);
      assert.equal(confirmed[1]!.dayanak_iliskisi, undefined);
      assert.equal(applyFactCheck(episode(), confirmed, { support: { bank } }).claims[0]!.sonuc, sonuc);
    }
  });

  await scenario("I prompts carry the contract's values, the catalog and the language's own rules", () => {
    const tr = writingPrompt({ konu: "Fetih", donem: "1453", hedefSureSn: 90, ton: "mizahi", dil: "tr" }, CATALOG);
    for (const needle of ["yumruk_kaldir", "murekkep", "top_atisi", "paket ottoman-1453", "padisah-kavugu", "rivayete göre", `${wordBudget({ konu: "", donem: "", hedefSureSn: 90, ton: "mizahi", dil: "tr" })} konuşulan kelime`]) {
      assert.ok(tr.includes(needle), `tr istemde yok: ${needle}`);
    }
    const en = writingPrompt({ konu: "Fall of Rome", donem: "476", hedefSureSn: 240, ton: "epik", dil: "en" }, CATALOG);
    assert.ok(en.includes("American English") && en.includes("legend has it") && !en.includes("ANLATIM KURALLARI"));
    // The close battle's drawing is only as good as the writer's data (owner, 12 Nov 2026: "başka haritalarda konularda
    // yapabilsinler"): real kinds (only archers and guns shoot), each side's men in "etiket", the field's woods and
    // river, and a line after the losses.
    for (const needle of ["no other kind shoots", "number of\n    men in \"etiket\"", "\"arazi\"\n    woods, fields and hills", "never the losses on a scene's last line"]) assert.ok(en.includes(needle), `battle drawing rule missing: ${needle}`);
    assert.ok(factCheckPrompt("{}", "en").includes("legend has it"));
    // A Short (owner 2 Nov 2026; question first since 23 Nov 2026, after Knowledgia's Shorts): the question title read out
    // first over a map, one chain of events, one big number, the answer before the invitation; longer has none of it.
    const short = writingPrompt({ konu: "Kosovo", donem: "1389", hedefSureSn: 60, ton: "mizahi", dil: "en" }, CATALOG);
    assert.ok(short.includes("\"soru\":\"Why … ?\"") && short.includes("THE QUESTION") && /word for\s+word/.test(short) && short.includes("ONE BIG NUMBER") && short.includes("The first scene is a MAP scene"), short.slice(0, 400));
    assert.ok(!en.includes("\"soru\""), "a long video has no question title");
    assert.ok(short.includes("YOUTUBE SHORT") && short.includes("ONE clear chain") && short.includes("MAIN CHARACTER") && short.includes("Crowns & Doodles") && short.includes(`about ${wordBudget({ konu: "", donem: "", hedefSureSn: 60, ton: "mizahi", dil: "en" })} spoken words`), short.slice(0, 400));
    assert.ok(writingPrompt({ konu: "Kosova", donem: "1389", hedefSureSn: 45, ton: "mizahi", dil: "tr" }, CATALOG).includes("YOUTUBE SHORTS"));
    // A Short's shares (owner, 3 Nov 2026, after DFT Tarih's Shorts; ~90% since 23 Nov 2026, after Knowledgia's Shorts).
    assert.ok(short.includes("SHARES OF A SHORT") && short.includes("about 90% (85–95%) of the") && short.includes("3–5 scenes") && short.includes("as their\n  badges"), short.slice(0, 400));
    assert.ok(writingPrompt({ konu: "Kosova", donem: "1389", hedefSureSn: 45, ton: "mizahi", dil: "tr" }, CATALOG).includes("SHORT PAYLARI"));
    assert.ok(!en.includes("SHARES OF A SHORT"));
    assert.ok(!en.includes("YOUTUBE SHORT"), "a 4-minute video is a normal one");
    // Owner, 11 Nov 2026: a Short runs up to 3 minutes; its scene count grows with the length, still one event.
    const long = writingPrompt({ konu: "Taranto", donem: "1940", hedefSureSn: 180, ton: "epik", dil: "en" }, CATALOG);
    assert.ok(long.includes("YOUTUBE SHORT") && long.includes("7–12 scenes") && long.includes("3–5 visible characters") && long.includes("still one event") && !long.includes("3–5 scenes"), long.slice(0, 400));
    assert.ok(!short.includes("still one event") && short.includes("3 visible characters"));
    // Owner, 11 Nov 2026: real period pictures in the Shorts, as in the Gallipoli video — every map scene marks its line.
    assert.ok(long.includes("REAL PERIOD PICTURES") && long.includes("EVERY map scene marks one NARRATOR line") && !en.includes("REAL PERIOD PICTURES"), long.slice(0, 300));
    assert.ok(writingPrompt({ konu: "Taranto", donem: "1940", hedefSureSn: 180, ton: "mizahi", dil: "tr" }, CATALOG).includes("GERÇEK DÖNEM GÖRSELLERİ"));
  });

  await scenario("I11 antagonist humour rule (Mizah brain, 4 Dec 2026): written for a light tone, never for a serious or epic one, short or long", () => {
    for (const hedefSureSn of [60, 240]) {
      const light = writingPrompt({ konu: "Caligula", donem: "37", hedefSureSn, ton: "mizahi", dil: "en" }, CATALOG);
      assert.ok(light.includes(ANTAGONIST_HUMOUR_RULE), `light ${hedefSureSn}s prompt lacks the antagonist rule`);
      assert.ok(light.includes("never on victims, suffering or death tolls") && light.includes("none invented for the laugh"));
      for (const ton of ["ciddi", "epik"] as const) {
        const grave = writingPrompt({ konu: "Caligula", donem: "37", hedefSureSn, ton, dil: "en" }, CATALOG);
        assert.ok(!grave.includes(ANTAGONIST_HUMOUR_RULE) && !grave.includes("menacing and absurd"), `${ton} ${hedefSureSn}s prompt must not carry the antagonist rule`);
      }
    }
  });

  await scenario("I11b humour follows the tone (owner, 4 Dec 2026; a serious Iran war Short still joked on 27 Nov): mizahi keeps the comedy rule, epik is sparse and light, ciddi has none, in both languages, Short and long", () => {
    const quota = { en: "a punchline every", tr: "Her 20–40 saniyede bir espri" } as const;
    const banned = { en: ["running gags and callbacks", "visual gag", "The jokes come in", "Twenty? I've seen farmhands", "always to the funny ones", "or a punchline", "a gag, a hit, an entrance or a punchline", "funny but historically accurate"], tr: ["mizahi ama tarihsel olarak doğru", "Espri sonraki satırlara kalır", "Twenty? I've seen farmhands"] } as const;
    for (const dil of ["en", "tr"] as const) {
      for (const hedefSureSn of [60, 240]) {
        const at = (ton: "mizahi" | "epik" | "ciddi") => writingPrompt({ konu: "Iran war", donem: "2026", hedefSureSn, ton, dil }, CATALOG);
        const light = at("mizahi");
        const epic = at("epik");
        const grave = at("ciddi");
        const tag = `${dil} ${hedefSureSn}s`;
        assert.ok(light.includes(quota[dil]), `${tag} mizahi lost the comedy rule`);
        if (dil === "en") assert.ok(light.includes(ANTAGONIST_HUMOUR_RULE) && light.includes("funny but historically accurate") && light.includes("or a punchline"), `${tag} mizahi`);
        else assert.ok(light.includes("mizahi ama tarihsel olarak doğru") && light.includes("sıcak ve esprili"), `${tag} mizahi`);
        for (const [ton, text] of [["epik", epic], ["ciddi", grave]] as const) {
          assert.ok(!text.includes(quota[dil]), `${tag} ${ton} must have no punchline quota`);
          assert.ok(!text.includes(ANTAGONIST_HUMOUR_RULE), `${tag} ${ton} must not carry the antagonist rule`);
          for (const b of banned[dil]) assert.ok(!text.includes(b), `${tag} ${ton} still carries: ${b}`);
        }
        if (dil === "en") {
          assert.ok(epic.includes("Humour is sparse and light") && epic.includes("no joke quota, no running gags") && epic.includes("never over a dramatic moment"), `${tag} epik`);
          assert.ok(grave.includes("NO jokes, gags, punchlines, sarcasm or comic asides") && grave.includes("for laughs") && grave.includes("warm, sincere") && !grave.includes("warm, witty"), `${tag} ciddi`);
          assert.ok(!grave.includes("Humour is sparse"), `${tag} ciddi is not the epic rule`);
        } else {
          assert.ok(epic.includes("mizah seyrek ve hafiftir") && epic.includes("espri kotası"), `${tag} epik`);
          assert.ok(grave.includes("espri, şaka, ters köşe, iğneleme ya da komik yan cümle YOK") && grave.includes("asla güldürmek için değil") && grave.includes("sıcak ve içten") && !grave.includes("sıcak ve esprili"), `${tag} ciddi`);
          assert.ok(!grave.includes("mizah seyrek"), `${tag} ciddi is not the epic rule`);
        }
      }
    }
    // The length round and the per-scene asks only ask for a joke from a light script.
    assert.ok(lengthPrompt("{}", 10, 100).includes("one more joke") && lengthPrompt("{}", 10, 100, [], "mizahi").includes("one more joke"));
    for (const ton of ["ciddi", "epik"] as const) assert.ok(!lengthPrompt("{}", 10, 100, [], ton).includes("joke"), `${ton} length round`);
    assert.ok(sceneShortfalls({ ...episode(), ton: "mizahi" }, 400)[0]!.includes("a joke") && !sceneShortfalls({ ...episode(), ton: "ciddi" }, 400)[0]!.includes("joke"));
  });

  await scenario("I1b sentence condensation (Kurgu proposal, 7 Dec 2026): a too-long script is shortened by fusing fragments, never by dropping facts; an expand round does not carry it", () => {
    for (const ton of ["mizahi", "ciddi", "epik"] as const) {
      const shorten = lengthPrompt("{}", 200, 100, [], ton);
      assert.ok(shorten.includes("Shorten") && shorten.includes(CONDENSE_RULE) && shorten.includes("do not delete"), `${ton} shorten round asks to condense`);
      assert.ok(!lengthPrompt("{}", 10, 100, [], ton).includes("CONDENSE"), `${ton} expand round`);
    }
    assert.ok(CONDENSE_RULE.includes(String(LINE_MAX_WORDS)), "the rule keeps the one-idea-per-line limit");
    for (const dil of ["en", "tr"] as const) {
      const p = writingPrompt({ konu: "Fall of Rome", donem: "476", hedefSureSn: 600, ton: "ciddi", dil }, CATALOG);
      assert.ok(dil === "en" ? p.includes("fuse the fragments of one idea") : p.includes("tek fikrin parçalarını tek cümlede birleştir"), `${dil} writing prompt carries the rule`);
    }
  });

  await scenario("I2 retention beats (owner, 19 Nov 2026, from youtube-skills): a long video's cold open, promise, open question and re-hooks; a Short's callback; a greeting opening is warned", () => {
    const en = writingPrompt({ konu: "Fall of Rome", donem: "476", hedefSureSn: 1500, ton: "epik", dil: "en" }, CATALOG);
    for (const needle of ["Cold open", "never repeat or paraphrase the title as the hook", "one open question", "re-hook"]) assert.ok(en.includes(needle), `long rule missing: ${needle}`);
    const tr = writingPrompt({ konu: "Fetih", donem: "1453", hedefSureSn: 1500, ton: "mizahi", dil: "tr" }, CATALOG);
    assert.ok(tr.includes("Soğuk açılış") && tr.includes("yeniden kanca"), "tr long rule missing");
    // A Short keeps its own 2-second character hook and ends on the invitation: no long beats, a callback instead.
    const short = writingPrompt({ konu: "Kosovo", donem: "1389", hedefSureSn: 170, ton: "mizahi", dil: "en" }, CATALOG);
    assert.ok(!short.includes("Cold open") && short.includes("answers the question in one sentence") && short.indexOf("answers the question in one sentence") < short.indexOf("The VERY LAST line is spoken by the MAIN CHARACTER (the visible character with the most lines, on stage in the last\n  scene)"));
    assert.ok(writingPrompt({ konu: "Kosova", donem: "1389", hedefSureSn: 170, ton: "mizahi", dil: "tr" }, CATALOG).includes("Son, başa bağlanır"));
    for (const [line, hit] of [["Hello everyone, and welcome!", "hello"], ["Hi guys! Rome is about to fall.", "hi guys"], ["Welcome back to Crowns & Doodles.", "welcome"], ["In this video we look at Rome.", "in this video"], ["Today, we talk about Rome.", "today, we"], ["Let's talk about Rome.", "let's talk"], ["Before we begin, a word.", "before we begin"], ["Don't forget to subscribe!", "don't forget to subscribe"], ["Herkese merhaba!", "herkese merhaba"], ["Hoş geldiniz.", "hos geldiniz"], ["Bu videoda İstanbul'un fethini anlatacağız.", "bu videoda"], ["“Bugün sizlere bir kaleden bahsedeceğim.", "bugun sizlere"]] as const) assert.equal(throatClearingOpening(line), hit, line);
    for (const line of ["Hey! Who moved my cannon?", "Today, Constantinople fell.", "Welcoming no one, Mehmed rode on.", "Rome had one job.", "Bir kale dört ayda biter mi?", "Hiç kimse beklemiyordu."]) assert.equal(throatClearingOpening(line), undefined, line);
    // The validator warns (never fails) when the first spoken lines clear their throat; a later greeting is a character's.
    const ep = episode();
    assert.equal(validateEpisode(ep).warnings.some((w) => w.code === "ACILIS_SELAM"), false);
    const greeted = structuredClone(ep) as unknown as { sahneler: { satirlar: { metin: string }[] }[] };
    greeted.sahneler[0]!.satirlar[1]!.metin = "Bu videoda Rumeli Hisarı'nı anlatacağız.";
    greeted.sahneler[1]!.satirlar[0]!.metin = "Merhaba Halil!";
    const v = validateEpisode(greeted);
    assert.equal(v.ok, true, JSON.stringify(v.errors.slice(0, 2)));
    assert.deepEqual(v.warnings.filter((w) => w.code === "ACILIS_SELAM").map((w) => w.path), ["$.sahneler[0].satirlar[1]"]);
  });

  await scenario("I3 a Short's line after the hook (19 Nov 2026, organic retention: half the feed left on it): no date opener, at most 12 words — asked in the repair round, in the prompt, measured", async () => {
    // The eight Shorts made so far: every narrator line after the hook fails (date opener and/or too long).
    const real: [string, HookFollowFault[]][] = [
      ["Around 75 BC, Julius Caesar was kidnapped by Cilician pirates along the southern coast of Asia Minor.", ["uzun", "tarih"]],
      ["Sultan Khalid seized the palace after the old sultan died suddenly. The British wanted someone else.", ["uzun"]],
      ["Napoleon wakes to a soaked battlefield. His last big gamble, and it's already slippery.", ["uzun"]],
      ["On August 2nd, 216 BC, Rome fields its biggest army ever—eighty-six thousand men. Hannibal? Only fifty thousand.", ["uzun", "tarih"]],
      ["The night of November 11, 1940. Taranto, Italy: the heart of the Italian battle fleet.", ["uzun", "tarih"]],
      ["It’s 1:25 a.m. Two fleets have stumbled into each other at point-blank range.", ["uzun", "tarih"]],
      ["Baghdad, December 1638. The Ottomans have been pounding these walls for weeks. Sultan Murad IV is not a patient man.", ["uzun", "tarih"]],
      ["MÖ 216'da Roma en büyük ordusunu sahaya sürdü.", ["tarih"]],
    ];
    for (const [line, faults] of real) assert.deepEqual(hookFollowFaults(line), faults, line);
    for (const line of ["Rome just tripled its own ransom.", "Murad IV marches with 108,589 men.", "(grinning) Twenty talents? He asked for fifty.", "Kale dört ayda bitmezse Bizans gemileri geçer."]) assert.deepEqual(hookFollowFaults(line), [], line);
    assert.equal(dateOpener("Twenty-one slow biplanes take off. It is 1940."), undefined, "a date later in the line is fine");
    // Only the narrator's line after the hook is judged; a character answering the hook keeps the scene going.
    const ep = episode();
    assert.deepEqual(hookFollowLine(ep), { sahne: "s1-kanca", satir: 2, metin: "Hisar 1452 yazında tamamlandı.", anlatici: true });
    assert.match(hookFollowProblems(ep)[0]!, /^scene "s1-kanca" line 2, the narrator's line right after the hook, opens on a date or a time \("1452"\)[^]*HOOK FOLLOW-UP$/);
    const answered = { ...ep, sahneler: ep.sahneler.map((s, i) => (i === 0 ? { ...s, satirlar: [s.satirlar[0]!, { karakter: "halil", metin: "Around 75 BC, nobody built that fast, my Sultan!", duygu: "korkmus" as const, kurgu: true }] } : s)) };
    assert.deepEqual(hookFollowProblems(answered), []);
    // The prompt of a Short says it (both languages); a long video's does not.
    assert.ok(writingPrompt({ konu: "Cannae", donem: "216 BC", hedefSureSn: 60, ton: "mizahi", dil: "en" }, CATALOG).includes(`at stake in at most ${HOOK_FOLLOW_MAX_WORDS} words`));
    assert.ok(writingPrompt({ konu: "Kosova", donem: "1389", hedefSureSn: 60, ton: "mizahi", dil: "tr" }, CATALOG).includes("Kancadan hemen sonraki satır"));
    assert.ok(!writingPrompt({ konu: "Fall of Rome", donem: "476", hedefSureSn: 1500, ton: "epik", dil: "en" }, CATALOG).includes("The line right after the hook"));
    // Through the writer: a 50 s Short's repair round asks for it beside the map shares; the fixed line is kept.
    const longer = (follow: string) => {
      const x = JSON.parse(validJson());
      x.sahneler[0].satirlar[1].metin = follow;
      for (let i = 0; i < 6; i++) x.sahneler[1].satirlar.push({ karakter: "halil", metin: "Sultanım, bu iş hiç de kolay olmayacak gibi görünüyor.", duygu: "korkmus", kurgu: true });
      return JSON.stringify(x);
    };
    const fixedLine = "Bitmezse Bizans gemileri Boğaz'dan geçer.";
    const openai = new FakeProvider([longer("Hisar 1452 yazında, yalnızca dört ayda tamamlandı ve Boğaz'ın en dar yerine, Anadolu Hisarı'nın tam karşısına kuruldu."), longer(fixedLine), JSON.stringify({ iddialar: [] })]);
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 50, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai } }), maxRepairs: 1 });
    const ask = openai.calls[1]!.prompt;
    assert.ok(ask.includes("HOOK FOLLOW-UP") && ask.includes('("1452")') && ask.includes("has 17 words (at most 12)") && ask.includes("SHARES OF A SHORT"), ask.split("JSON:")[0]);
    assert.equal(out.episode.sahneler[0]!.satirlar[1]!.metin, fixedLine);
    // A Short under half a minute is not asked (as the map shares are not): the 12–25 s fixtures keep their rounds.
    const short = new FakeProvider([longer("Hisar 1452 yazında tamamlandı."), JSON.stringify({ iddialar: [] })]);
    await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 25, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai: short } }), maxRepairs: 1 });
    assert.ok(!short.calls.some((c) => c.prompt.includes("HOOK FOLLOW-UP")));
  });

  await scenario("I5 the Lake Trasimene Short's opening (owner, 23 Nov 2026: 73 views in 35 h): the joke hook, the 15-word line after it and the Alps backstory before the first action are measured, asked in every round and the long line is split without a word changed", async () => {
    // B. The hook's concrete anchor: a number, a name or a stake — never a joke.
    assert.equal(hookAnchor("Who needs fog machines when you have nature?"), undefined);
    assert.equal(hookAnchor("Who needs fog machines when you have nature?", ["Hannibal", "Rome"]), undefined);
    assert.deepEqual(hookAnchor("Thirty thousand Romans walk into this fog."), { tur: "sayi", kelime: "Thirty" });
    assert.deepEqual(hookAnchor("30,000 Romans walked into the fog. Almost none walked out."), { tur: "sayi", kelime: "30,000" });
    assert.deepEqual(hookAnchor("Hannibal never loses.", ["Hannibal"]), { tur: "ad", kelime: "Hannibal" });
    assert.deepEqual(hookAnchor("(smirking) Wait till Rome sees this."), { tur: "ad", kelime: "Rome" });
    assert.deepEqual(hookAnchor("Nobody walks out of this fog."), { tur: "tehlike", kelime: "nobody" });
    assert.deepEqual(hookAnchor("Otuz bin Romalı benim sisime yürüyor."), { tur: "sayi", kelime: "Otuz" });
    assert.deepEqual(hookAnchor("Bu sisten kimse sağ çıkamaz."), { tur: "tehlike", kelime: "kimse" });
    // Past Shorts' quips (Waterloo, Taranto, the second Constantinople) have none; a contraction is no stake ("won't").
    for (const joke of ["Nice weather for a stroll, eh?", "Who ordered all this mud?!", "Is that a biplane? At midnight?!", "Why won't this wall just explode already?", "Bu sis de nereden çıktı?", "Düşündüm de, olmaz mı?", "On your marks!"]) assert.equal(hookAnchor(joke), undefined, joke);
    assert.deepEqual(hookAnchor("Rome's last army walks in."), { tur: "tehlike", kelime: "last" });
    // The Trasimene opening as it went out: hook (Hannibal), the narrator's 15 words, the Alps and troop counts, then
    // only at Hannibal's next line something happens.
    const narrator = { id: "anlatici", ad: "Narrator", gorunur: false };
    const cast = [narrator, { id: "hannibal", ad: "Hannibal", gorunur: true }, { id: "flaminius", ad: "Gaius Flaminius", gorunur: true }];
    const follow = "Hannibal is about to spring history’s biggest ambush. The Romans are walking right into it.";
    const backstory = "Hannibal crossed the Alps with his army. By the time he reached Lake Trasimene, he had over 50,000 men. Rome sent Flaminius with 25,000 to stop him.";
    const trasimene = {
      oyuncu_kadrosu: cast,
      sahneler: [
        { id: "s1-hook", kamera: [{ satir: 2, tip: "zoom" }], bilgi_kartlari: [{ satir: 1 }], satirlar: [{ karakter: "hannibal", metin: "Who needs fog machines when you have nature?" }, { karakter: "anlatici", metin: follow }, { karakter: "flaminius", metin: "Fog? We march anyway." }] },
        { id: "s2-map-campaign", harita: { ordular: [{ satir: 0, yol_satir: 0 }], birlikler: [{ vurgu: [0, 1], yerler: [{ satir: 0 }, { satir: 1, hareket: "tut" }] }] }, satirlar: [{ karakter: "anlatici", metin: backstory }, { karakter: "hannibal", metin: "Let’s light up Etruria. Maybe the Romans will chase us." }] },
      ],
    };
    assert.match(hookAnchorProblems(trasimene)[0]!, /^scene "s1-hook" line 1, the hook "Who needs fog machines when you have nature\?", has no concrete anchor[^]*HOOK ANCHOR$/);
    assert.match(hookFollowProblems(trasimene)[0]!, /has 15 words \(at most 12\)[^]*HOOK FOLLOW-UP$/);
    assert.deepEqual(backstoryPhrases(backstory), ["crossed", "sent", "50,000 men", "by the time"]);
    assert.deepEqual(backstoryPhrases("Mehmed Edirne'den yola çıktı ve 30 bin askerle Boğaz'a vardı."), ["yola cikti", "bin askerle"]);
    assert.deepEqual(backstoryPhrases("The Romans march into the fog."), []);
    // The first action: a visible character's line (a clash of words) on line 3 of s1 — the Alps line is after it here.
    assert.deepEqual(openingBeforeAction(trasimene)?.arkaPlan, [], "Flaminius answers in s1: the first action comes first");
    const asWent = { ...trasimene, sahneler: [{ ...trasimene.sahneler[0]!, satirlar: trasimene.sahneler[0]!.satirlar.slice(0, 2) }, trasimene.sahneler[1]!] };
    // Hannibal's line on the map is a badge's quip, not an action (27 Nov 2026): as it went out, nothing ever acts.
    assert.equal(openingBeforeAction(asWent), undefined);
    assert.match(backstoryProblems(asWent)[0]!, /^background told before the first action — scene "s2-map-campaign" line 1 \("Hannibal crossed the Alps[^]*crossed, sent, 50,000 men, by the time\); no line of the Short shows an action on screen \(only badges speak; at most 24 spoken words before one, on screen by ~8 s\)[^]*a badge's quip is not the action[^]*BACKSTORY FIRST$/);
    // A unit's charge on the map line is the first action too; a stand ("tut") or a march route is not.
    const charged = { ...asWent, sahneler: [asWent.sahneler[0]!, { ...asWent.sahneler[1]!, satirlar: [{ karakter: "anlatici", metin: "Hannibal's cavalry charges out of the fog." }, ...asWent.sahneler[1]!.satirlar], harita: { birlikler: [{ yerler: [{ satir: 0, hareket: "hucum" }] }] } }] };
    assert.deepEqual(backstoryProblems(charged), []);
    // C1. The last resort: the 15 words split at the sentence break, nothing added; the scene's indexes move with it.
    const split = splitHookFollow(asWent as never as Episode);
    const s1 = split.episode.sahneler[0]! as unknown as { satirlar: { metin: string; karakter: string }[]; kamera: { satir: number }[]; bilgi_kartlari: { satir: number }[] };
    assert.deepEqual(s1.satirlar.map((l) => [l.karakter, l.metin]), [["hannibal", "Who needs fog machines when you have nature?"], ["anlatici", "Hannibal is about to spring history’s biggest ambush."], ["anlatici", "The Romans are walking right into it."]]);
    assert.match(split.fix!, /15 kelimeydi — cümle sınırından ikiye bölündü \(8 \+ 7 kelime, söz eklenmedi\)/);
    assert.deepEqual(hookFollowProblems(split.episode), []);
    const withRefs = splitHookFollow(trasimene as never as Episode).episode.sahneler[0]! as unknown as { kamera: { satir: number }[]; bilgi_kartlari: { satir: number }[]; satirlar: unknown[] };
    assert.deepEqual([withRefs.kamera[0]!.satir, withRefs.bilgi_kartlari[0]!.satir, withRefs.satirlar.length], [3, 1, 4], "a cue on a later line moves down, one on the split line stays");
    const mapSplit = splitHookFollow({ oyuncu_kadrosu: cast, sahneler: [{ id: "a", satirlar: [{ karakter: "hannibal", metin: "Thirty thousand Romans." }] }, { id: "m", harita: { birlikler: [{ vurgu: [0, 1], yerler: [{ satir: 0 }, { satir: 1 }] }], kamera: [{ satir: 1 }] }, satirlar: [{ karakter: "anlatici", metin: follow }, { karakter: "anlatici", metin: "Then the trap." }] }] } as never as Episode).episode.sahneler[1]! as unknown as { harita: { birlikler: { vurgu: number[]; yerler: { satir: number }[] }[]; kamera: { satir: number }[] } };
    assert.deepEqual([mapSplit.harita.birlikler[0]!.vurgu, mapSplit.harita.birlikler[0]!.yerler.map((y) => y.satir), mapSplit.harita.kamera[0]!.satir], [[0, 1, 2], [0, 2], 2]);
    // One long sentence, or stage directions: nothing safe to split, the line stays.
    const one = "Hisar 1452 yazında, yalnızca dört ayda tamamlandı ve Boğaz'ın en dar yerine, Anadolu Hisarı'nın tam karşısına kuruldu.";
    const ep = episode();
    const long = { ...ep, sahneler: ep.sahneler.map((s, i) => (i === 0 ? { ...s, satirlar: [s.satirlar[0]!, { ...s.satirlar[1]!, metin: one }] } : s)) };
    assert.equal(splitHookFollow(long).fix, undefined);
    const directed = { ...asWent, sahneler: [{ ...asWent.sahneler[0]!, satirlar: [asWent.sahneler[0]!.satirlar[0]!, { karakter: "anlatici", metin: `(grim) ${follow}` }] }, asWent.sahneler[1]!] };
    assert.equal(splitHookFollow(directed as never as Episode).fix, undefined);

    // Through the writer (90 s, the new default): the draft is unusable AND opens like Trasimene. Until 23 Nov 2026 the
    // round spent on its errors was not told about the opening, the length rounds never were, and the long line stayed.
    const trasimeneDraft = (fixedHook: boolean) => {
      const x = JSON.parse(validJson());
      // Since 23 Nov 2026 a Short opens on its question title, read out by the narrator (QuestionTitle).
      if (fixedHook) x.soru = "Why Did Thirty Thousand Romans Walk Into the Fog?";
      x.sahneler[0].satirlar = [
        fixedHook ? { karakter: "anlatici", metin: "Why did thirty thousand Romans walk into the fog?", duygu: "notr", kaynak: ["avunduk-2008"] } : { karakter: "mehmed", metin: "Who needs fog machines when you have nature?", duygu: "kararli", jest: "isaret_et", kurgu: true },
        { karakter: "anlatici", metin: follow, duygu: "notr", kaynak: ["avunduk-2008"] },
      ];
      if (!fixedHook) x.sahneler[1].satirlar.unshift({ karakter: "anlatici", metin: backstory, duygu: "notr", kaynak: ["avunduk-2008"] });
      return x;
    };
    const broken = trasimeneDraft(false);
    delete broken.sahneler[1].mekan;
    const openai = new FakeProvider([JSON.stringify(broken), JSON.stringify(trasimeneDraft(true)), "", "", JSON.stringify({ iddialar: [] })]);
    const logs: string[] = [];
    const out = await writeScript({ brief: { konu: "x", donem: "217 BC", hedefSureSn: 90, ton: "mizahi", dil: "en" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai } }), maxRepairs: 1, log: (m) => logs.push(m) });
    const repair = openai.calls[1]!.prompt;
    for (const tag of ["mekan", "QUESTION TITLE", "HOOK FOLLOW-UP", "BACKSTORY FIRST"]) assert.ok(repair.includes(tag), `repair round lacks ${tag}: ${repair.split("JSON:")[0]}`);
    assert.ok(repair.indexOf("QUESTION TITLE") < repair.indexOf("HOOK FOLLOW-UP"), "the question is asked first");
    assert.ok(openai.calls[2]!.prompt.includes("HOOK FOLLOW-UP"), "the length round carries the opening ask");
    assert.deepEqual(out.episode.sahneler[0]!.satirlar.map((l) => l.metin), ["Why did thirty thousand Romans walk into the fog?", "Hannibal is about to spring history’s biggest ambush.", "The Romans are walking right into it."]);
    assert.ok(logs.some((m) => /s1-kanca: kancadan sonraki anlatıcı satırı 15 kelimeydi — cümle sınırından ikiye bölündü/.test(m)), logs.join("\n"));
    assert.ok(!logs.some((m) => m.includes("AÇILIŞ SORUNU KALDI")), logs.join("\n"));
    // Prompt-only parts (both languages): no joke hook, an anchor, no backstory before the first action.
    const en = writingPrompt({ konu: "Lake Trasimene", donem: "217 BC", hedefSureSn: 90, ton: "mizahi", dil: "en" }, CATALOG);
    for (const needle of ["No greeting, no joke, nothing before it", "with a name or a number in it", "Why Couldn't 290,000 Germans Escape Stalingrad?", "NO backstory before the first action", "\"X crossed the Alps\", \"Rome sent…\" — comes AFTER the first clash, in one line at most"]) assert.ok(en.includes(needle), needle);
    const tr = writingPrompt({ konu: "Trasimene", donem: "MÖ 217", hedefSureSn: 90, ton: "mizahi", dil: "tr" }, CATALOG);
    for (const needle of ["Önünde selam, espri ya da başka cümle yok", "İlk hamleden önce geçmiş YOK", "ilk çatışmadan SONRA ve en çok tek satırla"]) assert.ok(tr.includes(needle), needle);
  });

  await scenario("I5b the first action by ~10 s, on the map itself (owner, 27 Nov 2026, KANCA_ANALIZI: every measured Short lost most viewers at 4.4–9.8 s while nothing happened; the question Shorts passed on a badge quip)", () => {
    const narrator = { id: "anlatici", ad: "Narrator", gorunur: false };
    const cast = [narrator, { id: "paulus", ad: "Friedrich Paulus", gorunur: true }, { id: "zhukov", ad: "Georgy Zhukov", gorunur: true }];
    const q = "Why Couldn't 290,000 Axis Troops Escape Stalingrad?";
    const stakes = "6th Army wants Stalingrad; Soviets about to trap them inside.";
    const quip = "Romanians on our flanks — what could go wrong? That always works out well.";
    // The Stalingrad Short as it went out (23 Nov 2026): question, stakes, Paulus' badge quip at 8.6 s, the pincer's
    // arrows only in scene 2 at 13.6 s. Until 27 Nov the quip was its "first action" and it passed.
    const stalingrad = {
      oyuncu_kadrosu: cast,
      sahneler: [
        { id: "s1-map-hook", harita: { bolgeler: [{ ad: "Germany", satir: 0 }] }, satirlar: [{ karakter: "anlatici", metin: q }, { karakter: "anlatici", metin: stakes }, { karakter: "paulus", metin: quip }] },
        { id: "s2-map-pincer", harita: { oklar: [{ satir: 0 }, { satir: 1 }], bolgeler: [{ ad: "Stalingrad Pocket", satir: 1 }] }, satirlar: [{ karakter: "anlatici", metin: "November 19: Zhukov's Red Army smashes through the Romanian lines." }, { karakter: "zhukov", metin: "Welcome to the pocket!" }] },
      ],
    };
    const o = openingBeforeAction(stalingrad)!;
    assert.deepEqual([o.sahne, o.satir, o.kelime], ["s2-map-pincer", 1, 7 + 10 + 13], "the arrow on s2's first line is the action, not the quip");
    assert.match(backstoryProblems(stalingrad)[0]!, /the first action comes at scene "s2-map-pincer" line 1, after 30 spoken words \(~13 s; at most 24, on screen by ~8 s\)[^]*BACKSTORY FIRST$/);
    // The arrow moved into the opening map, on the stakes line: the first action at ~7 s, nothing asked.
    const fixed = { ...stalingrad, sahneler: [{ ...stalingrad.sahneler[0]!, harita: { ...stalingrad.sahneler[0]!.harita, oklar: [{ satir: 1 }] } }, stalingrad.sahneler[1]!] };
    assert.deepEqual([openingBeforeAction(fixed)!.satir, backstoryProblems(fixed)], [2, []]);
    // What acts on a map: a move's arrow (not a "plan" arrow), a border appearing after the first line or spreading; a
    // border drawn from the scene's start is the setting, not a move.
    const scene = (harita: object) => ({ id: "m", harita, satirlar: [] });
    assert.deepEqual([...actionLines(scene({ oklar: [{ satir: 2 }, { satir: 3, stil: "plan" }] }))], [2]);
    assert.deepEqual([...actionLines(scene({ bolgeler: [{ satir: 0 }, { satir: 2 }, { satir: 0, yayilma: { satir: 4 } }] }))].sort(), [2, 4]);
    // Gaugamela (27 Nov 2026): a march arrow on a wide map under "Alexander's 47,000 face a Persian army…" is the approach,
    // not a move; an arrow whose line tells a move counts on any map; on a close map any arrow counts.
    const lines = (t: string) => [{ karakter: "anlatici", metin: "Q?" }, { karakter: "anlatici", metin: t }];
    assert.deepEqual([...actionLines({ id: "w", harita: { genislik_km: 1800, oklar: [{ satir: 1 }] }, satirlar: lines("Alexander's 47,000 face a Persian army no one can agree on.") })], [], "a march arrow");
    assert.deepEqual([...actionLines({ id: "w", harita: { genislik_km: 1800, oklar: [{ satir: 1 }] }, satirlar: lines("Zhukov's Red Army smashes through the Romanian lines.") })], [1], "a told move");
    assert.deepEqual([...actionLines({ id: "c", harita: { genislik_km: 20, oklar: [{ satir: 1 }] }, satirlar: lines("Darius waits on the plain.") })], [1], "a close map");
    // The gate's opening rows, on the finished timeline (lines 2 s apart; the stakes line ends at 4 s).
    const at = (si: number, li: number) => (si === 0 ? li * 2 : undefined);
    const opening = { oyuncu_kadrosu: cast, sahneler: [{ id: "m", harita: { genislik_km: 20, oklar: [{ satir: 2 }] }, satirlar: [...lines("They meet."), { karakter: "anlatici", metin: "They charge." }] }] };
    assert.deepEqual(openingScreenChecks(opening, at, [{ start: 1, end: 3.8 }], 2).map((c) => c.ok), [true, false], "action at 4 s; a picture over the stakes line");
    assert.deepEqual(openingScreenChecks(opening, at, [{ start: 3.8, end: 8 }], 2).map((c) => c.ok), [true, true], "a picture from the third line");
    assert.deepEqual(openingScreenChecks({ ...opening, sahneler: [{ ...opening.sahneler[0]!, harita: { genislik_km: 20 } }] }, at, [], 2)[0]!.ok, false, "nothing acts");
    // A map Short where only badges speak is asked (it was not measurable before); a stage-only one is not measured.
    const quipsOnly = { ...stalingrad, sahneler: [stalingrad.sahneler[0]!, { ...stalingrad.sahneler[1]!, harita: {} }] };
    assert.match(backstoryProblems(quipsOnly)[0]!, /^no line of the Short shows an action on screen[^]*BACKSTORY FIRST$/);
    assert.deepEqual(backstoryProblems({ oyuncu_kadrosu: cast, sahneler: [{ id: "a", satirlar: [{ karakter: "anlatici", metin: q }, { karakter: "anlatici", metin: stakes }] }] }), []);
    // The channel's best Short (Caesar, 3 Nov 2026, its episode.json lines) opened on a stage: the pirate answers after 24 words.
    const caesar = {
      oyuncu_kadrosu: [narrator, { id: "caesar", ad: "Julius Caesar", gorunur: true }, { id: "pirate", ad: "Pirate", gorunur: true }],
      sahneler: [{ id: "s1-hook", satirlar: [{ karakter: "caesar", metin: "Twenty talents? I’m worth way more than that!" }, { karakter: "anlatici", metin: "In 75 BC, Julius Caesar was kidnapped by Cilician pirates. They demanded a ransom: twenty talents." }, { karakter: "pirate", metin: "Twenty? Fine, we’ll ask for more." }] }],
    };
    assert.deepEqual([openingBeforeAction(caesar)!.kelime, backstoryProblems(caesar)], [24, []]);
    // A count of followers is a troop count (the Cajamarca Short's "Atahualpa enters Cajamarca with 6,000 followers").
    assert.deepEqual(backstoryPhrases("Atahualpa enters Cajamarca with 6,000 followers."), ["6,000 followers"]);
    // The writer is told in both languages: ~10 s, the badge's quip is no action, the main character may say the stakes.
    const en = writingPrompt({ konu: "Stalingrad", donem: "1942", hedefSureSn: 60, ton: "mizahi", dil: "en" }, CATALOG);
    for (const needle of ["by about\n  8 seconds", "THE MAP SHOWS WHAT WE ARE WATCHING FROM FRAME ONE", "Name the SURVIVING ARTEFACTS of the period itself", "a character's badge quip\n  is NOT the first action", "the MAIN CHARACTER may say this\n  line from their badge"]) assert.ok(en.includes(needle), needle);
    const tr = writingPrompt({ konu: "Stalingrad", donem: "1942", hedefSureSn: 60, ton: "mizahi", dil: "tr" }, CATALOG);
    for (const needle of ["en geç ~8. saniyede", "HARİTA İLK KAREDE NEYİ İZLEDİĞİMİZİ GÖSTERİR", "rozet\n  esprisi ilk hamle SAYILMAZ", "ANA KARAKTER de rozetinden"]) assert.ok(tr.includes(needle), needle);
  });

  await scenario("I6 a Short's question title (owner, 23 Nov 2026, after Knowledgia's 52 Shorts — every one a question read out first): its shape, its anchor, said first; the narrator's line put in when the rounds left it out", () => {
    const names = ["Stalingrad", "Paulus"];
    assert.deepEqual(questionTitleFaults("Why Couldn't 290,000 Germans Escape Stalingrad?", names), []);
    assert.deepEqual(questionTitleFaults("How Did Paulus Get Trapped?", names), [], "a name the episode knows is the anchor");
    assert.deepEqual(questionTitleFaults(undefined), ["yok"]);
    assert.deepEqual(questionTitleFaults("The Trap at Stalingrad", names), ["soru-degil"], "a title that is no question");
    assert.ok(questionTitleFaults("Why?", names).includes("uzunluk"));
    // Title Case capitalises every word: only a name the episode knows (or a number, or a stake) anchors it.
    assert.deepEqual(questionTitleFaults("Why Did The Plan Seem So Clever?", names), ["dayanak-yok"]);
    const cast = [{ id: "anlatici", ad: "Narrator", gorunur: false }, { id: "paulus", ad: "Friedrich Paulus", gorunur: true }];
    const map = { kamera: [{ satir: 1 }], tarih: [{ satir: 0, metin: "Nov 1942" }] };
    const ep = { soru: "Why Couldn't 290,000 Germans Escape Stalingrad?", oyuncu_kadrosu: cast, sahneler: [{ id: "s1", harita: map, satirlar: [{ karakter: "anlatici", metin: "Paulus is stuck in Stalingrad." }, { karakter: "paulus", metin: "We hold." }] }] };
    assert.deepEqual(questionFaults(ep), ["ilk-satir-degil"]);
    assert.match(questionProblems(ep)[0]!, /first spoken line does not say "soru"[^]*QUESTION TITLE$/);
    const fixed = questionFirst(ep);
    assert.equal(fixed.fix, `s1: açılış sorusu ("Why Couldn't 290,000 Germans Escape Stalingrad?") ilk satır olarak anlatıcıya eklendi`);
    const s1 = fixed.episode.sahneler[0]! as unknown as { harita: typeof map; satirlar: { karakter: string; metin: string }[] };
    assert.deepEqual(s1.satirlar.map((l) => l.karakter), ["anlatici", "anlatici", "paulus"]);
    assert.equal(s1.satirlar[0]!.metin, ep.soru, "a first line that is not the question is corrected by putting the question first");
    assert.deepEqual([s1.harita.kamera[0]!.satir, s1.harita.tarih[0]!.satir], [2, 1], "the scene's line cues move one down with the inserted line");
    assert.ok(opensWithQuestion(fixed.episode) && !questionProblems(fixed.episode).length);
    assert.equal(questionFirst(fixed.episode).fix, undefined, "said already: nothing more");
    assert.equal(questionFirst({ ...ep, soru: "The Trap" }).fix, undefined, "a faulty question is never put in the narrator's mouth");
    assert.equal(questionFirst({ ...ep, oyuncu_kadrosu: [cast[1]!] }).fix, undefined, "no narrator, no line");
    // Said with other punctuation or case still counts.
    assert.ok(opensWithQuestion({ ...ep, sahneler: [{ id: "s1", satirlar: [{ karakter: "anlatici", metin: "why couldn't 290,000 germans escape Stalingrad" }] }] }));
    assert.equal(questionVideoTitle("Why Couldn't 290,000 Germans Escape Stalingrad?"), "Why Couldn't 290,000 Germans Escape Stalingrad? #Shorts");
    assert.deepEqual(questionTags("Why Did the Soviets Trap the 6th Army?"), ["why did the soviets trap the 6th army", "why did soviets trap 6th army"]);
  });

  await scenario("I4 the reference skill's measurable rules (20 Nov 2026): story time only forward after the cold open and one bridge, one idea per line (22 words), a phrase typed OR said — asked in the repair round, in the prompt", async () => {
    type Sc = { id: string; yazi_karti?: unknown[]; harita?: unknown; satirlar: { karakter: string; metin: string }[] };
    const say = (...texts: string[]) => texts.map((metin) => ({ karakter: "anlatici", metin }));
    const eps = (sahneler: Sc[]) => ({ sahneler }) as unknown as Episode;
    const stamp = (metin: string, satir = 0) => ({ metin, stil: "yer_tarih", satir });
    // Years as the viewer meets them: a stamp, a map date, or a line that opens on a year; a past reference is not one.
    const flow = eps([
      { id: "a", yazi_karti: [stamp("Constantinople, 1453")], satirlar: say("The walls hold.") },
      { id: "b", satirlar: say("Four years earlier, in 1449, a boy became a sultan.") },
      { id: "c", harita: { tarih: [{ satir: 0, metin: "June 1451" }] }, satirlar: say("The fortress rises.", "In 1452 it was done.") },
      { id: "d", satirlar: say("Hannibal, born in 247 BC, laughs.", "300 Spartans held the pass.") },
    ]);
    assert.deepEqual(datedMoments(flow).map((m) => m.year), [1453, 1449, 1451, 1452]);
    assert.deepEqual(storyTimeProblems(flow), [], "the cold open and one bridge step back: fine; a reference to a birth is not a date");
    // A second step back is asked for, naming the years and the scene.
    const back = eps([...(flow.sahneler as unknown as Sc[]), { id: "e", satirlar: say("Then, in 1450, a rumour spread.") }]);
    assert.match(storyTimeProblems(back)[0]!, /^scene "e" line 1 steps back in story time \(1452 → 1450[^]*STORY TIME$/);
    // No cold open: the second dated moment may step back (it is the bridge), the third may not.
    assert.deepEqual(storyTimeProblems(eps([{ id: "a", satirlar: say("In 1449 a boy became a sultan.") }, { id: "b", satirlar: say("In 1451 the fortress rose.") }])), []);
    assert.equal(storyTimeProblems(eps([{ id: "a", satirlar: say("In 1449 a boy became a sultan.") }, { id: "b", satirlar: say("In 1451 the fortress rose.") }, { id: "c", satirlar: say("In 1450 it was hated.") }])).length, 1);
    // BC counts backwards; a range carries its era; the same year twice is one moment.
    assert.equal(storyYear("Years earlier, in 247 BC"), -247);
    assert.equal(storyYear("From 218 to 202 BC"), -218);
    assert.equal(storyYear("MÖ 216'da Roma"), -216);
    assert.equal(storyYear("AD 476"), 476);
    assert.equal(storyYear("108,589 men marched"), undefined);
    assert.deepEqual(storyTimeProblems(eps([{ id: "a", yazi_karti: [stamp("Cannae, 216 BC")], satirlar: say("On August 2nd, 216 BC, Rome fields its army.") }, { id: "b", satirlar: say("Years earlier, in 247 BC, a boy swore an oath.") }, { id: "c", satirlar: say("In 218 BC he crossed the Alps.") }, { id: "d", satirlar: say("In 216 BC he won.") }])), []);
    assert.equal(storyTimeProblems(eps([{ id: "a", satirlar: say("In 216 BC Rome fields its army.") }, { id: "b", satirlar: say("Years earlier, in 247 BC, a boy swore an oath.") }, { id: "c", satirlar: say("In 202 BC he lost.") }, { id: "d", satirlar: say("In 210 BC he hid.") }])).length, 1);
    // One idea per line: 22 words may stay (stage directions do not count), 23 are asked.
    const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
    assert.deepEqual(longLineProblems(eps([{ id: "a", satirlar: say(`(grinning) ${words(22)}`) }])), []);
    assert.match(longLineProblems(eps([{ id: "a", satirlar: say("Short one.", words(23)) }]))[0]!, /^scene "a" line 2 has 23 words \(at most 22\): one idea per line[^]*LINE LENGTH$/);
    // A phrase typed and said word for word (three words or more); one word over black and a different line are fine.
    const typed = eps([{ id: "t", yazi_karti: [{ metin: "Hannibal crosses the Alps", stil: "bilgi", satir: 0 }, { metin: "CRISIS", stil: "kelime", satir: 1 }, stamp("Cannae, 216 BC")], satirlar: say("So Hannibal crosses the Alps, with elephants.", "The crisis deepens.") }]);
    assert.match(typedAndSpokenProblems(typed)[0]!, /^scene "t": the text "Hannibal crosses the Alps" is typed on the screen and also said word for word in line 1[^]*TYPED AND SPOKEN$/);
    assert.equal(typedAndSpokenProblems(typed).length, 1, "the one-word card and the place-and-date stamp are fine");
    assert.deepEqual(typedAndSpokenProblems(eps([{ id: "t", harita: { oklar: [{ etiket: "Hannibal's route", noktalar: [] }] }, satirlar: say("He marched for months.") }])), []);
    assert.equal(typedAndSpokenProblems(eps([{ id: "t", harita: { tarih: [{ satir: 0, metin: "five months later" }] }, satirlar: say("Five months later, Rome wept.") }])).length, 1, "a map date stamp said as written");
    // Through the writer: a 25 s script with a 26-word line gets it asked in the repair round and keeps the fixed line.
    const wordy = JSON.parse(validJson());
    wordy.sahneler[1].satirlar[2].metin = words(26);
    const openai = new FakeProvider([JSON.stringify(wordy), validJson(), JSON.stringify({ iddialar: [] })]);
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 25, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai } }), maxRepairs: 1 });
    assert.ok(openai.calls[1]!.prompt.includes("has 26 words (at most 22)") && openai.calls[1]!.prompt.includes("LINE LENGTH"), openai.calls[1]!.prompt.split("JSON:")[0]);
    assert.equal(out.episode.sahneler[1]!.satirlar[2]!.metin, "Kule ustaları kırk gün çalıştı.");
    // The prompt says it in both languages.
    assert.ok(writingPrompt({ konu: "Cannae", donem: "216 BC", hedefSureSn: 600, ton: "mizahi", dil: "en" }, CATALOG).includes("Story time only moves forward after the opening hook and one bridge line"));
    assert.ok(writingPrompt({ konu: "Kosova", donem: "1389", hedefSureSn: 600, ton: "mizahi", dil: "tr" }, CATALOG).includes("Hikâye zamanı, açılış kancası ve tek bir köprü satırından"));
  });

  await scenario("J the OpenAI key is borrowed from the named env file for this process only, and nothing else is", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "v3-secret-"));
    const file = path.join(dir, "main.env");
    writeFileSync(file, "OPENAI_API_KEY=sk-test-123\nOTHER_SECRET=nope\n");
    assert.equal(v3Secret("OPENAI_API_KEY", dir, { ATOLYE_V3_SECRETS_ENV: file }), "sk-test-123");
    assert.equal(v3Secret("OPENAI_API_KEY", dir, { ATOLYE_V3_SECRETS_ENV: file, OPENAI_API_KEY: "sk-env" }), "sk-env");
    assert.throws(() => v3Secret("OTHER_SECRET", dir, { ATOLYE_V3_SECRETS_ENV: file }), /V3_SECRET_NOT_ALLOWED/);
    assert.equal(v3Secret("OPENAI_API_KEY", dir, {}), undefined);
  });

  await scenario("J2 the switches of .env.v3.local reach the run; a variable already set wins and nothing else is copied", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "v3-settings-"));
    writeFileSync(path.join(dir, ".env.v3.local"), "# yorum\nATOLYE_V3_TTS_EN=voxcpm\nATOLYE_V3_MUSIC_COMPOSER=0\nOPENAI_API_KEY=sk-nope\nPATH=x\n");
    const env: Record<string, string | undefined> = { ATOLYE_V3_MUSIC_COMPOSER: "1" };
    assert.deepEqual(loadV3Settings(dir, env), ["ATOLYE_V3_TTS_EN"]);
    assert.equal(env.ATOLYE_V3_TTS_EN, "voxcpm");
    assert.equal(env.ATOLYE_V3_MUSIC_COMPOSER, "1");
    assert.equal(env.OPENAI_API_KEY, undefined);
    assert.equal(env.PATH, undefined);
    assert.deepEqual([...voxcpmLanguages(env)], ["en"]);
    assert.deepEqual(loadV3Settings(path.join(dir, "yok"), {}), []);
  });

  await scenario("K with a source bank an invented book is sent back, and cited sources carry the bank's exact text", async () => {
    const bank = { kaynaklar: [{ id: "avunduk-2008", kunye: "Uğur Avunduk, \"Rumelihisarı\", TDVİA 35, 2008, s. 237–240" }], olgular: [{ metin: "İnşa 1452 Martında başladı.", kaynak: "avunduk-2008" }] };
    const invented = JSON.parse(validJson());
    invented.kaynaklar = [{ id: "uydurma-1992", kunye: "Bilinmeyen Yazar, Hayali Tarih, 1992" }];
    for (const s of invented.sahneler) for (const l of s.satirlar) if (l.kaynak) l.kaynak = ["uydurma-1992"];
    const okNoFact = JSON.stringify({ iddialar: [] });
    const openai = new FakeProvider([JSON.stringify(invented), validJson(), okNoFact]);
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr", kaynakBankasi: bank }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai } }) });
    assert.equal(out.repairs, 1);
    assert.ok(openai.calls[0]!.prompt.includes("SOURCE BANK") && openai.calls[0]!.prompt.includes("[avunduk-2008] İnşa 1452 Martında başladı."));
    assert.ok(openai.calls[1]!.prompt.includes("uydurma-1992"), "onarım istemi banka dışı kaynağı söylemeli");
    assert.equal(out.episode.kaynaklar[0]!.kunye, bank.kaynaklar[0]!.kunye);
    // The editor gets the bank as ground truth, so a verified fact is never "corrected".
    assert.ok(openai.calls[2]!.prompt.includes("VERIFIED FACTS") && openai.calls[2]!.prompt.includes("[avunduk-2008] İnşa 1452 Martında başladı."));
  });

  await scenario("M a script with too little dialogue is asked for more exchanges in its revision round", async () => {
    const monologue = JSON.parse(validJson());
    // Since 7 Dec 2026 one quip makes a Short's stage scene a dialogue scene: the monologue has no visible speaker at all.
    for (const sc of monologue.sahneler) sc.satirlar = sc.satirlar.filter((l: { karakter: string }) => l.karakter === "anlatici");
    const openai = new FakeProvider([JSON.stringify(monologue), JSON.stringify(monologue), JSON.stringify({ iddialar: [] })]);
    // Under half a minute: a Short asked no map shares, so the dialogue's revision round is the first call after writing.
    await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 25, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai } }) });
    assert.ok(openai.calls[1]!.prompt.includes("only 0% of scenes have dialogue (a visible character's line"), "diyalog eksikliği istenmeli (Short: harita sahnesinde rozet satırı sayılır)");
  });

  await scenario("L a script far below its spoken-word budget gets one expansion round", async () => {
    const longer = JSON.parse(validJson());
    for (let i = 0; i < 6; i++) longer.sahneler[1].satirlar.push({ karakter: "halil", metin: "Sultanım, bu iş hiç de kolay olmayacak gibi görünüyor.", duygu: "korkmus", kurgu: true });
    const openai = new FakeProvider([validJson(), JSON.stringify(longer), JSON.stringify({ iddialar: [] })]);
    // No repair rounds here: the fixture has no map, and the Short's map share (asked in those rounds) is not this test's.
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 50, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai } }), maxRepairs: 0 });
    assert.equal(out.lengthRounds, 1);
    // A 50 s Short: its words aim at 92% of the ceiling (50 × 0.92 × 1.8 ≈ 83; 85% until 13 Nov 2026).
    assert.ok(openai.calls[1]!.prompt.startsWith("The JSON episode below has 21 spoken words; the target is about 83. Expand"));
    assert.equal(out.spokenWords, 21 + 6 * 9);
    assert.equal(out.targetWords, 83);
    // A longer version that loses what the map rules won is not taken when the script is near its band (they are not
    // asked again after these rounds): 66 of 83 words is within reach of the 75-word floor.
    const lostMap = JSON.parse(JSON.stringify(longer));
    lostMap.sahneler[1].mekan = "Map of the Bosphorus";
    const nearBase = JSON.parse(validJson());
    for (let i = 0; i < 5; i++) nearBase.sahneler[1].satirlar.push({ karakter: "halil", metin: "Sultanım, bu iş hiç de kolay olmayacak gibi görünüyor.", duygu: "korkmus", kurgu: true });
    const again = new FakeProvider([JSON.stringify(nearBase), JSON.stringify(lostMap), JSON.stringify({ iddialar: [] })]);
    const logs: string[] = [];
    const kept = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 50, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai: again } }), log: (m) => logs.push(m), maxRepairs: 0 });
    assert.equal(kept.spokenWords, 21 + 5 * 9, "the near-band script with its map kept");
    // Since 19 Nov 2026 the count holds the fixture's line after the hook too ("Hisar 1452 …" opens on a date): 1 → 2 became 2 → 3.
    // Since 23 Nov 2026 also its missing question title (QuestionTitle): 2 → 3 became 3 → 4.
    assert.ok(logs.some((m) => m.includes("uzunluk turu 1 harita sorunlarını artırdı (3 → 4)")), logs.join("\n"));
    // Far under the band (21 of 83 words; the Constantinople Short, 20 Nov 2026: 162 of 389 after three dropped rounds) length wins.
    const farLogs: string[] = [];
    const far = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 50, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai: new FakeProvider([validJson(), JSON.stringify(lostMap), JSON.stringify({ iddialar: [] })]) } }), log: (m) => farLogs.push(m), maxRepairs: 0 });
    assert.equal(far.spokenWords, 21 + 6 * 9, "the longer script is taken although it adds a map issue");
    assert.ok(farLogs.some((m) => m.includes("uzunluk turu 1 alındı — senaryo bandın çok altında (21/83 kelime)")), farLogs.join("\n"));
  });

  await scenario("P a group the narrator tells is seen as a crowd: asked in the repair round, added as a last resort", async () => {
    const narrators = new Set(["anlatici"]);
    const line = (metin: string) => ({ satirlar: [{ karakter: "anlatici", metin, duygu: "notr" as const }] });
    // A Short tells its one moment: every group the narrator names; a long episode only a group that acts.
    assert.deepEqual(toldGroups(line("Once freed, Caesar came back with troops. He captured the pirates."), narrators).map((g) => [g.stem, g.soldiers, g.first]), [["troop", true, true], ["pirate", false, true]]);
    assert.deepEqual(toldGroups(line("The Senate orders Caesar to disband his army and come home."), narrators, true), [], "an army far away is not on this stage");
    assert.deepEqual(toldGroups(line("The janissaries stormed the walls."), narrators, true).map((g) => g.stem), ["janissar"]);
    assert.deepEqual(toldGroups(line("Askerler kaleye saldırdı, korsanları da yakaladılar."), narrators, true).map((g) => g.stem), ["asker", "korsan"], "the caught pirates are there too");
    assert.deepEqual(toldGroups(line("The army, the soldiers and the troops: one group."), narrators).map((g) => g.stem), ["army"]);
    assert.deepEqual(toldGroups({ satirlar: [{ karakter: "mehmed", metin: "My soldiers!", duygu: "notr" }] }, narrators), [], "only the narrator's telling counts");
    const ep = episode();
    const told = { ...ep, hedef_sure_sn: 20, sahneler: ep.sahneler.map((s, i) => (i === 1 ? { ...s, satirlar: [{ karakter: "anlatici", metin: "Mehmed came back with his soldiers. He captured the pirates.", duygu: "notr" as const }, ...s.satirlar] } : s)) };
    assert.match(crowdProblems(told, true)[0]!, /^scene "s2-divan" tells of "soldiers" and "pirates" but shows no crowd of them/);
    assert.deepEqual(crowdProblems({ ...told, sahneler: told.sahneler.map((s, i) => (i === 1 ? { ...s, kalabalik: [{ ad: "Ottoman soldiers", kostum_paketi: "ottoman-1453", kostum: ep.oyuncu_kadrosu[3]!.kostum!, sayi: 6, duzen: "ordu" as const }, { ad: "Pirates", kostum_paketi: "ottoman-1453", kostum: ep.oyuncu_kadrosu[3]!.kostum!, sayi: 4, duzen: "sira" as const }] } : s)) }, true), [], "a crowd of each group: nothing to ask");
    // The last resort: soldiers dressed like the armoured cast member, moving with the line; no one to dress the pirates.
    const fixed = addToldCrowds(told, true);
    const crowd = fixed.episode.sahneler[1]!.kalabalik!;
    assert.deepEqual(crowd.map((c) => [c.ad, c.sayi, c.duzen, c.kostum.giysi, c.hareket?.tur]), [["Soldiers", 5, "ordu", "zirh", "yuru"]]);
    assert.ok(fixed.fixes.some((x) => x.includes('"pirates" anlatılıyor ama kalabalığı giydirecek oyuncu yok')), fixed.fixes.join("\n"));
    assert.equal(validateEpisode(fixed.episode).ok, true);
    // No soldier in the cast: the commander's men, their helmet ordered for the period.
    const noArmour = { ...told, oyuncu_kadrosu: told.oyuncu_kadrosu.filter((c) => c.id !== "zaganos") };
    const men = addToldCrowds(noArmour, true).episode.sahneler[1]!.kalabalik![0]!;
    assert.deepEqual([men.kostum.giysi, men.kostum.bas, men.kostum.renkler.ana], ["zirh", "yeni:helmet of II. Mehmed's soldiers (1452)", "#b3263a"]);
    // Through the writer: the repair round asks for the crowd; a round that breaks the script is dropped, the crowd added.
    const openai = new FakeProvider([JSON.stringify(told), "", JSON.stringify({ iddialar: [] })]);
    const logs: string[] = [];
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 20, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai } }), log: (m) => logs.push(m) });
    assert.ok(openai.calls[1]!.prompt.includes("CROWDS") && openai.calls[1]!.prompt.includes('"soldiers"'), "the repair round asks for the crowd");
    assert.equal(out.episode.sahneler[1]!.kalabalik?.[0]?.ad, "Soldiers");
    assert.ok(logs.some((m) => m.includes("kalabalık eklendi")), logs.join("\n"));
  });

  await scenario("P3 armies the narrator counts off the map get their card (the Cannae Short, 9 Nov 2026: numbers over standing puppets)", async () => {
    const cannae = "On August 2nd, 216 BC, Rome fields its biggest army ever—eighty-six thousand men. Hannibal? Only fifty thousand.";
    assert.deepEqual(toldNumbers(cannae.split(/(?<=[.!?;])\s+/)[0]!).map((n) => [n.value, n.after]), [[86_000, "men"]], "2nd and 216 are no armies");
    assert.deepEqual(toldNumbers("In 3000 BC 8000 men built it."), [{ value: 8000, index: 11, end: 15, after: "men built it" }], "an era is no army; 8000 is past any year");
    assert.deepEqual(toldNumbers("Fifty thousand Romans fall.").map((n) => [n.value, n.after]), [[50_000, "Romans fall"]]);
    assert.deepEqual(toldNumbers("In 1389 Murad led 30,000 men and a thousand archers.").map((n) => n.value), [30_000, 1_000], "a year is not counted");
    assert.deepEqual(toldNumbers("Two hundred and fifty thousand soldiers, 2.5 million people.").map((n) => n.value), [250_000, 2_500_000]);
    assert.deepEqual(toldNumbers("He marched 1,200 miles, paid 10,000 talents and lost 5,000 ships."), [], "distances, money and fleets are no armies");
    assert.deepEqual(toldNumbers("Mehmed geldi; seksen altı bin asker, on bin süvari.", "tr").map((n) => n.value), [86_000, 10_000]);
    assert.deepEqual(toldNumbers("On the hill stood the army.", "en"), [], "'on' is a number only in Turkish");
    assert.equal(namesSide("Rome", "Romans"), true);
    assert.equal(namesSide("Carthage", "Carthaginians"), true);
    assert.equal(namesSide("army", "Armenians"), false, "a common word names no side");
    assert.equal(namesSide("Then", "Thebans"), false);
    const sides = [{ ad: "Romans", renk: "#d9d9d9", sayi: "", leaders: [] }, { ad: "Carthaginians", renk: "#4b5320", sayi: "", leaders: ["Hannibal"] }] as const;
    assert.deepEqual(toldStrengthCard(cannae, 1, sides), { tur: "guc", satir: 1, taraflar: [{ ad: "Romans", renk: "#d9d9d9", sayi: "86,000" }, { ad: "Carthaginians", renk: "#4b5320", sayi: "50,000" }] });
    assert.deepEqual(toldStrengthCard("Hannibal brings 50,000 men. The consuls? 86,000.", 0, sides)!.taraflar!.map((t) => [t.ad, t.sayi]), [["Carthaginians", "50,000"], ["Romans", "86,000"]], "a leader points at his side");
    assert.deepEqual(toldStrengthCard("Rome fields 86,000 men and loses 50,000 of them.", 0, sides), { tur: "sayac", satir: 0, deger: 86_000, etiket: "men" }, "one army counted twice is no two sides");
    assert.deepEqual(toldStrengthCard("Fifty thousand Romans fall. Rome's worst defeat.", 0, sides), { tur: "sayac", satir: 0, deger: 50_000, etiket: "Romans fall" });
    assert.equal(toldStrengthCard("They marched 300 miles in ten days.", 0, sides), undefined);
    // The last resort, on an episode shaped like the Short: its map's strength bar gives the sides.
    const ep = episode();
    const map = { merkez: [16.2, 41.3] as [number, number], genislik_km: 900, guc: [{ satir: 0, taraflar: [{ ad: "Romans", renk: "#d9d9d9", sayi: "86,000" }, { ad: "Carthaginians", renk: "#4b5320", sayi: "50,000" }] as const }] };
    const shaped: Episode = {
      ...ep,
      sahneler: [
        { ...ep.sahneler[0]!, satirlar: [ep.sahneler[0]!.satirlar[0]!, { karakter: "anlatici", metin: cannae, duygu: "notr" }] },
        { ...ep.sahneler[1]!, harita: map, satirlar: [{ karakter: "anlatici", metin: "Varro packs 86,000 men deep.", duygu: "notr" }] },
        { ...ep.sahneler[1]!, id: "s3-sonra", satirlar: [{ karakter: "anlatici", metin: "Fifty thousand Romans fall. Rome's worst defeat.", duygu: "uzgun" }, { karakter: "mehmed", metin: "Not yet. 10,000 more!", duygu: "kararli" }] },
      ],
    };
    assert.equal(validateEpisode(shaped).ok, true, JSON.stringify(validateEpisode(shaped).errors.slice(0, 2)));
    const counted = addToldStrengths(shaped);
    assert.deepEqual(counted.episode.sahneler.map((s) => s.bilgi_kartlari?.map((c) => [c.tur, c.satir])), [[["guc", 1]], undefined, [["sayac", 0]]], "the map scene keeps its own bar; a character's line is not the narrator's");
    assert.equal(validateEpisode(counted.episode).ok, true);
    assert.ok(counted.fixes.some((f) => f.includes("güç kartı eklendi (Romans 86,000 / Carthaginians 50,000, satır 1)")) && counted.fixes.some((f) => f.includes("sayaç kartı eklendi (50,000 Romans fall")), counted.fixes.join("\n"));
    assert.equal(addToldStrengths(counted.episode).fixes.length, 0, "a scene with a card is left alone: a second pass changes nothing");
    const writerCard = { ...shaped, sahneler: shaped.sahneler.map((s, i) => (i === 0 ? { ...s, bilgi_kartlari: [{ tur: "sayac" as const, satir: 1, deger: 86_000, etiket: "Romans" }] } : s)) };
    assert.equal(addToldStrengths(writerCard).episode.sahneler[0]!.bilgi_kartlari!.length, 1, "the writer's own card stays the only one");
    // The writer is asked for it first.
    assert.match(writingPrompt({ konu: "Cannae", donem: "216 BC", hedefSureSn: 60, ton: "mizahi", dil: "en" }, CATALOG), /"tur": "guc", "satir": 1, "taraflar": \[\{"ad": "Romans"[\s\S]*both sides' numbers/);
  });

  await scenario("P3b amounts the narrator tells by their measure get their card (the Stalingrad Short, 23 Nov 2026: tons and kilometres over a still photo)", async () => {
    const airlift = "They need 750 tons daily; Luftwaffe brings 105. Snack-sized.";
    assert.deepEqual(toldAmountCard(airlift, 2), { tur: "guc", satir: 2, taraflar: [{ ad: "They need", renk: AMOUNT_COLOURS[0], sayi: "750 tons" }, { ad: "Luftwaffe brings", renk: AMOUNT_COLOURS[1], sayi: "105 tons" }] });
    assert.deepEqual(toldAmountCard("Spoiler: the army needs 750 tons a day. The Luftwaffe brings about 105. Snack-sized.", 0)!.taraflar!.map((t) => [t.ad, t.sayi]), [["the army needs", "750 tons"], ["The Luftwaffe brings", "105 tons"]], "a hedge is no name; the second number ends its clause");
    assert.deepEqual(toldAmountCard("In December, Manstein's rescue gets within 48 kilometres. Then it stops.", 1), { tur: "sayac", satir: 1, deger: 48, etiket: "kilometres" });
    assert.deepEqual(toldAmountCard("They marched 300 miles in ten days.", 0), { tur: "sayac", satir: 0, deger: 300, etiket: "miles in ten days" }, "a number of days is no second amount");
    assert.equal(toldAmountCard("Germans want Stalingrad; Soviets want them trapped.", 0), undefined, "no number, no card");
    assert.equal(toldAmountCard("In 1942 the 6th Army reached the Volga.", 0), undefined, "a year and an ordinal are no amounts");
    assert.equal(toldAmountCard("The front was 2.5 km wide.", 0), undefined, "a decimal would count up to a wrong whole");
    assert.equal(toldNumbers(airlift).length, 0, "tons are still no army");
    // The last resort: armies first, then amounts; a scene with a map or a card is left alone.
    const ep = episode();
    const prisoners = [{ karakter: "anlatici", metin: "Ninety-one thousand prisoners march out.", duygu: "uzgun" as const }];
    const shaped: Episode = {
      ...ep,
      sahneler: [
        { ...ep.sahneler[0]!, satirlar: [ep.sahneler[0]!.satirlar[0]!, { karakter: "anlatici", metin: airlift, duygu: "notr" }] },
        { ...ep.sahneler[1]!, satirlar: [{ karakter: "anlatici", metin: "The rescue gets within 48 kilometres.", duygu: "notr" }, ...prisoners] },
      ],
    };
    assert.equal(validateEpisode(shaped).ok, true, JSON.stringify(validateEpisode(shaped).errors.slice(0, 2)));
    const counted = addToldStrengths(shaped);
    assert.deepEqual(counted.episode.sahneler.map((s) => s.bilgi_kartlari?.map((c) => [c.tur, c.satir, c.deger ?? c.taraflar?.map((t) => t.sayi).join(" / ")])), [[["guc", 1, "750 tons / 105 tons"]], [["sayac", 1, 91_000]]], "an army counted in the scene wins over an amount before it");
    assert.equal(validateEpisode(counted.episode).ok, true, JSON.stringify(validateEpisode(counted.episode).errors.slice(0, 2)));
    assert.ok(counted.fixes.some((f) => f.includes("iki miktarı karşılaştırıyor — güç kartı eklendi (They need 750 tons / Luftwaffe brings 105 tons, satır 1)")), counted.fixes.join("\n"));
    assert.equal(addToldStrengths(counted.episode).fixes.length, 0, "a second pass changes nothing");
    const amountOnly = addToldStrengths({ ...shaped, sahneler: shaped.sahneler.map((s, i) => (i === 1 ? { ...s, satirlar: s.satirlar.slice(0, 1) } : s)) });
    assert.deepEqual(amountOnly.episode.sahneler[1]!.bilgi_kartlari, [{ tur: "sayac", satir: 0, deger: 48, etiket: "kilometres" }]);
    assert.ok(amountOnly.fixes.some((f) => f.includes("bir miktar veriyor — sayaç kartı eklendi (48 kilometres, satır 0)")), amountOnly.fixes.join("\n"));
    assert.match(writingPrompt({ konu: "Stalingrad", donem: "1942", hedefSureSn: 90, ton: "mizahi", dil: "en" }, CATALOG), /compare two amounts \("They need 750 tons a day/);
  });

  await scenario("N2 a long video is researched deeper: more articles, three times the facts, the whole story in order", () => {
    assert.deepEqual(researchDepth(180), { articles: 4, search: 6, facts: "25–45", maxTokens: 9_000, long: false, mainChars: 40_000, otherChars: 14_000, cast: 6, castChars: 5_000, castFacts: "1–3", castTokens: 2_500, webQueries: 3, webPages: 4, webChars: 8_000, webFacts: "2–5", webPerPage: 6, webTokens: 3_500 });
    assert.deepEqual(researchDepth(1200), { articles: 6, search: 8, facts: "40–90", maxTokens: 12_000, long: true, mainChars: 40_000, otherChars: 20_000, cast: 8, castChars: 8_000, castFacts: "2–4", castTokens: 4_500, webQueries: 4, webPages: 6, webChars: 10_000, webFacts: "3–6", webPerPage: 8, webTokens: 6_000 });
    const article = { title: "Fall of Constantinople", revid: 1, timestamp: "2026-01-01T00:00:00Z", text: "The city fell on 29 May 1453." };
    const long = factPrompt("Fall of Constantinople", "1453", [article], "en", 1200);
    assert.ok(long.includes("long documentary (20 minutes") && long.includes("list 40–90 atomic facts") && long.includes("Cover the WHOLE story in depth"));
    const short = factPrompt("Fall of Constantinople", "1453", [article], "en", 60);
    assert.ok(short.includes("short documentary") && short.includes("list 25–45") && !short.includes("Cover the WHOLE story"));
    assert.match(short, /evidence for checking only — "metin" says the fact in your own words/, "the quote is evidence, the fact is told anew");
    // A 3-minute Short's worst case stays well under a tenth of its $1 (gpt-4.1-mini, V3Budget's chars × 1.4 / 4 rule).
    const ceiling = (chars: number, out: number) => ((chars * 1.4) / 4) * 0.4e-6 + out * 1.6e-6;
    const d = researchDepth(180);
    const usd = ceiling(2_000 + d.mainChars + (d.articles - 1) * d.otherChars, d.maxTokens) + ceiling(1_500 + d.cast * d.castChars, d.castTokens);
    assert.ok(usd < 0.04, `Short research ceiling $${usd.toFixed(4)}`);
  });

  await scenario("N3 an article is read whole up to its limit, without the reference tail, and a long one keeps its aftermath", () => {
    const para = (s: string, n: number) => Array.from({ length: n }, (_, i) => `${s} paragraph ${i} tells what happened on the night of 13 November 1942 near Savo Island.`).join("\n");
    const text = [`The Naval Battle of Guadalcanal was fought from 12 to 15 November 1942.\n${para("Lead", 3)}`, `Background\n\n${para("Background", 60)}`, `Battle\n\n${para("Battle", 120)}`, `Aftermath\n\n${para("Aftermath", 20)}`, "See also\n\nIron Bottom Sound", "References\n\nFrank, Richard (1990). Guadalcanal."].join("\n\n\n");
    const whole = articleExcerpt(text, 100_000);
    assert.ok(whole.includes("Aftermath paragraph 19") && !whole.includes("Frank, Richard") && !whole.includes("See also"), "the whole body, no reference tail");
    const cut = articleExcerpt(text, 9_000);
    assert.ok(cut.length <= 9_000, `${cut.length}`);
    assert.ok(cut.startsWith("The Naval Battle of Guadalcanal was fought") && cut.includes("\n\n\nAftermath\n") && cut.includes("Aftermath paragraph 0") && cut.includes("Background paragraph 0"), "lead, the start, and how it ended");
    assert.ok(!cut.includes("Battle paragraph 119"), "the middle gives way");
  });

  await scenario("N4 the cast: the people and ships the main article names most are read where they mention the topic", () => {
    const main = { title: "Naval Battle of Guadalcanal", revid: 10, timestamp: "2026-11-01T00:00:00Z", text: "The battle saw Rear Admiral Daniel J. Callaghan and Vice Admiral Hiroaki Abe clash; Hiei was crippled.\n\n\nBattle\n\nCallaghan died on the bridge. Abe withdrew. Hiei sank. Callaghan was hit. Willis A. Lee led South Dakota and Washington; Lee sank Kirishima. Washington fired. The United States Navy and Japan fought in World War II. Guadalcanal campaign. Iron Bottom Sound took the wrecks; Iron Bottom Sound grew. A Rear Admiral fell too. ISBN (identifier) ISBN" };
    const links = ["Daniel J. Callaghan", "Hiroaki Abe", "Japanese battleship Hiei", "Willis A. Lee", "USS Washington (BB-56)", "United States Navy", "Japan", "World War II", "Guadalcanal campaign", "Guadalcanal", "Iron Bottom Sound", "Battle of Savo Island", "Naval Battle of Guadalcanal", "1942", "Pacific War", "Rear Admiral", "ISBN (identifier)"];
    const picked = castCandidates(main, links, [main.title], 6);
    assert.deepEqual(picked.slice(0, 3), ["Daniel J. Callaghan", "Hiroaki Abe", "Japanese battleship Hiei"], "named in the lead and most often");
    assert.ok(picked.includes("Willis A. Lee") && picked.includes("USS Washington (BB-56)") && picked.includes("Iron Bottom Sound"), picked.join(" | "));
    for (const generic of ["United States Navy", "Japan", "World War II", "Guadalcanal campaign", "Guadalcanal", "Battle of Savo Island", "1942", "Pacific War", "Naval Battle of Guadalcanal", "Rear Admiral", "ISBN (identifier)"]) assert.ok(!picked.includes(generic), generic);
    assert.equal(topicPhrase("Naval Battle of Guadalcanal"), "Guadalcanal");
    assert.equal(topicPhrase("Attack on Pearl Harbor"), "Pearl Harbor");
    assert.equal(topicPhrase("Crossing the Rubicon"), "Rubicon");
    assert.equal(topicPhrase("Anglo-Zanzibar War"), "Anglo-Zanzibar");
    const callaghan = { title: "Daniel J. Callaghan", revid: 11, timestamp: "2026-10-01T00:00:00Z", text: "Daniel Judson Callaghan (July 26, 1890 – November 13, 1942) was an officer of the United States Navy.\n\n\nEarly life\n\nHe was born in San Francisco and studied at the Naval Academy, where he rowed and sailed every summer.\n\n\nWorld War II\n\nHe was killed in action on the bridge of San Francisco during the Naval Battle of Guadalcanal on 13 November 1942, and was awarded the Medal of Honor." };
    const ex = castExcerpt(callaghan, "Guadalcanal", 5_000)!;
    assert.ok(ex.startsWith("Daniel Judson Callaghan") && ex.includes("killed in action on the bridge") && !ex.includes("rowed and sailed"), ex);
    assert.equal(castExcerpt({ ...callaghan, title: "Japan", text: "Japan is an island country in East Asia.\n\n\nHistory\n\nIts history is long and has many periods across the centuries of its islands." } as typeof callaghan, "Guadalcanal", 5_000), undefined, "an article that never mentions the topic is not part of it");
  });

  await scenario("N5 Wikidata (CC0): dates to their precision, the place, counts and participants, cited by item and revision", () => {
    const time = (t: string, precision: number, rank = "normal") => ({ rank, mainsnak: { snaktype: "value", datavalue: { type: "time", value: { time: t, precision, calendarmodel: "http://www.wikidata.org/entity/Q1985727" } } } });
    const item = (id: string) => ({ rank: "normal", mainsnak: { snaktype: "value", datavalue: { type: "wikibase-entityid", value: { id } } } });
    const entity = {
      id: "Q1065588",
      lastrevid: 2_300_000_001,
      modified: "2026-09-01T10:00:00Z",
      labels: { en: { value: "Naval Battle of Guadalcanal" } },
      claims: {
        P580: [time("+1942-11-12T00:00:00Z", 11), time("+1942-11-01T00:00:00Z", 11, "deprecated")],
        P582: [time("+1942-11-15T00:00:00Z", 11)],
        P625: [{ rank: "normal", mainsnak: { snaktype: "value", datavalue: { type: "globecoordinate", value: { latitude: -9.25, longitude: 159.75 } } } }],
        P361: [item("Q1052327")],
        P710: [item("Q11220"), item("Q188842"), item("Q999")],
        P1120: [{ rank: "normal", mainsnak: { snaktype: "value", datavalue: { type: "quantity", value: { amount: "+1732", unit: "1" } } }, qualifiers: { P642: [{ snaktype: "value", datavalue: { type: "wikibase-entityid", value: { id: "Q11220" } } }] } }],
      },
    };
    assert.deepEqual(wikidataItemIds(entity), ["Q1052327", "Q11220", "Q188842", "Q999"]);
    const labels = new Map([["Q1052327", "Guadalcanal campaign"], ["Q11220", "United States Navy"], ["Q188842", "Imperial Japanese Navy"]]);
    const facts = wikidataFacts(entity, labels, "en");
    assert.deepEqual(facts.map((f) => f.metin), [
      "Naval Battle of Guadalcanal began on 12 November 1942.",
      "Naval Battle of Guadalcanal ended on 15 November 1942.",
      "Naval Battle of Guadalcanal is placed at 9.25° S, 159.75° E.",
      "Naval Battle of Guadalcanal was part of Guadalcanal campaign.",
      "Participants in Naval Battle of Guadalcanal included United States Navy, Imperial Japanese Navy.",
      "Naval Battle of Guadalcanal: 1,732 (of United States Navy) deaths.",
    ], "the deprecated start date and the unlabelled participant are left out");
    assert.ok(facts.every((f) => f.kaynak === "wikidata-q1065588" && f.alinti.startsWith("Q1065588 P") && f.alinti.length >= 20));
    assert.equal(wikidataFacts(entity, labels, "tr")[0]!.metin, "Naval Battle of Guadalcanal 12 Kasım 1942 tarihinde başladı.");
    assert.deepEqual(wikidataSource(entity), { id: "wikidata-q1065588", kunye: 'Wikidata, Q1065588 "Naval Battle of Guadalcanal" (revision 2300000001, 2026-09-01; CC0)', url: "https://www.wikidata.org/w/index.php?title=Q1065588&oldid=2300000001" });
    assert.equal(wikidataTime({ time: "-0049-01-10T00:00:00Z", precision: 9, calendarmodel: "http://www.wikidata.org/entity/Q1985786" }, "en"), "49 BC (Julian calendar)");
    assert.equal(wikidataTime({ time: "+1942-11-00T00:00:00Z", precision: 10 }, "tr"), "Kasım 1942");
    assert.equal(wikidataTime({ time: "+1900-00-00T00:00:00Z", precision: 7 }, "en"), undefined, "a century is no date");
  });

  await scenario("N6 research reads the main article, the cast and Wikidata; a fact still needs its quote; Wikidata offline is skipped", async () => {
    const mainText = [
      "The Naval Battle of Guadalcanal took place from 12 to 15 November 1942. Rear Admiral Daniel J. Callaghan led the American cruisers against Vice Admiral Hiroaki Abe, whose battleship Hiei was crippled.",
      `Battle\n\nCallaghan was killed on the bridge of San Francisco. Abe withdrew his force. Hiei sank on 14 November. Callaghan's ships fought at close range. On the night of 14 November Rear Admiral Willis A. Lee sank Kirishima. Lee commanded Washington. ${"Iron Bottom Sound filled with wrecks of many ships. ".repeat(40)}`,
      "Aftermath\n\nThe Japanese never again tried to bring battleships into the waters off Guadalcanal.",
      "References\n\nHammel, Eric (1988).",
    ].join("\n\n\n");
    const pages: Record<string, { text: string; revid: number; links?: string[]; qid?: string }> = {
      "Naval Battle of Guadalcanal": { text: mainText, revid: 100, links: ["Daniel J. Callaghan", "Hiroaki Abe", "Willis A. Lee", "World War II", "Japan"], qid: "Q1065588" },
      "Guadalcanal campaign": { text: `The Guadalcanal campaign was fought from August 1942 to February 1943 in the Solomon Islands. ${"It was a long campaign. ".repeat(40)}`, revid: 101 },
      "Daniel J. Callaghan": { text: "Daniel Judson Callaghan (1890 – 13 November 1942) was a rear admiral of the United States Navy.\n\n\nWorld War II\n\nCallaghan was killed in action aboard San Francisco during the Naval Battle of Guadalcanal and received the Medal of Honor posthumously.", revid: 102 },
      "Hiroaki Abe": { text: "Hiroaki Abe (1889 – 1949) was an admiral in the Imperial Japanese Navy.\n\n\nCareer\n\nAt the Naval Battle of Guadalcanal his force lost the battleship Hiei, and he was relieved of his command and forced to retire.", revid: 103 },
      "Willis A. Lee": { text: "Willis Augustus Lee Jr. (1888 – 1945) was a vice admiral of the United States Navy and an Olympic shooter.\n\n\nCareer\n\nHe commanded the shooting team at the 1920 Olympics, where he won five gold medals in a single meet.", revid: 104 },
    };
    const urls: string[] = [];
    let wikidataUp = true;
    const fetchJson = async (url: string): Promise<unknown> => {
      urls.push(url);
      const q = new URL(url).searchParams;
      if (url.startsWith("https://www.wikidata.org/")) {
        if (!wikidataUp) throw new Error("fetch failed");
        if (q.get("props") === "labels") return { entities: { Q1052327: { id: "Q1052327", labels: { en: { value: "Guadalcanal campaign" } } } } };
        return { entities: { Q1065588: { id: "Q1065588", lastrevid: 7, modified: "2026-09-01T00:00:00Z", labels: { en: { value: "Naval Battle of Guadalcanal" } }, claims: { P580: [{ rank: "normal", mainsnak: { snaktype: "value", datavalue: { type: "time", value: { time: "+1942-11-12T00:00:00Z", precision: 11 } } } }], P361: [{ rank: "normal", mainsnak: { snaktype: "value", datavalue: { type: "wikibase-entityid", value: { id: "Q1052327" } } } }] } } } };
      }
      if (q.get("list") === "search") return { query: { search: [{ title: "Naval Battle of Guadalcanal" }, { title: "Guadalcanal campaign" }] } };
      const page = pages[q.get("titles") ?? ""];
      if (!page) return { query: { pages: { "-1": { title: q.get("titles"), missing: "" } } } };
      if (q.get("prop") === "links") return { query: { pages: { "1": { title: q.get("titles"), links: (page.links ?? []).map((title) => ({ ns: 0, title })) } } } };
      if (q.get("prop") === "pageprops") return { query: { pages: { "1": { title: q.get("titles"), ...(page.qid ? { pageprops: { wikibase_item: page.qid } } : {}) } } } };
      return { query: { pages: { "1": { title: q.get("titles"), extract: page.text, revisions: [{ revid: page.revid, timestamp: "2026-11-01T00:00:00Z" }] } } } };
    };
    const id = sourceId;
    const mainAnswer = JSON.stringify({ olgular: [
      { metin: "The battle lasted from 12 to 15 November 1942.", kaynak: id("Naval Battle of Guadalcanal"), alinti: "The Naval Battle of Guadalcanal took place from 12 to 15 November 1942." },
      { metin: "Callaghan died on his flagship's bridge.", kaynak: id("Naval Battle of Guadalcanal"), alinti: "Callaghan was killed on the bridge of San Francisco." },
      { metin: "Lee's force sank Kirishima.", kaynak: id("Naval Battle of Guadalcanal"), alinti: "On the night of 14 November Rear Admiral Willis A. Lee sank Kirishima." },
      { metin: "Japan never again sent battleships there.", kaynak: id("Naval Battle of Guadalcanal"), alinti: "The Japanese never again tried to bring battleships into the waters off Guadalcanal." },
      { metin: "The campaign ran until February 1943.", kaynak: id("Guadalcanal campaign"), alinti: "The Guadalcanal campaign was fought from August 1942 to February 1943" },
      { metin: "Invented: Abe had four battleships.", kaynak: id("Naval Battle of Guadalcanal"), alinti: "Abe led four battleships into Iron Bottom Sound." },
    ] });
    const castAnswer = JSON.stringify({ olgular: [
      { metin: "Callaghan received the Medal of Honor after his death.", kaynak: id("Daniel J. Callaghan"), alinti: "received the Medal of Honor posthumously" },
      { metin: "Abe was relieved of his command after losing Hiei.", kaynak: id("Hiroaki Abe"), alinti: "he was relieved of his command and forced to retire" },
    ] });
    const openai = new FakeProvider([mainAnswer, castAnswer, mainAnswer, castAnswer], { promptTokens: 20_000, completionTokens: 4_000 });
    const budget = new V3Budget({ providers: { openai } });
    const logs: string[] = [];
    const out = await researchTopic({ cacheDir: os.tmpdir(), konu: "Naval Battle of Guadalcanal", donem: "1942", dil: "en", budget, model: { provider: "openai", model: "gpt-4.1-mini" }, seconds: 180, fetchJson, web: false, log: (s) => logs.push(s) });
    assert.deepEqual(budget.ledger.map((e) => e.step), ["arastirma", "arastirma-kadro"]);
    const castPrompt = openai.calls[1]!.prompt;
    assert.ok(castPrompt.includes('title="Daniel J. Callaghan"') && castPrompt.includes('title="Hiroaki Abe"') && !castPrompt.includes("Olympic shooter"), "Lee's article never mentions the battle, so it is not read for the cast");
    assert.ok(!openai.calls[0]!.prompt.includes("Hammel, Eric"), "no reference tail in the read");
    assert.deepEqual(out.bank.olgular.map((o) => o.kaynak), [
      "wikipedia-naval-battle-of-guadalcanal", "wikipedia-naval-battle-of-guadalcanal", "wikipedia-naval-battle-of-guadalcanal", "wikipedia-naval-battle-of-guadalcanal", "wikipedia-guadalcanal-campaign",
      "wikidata-q1065588", "wikidata-q1065588", "wikipedia-daniel-j-callaghan", "wikipedia-hiroaki-abe",
    ]);
    assert.equal(out.bank.reddedilen, 1, "the invented quote is still thrown out");
    assert.deepEqual(out.bank.kaynaklar.map((k) => k.id), ["wikipedia-naval-battle-of-guadalcanal", "wikipedia-guadalcanal-campaign", "wikipedia-daniel-j-callaghan", "wikipedia-hiroaki-abe", "wikidata-q1065588"]);
    assert.ok(out.bank.kaynaklar.find((k) => k.id === "wikidata-q1065588")!.kunye.includes("CC0"));
    assert.equal(out.bank.alintilar.length, out.bank.olgular.length, "every fact keeps its evidence");
    assert.ok(logs.some((l) => l.includes("kadro makaleleri \"Daniel J. Callaghan\" (rev 102)")) && logs.some((l) => l.includes("ana makaleler 5, kadro 2) + Wikidata 2")), logs.join("\n"));
    assert.ok(urls.every((u) => u.startsWith("https://en.wikipedia.org/w/api.php?") || u.startsWith("https://www.wikidata.org/w/api.php?")));
    // Offline Wikidata and a broken link list: a line in the log, the research goes on.
    wikidataUp = false;
    const offline = await researchTopic({ cacheDir: os.tmpdir(), konu: "Naval Battle of Guadalcanal", donem: "1942", dil: "en", budget, model: { provider: "openai", model: "gpt-4.1-mini" }, seconds: 180, web: false, fetchJson: async (u) => { if (new URL(u).searchParams.get("prop") === "links") throw new Error("COMMONS_HTTP_503"); return fetchJson(u); }, log: (s) => logs.push(s) });
    assert.ok(logs.some((l) => l.startsWith("araştırma: Wikidata okunamadı (fetch failed)")) && logs.some((l) => l.startsWith("araştırma: kadro makaleleri okunamadı (COMMONS_HTTP_503)")), logs.slice(-4).join("\n"));
    assert.equal(offline.bank.olgular.length, 5);
    assert.ok(!offline.bank.kaynaklar.some((k) => k.id.startsWith("wikidata-")));
  });

  await scenario("N6b the battle infobox (Siege of Baghdad 1638, owner 13 Nov 2026: the defenders' strength was missing): strength, losses, commanders per side, each quoting its field; no box, a malformed or a person's box give nothing", async () => {
    const wikitext = `{{Short description|Part of the Ottoman–Safavid War (1623–1639)}}
{{Infobox military conflict
| conflict          = Siege of Baghdad
| part_of           = the [[Ottoman–Safavid War (1623–1639)]]
| image             = Verovering van Bagdad door de Turken, 1638.jpg
| caption           = ''Conquest of Baghdad by the Ottoman in 1638'', by [[Caspar Luyken]], 1896.
| date              = 15 November – 25 December 1638
| location          = [[Baghdad]]
| coordinates       = {{coord|display=inline,title}}
| territory         = The [[Ottoman Empire|Ottomans]] re-capture Baghdad and re-establish [[Ottoman Iraq]]
| result            = Ottoman victory
| combatant1        = {{flagicon image|Safavid Flag.svg}} [[Safavid Iran|Safavid Empire]]
| combatant2        = {{Flagicon image|Flag of Ottoman Empire (1517-1793).svg}} [[Ottoman Empire]]
| commander1        = {{flagicon image|Safavid Flag.svg}} [[Bektash Mirimanidze|Bektash Khan Gorji]]{{pow}}<ref name="pows">{{Cite book |last=X |title=Y |pages=165}}</ref><br>{{flagicon image|Safavid Flag.svg}} Saru Khan{{KIA}}
| commander2        = {{Flagicon image|Flag of Ottoman Empire (1517-1793).svg}} [[Murad IV|Sultan Murad IV]]<br/> [[Tayyar Mehmed Pasha|Grand Vizier Tayyar Mehmed Pasha]]{{KIA}}
| units1            =
| strength1         = 40,000 infantry<br>211 fortified city towers<ref name="Islamic">{{cite book|last=Mikaberidze|title=Conflict and Conquest in the Islamic World|page=177}}</ref><br>100 cannons
| strength2         = 108,589 (35,000 infantry and 73,589 cavalry)
* 88,000 engaged<br>200 cannons<ref name="Islamic"/>
| casualties1       = 20,000+ Massacred<ref name="pows"></ref>
| casualties2       = Heavy
| casualties3       = Most of the city residents were massacred by the Ottomans after the capture<ref name="Islamic"/>
| campaignbox       = {{Campaignbox Ottoman–Safavid War (1623–39)}}
}}
The '''siege of Baghdad''' ({{Langx|fa|محاصره بغداد}}) in the winter of 1638 marked the re-establishment of [[Ottoman Iraq|Ottoman control over Iraq]].`;
    const box = parseInfobox(wikitext)!;
    assert.equal(box.kind, "Infobox military conflict");
    const field = (n: string) => box.fields.find((f) => f.name === n)?.value;
    assert.equal(field("strength1"), "40,000 infantry; 211 fortified city towers; 100 cannons", "the defenders' garrison, footnote out");
    assert.equal(field("strength2"), "108,589 (35,000 infantry and 73,589 cavalry); 88,000 engaged; 200 cannons");
    assert.equal(field("casualties1"), "20,000+ Massacred");
    assert.equal(field("commander1"), "Bektash Khan Gorji (prisoner of war); Saru Khan (killed in action)", "links to their label, flags gone, fates said");
    assert.equal(field("location"), "Baghdad");
    assert.ok(!box.fields.some((f) => /image|caption|campaignbox|coordinates|units1|part_of/.test(f.name)), "only the fields that matter for the story");
    const { facts, text } = infoboxFacts("Siege of Baghdad (1638)", box, sourceId("Siege of Baghdad (1638)"), "en");
    const strength1 = facts.find((f) => f.alinti.includes("strength1"))!;
    assert.equal(strength1.metin, "Strength of the Safavid Empire side in the Siege of Baghdad (1638): 40,000 infantry; 211 fortified city towers; 100 cannons.");
    assert.equal(strength1.alinti, 'Wikipedia infobox of "Siege of Baghdad (1638)", strength1 (Safavid Empire): 40,000 infantry; 211 fortified city towers; 100 cannons', "the quote is the field's own text, marked as the infobox's");
    assert.ok(facts.some((f) => f.metin === "Casualties and losses of the Safavid Empire side in the Siege of Baghdad (1638): 20,000+ Massacred."));
    assert.ok(facts.every((f) => f.alinti.length <= 300 && text.includes(f.alinti) && f.kaynak === "wikipedia-siege-of-baghdad-1638"));
    assert.deepEqual(facts.slice(0, 4).map((f) => f.alinti.split(", ")[1]!.split(/[ :]/)[0]), ["strength1", "strength2", "casualties1", "casualties2"], "numbers first");
    // Through the fetch, pinned to the revision read; a quote is still checked like any other.
    const urls: string[] = [];
    const answer = { query: { pages: [{ title: "Siege of Baghdad (1638)", revisions: [{ revid: 1378917458, slots: { main: { content: wikitext } } }] }] } };
    const article = { title: "Siege of Baghdad (1638)", revid: 1378917458, timestamp: "2026-11-13T00:00:00Z", text: "The siege of Baghdad in the winter of 1638 marked the re-establishment of Ottoman control over Iraq." };
    const fetched = await fetchInfoboxFacts(async (u) => (urls.push(u), answer), article, "tr");
    assert.equal(fetched.length, facts.length);
    assert.ok(fetched.some((f) => f.metin === "Siege of Baghdad (1638) — Safavid Empire tarafının gücü: 40,000 infantry; 211 fortified city towers; 100 cannons."));
    const q = new URL(urls[0]!).searchParams;
    assert.ok(q.get("revids") === "1378917458" && q.get("rvsection") === "0" && q.get("prop") === "revisions" && urls[0]!.startsWith("https://en.wikipedia.org/w/api.php?"));
    assert.deepEqual(await fetchInfoboxFacts(async () => ({ query: { pages: [{ revisions: [{ revid: 999, slots: { main: { content: wikitext } } }] }] } }), article, "en"), [], "another revision's wikitext is not this article's");
    assert.equal((await fetchInfoboxFacts(async () => answer, article, "en", 3)).length, 3, "bounded");
    // Nothing: no infobox, a person's infobox, an unclosed one, an empty one, an old cache's or an odd answer.
    assert.equal(parseInfobox("The siege of Baghdad in 1638 ended Safavid rule."), undefined);
    assert.equal(parseInfobox("{{Infobox officeholder\n| name = Murad IV\n| strength1 = 1\n}}"), undefined, "not a battle's box");
    assert.equal(parseInfobox("{{Infobox military conflict\n| strength1 = 40,000 infantry {{pow\n| result = Ottoman victory\n"), undefined, "malformed: never closed");
    assert.equal(parseInfobox("{{Infobox military conflict\n| image = x.jpg\n| strength1 = <ref>only a note</ref>\n}}"), undefined, "no field with text");
    for (const odd of [{ query: { pages: { "1": { title: "Siege of Baghdad (1638)", extract: "plain text", revisions: [{ revid: 1378917458, timestamp: "2026-11-13T00:00:00Z" }] } } } }, {}, null, "html", { query: { pages: [{ revisions: [{ revid: 1378917458, slots: { main: { content: 42 } } }] }] } }]) {
      assert.deepEqual(await fetchInfoboxFacts(async () => odd, article, "en"), [], JSON.stringify(odd));
    }
    // Bounded in size: a huge field is cut at a list item, a huge wikitext is not walked past its limit.
    const huge = parseInfobox(`{{Infobox battle\n| strength1 = ${Array.from({ length: 400 }, (_, i) => `${i + 1},000 men of unit ${i}`).join("<br>")}\n}}`)!;
    assert.ok(huge.fields[0]!.value.length <= 220 && /men of unit \d+$/.test(huge.fields[0]!.value), huge.fields[0]!.value);
    assert.equal(wikitextToPlain("{{ubl|[[Ottoman Empire]]|{{flagicon|Iran}} [[Safavid Iran|Safavids]]}}"), "Ottoman Empire; Safavids");
    // Waterloo's box (13 Nov 2026): block templates and <hr> keep numbers apart, an approximate count and a flag-labelled count are said.
    assert.equal(wikitextToPlain("{{tree list}}\n* '''Total''': 118,000\n** 7,500 gunners{{sfn|Bodart|1908|p=487}}{{tree list/end}}{{Ubl|{{*}}282{{ndash}}288 guns{{#tag:ref|Bodart's older estimate.{{sfn|Bodart|1908}}|group=nb}}}}<hr />Wellington's army: {{approximately|68,000}} soldiers\n** {{flagicon|Nassau}} 3,000"), "Total: 118,000; 7,500 gunners; 282 – 288 guns; Wellington's army: c. 68,000 soldiers; Nassau 3,000");
    assert.equal(wikitextToPlain("26,000–27,000{{efn|24–26,000}}{{Ubl|{{*}}25,000 killed}}"), "26,000–27,000; 25,000 killed", "a footnote's number never joins the count");
    // 14 Nov 2026: a count written through a number template kept its words and lost its number ("infantry").
    assert.equal(wikitextToPlain("{{formatnum:40000}} infantry{{efn|est.}}<br>{{val|100}} cannons<br>{{nts|211}} towers<br>{{sort|20000|20,000+}} massacred<br>{{formatnum:12500|R}} cavalry"), "40,000 infantry; 100 cannons; 211 towers; 20,000+ massacred; 12500 cavalry");

    // In the research: the infobox's facts join the bank with their evidence, free; offline or off they are skipped softly.
    const mainText = `${article.text} ${"Murad IV led the army from Constantinople across Anatolia to the walls of the city. ".repeat(20)}`;
    const fetchJson = async (url: string): Promise<unknown> => {
      const p = new URL(url).searchParams;
      if (p.get("list") === "search") return { query: { search: [{ title: "Siege of Baghdad (1638)" }] } };
      if (p.get("prop") === "revisions" && p.get("revids")) return answer;
      return { query: { pages: { "1": { title: "Siege of Baghdad (1638)", extract: mainText, revisions: [{ revid: 1378917458, timestamp: "2026-11-13T00:00:00Z" }] } } } };
    };
    const mid = sourceId("Siege of Baghdad (1638)");
    const quoted = ["The siege of Baghdad in the winter of 1638 marked the re-establishment of Ottoman control over Iraq.", "Murad IV led the army from Constantinople across Anatolia"];
    const modelAnswer = JSON.stringify({ olgular: [...quoted.map((alinti, i) => ({ metin: `Fact ${i}.`, kaynak: mid, alinti })), { metin: "Fact 2.", kaynak: mid, alinti: quoted[1] }, { metin: "Fact 3.", kaynak: mid, alinti: quoted[0] }, { metin: "Fact 4.", kaynak: mid, alinti: quoted[1] }, { metin: "Invented: the garrison was about 20,000.", kaynak: mid, alinti: "The Safavid garrison numbered about 20,000 men." }] });
    const logs: string[] = [];
    const research = (fj: (u: string) => Promise<unknown>, extra: { infobox?: boolean } = {}) =>
      researchTopic({ cacheDir: os.tmpdir(), konu: "Siege of Baghdad", donem: "1638", dil: "en", budget: new V3Budget({ providers: { openai: new FakeProvider([modelAnswer]) } }), model: { provider: "openai", model: "gpt-4.1-mini" }, seconds: 60, cast: false, wikidata: false, web: false, fetchJson: fj, log: (s) => logs.push(s), ...extra });
    const out = await research(fetchJson);
    const defenders = out.bank.alintilar.find((f) => f.alinti.includes("strength1 (Safavid Empire)"))!;
    assert.ok(defenders && out.bank.olgular.some((o) => o.metin === defenders.metin && o.kaynak === mid), "the defenders' strength is in the bank the writer reads");
    assert.equal(out.bank.reddedilen, 1, "the invented garrison is still thrown out");
    assert.equal(out.bank.olgular.length, 5 + facts.length);
    assert.ok(logs.some((l) => l.includes(`bilgi kutusu olguları (güç, kayıp, komutan, sonuç) "Siege of Baghdad (1638)" ${facts.length}`)) && out.bank.aciklama.includes("bilgi kutusu"), logs.join("\n"));
    logs.length = 0;
    const offline = await research(async (u) => { if (new URL(u).searchParams.get("revids")) throw new Error("COMMONS_HTTP_503"); return fetchJson(u); });
    assert.equal(offline.bank.olgular.length, 5);
    assert.ok(logs.some((l) => l.startsWith('araştırma: "Siege of Baghdad (1638)" bilgi kutusu okunamadı (COMMONS_HTTP_503)')), logs.join("\n"));
    assert.equal((await research(fetchJson, { infobox: false })).bank.olgular.length, 5);
  });

  await scenario("N9 the open web (owner, 12 Nov 2026): reputable pages read politely, a fact kept only with its quote in that page, searches booked; off, Ollama and offline skip softly", async () => {
    const wiki = `The Naval Battle of Guadalcanal took place from 12 to 15 November 1942. Rear Admiral Daniel J. Callaghan led the American cruisers. ${"The fighting at night was confused and fierce. ".repeat(30)}`;
    const fetchJson = async (url: string): Promise<unknown> => {
      const q = new URL(url).searchParams;
      if (q.get("list") === "search") return { query: { search: [{ title: "Naval Battle of Guadalcanal" }] } };
      return { query: { pages: { "1": { title: "Naval Battle of Guadalcanal", extract: wiki, revisions: [{ revid: 100, timestamp: "2026-11-01T00:00:00Z" }] } } } };
    };
    const wikiId = sourceId("Naval Battle of Guadalcanal");
    const mainAnswer = JSON.stringify({ olgular: [
      { metin: "The battle lasted from 12 to 15 November 1942.", kaynak: wikiId, alinti: "The Naval Battle of Guadalcanal took place from 12 to 15 November 1942." },
      { metin: "Callaghan led the American cruisers.", kaynak: wikiId, alinti: "Rear Admiral Daniel J. Callaghan led the American cruisers." },
      { metin: "The night fighting was confused.", kaynak: wikiId, alinti: "The fighting at night was confused and fierce." },
      { metin: "It was fierce at night.", kaynak: wikiId, alinti: "The fighting at night was confused and fierce. The fighting" },
      { metin: "The battle was in 1942, at night.", kaynak: wikiId, alinti: "took place from 12 to 15 November 1942. Rear Admiral" },
    ] });
    const filler = "The cruisers fought at very close range in the dark, and many of their crews never saw the enemy they fired at. ".repeat(16);
    const navyHtml = `<html><head><title>The Naval Battle of Guadalcanal, 12-15 November 1942</title><meta property="og:site_name" content="Naval History and Heritage Command"><script>var t = "In the night of 13 November the destroyer Laffey nearly collided with Hiei";</script><style>.x{color:red}</style></head><body><nav><ul><li>Sign up for our newsletter and get the latest research updates from the archive</li></ul></nav><main><h1>Guadalcanal</h1><p>At 01:48 on 13 November 1942 the destroyer Laffey passed so close to the battleship Hiei that the two ships nearly collided.</p><p>${filler}</p></main><footer>This is an official website of the Department of the Navy, all rights reserved.</footer></body></html>`;
    const museumHtml = `<html><head><title>Guadalcanal: The Naval Battles &amp; Their Cost</title></head><body><div><p>The light cruiser Juneau was sunk by the submarine I-26 on 13 November 1942, and only ten of her crew survived.</p><p>The battle was fought from 12 to 15 November 1942 and decided the campaign at sea.</p><p>${filler}</p></div></body></html>`;
    const pageUrls = { navy: "https://www.history.navy.mil/research/histories/guadalcanal.html", museum: "https://www.nationalww2museum.org/war/articles/guadalcanal-naval?utm_source=x" };
    const hits = [
      { url: "https://en.wikipedia.org/wiki/Naval_Battle_of_Guadalcanal", title: "Wikipedia" },
      { url: "https://www.reddit.com/r/history/comments/1/guadalcanal", title: "Reddit" },
      { url: "https://www.youtube.com/watch?v=abc", title: "Video" },
      { url: "http://insecure.example.org/guadalcanal", title: "Insecure" },
      { url: "https://www.example.edu/guadalcanal.pdf", title: "A PDF" },
      { url: "https://forum.example.com/t/guadalcanal", title: "A forum" },
      { url: "https://offline.example.org/guadalcanal", title: "Offline" },
      { url: "https://blocked.example.com/private/guadalcanal", title: "Robots" },
      { url: "https://broken.example.net/guadalcanal", title: "Broken" },
      { url: pageUrls.museum, title: "Museum" },
      { url: pageUrls.navy, title: "NHHC" },
      { url: "https://www.history.navy.mil/research/other.html", title: "NHHC again" },
    ];
    const searched: { prompt: string; model: string }[] = [];
    const search = async (prompt: string, opts: { model: string; maxOutputTokens: number }) => {
      searched.push({ prompt, model: opts.model });
      return { hits, searches: 1, inputTokens: 9_000, outputTokens: 300 };
    };
    const fetched: string[] = [];
    const fetchPage = async (url: string) => {
      fetched.push(url);
      const u = new URL(url);
      if (u.hostname === "offline.example.org") return { ok: false as const, reason: "ağ: fetch failed" };
      if (u.pathname === "/robots.txt") return u.hostname === "blocked.example.com" ? { ok: true as const, body: "User-agent: *\nDisallow: /private\n", contentType: "text/plain", finalUrl: url } : { ok: false as const, reason: "HTTP 404" };
      if (u.hostname === "broken.example.net") return { ok: false as const, reason: "HTTP 500" };
      if (u.hostname === "www.history.navy.mil") return { ok: true as const, body: navyHtml, contentType: "text/html; charset=utf-8", finalUrl: url };
      if (u.hostname === "www.nationalww2museum.org") return { ok: true as const, body: museumHtml, contentType: "text/html", finalUrl: url };
      return { ok: false as const, reason: "HTTP 404" };
    };
    const navyId = webSourceId(pageUrls.navy);
    const museumId = webSourceId(cleanUrl(pageUrls.museum));
    const webAnswer = JSON.stringify({ olgular: [
      { metin: "Laffey nearly rammed Hiei at 01:48.", kaynak: navyId, alinti: "At 01:48 on 13 November 1942 the destroyer Laffey passed so close to the battleship Hiei that the two ships nearly collided." },
      { metin: "Read from the page's script.", kaynak: navyId, alinti: "In the night of 13 November the destroyer Laffey nearly collided with Hiei" },
      { metin: "Read from the menu.", kaynak: navyId, alinti: "Sign up for our newsletter and get the latest research updates" },
      { metin: "Only ten of Juneau's crew survived her sinking by I-26.", kaynak: museumId, alinti: "The light cruiser Juneau was sunk by the submarine I-26 on 13 November 1942, and only ten of her crew survived." },
      { metin: "The battle was fought from 12 to 15 November 1942.", kaynak: museumId, alinti: "The battle was fought from 12 to 15 November 1942" },
      { metin: "Invented: Juneau carried 900 men.", kaynak: museumId, alinti: "Juneau carried nine hundred men into the sound." },
    ] });
    const tmp = mkdtempSync(path.join(os.tmpdir(), "v3-web-"));
    const logs: string[] = [];
    const openai = new FakeProvider([mainAnswer, webAnswer], { promptTokens: 20_000, completionTokens: 2_000 });
    const budget = new V3Budget({ providers: { openai } });
    type ResearchInput = Parameters<typeof researchTopic>[0];
    const research = (b: V3Budget, web: ResearchInput["web"], extra: Partial<ResearchInput> = {}) =>
      researchTopic({ cacheDir: tmp, konu: "Naval Battle of Guadalcanal", donem: "1942", dil: "en", budget: b, model: { provider: "openai", model: "gpt-4.1-mini" }, seconds: 60, cast: false, wikidata: false, fetchJson, web, env: {}, log: (s) => logs.push(s), ...extra });
    const out = await research(budget, { search, fetchPage, cacheDir: path.join(tmp, "web"), today: "2026-11-12" });
    // Three searches, each booked: OpenAI's $0.01 fee and the reported tokens, which hold its 8,000-token block (gpt-4.1-mini).
    assert.deepEqual(budget.ledger.map((e) => e.step), ["arastirma", "arastirma-web-arama", "arastirma-web-arama", "arastirma-web-arama", "arastirma-web"]);
    const searchCost = 0.01 + 9_000 * 0.4e-6 + 300 * 1.6e-6;
    for (const e of budget.ledger.filter((x) => x.step === "arastirma-web-arama")) assert.ok(Math.abs(e.costUsd - searchCost) < 1e-6 && e.ceilingUsd > 0.0145 && e.ceilingUsd < 0.0155, JSON.stringify(e));
    assert.equal(searched.length, 3);
    assert.ok(searched[0]!.prompt.includes("Naval Battle of Guadalcanal 1942") && /museums, national archives/.test(searched[0]!.prompt) && searched[1]!.prompt.includes("timeline"));
    assert.ok(searched.every((s) => s.model === "gpt-4.1-mini") && /Do not use Wikipedia, social media, forums, video sites/.test(searched[0]!.prompt));
    // Never fetched: Wikipedia (read already), social media, video, http, a PDF, a forum, a second page of the same site, a robots-refused path.
    assert.ok(!fetched.some((u) => /wikipedia|reddit|youtube|insecure|\.pdf|forum\.|other\.html|\/private\//.test(u)), fetched.join("\n"));
    assert.ok(fetched.includes("https://blocked.example.com/robots.txt"));
    const webLog = logs.find((l) => l.startsWith("araştırma: web — "))!;
    assert.ok(webLog.includes("3 arama") && webLog.includes("Wikipedia (zaten okundu) 1") && webLog.includes("sosyal medya 1") && webLog.includes("video sitesi 1") && webLog.includes("forum 1") && webLog.includes("2 sayfa okundu"), webLog);
    assert.ok(webLog.includes("robots.txt izin vermiyor") && webLog.includes("ağ: fetch failed") && webLog.includes("HTTP 500"), webLog);
    // The official site is read before the museum; the page's script, menu and footer are not its text.
    const webPrompt = openai.calls[1]!.prompt;
    assert.ok(webPrompt.indexOf(navyId) < webPrompt.indexOf(museumId) && webPrompt.includes("KNOWN FACTS") && webPrompt.includes("Callaghan led the American cruisers."));
    assert.ok(!webPrompt.includes("newsletter") && !webPrompt.includes("var t =") && !webPrompt.includes("Department of the Navy, all rights"));
    assert.ok(webPrompt.includes('title="Guadalcanal: The Naval Battles & Their Cost"'), "entities decoded");
    // Kept: the two quoted facts that add to Wikipedia. Dropped: script and menu quotes, the invented one, the repeat.
    const webFacts = out.bank.alintilar.filter((f) => f.kaynak.startsWith("web-"));
    assert.deepEqual(webFacts.map((f) => f.metin), ["Laffey nearly rammed Hiei at 01:48.", "Only ten of Juneau's crew survived her sinking by I-26."]);
    assert.equal(out.bank.reddedilen, 3, "three quotes are not in their page's text");
    assert.ok(logs.some((l) => l.includes("web olguları 2") && l.includes("1 olgu Wikipedia'dakini tekrarladığı için")), logs.join("\n"));
    const navySource = out.bank.kaynaklar.find((k) => k.id === navyId)!;
    assert.deepEqual(navySource, { id: navyId, kunye: 'Naval History and Heritage Command, "The Naval Battle of Guadalcanal, 12-15 November 1942" (history.navy.mil, read 2026-11-12)', url: pageUrls.navy });
    assert.equal(out.bank.kaynaklar.find((k) => k.id === museumId)!.url, "https://www.nationalww2museum.org/war/articles/guadalcanal-naval", "tracking parameters dropped");
    assert.match(navyId, /^web-history-navy-mil-[0-9a-f]{8}$/);
    assert.ok(out.bank.aciklama.includes("görselleri alınmadı"));
    const episodeCheck = validateEpisode({ ...episode(), kaynaklar: out.bank.kaynaklar });
    assert.ok(!episodeCheck.errors.some((e) => e.path.startsWith("$.kaynaklar")), JSON.stringify(episodeCheck.errors.filter((e) => e.path.startsWith("$.kaynaklar"))));

    // A day later the same searches come from the cache: no fee, no call.
    const again = new V3Budget({ providers: { openai: new FakeProvider([mainAnswer, webAnswer], { promptTokens: 20_000, completionTokens: 2_000 }) } });
    await research(again, { search: async () => assert.fail("a cached search is not made again"), fetchPage: async () => assert.fail("a cached page is not fetched again"), cacheDir: path.join(tmp, "web"), today: "2026-11-12" });
    assert.deepEqual(again.ledger.map((e) => e.step), ["arastirma", "arastirma-web"]);

    // Offline search: one line per search, the research goes on with Wikipedia alone.
    logs.length = 0;
    const offline = await research(new V3Budget({ providers: { openai: new FakeProvider([mainAnswer]) } }), { search: async () => { throw new Error("fetch failed"); }, fetchPage, cacheDir: path.join(tmp, "web-offline"), today: "2026-11-12" });
    assert.equal(logs.filter((l) => /^araştırma: web araması ".+" yapılamadı \(fetch failed\); atlandı$/.test(l)).length, 3, logs.join("\n"));
    assert.equal(offline.bank.olgular.length, 5);
    assert.ok(!offline.bank.kaynaklar.some((k) => k.id.startsWith("web-")));

    // Off by the setting, and on Ollama: no search at all, a line in the log.
    const cases: [Record<string, string>, ResearchInput["model"], string][] = [[{ ATOLYE_V3_WEB_ARASTIRMA: "0" }, { provider: "openai", model: "gpt-4.1-mini" }, "ATOLYE_V3_WEB_ARASTIRMA=0"], [{}, { provider: "ollama" }, "sağlayıcı ollama"]];
    for (const [env, model, why] of cases) {
      logs.length = 0;
      const b = new V3Budget({ providers: { openai: new FakeProvider([mainAnswer]), ollama: new FakeProvider([mainAnswer]) } });
      await research(b, { search: async () => assert.fail("no search when off"), fetchPage }, { env, model });
      assert.ok(logs.some((l) => l.startsWith("araştırma: açık web araştırması atlandı (") && l.includes(why)), logs.join("\n"));
      assert.ok(!b.ledger.some((e) => e.step.startsWith("arastirma-web")));
    }
    assert.match(webSkipReason({ model: "gpt-4.1" }, { provider: "openai", model: "gpt-4.1" }, {}) ?? "", /fiyatı sabit değil/, "a search model without a fixed search price is not used");

    // The cap holds for searches: a search that would cross it is not made, and nothing falls back to a free model.
    const tight = new V3Budget({ providers: {}, capUsd: 0.02, fallback: { provider: "ollama" } });
    let ran = 0;
    await tight.paid("arastirma-web-arama", { provider: "openai", model: "gpt-4.1-mini" }, 0.015, async () => (ran++, { value: 1, costUsd: 0.0151 }));
    await assert.rejects(tight.paid("arastirma-web-arama", { provider: "openai", model: "gpt-4.1-mini" }, 0.015, async () => (ran++, { value: 1 })), /V3_BUDGET_EXCEEDED/);
    assert.equal(ran, 1);
    assert.equal(tight.spentUsd, 0.0151);
  });

  await scenario("N10 the web page rules: robots.txt groups, refused hosts, HTML to text, OpenAI's answer, and the fetch reaches public https hosts only", async () => {
    const robots = "User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /search\nDisallow: /*.php$\nAllow: /search/about\n\nUser-agent: AtolyeV3\nUser-agent: OtherBot\nDisallow: /drafts/\n";
    assert.equal(robotsAllows(robots, "/history/guadalcanal"), true);
    assert.equal(robotsAllows(robots, "/drafts/x"), false, "its own group");
    assert.equal(robotsAllows(robots, "/search?q=x"), true, "its own group replaces the * group");
    assert.equal(robotsAllows(robots, "/search?q=x", "SomeBot"), false);
    assert.equal(robotsAllows(robots, "/search/about", "SomeBot"), true, "the longer Allow wins");
    assert.equal(robotsAllows(robots, "/page.php", "SomeBot"), false);
    assert.equal(robotsAllows(robots, "/page.php?x=1", "SomeBot"), true, "$ anchors the end");
    assert.equal(robotsAllows("", "/x"), true);
    assert.equal(webRefusal("https://de.m.wikipedia.org/wiki/X"), "Wikipedia (zaten okundu)");
    assert.equal(webRefusal("https://www.quora.com/q"), "sosyal medya");
    assert.equal(webRefusal("https://example.org/forums/topic/1"), "forum");
    assert.equal(webRefusal("https://www.grokipedia.com/page/X"), "içerik çiftliği / ödev / yapay zekâ sitesi");
    assert.equal(webRefusal("https://www.history.navy.mil/a.html"), undefined);
    const article = Array.from({ length: 6 }, (_, i) => "Sentence " + i + " of the article is long enough to count as one of the real sentences of its text.").join(" ");
    assert.equal(copiesWikipedia(article + " A footer line.", normalizeForMatch(article)), true, "a mirror of the article read is not another source");
    assert.equal(copiesWikipedia(article.replace(/article/g, "report"), normalizeForMatch(article)), false);
    assert.ok(reputableScore("https://www.history.navy.mil/x") > reputableScore("https://www.nationalww2museum.org/x") && reputableScore("https://www.nationalww2museum.org/x") > reputableScore("https://blog.example.com/x"));
    assert.equal(isPrimarySourceUrl("https://avalon.law.yale.edu/15th_century/treaty.asp"), true);
    assert.equal(isPrimarySourceUrl("https://www.history.navy.mil/research/archives/digitized-collections/guadalcanal.html"), true);
    assert.equal(isPrimarySourceUrl("https://www.history.navy.mil/browse-by-topic/overview.html"), false);
    assert.ok(reputableScore("https://avalon.law.yale.edu/15th_century/treaty.asp") > reputableScore("https://history.yale.edu/overview"), "primary-source archive outranks general summary in same tier");
    assert.match(webSearchPrompt("Siege of Baghdad 1638"), /Prioritize digitized primary sources and contemporaneous records/);
    const t = htmlToText(`<title>A &#8211; B</title><body><p>First paragraph is long enough to be kept as page text here.</p><div>short</div><aside>Related articles you might enjoy reading next time around</aside><p>Second&nbsp;paragraph, also long enough to be kept as page text.</p></body>`, "https://www.example.org/x");
    assert.deepEqual(t, { title: "A – B", site: "example.org", text: "First paragraph is long enough to be kept as page text here.\nSecond paragraph, also long enough to be kept as page text." });
    const answer = readSearchAnswer({ output: [
      { type: "web_search_call", action: { type: "search", query: "q", sources: [{ type: "url", url: "https://a.example.org/1#top" }] } },
      { type: "message", content: [{ type: "output_text", text: "A — https://a.example.org/1\nB — https://b.example.org/2.", annotations: [{ type: "url_citation", url: "https://a.example.org/1?utm_source=openai", title: "Page A" }] }] },
    ], usage: { input_tokens: 9100, output_tokens: 120 } });
    assert.deepEqual(answer, { hits: [{ url: "https://a.example.org/1", title: "Page A" }, { url: "https://b.example.org/2", title: "" }], searches: 1, inputTokens: 9100, outputTokens: 120 });
    assert.ok(Math.abs(webSearchCostUsd("gpt-4.1-mini", answer)! - (0.01 + 9_100 * 0.4e-6 + 120 * 1.6e-6)) < 1e-9);
    assert.ok(Math.abs(webSearchCostUsd("gpt-4.1-mini", { hits: [], searches: 2, inputTokens: 300, outputTokens: 0 })! - (0.02 + 16_000 * 0.4e-6)) < 1e-9, "each search is billed, its block at least");
    assert.equal(webSearchCostUsd("gpt-4.1-mini", { hits: [], searches: 1 }), undefined, "no usage: the budget books the ceiling");
    assert.deepEqual(webQueries("Naval Battle of Guadalcanal", "1942", ["Daniel J. Callaghan", "Hiroaki Abe", "Japanese battleship Hiei (1912)", "Willis A. Lee"], 3), ["Naval Battle of Guadalcanal 1942", "Naval Battle of Guadalcanal timeline dates numbers losses", "Naval Battle of Guadalcanal Daniel J. Callaghan, Hiroaki Abe, Japanese battleship Hiei"]);
    // The fetch: a private address (directly, by DNS or by a redirect) is never requested; a PDF body is not read.
    const asked: string[] = [];
    const fake = (async (url: string | URL | Request) => {
      asked.push(String(url));
      if (String(url).includes("/moved")) return new Response(null, { status: 302, headers: { location: "https://intranet.example.org/secret" } });
      if (String(url).includes(".pdf")) return new Response("%PDF", { headers: { "content-type": "application/pdf" } });
      return new Response(`<p>${"x".repeat(5000)}</p>`, { headers: { "content-type": "text/html; charset=utf-8" } });
    }) as typeof fetch;
    const page = safePageFetch({ fetchImpl: fake, maxBytes: 1_000, resolve: async (h) => (h === "intranet.example.org" ? ["10.1.2.3"] : ["93.184.215.14"]) });
    assert.deepEqual(await page("https://192.168.1.1/x"), { ok: false, reason: "özel ağ adresi" });
    assert.deepEqual(await page("https://intranet.example.org/x"), { ok: false, reason: "özel ağ adresi" });
    assert.deepEqual(await page("https://localhost/x"), { ok: false, reason: "yerel adres" });
    assert.deepEqual(await page("http://www.example.org/x"), { ok: false, reason: "yalnız https (443)" });
    assert.deepEqual(await page("https://www.example.org/moved"), { ok: false, reason: "özel ağ adresi" });
    assert.deepEqual(await page("https://www.example.org/a.pdf"), { ok: false, reason: "metin değil (application/pdf)" });
    const ok = await page("https://www.example.org/x");
    assert.ok(ok.ok && ok.body.length <= 1_000, "the body is cut at its cap");
    assert.ok(!asked.some((u) => /192\.168|intranet|localhost|^http:/.test(u)), asked.join("\n"));
    assert.ok(privateAddress("127.0.0.1") && privateAddress("::1") && privateAddress("fd00::1") && privateAddress("::ffff:10.0.0.1") && !privateAddress("93.184.215.14"));
  });

  await scenario("N7 the writer and the fact checker see each fact's evidence, told to paraphrase; a hand-made bank reads as before", () => {
    const bank = {
      kaynaklar: [{ id: "wikipedia-x", kunye: 'Wikipedia, "X" (revision 1, 2026-11-01)' }],
      olgular: [{ metin: "Callaghan died on his flagship's bridge.", kaynak: "wikipedia-x" }, { metin: "Lee sank Kirishima.", kaynak: "wikipedia-x" }],
      alintilar: [{ metin: "Callaghan died on his flagship's bridge.", kaynak: "wikipedia-x", alinti: 'Callaghan was killed on the bridge of "San Francisco".' }, { metin: "Lee sank Kirishima.", kaynak: "wikipedia-x", alinti: `On the night of 14 November ${"Lee's battleships fought on. ".repeat(20)}` }],
    };
    const prompt = writingPrompt({ konu: "Naval Battle of Guadalcanal", donem: "1942", hedefSureSn: 180, ton: "mizahi", dil: "en", kaynakBankasi: bank }, CATALOG);
    assert.ok(prompt.includes(`- [wikipedia-x] Callaghan died on his flagship's bridge.\n  evidence: "Callaghan was killed on the bridge of 'San Francisco'."`), "the quote beside its fact");
    assert.match(prompt, /Tell every fact in YOUR OWN words: never copy an evidence sentence, or a run of more than eight\nof its words/);
    assert.ok(/evidence: "On the night of 14 November[^"]*…"/.test(prompt) && !prompt.includes("Lee's battleships fought on. ".repeat(20)), "a long quote is cut");
    const check = factCheckPrompt("{}", "en", bank);
    assert.ok(check.includes('evidence: "Callaghan was killed') && check.includes('"dayanak" may copy the fact or its evidence'));
    // The checker's dayanak copied from the shown evidence counts as support.
    assert.equal(correctionSupported(`evidence: "Callaghan was killed on the bridge of 'San Francisco'."`, { bank }), true);
    assert.equal(correctionSupported("On the night of 14 November Lee's battleships fought on", { bank }), true);
    // A hand-made bank (no quotes) is shown exactly as before.
    const plain = { kaynaklar: bank.kaynaklar, olgular: bank.olgular };
    const old = writingPrompt({ konu: "x", donem: "1942", hedefSureSn: 180, ton: "mizahi", dil: "en", kaynakBankasi: plain }, CATALOG);
    assert.ok(old.includes("- [wikipedia-x] Callaghan died on his flagship's bridge.\n- [wikipedia-x] Lee sank Kirishima.") && !old.includes("evidence") && !factCheckPrompt("{}", "en", plain).includes("evidence"));
    // The evidence share is bounded: past it, facts are listed alone.
    const many = { kaynaklar: bank.kaynaklar, olgular: Array.from({ length: 200 }, (_, i) => ({ metin: `Fact ${i}.`, kaynak: "wikipedia-x" })), alintilar: Array.from({ length: 200 }, (_, i) => ({ metin: `Fact ${i}.`, kaynak: "wikipedia-x", alinti: `${"word ".repeat(40)}${i}` })) };
    const lines = bankFactLines(many, EVIDENCE_CHARS.checker);
    assert.ok(lines.text.length < EVIDENCE_CHARS.checker + 200 * 40, `${lines.text.length}`);
    assert.ok(lines.text.includes("- [wikipedia-x] Fact 199.") && !lines.text.includes(" 199\""));
  });

  await scenario("N7b the writer reads the bank's figures as data: ranges when sources differ, ratios from the bank only; no bank, no rule", () => {
    const bank = { kaynaklar: [{ id: "wikipedia-x", kunye: 'Wikipedia, "X" (revision 1, 2026-11-01)' }], olgular: [{ metin: "The army had 50,000 men.", kaynak: "wikipedia-x" }] };
    const prompt = writingPrompt({ konu: "x", donem: "1942", hedefSureSn: 180, ton: "mizahi", dil: "en", kaynakBankasi: bank }, CATALOG);
    assert.match(prompt, /FIGURES — read the bank's numbers/);
    assert.ok(prompt.includes("say the range") && prompt.includes("only from figures the bank gives"));
    assert.ok(prompt.indexOf("FIGURES —") > prompt.indexOf("VERIFIED FACTS"), "the rule follows the facts it is about");
    assert.ok(!writingPrompt({ konu: "x", donem: "1942", hedefSureSn: 180, ton: "mizahi", dil: "en" }, CATALOG).includes("FIGURES —"), "without a bank the prompt is unchanged");
  });

  await scenario("N7c the writer follows links between the bank's people and events, from the bank only; no bank, no rule", () => {
    const bank = { kaynaklar: [{ id: "wikipedia-x", kunye: 'Wikipedia, "X" (revision 1, 2026-11-01)' }], olgular: [{ metin: "The army had 50,000 men.", kaynak: "wikipedia-x" }] };
    const prompt = writingPrompt({ konu: "x", donem: "1942", hedefSureSn: 180, ton: "mizahi", dil: "en", kaynakBankasi: bank }, CATALOG);
    assert.match(prompt, /CONNECTIONS — read the bank's people, places and events as a web/);
    assert.ok(prompt.includes("BOTH ends of it") && prompt.includes("never inferred from general knowledge"));
    assert.ok(prompt.indexOf("CONNECTIONS —") > prompt.indexOf("FIGURES —"), "the connection rule follows the figures rule inside the bank block");
    assert.ok(!writingPrompt({ konu: "x", donem: "1942", hedefSureSn: 180, ton: "mizahi", dil: "en" }, CATALOG).includes("CONNECTIONS —"), "without a bank the prompt is unchanged");
  });

  await scenario("N7d source criticism: the writer weighs origin and independence of the bank's sources, the fact check hedges a single partisan source; no bank, no writer rule", () => {
    const bank = { kaynaklar: [{ id: "wikipedia-x", kunye: 'Wikipedia, "X" (revision 1, 2026-11-01)' }], olgular: [{ metin: "The army had 50,000 men.", kaynak: "wikipedia-x" }] };
    const prompt = writingPrompt({ konu: "x", donem: "1942", hedefSureSn: 180, ton: "mizahi", dil: "en", kaynakBankasi: bank }, CATALOG);
    assert.match(prompt, /SOURCES — weigh where a fact comes from/);
    assert.ok(prompt.includes("one witness, not two") && prompt.includes("DIFFERENT sources"));
    assert.ok(prompt.indexOf("SOURCES —") > prompt.indexOf("CONNECTIONS —"), "the rule closes the bank block");
    assert.ok(!writingPrompt({ konu: "x", donem: "1942", hedefSureSn: 180, ton: "mizahi", dil: "en" }, CATALOG).includes("SOURCES —"), "without a bank the prompt is unchanged");
    const check = factCheckPrompt("{}", "en", bank);
    assert.ok(check.includes("5. Source criticism") && check.includes("one late, partisan or legendary source"));
    assert.ok(check.includes("redactor's/compiler's added framing"), "fact check flags later redaction framing treated as event core");
    assert.ok(check.includes("secondary retelling chosen over a contradicting primary record"), "fact check prioritizes primary records over secondary retellings");
    assert.ok(prompt.includes("Primary over secondary:") && prompt.includes("several secondary summaries repeating one claim do not outweigh a primary record"), "writer prioritizes primary sources");
    assert.ok(prompt.includes("Redaction (how texts were compiled or edited over time)") && prompt.includes('"arketip"'), "writer gets redaction criticism and character archetype traits");
    assert.ok(check.indexOf("5. Source criticism") > check.indexOf("4. Numbers, dates and places") && check.indexOf("5. Source criticism") < check.indexOf("For each problem line decide"));
  });

  await scenario("N8 a line that copies a source sentence word for word is sent back to be told in its own words", () => {
    const bank = { kaynaklar: [], olgular: [], alintilar: [{ metin: "f", kaynak: "wikipedia-x", alinti: "The Japanese never again tried to bring battleships into the waters off Guadalcanal during the campaign." }] };
    const ep = { sahneler: [{ id: "s3", satirlar: [{ metin: "And after that, the Japanese never again tried to bring battleships into the waters off Guadalcanal!" }, { metin: "Tokyo kept its battleships away from Guadalcanal after that." }] }] };
    const found = copiedFromSources(ep, bank);
    assert.equal(found.length, 1);
    assert.match(found[0]!, /^scene "s3" line 0 copies a source sentence word for word/);
    assert.deepEqual(copiedFromSources(ep, { kaynaklar: [], olgular: [] }), [], "a hand-made bank has no quotes to compare");
    assert.equal(COPY_RUN_WORDS, 12);
  });

  await scenario("L2 a Short within its band (90–104% of its word budget) is not sent to a paid expansion round", async () => {
    // 14 s Short: budget 14 × 0.92 × 1.8 ≈ 23 words; the fixture's 21 words are 91% of it (a Short's band was 65–110% until
    // 13 Nov 2026: the 3-minute Shorts came out at 107 s; owner: not much under 2:30, so 90%; the Caesar overshoot is the top 104%).
    const openai = new FakeProvider([validJson(), JSON.stringify({ iddialar: [] })]);
    const budget = new V3Budget({ providers: { openai } });
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget });
    assert.deepEqual([out.lengthRounds, out.spokenWords, out.targetWords], [0, 21, 23]);
    assert.equal(budget.ledger.map((e) => e.step).join(","), "senaryo,dogrulama");
  });

  await scenario("N research: a fact is kept only when its quote is really in the cited article", () => {
    const articles = [{ title: "Crossing the Rubicon", revid: 1, timestamp: "2026-08-19T00:00:00Z", text: "In January 49 BC, Julius Caesar led a single legion, Legio XIII Gemina, across the Rubicon river.\nThe phrase “the die is cast” is attributed to him." }];
    const id = sourceId("Crossing the Rubicon");
    assert.equal(id, "wikipedia-crossing-the-rubicon");
    const { kept, rejected } = verifyFacts(
      {
        olgular: [
          { metin: "Caesar crossed with one legion.", kaynak: id, alinti: "Julius Caesar led a single legion, Legio XIII Gemina, across the Rubicon river." },
          { metin: "The die is cast.", kaynak: id, alinti: 'The phrase "the die is cast" is attributed to him' },
          { metin: "Caesar had ten legions with him.", kaynak: id, alinti: "Caesar crossed the Rubicon with ten legions" },
          { metin: "Wrong source.", kaynak: "wikipedia-x", alinti: "Julius Caesar led a single legion" },
          { metin: "Too short.", kaynak: id, alinti: "Caesar" },
        ],
      },
      articles,
    );
    assert.deepEqual(kept.map((f) => f.metin), ["Caesar crossed with one legion.", "The die is cast."], "akıllı tırnak ve satır sonu eşleşir");
    assert.equal(rejected, 3, "uydurma alıntı, yanlış kaynak, çok kısa alıntı atılır");
    assert.equal(articleSource(articles[0]!).url, "https://en.wikipedia.org/w/index.php?oldid=1");
  });

  await scenario("N2 a Turkish AYAS order is named as English Wikipedia knows it before the search; a yearless period is filled", async () => {
    const prompt = topicPrompt("Sezar’ın rubicon’u geçmesi", "konunun geçtiği dönem");
    assert.match(prompt, /TOPIC: Sezar’ın rubicon’u geçmesi/);
    assert.match(prompt, /If PERIOD has no year/);
    assert.deepEqual(readTopic('Sure! {"konu":"Julius Caesar crossing the Rubicon","donem":"49 BC","wiki":["Crossing the Rubicon","Julius Caesar","Caesar\'s civil war","Rubicon"]}'), { konu: "Julius Caesar crossing the Rubicon", donem: "49 BC", wiki: ["Crossing the Rubicon", "Julius Caesar", "Caesar's civil war"] }, "en çok üç makale");
    assert.equal(readTopic('{"konu":"The Fall of Rome","donem":"unknown","wiki":[]}')?.donem, "", "yılsız dönem boş kalır, sahibinkinin yerine geçmez");
    assert.equal(readTopic('{"konu":"","wiki":[]}'), undefined);
    assert.equal(readTopic("not json"), undefined);
    const openai = new FakeProvider(['{"konu":"Julius Caesar crossing the Rubicon","donem":"49 BC","wiki":["Crossing the Rubicon"]}'], { promptTokens: 200, completionTokens: 40 });
    const budget = new V3Budget({ providers: { openai } });
    const topic = await resolveTopic({ konu: "Sezar’ın rubicon’u geçmesi", donem: "konunun geçtiği dönem", budget, model: { provider: "openai", model: "gpt-4.1-mini" } });
    assert.deepEqual([topic?.donem, topic?.wiki], ["49 BC", ["Crossing the Rubicon"]]);
    assert.equal(budget.ledger[0]?.step, "konu");
  });

  await scenario("O wardrobe: 'yeni:' orders are collected once, replaced by library ids or dropped, and drawn parts pass the gates", () => {
    const ep = episode();
    const withOrders: Episode = {
      ...ep,
      oyuncu_kadrosu: ep.oyuncu_kadrosu.map((c) => (c.kostum ? { ...c, kostum: { ...c.kostum, bas: "yeni:Roman legionary helmet with a red crest", el_on: "yeni:short Roman sword" } } : c)),
    };
    const orders = partOrders(withOrders);
    assert.deepEqual(orders.map((o) => [o.slot, o.tarif]), [["head", "Roman legionary helmet with a red crest"], ["hand", "short Roman sword"]]);
    const made = new Map<string, string | undefined>([["head:roman legionary helmet with a red crest", "roman-helmet-ab12cd"], ["hand:short roman sword", undefined]]);
    const fixed = applyParts(withOrders, made);
    const k = fixed.oyuncu_kadrosu.find((c) => c.kostum)!.kostum!;
    assert.equal(k.bas, "gardirop/roman-helmet-ab12cd");
    assert.equal(k.el_on, undefined, "kabul edilmeyen parça kostümden çıkar");
    const good = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-170 -300 340 380"><path d="M-106 -52 C-110 -140 -60 -204 0 -208 C60 -204 110 -140 106 -52 Z" style="fill:#b8862f;stroke:#1d1b26;stroke-width:6"/></svg>';
    assert.deepEqual(partProblems(good, "head"), []);
    assert.ok(partProblems(good.replace("<path", '<image href="x.png"/><path'), "head").length > 0, "dış kaynak reddedilir");
    assert.ok(partProblems(good.replace(/#1d1b26/g, "#000000"), "head").some((p) => p.includes("outline")));
    assert.ok(partProblems(good.replace("-208", "-950"), "head").some((p) => p.includes("frame")));
    assert.ok(partProblems(good.replace(/-1\d\d|-20\d/g, "-40"), "head").some((p) => p.includes("above the head")));
  });

  await scenario("P a short script gets per-scene asks: the scenes furthest below their share of the target first", () => {
    const ep = episode();
    const asks = sceneShortfalls(ep, 400);
    assert.ok(asks.length >= 1 && asks.length <= 5);
    assert.match(asks[0]!, /^scene "[a-z0-9-]+" has \d+ spoken words and needs about \d+: add \d+ words there/);
    assert.deepEqual(sceneShortfalls(ep, 1), [], "hedefe ulaşmış senaryoya istek yok");
  });

  await scenario("P1 a narrator line telling several events (or over 22 words) is asked to be split in the length round, one event per line (Constantinople Short, 20 Nov 2026)", async () => {
    const ep = episode();
    assert.deepEqual(denseNarratorLines(ep), [], "kısa ve tek cümlelik anlatıcı satırına istek yok");
    const set = (scene: number, line: number, l: Episode["sahneler"][number]["satirlar"][number]) => ((ep.sahneler[scene]!.satirlar as (typeof l)[])[line] = l);
    // The measured line: three events over one still picture.
    set(1, 2, { karakter: "anlatici", metin: "Ottomans pour through the breach. Constantine XI dies fighting. The city is lost.", duygu: "notr" });
    // A character's long line is the scene's talk, not the narrator's: not asked.
    set(1, 1, { karakter: "halil", metin: "Sultanım, Bizans buna kızar. Ceneviz kızar. Papa kızar. Herkes kızar ve bir de Venedik de kızar, biliyorsunuz.", duygu: "korkmus", kurgu: true });
    set(0, 1, { karakter: "anlatici", metin: "[calmly] Two sentences with a long tail of words here are fine. This one just runs on and on and on.", duygu: "notr" });
    const asks = denseNarratorLines(ep, { grow: true });
    assert.equal(asks.length, 1, asks.join("\n"));
    assert.match(asks[0]!, /^scene "s2-divan" satirlar\[2\], the narrator's "Ottomans pour through the breach\.[^"]*", has 3 sentences in 13 words: split it into one narrator line per event/);
    assert.ok(asks[0]!.includes("with one more detail from the facts") && asks[0]!.includes('renumber this scene\'s map "satir" indexes'));
    assert.ok(!denseNarratorLines(ep)[0]!.includes("one more detail"), "uzun senaryodan ek ayrıntı istenmez");
    set(0, 1, { karakter: "anlatici", metin: Array.from({ length: 24 }, (_, i) => `kelime${i}`).join(" "), duygu: "notr" });
    assert.ok(denseNarratorLines(ep)[0]!.startsWith('scene "s1-kanca" satirlar[1]') && denseNarratorLines(ep)[0]!.includes("has 24 words (at most 22)"));
    // In writeScript: the length round that runs anyway carries the ask; a line still crowded is logged.
    set(0, 1, { karakter: "anlatici", metin: "Hisar 1452 yazında tamamlandı.", duygu: "notr", kaynak: ["avunduk-2008"] });
    // 42 of 83 words; the revision brings 78 (inside the Short's band) but leaves the crowded line as it was.
    const revised = JSON.parse(JSON.stringify(ep)) as Episode;
    for (let i = 0; i < 4; i++) (revised.sahneler[1]!.satirlar as Episode["sahneler"][number]["satirlar"][number][]).push({ karakter: "halil", metin: "Sultanım, bu iş hiç de kolay olmayacak gibi görünüyor.", duygu: "korkmus", kurgu: true });
    const openai = new FakeProvider([JSON.stringify(ep), JSON.stringify(revised), JSON.stringify({ iddialar: [] })]);
    const logs: string[] = [];
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 50, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai } }), log: (m) => logs.push(m), maxRepairs: 0 });
    assert.deepEqual([out.lengthRounds, out.spokenWords], [1, 78], logs.join("\n"));
    assert.ok(openai.calls[1]!.prompt.startsWith("The JSON episode below has 42 spoken words") && openai.calls[1]!.prompt.includes('- scene "s2-divan" satirlar[2], the narrator\'s "Ottomans pour') && openai.calls[1]!.prompt.includes("with one more detail from the facts"), openai.calls[1]!.prompt.slice(0, 1200));
    assert.ok(logs.some((m) => m.includes('senaryo: 1 anlatıcı satırı tek resimde birden çok olay anlatıyor (bölünmedi): scene "s2-divan" satirlar[2]')), logs.join("\n"));
  });

  await scenario("L a long episode is planned in chapters and written chapter by chapter; scene ids carry the chapter; $4 cap", async () => {
    assert.equal(isLongForm({ hedefSureSn: 300 }), false);
    assert.equal(isLongForm({ hedefSureSn: 1080 }), true);
    assert.deepEqual([chapterCount(720), chapterCount(1200), chapterCount(1800), chapterCount(4000)], [6, 10, 15, 15]);
    assert.deepEqual([videoCapUsd(120), videoCapUsd(1080)], [1, 4]);
    const base = episode();
    const { sahneler, ...header } = base;
    const outline = { ...header, hedef_sure_sn: 720, bolumler: Array.from({ length: 6 }, (_, i) => ({ id: `b${i + 1}-bolum`, baslik: `Bölüm ${i + 1}`, ozet: `Bu bölümde olay ${i + 1} anlatılır, yerleri ve yılları ile birlikte.`, sure_sn: 100, ...(i ? { baglanti: `Bölüm ${i}'in sonundaki divandan devam eder.` } : {}) })) };
    // Per chapter: the scenes, one lengthening round (a short chapter) that does not help, the fact check; then the
    // story editor's pass over the whole, which mends one break.
    const answers = [JSON.stringify(outline)];
    for (let i = 0; i < 6; i++) answers.push(JSON.stringify({ sahneler }), JSON.stringify({ ...header, sahneler }), JSON.stringify({ iddialar: [] }));
    answers.push(JSON.stringify({ kopukluklar: [{ sahne: "b2-bolum-s1-kanca", satir: 0, sorun: "bölüm 1'den zaman atlıyor", yeni_metin: "İki yıl sonra Boğaz'da yeni bir kale yükseliyordu." }, { sahne: "yok", satir: 0, sorun: "x", yeni_metin: "y" }] }));
    const openai = new FakeProvider(answers);
    const lines: string[] = [];
    const out = await writeScript({ brief: { konu: "Uzun konu", donem: "1453", hedefSureSn: 720, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai }, capUsd: 4 }), log: (s) => lines.push(s) });
    assert.equal(openai.calls.length, 20);
    assert.ok(openai.calls[0]!.prompt.includes("STEP 1: THE PLAN") && openai.calls[0]!.prompt.includes("in 6 chapters"));
    assert.ok(openai.calls[0]!.prompt.includes("GO DEEP") && openai.calls[0]!.prompt.includes("ONE CONTINUOUS STORY") && openai.calls[0]!.prompt.includes('"baglanti"'));
    assert.ok(openai.calls[1]!.prompt.includes("CHAPTER 1 OF 6") && openai.calls[1]!.prompt.includes("FIXED CAST"));
    assert.ok(!openai.calls[1]!.prompt.includes("AS WRITTEN"), "the first chapter has no chapter before it");
    assert.ok(openai.calls[4]!.prompt.includes("CHAPTER 2 OF 6") && openai.calls[4]!.prompt.includes("THE STORY SO FAR"));
    // The chapter before as written: its last place and lines, and the plan's bridge.
    assert.ok(openai.calls[4]!.prompt.includes('THE CHAPTER BEFORE, AS WRITTEN — it ended at "Edirne Sarayı"') && openai.calls[4]!.prompt.includes("  Anlatıcı: Bir kale dört ayda biter mi?") && openai.calls[4]!.prompt.includes("(the plan: Bölüm 1'in sonundaki divandan devam eder.)"), openai.calls[4]!.prompt.slice(-1800));
    assert.ok(openai.calls[16]!.prompt.includes("This is the last chapter"));
    assert.ok(openai.calls[19]!.prompt.includes("story editor") && openai.calls[19]!.prompt.includes("[b6-bolum-s2-divan | Edirne Sarayı]"));
    assert.equal(out.episode.sahneler.find((s) => s.id === "b2-bolum-s1-kanca")!.satirlar[0]!.metin, "İki yıl sonra Boğaz'da yeni bir kale yükseliyordu.");
    assert.ok(lines.some((l) => l.includes("akış denetimi: 1 kopukluk düzeltildi — b2-bolum-s1-kanca#0: bölüm 1'den zaman atlıyor")), lines.join("\n"));
    assert.ok(readOutline({ ...outline, bolumler: outline.bolumler.map((b) => ({ ...b, baglanti: undefined })) }, { hedefSureSn: 720 }).problems.some((p) => p.startsWith("bolumler[1].baglanti is missing")), "a plan with no bridges is sent back");
    assert.equal(out.episode.sahneler.length, sahneler.length * 6);
    assert.ok(out.episode.sahneler.every((s) => /^b[1-6]-bolum-/.test(s.id)), "every scene id starts with its chapter");
    assert.equal(new Set(out.episode.sahneler.map((s) => s.id)).size, out.episode.sahneler.length, "no two scenes share an id");
    assert.equal(out.episode.hedef_sure_sn, 720);
    assert.ok(out.validation.ok);
    assert.ok(lines[0]!.startsWith("senaryo planı: 6 bölüm"));
    // The plan's chapter lengths are scaled to the target; a broken plan is sent back.
    const read = readOutline({ ...outline, bolumler: outline.bolumler.map((b) => ({ ...b, sure_sn: 60 })) }, { hedefSureSn: 720 });
    assert.equal(read.outline!.bolumler.reduce((n, b) => n + b.sure_sn, 0), 720);
    assert.ok(readOutline({ ...outline, bolumler: [] }, { hedefSureSn: 720 }).problems.some((p) => p.includes("4–16 chapters")));
    assert.ok(prefixScenes([{ id: "s1" }, { id: "b2-x-s2" }], "b2-x").every((s) => String(s.id).startsWith("b2-x-")));
  });

  await scenario("L1 a long episode is checked only when every chapter's fact check reads; an unreadable one is asked once more (13 Nov 2026 audit)", async () => {
    const { sahneler, ...header } = episode();
    const outline = { ...header, hedef_sure_sn: 720, bolumler: Array.from({ length: 6 }, (_, i) => ({ id: `b${i + 1}-bolum`, baslik: `Bölüm ${i + 1}`, ozet: `Bu bölümde olay ${i + 1} anlatılır, yerleri ve yılları ile birlikte.`, sure_sn: 100, ...(i ? { baglanti: `Bölüm ${i}'in sonundaki divandan devam eder.` } : {}) })) };
    const run = async (checks: (i: number) => string[]) => {
      const answers = [JSON.stringify(outline)];
      for (let i = 0; i < 6; i++) answers.push(JSON.stringify({ sahneler }), JSON.stringify({ ...header, sahneler }), ...checks(i));
      answers.push(JSON.stringify({ kopukluklar: [] }));
      const openai = new FakeProvider(answers);
      const budget = new V3Budget({ providers: { openai }, capUsd: 4 });
      const out = await writeScript({ brief: { konu: "Uzun konu", donem: "1453", hedefSureSn: 720, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget });
      return { out, steps: budget.ledger.map((e) => e.step).filter((s) => s.startsWith("dogrulama")) };
    };
    const empty = JSON.stringify({ iddialar: [] });
    // Chapter 3's answer was cut and reads on the second look; chapter 5's never reads: the episode is unchecked.
    const cut = await run((i) => (i === 2 ? ['{"iddialar": [{"sahne": "s1', empty] : i === 4 ? ["?", "?"] : [empty]));
    assert.deepEqual(cut.steps, ["dogrulama-1", "dogrulama-2", "dogrulama-3", "dogrulama-3-tekrar", "dogrulama-4", "dogrulama-5", "dogrulama-5-tekrar", "dogrulama-6"]);
    assert.equal(cut.out.factCheck.durum, "okunamadi", "one unreadable chapter of six leaves the episode unchecked");
    const healed = await run((i) => (i === 2 ? ["?", empty] : [empty]));
    assert.equal(healed.out.factCheck.durum, "tamam", "every chapter read (one on its second look)");
  });

  await scenario("L2 a long video's chapters get the long rules, not a Short's (14 Nov 2026: Shorts improvements in the long video): words, closing line once, copy check, shortfalls, bank sources, chapter cards, one picture a chapter", async () => {
    // A two-minute chapter is under the 3-minute Shorts line: by the whole video's length it is no Short.
    const whole = { konu: "Uzun konu", donem: "1453", hedefSureSn: 720, ton: "mizahi" as const, dil: "en" as const };
    const ch = chapterBrief(whole, { sure_sn: 120 });
    assert.deepEqual([ch.hedefSureSn, ch.butunSureSn, isShortBrief(ch), isShortBrief({ hedefSureSn: 120 })], [120, 720, false, true]);
    assert.deepEqual([wordBudget(ch), wordBudget({ ...whole, hedefSureSn: 120 })], [282, 259], "a chapter gets all its words, a 120 s Short 92%");
    assert.ok(!writingPrompt(ch, CATALOG).includes("YOUTUBE SHORT") && writingPrompt({ ...whole, hedefSureSn: 120 }, CATALOG).includes("YOUTUBE SHORT"));
    // The subscribe invitation once, at the very end of the whole episode.
    const sub = [{ id: "b2-x-s3", satirlar: [{ karakter: "mehmed", metin: "Subscribe to Crowns & Doodles!" }] }];
    assert.match(chapterProblems(sub, false)[0]!, /^scene "b2-x-s3" line 0 invites the viewer to subscribe, but this is not the last chapter/);
    assert.deepEqual(chapterProblems(sub, true), []);
    // A chapter whose writer left out its card gets it; one with its card keeps it.
    const carded = withChapterCard([{ id: "b3-x-s1", yazi_karti: [{ metin: "1453", stil: "yer_tarih" }] }, { id: "b3-x-s2" }], { baslik: "The Walls" }, 2, "en");
    assert.deepEqual(carded[0]!.yazi_karti, [{ metin: "The Walls", alt_metin: "Chapter 3", stil: "bolum" }, { metin: "1453", stil: "yer_tarih" }]);
    assert.equal(withChapterCard(carded, { baslik: "Other" }, 2, "en")[0]!.yazi_karti, carded[0]!.yazi_karti);
    // The plan's sources outside the bank are dropped; a plan listing none of the bank's gets the bank's.
    const bank = { kaynaklar: [{ id: "avunduk-2008", kunye: "Avunduk, Rumelihisarı, TDVİA 35, 2008" }], olgular: [{ metin: "The fortress was built in 1452.", kaynak: "avunduk-2008" }], alintilar: [{ metin: "The fortress was built in 1452.", kaynak: "avunduk-2008", alinti: "the walls of the fortress were raised in only four months by thousands of masons working day and night on the shore" }] };
    const { sahneler, ...header } = episode();
    assert.deepEqual(bankSourcesOnly({ ...header, kaynaklar: [...header.kaynaklar, { id: "uydurma-1999", kunye: "Made up" }] }, bank).dropped, ["uydurma-1999"]);
    assert.deepEqual(bankSourcesOnly({ ...header, kaynaklar: [{ id: "uydurma-1999", kunye: "Made up" }] }, bank).header.kaynaklar.map((k) => k.id), ["avunduk-2008"]);
    // A chapter whose map scenes mark no picture line: its longest map scene's first narrator line (markOnePicture).
    const map = (id: string, sure: number) => ({ ...sahneler[0]!, id, sure_hedef: sure, harita: { merkez: [29, 41] as [number, number], genislik_km: 400 }, satirlar: [{ karakter: "mehmed", metin: "Ha!", duygu: "notr" as const, kurgu: true }, ...sahneler[0]!.satirlar] });
    const pictured = markOnePicture({ ...episode(), sahneler: [map("m1", 10), map("m2", 30), sahneler[1]!] });
    assert.deepEqual(pictured.episode.sahneler.map((s) => s.ara_goruntu_satir), [undefined, 1, undefined], "the longest map, its narrator line");
    assert.equal(markOnePicture(pictured.episode).fixes.length, 0, "one marked is enough");
    // The whole run: six 120 s chapters of a 720 s English video.
    const copied = { ...sahneler[0]!, satirlar: [{ karakter: "anlatici", metin: "The walls of the fortress were raised in only four months by thousands of masons working day and night.", duygu: "notr" as const, kaynak: ["avunduk-2008"] }] };
    const outline = { ...header, kaynaklar: [...header.kaynaklar, { id: "uydurma-1999", kunye: "Made up" }], hedef_sure_sn: 720, bolumler: Array.from({ length: 6 }, (_, i) => ({ id: `b${i + 1}-bolum`, baslik: `Chapter ${i + 1}`, ozet: `In this chapter event ${i + 1} is told, with its places and years.`, sure_sn: 120, ...(i ? { baglanti: `It follows on from chapter ${i}.` } : {}) })) };
    const empty = JSON.stringify({ iddialar: [] });
    // Chapter 1 copies a source sentence (a repair round), then its lengthening round; the rest: scenes, length, check.
    const answers = [JSON.stringify(outline), JSON.stringify({ sahneler: [copied, sahneler[1]] }), JSON.stringify({ sahneler }), JSON.stringify({ ...header, sahneler }), empty];
    for (let i = 1; i < 6; i++) answers.push(JSON.stringify({ sahneler }), JSON.stringify({ ...header, sahneler }), empty);
    answers.push(JSON.stringify({ kopukluklar: [] }));
    const openai = new FakeProvider(answers);
    const lines: string[] = [];
    const out = await writeScript({ brief: { ...whole, kaynakBankasi: bank }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: new V3Budget({ providers: { openai }, capUsd: 4 }), log: (s) => lines.push(s) });
    const prompts = openai.calls.map((c) => c.prompt);
    assert.equal(prompts.length, 21);
    assert.ok(prompts.every((p) => !p.includes("YOUTUBE SHORT")), "no chapter is written under the Shorts rules");
    assert.ok(prompts[1]!.includes("CHAPTER 1 OF 6") && prompts[1]!.includes("about 282 spoken words") && prompts[1]!.includes("NOT THE LAST CHAPTER") && prompts[1]!.includes("that scene's first line is the narrator's") && prompts[1]!.includes("FIXED SOURCES — cite only these ids: avunduk-2008\n"));
    assert.ok(prompts[2]!.includes("copies a source sentence word for word"), "the chapter's repair asks the copy check");
    assert.ok(prompts[3]!.startsWith("The JSON episode below has") && /scene "b1-bolum-s1-kanca" has \d+ spoken words and needs about \d+: add \d+ words there/.test(prompts[3]!), "the lengthening round says where the words are missing");
    assert.ok(prompts[5]!.includes("CHAPTER 2 OF 6") && prompts[5]!.includes('No new hook and no "what you\'ll learn" promise'));
    assert.ok(prompts[17]!.includes("CHAPTER 6 OF 6") && prompts[17]!.includes("as the VERY LAST line, the main character's subscribe invitation") && !prompts[17]!.includes("NOT THE LAST CHAPTER"));
    assert.ok(lines.some((l) => l.includes("kaynak bankasında olmayan kaynaklar çıkarıldı — uydurma-1999")), lines.join("\n"));
    assert.ok(lines.some((l) => /^ {2}uzunluk: \d+\/1692 kelime \(%\d+\) — hedef sürenin altında kalacak$/.test(l)), lines.join("\n"));
    assert.deepEqual(out.episode.kaynaklar.map((k) => k.id), ["avunduk-2008"]);
    assert.deepEqual(out.episode.sahneler.flatMap((s) => (s.yazi_karti ?? []).filter((k) => k.stil === "bolum").map((k) => `${s.id}:${k.alt_metin}`)), [1, 2, 3, 4, 5, 6].map((n) => `b${n}-bolum-s1-kanca:Chapter ${n}`));
    assert.ok(out.validation.ok);
    // Every chapter stays short after its lengthening round: each hands its missing seconds on, up to +50% of the plan.
    const asked = [1, 5, 8, 11, 14, 17].map((n) => Number(/"sure_hedef" adding up to (\d+)/.exec(prompts[n]!)?.[1]));
    assert.equal(asked[0], 120);
    assert.ok(asked.slice(1).every((s) => s > 120 && s <= 180), `the later chapters are written longer: ${asked.join(", ")}`);
    assert.ok(lines.some((l) => /^ {2}bölüm 1: kısa kaldı — eksik ~\d+ sn sonraki bölüme eklendi \(bölüm 2: \d+ sn\)$/.test(l)), lines.join("\n"));
    assert.ok(lines.some((l) => l === "  bölüm 6: son bölüm kısa kaldı — eksiği taşıyacak bölüm yok"), lines.join("\n"));
  });

  await scenario("L3 a long video's chapter still short after its lengthening round hands its missing seconds to the next chapter (14 Nov 2026 audit: only logged)", () => {
    const plan = Array.from({ length: 3 }, (_, i) => ({ id: `b${i + 1}-x`, baslik: `C${i + 1}`, ozet: "o", sure_sn: 120 }));
    // 200 of 300 words: a third of 120 s missing, carried to chapter 2.
    const one = carryShortfall(plan, plan, 0, 200, 300);
    assert.deepEqual([one.carriedS, one.bolumler.map((b) => b.sure_sn)], [40, [120, 160, 120]]);
    // Within the band (≥ 90%): nothing moves; the last chapter has no one to hand to.
    assert.equal(carryShortfall(plan, plan, 0, 280, 300).carriedS, 0);
    assert.equal(carryShortfall(plan, plan, 2, 10, 300).carriedS, 0);
    // A chapter already carrying keeps to +50% of its own plan.
    const grown = plan.map((b, i) => (i === 1 ? { ...b, sure_sn: 170 } : b));
    const capped = carryShortfall(grown, plan, 0, 0, 300);
    assert.deepEqual([capped.carriedS, capped.bolumler[1]!.sure_sn], [10, 120 * (1 + CHAPTER_CARRY_MAX)]);
    assert.equal(carryShortfall(capped.bolumler, plan, 0, 0, 300).carriedS, 0, "a full chapter takes no more");
  });

  await scenario("L4 a long video's subscribe line goes to a character on stage in its last scene, not a main character it would drag in (14 Nov 2026 audit)", () => {
    const cast = [{ id: "anlatici", ad: "Narrator", gorunur: false }, { id: "hannibal", ad: "Hannibal", gorunur: true }, { id: "scipio", ad: "Scipio", gorunur: true }, { id: "masinissa", ad: "Masinissa", gorunur: true }];
    const line = (karakter: string, metin: string) => ({ karakter, metin, duygu: "notr" as const });
    const early = { id: "b1-s1", satirlar: [line("hannibal", "Elephants!"), line("hannibal", "Over the Alps!"), line("hannibal", "Cannae!"), line("scipio", "Hm."), line("masinissa", "Horses!"), line("scipio", "Africa.")] };
    // Decades later in Rome: Scipio on stage, Hannibal far away; the narrator closes.
    const long = { hedef_sure_sn: 1200, oyuncu_kadrosu: cast, sahneler: [early, { id: "b10-s9", sahne_duzeni: [{ karakter: "scipio", x: 0.4 }], satirlar: [line("anlatici", "Rome remembers."), line("masinissa", "And Numidia too.")] }] } as unknown as Episode;
    assert.equal(mainCharacter(long), "hannibal");
    assert.equal(closingSpeaker(long), "scipio", "the on-stage character with the most lines");
    const closed = ensureClosingLine(long, "en", "Crowns & Doodles").episode.sahneler.at(-1)!;
    assert.equal(closed.satirlar.at(-1)!.karakter, "scipio");
    assert.ok(!closed.sahne_duzeni!.some((b) => b.karakter === "hannibal"), "the absent main character is not dragged on stage");
    assert.deepEqual(closed.sahne_duzeni, [{ karakter: "scipio", x: 0.4 }], "an on-stage closer keeps the scene's blocking");
    // The narrator's invitation is handed to one on stage, not the absent main character; a speaker counts as on stage.
    const absent = { ...long, sahneler: [early, { id: "b10-s9", satirlar: [line("masinissa", "Numidia rides on."), line("anlatici", "Subscribe for more elephants!")] }] } as unknown as Episode;
    const handed = ensureClosingLine(absent, "en", "C").episode.sahneler.at(-1)!;
    assert.deepEqual([handed.satirlar.at(-1)!.karakter, handed.satirlar.at(-1)!.metin, handed.sahne_duzeni], ["masinissa", "Subscribe for more elephants!", undefined]);
    // Nobody visible on stage: the main character is still brought on; a Short keeps its main character.
    const empty = { ...long, sahneler: [early, { id: "b10-s9", satirlar: [line("anlatici", "And so it ended.")] }] } as unknown as Episode;
    assert.equal(ensureClosingLine(empty, "en", "C").episode.sahneler.at(-1)!.satirlar.at(-1)!.karakter, "hannibal");
    assert.equal(closingSpeaker({ ...long, hedef_sure_sn: 170 } as Episode), "hannibal", "a Short's main character is put on stage");
  });

  await scenario("map rules (owner, 21 Oct 2026): between places on the living map — a map-named scene needs a map, a map needs something happening, a voyage needs its route", () => {
    const line = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" });
    const scene = (id: string, mekan: string, metin: string[], harita?: object) => ({ id, mekan, satirlar: metin.map(line), ...(harita ? { harita } : {}) });
    // The Mongol test: the fleet crossed on a beach, the outro was "a map" without one.
    const mongol = { sahneler: [scene("s3", "Tsushima Island beach", ["The Mongol fleet sailed from Korea.", "They invaded Tsushima first."]), scene("s8", "Map of East Asia zooming out", ["And so it ended."])] };
    const found = mapProblems(mongol);
    assert.ok(found.some((p) => p.includes('scene "s8" is set on a map')));
    assert.ok(found.some((p) => p.includes("no map shows the route")));
    const still = mapProblems({ sahneler: [scene("m1", "Map of Asia", ["Here is Japan."], { merkez: [135, 35], genislik_km: 3000 })] });
    assert.ok(still.some((p) => p.includes('map scene "m1" shows nothing happening')));
    // Left still after the repair rounds (Belgrade's outro): the camera closes in on the place as a last resort.
    const stillMap = { ...episode(), sahneler: [scene("m1", "Map of Asia", ["Here is Japan.", "And here it stays."], { merkez: [135, 35], genislik_km: 3000, sehirler: [{ ad: "Kyoto", konum: [135.77, 35.01] }] })] } as unknown as Episode;
    const livened = livenStillMaps(stillMap);
    assert.deepEqual(livened.episode.sahneler[0]!.harita!.kamera, [{ satir: 1, merkez: [135.77, 35.01], genislik_km: 1650 }]);
    assert.ok(livened.fixes.length === 1 && !mapProblems(livened.episode).some((p) => p.includes("shows nothing happening")));
    assert.equal(livenStillMaps(livened.episode).fixes.length, 0, "a second pass changes nothing");
    const living = { sahneler: [scene("m1", "Map of the Korea Strait", ["The Mongol fleet sailed from Korea.", "It invaded Tsushima."], { merkez: [129, 34], genislik_km: 1200, oklar: [{ noktalar: [[129, 35], [129.3, 34.3]], satir: 0 }] })] };
    assert.deepEqual(mapProblems(living), [], "a crossing drawn on the map is fine");
    const court = { ...scene("c1", "Kublai's court", ["The Khan was angry.", "He shouted at everyone."]), ortam: { zaman: "gun", manzara: "saray_ici", uslup: "cin" } };
    assert.deepEqual(mapProblems({ sahneler: [court] }), [], "a story in one place needs no map");
    // Owner, 22 Oct 2026: every character scene lives in its drawn set.
    assert.ok(mapProblems({ sahneler: [scene("c2", "Kublai's court", ["The Khan was angry."])] }).some((p) => p.includes('character scene "c2" has no "ortam"')));
    assert.ok(mapProblems({ sahneler: [scene("t1", "Saray", ["Ordu kuzeye yürüdü.", "Donanma denizi geçti."])] }).some((p) => p.includes("no map shows the route")), "Turkish verbs count too");
    const marching = { sahneler: [scene("m2", "Map of Italy", ["Caesar crossed the Rubicon.", "He marched on Rome."], { merkez: [12.5, 43], genislik_km: 1300, ordular: [{ ad: "Caesar", konum: [12.2, 44.4], renk: "#c0392b", yol: [[12.5, 41.9]], yol_satir: 1 }] })] };
    assert.deepEqual(mapProblems(marching), [], "a marching army is a route on the map");
    // The Hannibal test (22 Oct 2026): Saguntum fell with the army standing in rows; a one-word card scene needs no set.
    const legion = { ad: "Carthaginian army", duzen: "ordu" };
    const siege = { ...scene("s3", "Saguntum gates", ["After eight months, Saguntum fell."]), ortam: { zaman: "aksam", manzara: "sur_onu", uslup: "roma" }, kalabalik: [legion] };
    assert.ok(mapProblems({ sahneler: [siege] }).some((p) => p.includes('scene "s3": line 0 tells the crowd moving or fighting') && p.includes('"satir": 0')));
    assert.deepEqual(mapProblems({ sahneler: [{ ...siege, kalabalik: [{ ...legion, hareket: { tur: "hucum", satir: 0 } }] }] }), [], "a charging crowd is fine");
    const card = { ...scene("s10", "kelime", ["Elephants."]), yazi_karti: [{ metin: "ELEPHANTS", stil: "kelime" }] };
    assert.deepEqual(mapProblems({ sahneler: [card] }), [], "a one-word card over black needs no living set");
  });

  await scenario("close maps by the writer (the 1456 Belgrade run, 23 Oct 2026): a side's formation moved into its yerler, set and mood values mapped, a fortress without walls asked for", () => {
    const draft = {
      sahneler: [
        { id: "s4", duygu: "tense and dramatic", ortam: { zaman: "early morning", manzara: "Castle walls at dawn", uslup: "Medieval Hungarian", hava: "smoky", isik: "torches" }, satirlar: [] },
        {
          id: "s6",
          mekan: "Close map: Belgrade Fortress and battlefield",
          satirlar: [{ karakter: "anlatici", metin: "Suddenly everyone is fighting everywhere.", duygu: "notr" }],
          harita: {
            merkez: [20.45, 44.83],
            genislik_km: 18,
            birlikler: [
              { taraf: "Ottomans", renk: "#b3263a", amblem: "hilal", sayi: 8, kusatma: [20.46, 44.83], km: 2, kayip: 4, yerler: [{ konum: [20.46, 44.83], satir: 0 }, { satir: 2 }] },
              { taraf: "Hungarians", renk: "#2f6fb0", amblem: "hac", sayi: 3, kayip: 1, yerler: [{ konum: [20.45, 44.83], satir: 0 }] },
            ],
            yapilar: [{ tur: "kale", ad: "Belgrade Fortress", konum: [20.4503, 44.8233] }],
          },
        },
      ],
    };
    const n = normalizeDraft(draft, []);
    const [s4, s6] = (n.value as { sahneler: Record<string, unknown>[] }).sahneler;
    assert.equal(s4!.duygu, "gerilim");
    assert.deepEqual(s4!.ortam, { zaman: "gun", manzara: "sur_onu", uslup: "ortacag", hava: "sis", isik: "mesale" });
    const [ottomans, hungarians] = (s6!.harita as { birlikler: Record<string, unknown>[] }).birlikler;
    assert.deepEqual(ottomans!.yerler, [{ satir: 0, kusatma: [20.46, 44.83], km: 2 }, { satir: 2, kusatma: [20.46, 44.83], km: 2, kayip: 4 }], "the ring in each formation, the losses on the last");
    assert.ok(!("kusatma" in ottomans!) && !("kayip" in ottomans!));
    assert.deepEqual(hungarians!.yerler, [{ satir: 0, kume: [20.45, 44.83], kayip: 1 }], "a place without a formation is a cluster");
    const found = mapProblems(n.value);
    assert.ok(found.some((p) => p.includes('close map "s6" tells a siege or walls but draws none')), JSON.stringify(found));
  });

  await scenario("tactics (owner, 26 Oct 2026): units by kind round each side's center, charges and sweeps from the narration, one block a side asked to split", () => {
    // Kosovo 1389 as the writer gives it: coordinates only for each side's center; the Serbs to the north.
    const SRB = { taraf: "Serbs", renk: "#3a5eb3", amblem: "kalkan" };
    const OTT = { taraf: "Ottomans", renk: "#3fae3a", amblem: "hilal" };
    const harita = {
      merkez: [21.05, 42.68],
      genislik_km: 16,
      birlikler: [
        { ...SRB, ad: "Serbian knights", tur: "suvari", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, cephe: [[21.035, 42.697], [21.065, 42.697]] }, { satir: 1, hareket: "hucum", hedef: "Janissaries", kayip: 1 }] },
        { ...SRB, ad: "Vuk", tur: "suvari", kanat: "sol", sayi: 3, yerler: [{ satir: 0 }, { satir: 2, hareket: "hucum", hedef: "Bayezid" }] },
        { ...SRB, ad: "Serbian foot", tur: "piyade", kanat: "arka", sayi: 3, yerler: [{ satir: 0 }, { satir: 2, hareket: "ilerle" }] },
        { ...OTT, ad: "Janissaries", tur: "kilicli", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, cephe: [[21.035, 42.668], [21.065, 42.668]], hatlar: 2 }, { satir: 1, kayip: 1 }] },
        { ...OTT, ad: "Ottoman archers", tur: "okcu", kanat: "on", sayi: 3, yerler: [{ satir: 0 }, { satir: 1, hareket: "geri" }] },
        { ...OTT, ad: "Bayezid", tur: "suvari", kanat: "sag", sayi: 3, yerler: [{ satir: 0 }, { satir: 3, hareket: "kusat", hedef: "Serbian knights" }] },
      ],
    };
    const fixes = resolveTactics(harita as never);
    const u = harita.birlikler as unknown as { ad: string; yerler: { cephe?: [number, number][]; uzerinden?: [number, number]; hatlar?: number }[] }[];
    const mid = (c: [number, number][] | undefined) => [(c![0]![0] + c![c!.length - 1]![0]) / 2, (c![0]![1] + c![c!.length - 1]![1]) / 2] as const;
    // The order: facing south the Serbs' left wing is to the east; facing north the Ottomans' right wing is to the east,
    // their archers in front (north) of the Janissaries, the Serbian foot behind (north of) the knights.
    assert.ok(mid(u[1]!.yerler[0]!.cephe)[0] > 21.065, `Serbian left wing east: ${mid(u[1]!.yerler[0]!.cephe)}`);
    assert.ok(mid(u[5]!.yerler[0]!.cephe)[0] > 21.065, `Ottoman right wing east: ${mid(u[5]!.yerler[0]!.cephe)}`);
    assert.ok(mid(u[4]!.yerler[0]!.cephe)[1] > 42.668 && mid(u[4]!.yerler[0]!.cephe)[1] < 42.697, "archers in front of the Janissaries");
    assert.ok(mid(u[2]!.yerler[0]!.cephe)[1] > 42.697, "the reserve behind the knights");
    // The charge reaches the Janissaries' front; the archers fall back; the hold keeps its place; the sweep goes round
    // the knights' flank by a waypoint further out.
    const knights = mid(u[0]!.yerler[1]!.cephe);
    assert.ok(knights[1] > 42.668 && knights[1] - 42.668 < 0.01, `knights at the Janissaries' front: ${knights}`);
    assert.ok(mid(u[4]!.yerler[1]!.cephe)[1] < mid(u[4]!.yerler[0]!.cephe)[1], "archers fall back south");
    assert.deepEqual(u[3]!.yerler[1]!.cephe, u[3]!.yerler[0]!.cephe, "a line without a move holds");
    const sweep = u[5]!.yerler[1]!;
    assert.ok(sweep.uzerinden && sweep.cephe && Math.abs(sweep.uzerinden[0] - 21.05) > Math.abs(mid(sweep.cephe)[0] - 21.05) - 1e-6, JSON.stringify(sweep));
    assert.equal(u[3]!.yerler[0]!.hatlar, 2, "the center's depth is kept");
    assert.ok(fixes.some((f) => f.includes("kanadını dolaşıp kuşatır")) && fixes.some((f) => f.includes("sol kanatta")));
    // A commander speaks from the unit named after him, else from his side's center (not from no side at all, as the
    // speaker matching did when a side became several units).
    const talk = mapSpeakers({ id: "s", satirlar: [{ karakter: "bayezid", metin: "Now!", duygu: "kararli" }, { karakter: "lazar", metin: "Hold!", duygu: "notr" }], harita } as never, [
      { id: "bayezid", ad: "Bayezid", rol: "Ottoman prince", renk: "#3fae3a", gorunur: true },
      { id: "lazar", ad: "Prince Lazar", rol: "ruler of the Serbs", renk: "#2a4a99", gorunur: true },
    ] as never);
    assert.deepEqual(talk.sideBadges.map((b) => [b.karakter, b.taraf]), [["bayezid", 5], ["lazar", 0]]);
    // Written formations always win; a second run changes nothing.
    const again = JSON.stringify(harita);
    assert.deepEqual(resolveTactics(harita as never), []);
    assert.equal(JSON.stringify(harita), again);
    // Kosovo as it was written (one block a side, "Janissaries, infantry, cavalry"): split, by kind, with moves.
    const lone = {
      id: "s5",
      mekan: "Close map: the field of Kosovo",
      satirlar: [{ karakter: "anlatici", metin: "The Serbian cavalry charges.", duygu: "notr" }, { karakter: "anlatici", metin: "Both sides take heavy losses.", duygu: "notr" }],
      harita: { merkez: [21.05, 42.68], genislik_km: 16, birlikler: [
        { ...SRB, sayi: 6, tur: "suvari", etiket: "Heavy cavalry, infantry", yerler: [{ satir: 0, cephe: [[21.03, 42.69], [21.07, 42.69]] }, { satir: 1, cephe: [[21.03, 42.672], [21.07, 42.672]], kayip: 2 }] },
        { ...OTT, sayi: 7, tur: "piyade", etiket: "Janissaries, infantry, cavalry", yerler: [{ satir: 0, cephe: [[21.03, 42.67], [21.07, 42.67]] }, { satir: 1, cephe: [[21.03, 42.67], [21.07, 42.67]], kayip: 2 }] },
      ] },
    };
    const asked = mapProblems({ donem: "1389", oyuncu_kadrosu: [], sahneler: [lone] } as unknown as Episode).join("\n");
    assert.match(asked, /"Heavy cavalry, infantry"\) is several kinds of troops/);
    assert.match(asked, /is a field battle but "Serbs" and "Ottomans" are one block/);
    assert.match(writingPrompt({ konu: "Kosovo", donem: "1389", hedefSureSn: 180, ton: "epik", dil: "en" }, CATALOG), /SPLIT EACH SIDE INTO ITS BODIES OF TROOPS[\s\S]*"hareket": "ilerle"[\s\S]*TELL THE BATTLE STEP\s+BY STEP/);
    // Owner, after the Mohács trial: the guns behind the Janissaries (they stood in front until indirect fire), the whole
    // battle in one narrator line and the units moving on the commanders' jokes.
    const battery = (year: number) => {
      const m = { merkez: [18.65, 45.94], genislik_km: 30, birlikler: [
        { ...OTT, ad: "Janissaries", tur: "tufekci", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, cephe: [[18.6, 45.92], [18.7, 45.92]] }] },
        { ...OTT, ad: "Artillery", tur: "topcu", kanat: "arka", sayi: 3, yerler: [{ satir: 0 }] },
        { ...SRB, ad: "Hungarian horse", tur: "suvari", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, cephe: [[18.6, 45.98], [18.7, 45.98]] }] },
      ] };
      resolveTactics(m as never, "harita", year);
      const c = (m.birlikler[1]!.yerler[0] as unknown as { cephe: [number, number][] }).cephe;
      return (c[0]![1] + c[1]![1]) / 2;
    };
    assert.ok(battery(1526) > 45.92, "1526: the guns in front of the Janissaries");
    assert.ok(battery(1916) < 45.92, "1916: the guns behind (indirect fire)");
    // A siege (the Siege of Baghdad Short, 13 Nov 2026: Janissaries and guns inside the walls before the breach, the
    // garrison one heap mid-town): besiegers outside in order — guns nearest the attacked wall, foot behind — the
    // garrison on that wall; the breach's own line is the story's and stays.
    const siege = {
      merkez: [44.42, 33.35], genislik_km: 8,
      surlar: [{ ad: "Walls", noktalar: [[44.41, 33.34], [44.43, 33.34], [44.43, 33.36], [44.41, 33.36]], gedik: { konum: [44.42, 33.36], satir: 1 } }],
      birlikler: [
        { ...OTT, ad: "Janissaries", tur: "piyade", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, cephe: [[44.415, 33.355], [44.425, 33.355]] }, { satir: 1, cephe: [[44.418, 33.358], [44.422, 33.358]] }] },
        { ...OTT, ad: "Guns", tur: "topcu", kanat: "on", sayi: 3, yerler: [{ satir: 0, cephe: [[44.416, 33.349], [44.424, 33.349]] }] },
        { ...OTT, ad: "Horse", tur: "suvari", kanat: "sag", sayi: 3, yerler: [{ satir: 0, cephe: [[44.404, 33.37], [44.408, 33.37]] }] },
        { taraf: "Safavids", ad: "Garrison", tur: "piyade", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, kume: [44.42, 33.35] }] },
      ],
    };
    const siegeFixes = siegeOrder(siege as never);
    const sMid = (u: number, e = 0) => { const c = (siege.birlikler[u]!.yerler[e] as unknown as { cephe: [number, number][] }).cephe; return [(c[0]![0] + c[1]![0]) / 2, (c[0]![1] + c[1]![1]) / 2] as const; };
    assert.equal(siegeFixes.length, 3, siegeFixes.join("\n"));
    assert.ok(sMid(1)[1] > 33.36 && sMid(0)[1] > sMid(1)[1], `guns outside the north wall, the foot behind them: ${sMid(1)} ${sMid(0)}`);
    assert.ok(Math.abs(sMid(3)[1] - 33.36) < 0.002, `the garrison on the attacked wall: ${sMid(3)}`);
    assert.deepEqual(sMid(0, 1).map((v) => Math.round(v * 1e4) / 1e4), [44.42, 33.358], "the storm through the breach is the story's");
    assert.deepEqual(sMid(2).map((v) => Math.round(v * 1e4) / 1e4), [44.406, 33.37], "a unit already outside keeps its place");
    assert.deepEqual(siegeOrder({ merkez: [44.42, 33.35], genislik_km: 8, birlikler: siege.birlikler } as never), [], "no walls, no siege order");
    // A land wall from shore to shore has no inside (RenderPlanTypes.wallIsRing, the renderer's garrison asks the same):
    // any three points used to count as a ring here while the renderer packed no garrison in it.
    const neck = {
      merkez: [44.42, 33.35], genislik_km: 8,
      surlar: [{ ad: "Land wall", noktalar: [[44.40, 33.352], [44.42, 33.356], [44.44, 33.352]] }],
      birlikler: [
        { ...OTT, ad: "Janissaries", tur: "piyade", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, cephe: [[44.415, 33.355], [44.425, 33.355]] }] },
        { ...OTT, ad: "Guns", tur: "topcu", kanat: "on", sayi: 3, yerler: [{ satir: 0, cephe: [[44.416, 33.349], [44.424, 33.349]] }] },
        { taraf: "Safavids", ad: "Garrison", tur: "piyade", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, kume: [44.42, 33.354] }] },
      ],
    };
    assert.deepEqual(siegeOrder(neck as never), [], "an open land wall: no siege order (it read the Janissaries as its defenders)");
    const packed = mapProblems({ donem: "1526", oyuncu_kadrosu: [], sahneler: [{
      id: "s5", mekan: "Close map: Mohács",
      satirlar: [{ karakter: "anlatici", metin: "The Hungarians charge, the Ottomans hold, then surround them.", duygu: "notr" }, { karakter: "ibrahim", metin: "A plan!", duygu: "mutlu" }, { karakter: "suleiman", metin: "Classic.", duygu: "notr" }],
      harita: { merkez: [18.65, 45.94], genislik_km: 30, birlikler: [
        { ...SRB, ad: "Hungarian foot", tur: "piyade", kanat: "merkez", sayi: 3, yerler: [{ satir: 0, cephe: [[18.6, 45.98], [18.7, 45.98]] }, { satir: 1, hareket: "hucum", hedef: "Janissaries", cephe: [[18.6, 45.93], [18.7, 45.93]], kayip: 1 }] },
        { ...SRB, ad: "Hungarian horse", tur: "suvari", kanat: "sol", sayi: 2, yerler: [{ satir: 0, cephe: [[18.72, 45.98], [18.76, 45.98]] }] },
        { ...OTT, ad: "Janissaries", tur: "tufekci", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, cephe: [[18.6, 45.92], [18.7, 45.92]] }, { satir: 1, kayip: 1 }] },
        { ...OTT, ad: "Sipahis", tur: "suvari", kanat: "sag", sayi: 3, yerler: [{ satir: 0, cephe: [[18.72, 45.92], [18.76, 45.92]] }, { satir: 2, hareket: "kusat", hedef: "Hungarian foot", cephe: [[18.6, 45.95], [18.6, 45.97]] }] },
      ] },
    }] } as unknown as Episode).join("\n");
    assert.match(packed, /the battle is not told step by step — units move on lines 1, 2, spoken by a character/);
  });

  await scenario("the normaliser's battle passes (the Mohács trials, 26 Oct 2026): blocks capped, moves onto the narrator's line, the map fitted to the armies, no info card over the fighting", () => {
    const HUN = { taraf: "Hungarians", renk: "#2f6fb0", amblem: "hac" };
    const OTT = { taraf: "Ottomans", renk: "#b3263a", amblem: "hilal" };
    const say = (karakter: string, metin: string) => ({ karakter, metin, duygu: "notr" });
    const draft = {
      donem: "1526",
      sahneler: [{
        id: "s5",
        mekan: "Close map: Mohács battlefield",
        satirlar: [
          say("anlatici", "The Hungarians launched a frontal assault."),
          say("ibrahim", "Let's see if they like surprises."),
          say("anlatici", "The Hungarian cavalry charged the Janissaries."),
          say("suleiman", "I love it when a plan comes together."),
          say("anlatici", "The Hungarian army collapsed."),
          say("anlatici", "Hungary lost its king."),
        ],
        bilgi_kartlari: [
          { tur: "liste", baslik: "Why the Ottomans Won", satir: 1, maddeler: [{ metin: "Superior planning", satir: 1 }, { metin: "More cannons", satir: 1 }, { metin: "Encirclement", satir: 3 }] },
          { tur: "sayac", satir: 2, deger: 14000, etiket: "Hungarians killed" },
        ],
        harita: {
          merkez: [18.68, 45.94],
          genislik_km: 32,
          birlikler: [
            { ...HUN, ad: "Hungarian cavalry", tur: "suvari", kanat: "merkez", sayi: 6, yerler: [{ satir: 0, cephe: [[18.67, 45.96], [18.69, 45.96]] }, { satir: 3, hareket: "hucum", hedef: "Janissaries", kayip: 2 }, { satir: 4, bozgun: true, kayip: 2 }] },
            { ...HUN, ad: "Hungarian infantry", tur: "piyade", kanat: "sol", sayi: 3, yerler: [{ satir: 0 }, { satir: 3, hareket: "hucum", kayip: 1 }] },
            { ...HUN, ad: "Hungarian right wing", tur: "suvari", kanat: "sag", sayi: 3, yerler: [{ satir: 0 }, { satir: 4, hareket: "geri", bozgun: true }] },
            { ...OTT, ad: "Janissaries", tur: "tufekci", kanat: "merkez", sayi: 7, yerler: [{ satir: 0, cephe: [[18.67, 45.93], [18.69, 45.93]] }, { satir: 4, kayip: 3 }] },
            { ...OTT, ad: "Ottoman artillery", tur: "topcu", kanat: "arka", sayi: 3, yerler: [{ satir: 0 }] },
            { ...OTT, ad: "Sipahi cavalry", tur: "suvari", kanat: "sag", sayi: 6, yerler: [{ satir: 0 }, { satir: 4, hareket: "kusat", hedef: "Hungarian cavalry" }] },
          ],
        },
      }],
    };
    const n = normalizeDraft(draft, []);
    const s5 = (n.value as { sahneler: Record<string, unknown>[] }).sahneler[0]!;
    const map = s5.harita as { genislik_km: number; merkez: [number, number]; birlikler: { ad: string; sayi: number; yerler: { satir: number; kayip?: number }[] }[] };
    const unit = (ad: string) => map.birlikler.find((u) => u.ad === ad)!;
    // capUnitBlocks: a side of three units draws each with at most four blocks, losses scaled and never all of them.
    assert.equal(unit("Janissaries").sayi, 4);
    assert.deepEqual(unit("Janissaries").yerler.map((y) => y.kayip ?? 0), [0, 2], "3 of 7 lost → 2 of 4");
    assert.equal(unit("Sipahi cavalry").sayi, 4);
    assert.deepEqual(unit("Hungarian cavalry").yerler.map((y) => y.kayip ?? 0), [0, 1, 1], "4 of 6 lost → 2 of 4, one a line");
    // narrateMoves: the charge told on the sultan's joke goes to the narrator's line before it.
    assert.deepEqual(unit("Hungarian cavalry").yerler.map((y) => y.satir), [0, 2, 4]);
    assert.deepEqual(unit("Hungarian infantry").yerler.map((y) => y.satir), [0, 2]);
    assert.ok(n.fixes.some((f) => f.includes('"Hungarian cavalry": 3. satırdaki (bir karakterin sözü) hareket anlatıcının 2. satırına alındı')), n.fixes.join("\n"));
    // fitBattleMap: armies 3 km apart on a 32 km map → the map narrows on them (the tactics may widen it a little again).
    assert.ok(map.genislik_km >= 4 && map.genislik_km < 16, `fitted: ${map.genislik_km} km`);
    assert.ok(Math.abs(map.merkez[1] - 45.945) < 0.01, `centred on the armies: ${map.merkez}`);
    assert.ok(n.fixes.some((f) => f.includes("meydan savaşı haritası ordulara oturtuldu (32 km →")), n.fixes.join("\n"));
    // clearBattleCards: the moves are on lines 2 and 4; the list ends where the charge starts, its last item coming in
    // after the others, and the counter told on the charge goes after the battle.
    const [why, killed] = s5.bilgi_kartlari as { satir: number; bitis_satir?: number; maddeler?: { satir?: number }[] }[];
    assert.deepEqual([why!.satir, why!.bitis_satir, why!.maddeler!.map((m) => m.satir)], [1, 2, [1, 1, undefined]]);
    assert.deepEqual([killed!.satir, killed!.bitis_satir], [5, undefined]);
    assert.ok(n.fixes.some((f) => f.includes('"Why the Ottomans Won": 2. satırda birlikler hareket ediyor — kart orada biter')), n.fixes.join("\n"));
    assert.deepEqual(clearBattleCards(s5), [], "a second pass changes nothing");
    assert.deepEqual(mapProblems(n.value as unknown as Episode).filter((p) => p.includes("bilgi")), []);
    // A card on the battle's last line goes before its first move; off a close map nothing is touched.
    const last = { satirlar: [say("anlatici", "They stand."), say("anlatici", "They flee.")], bilgi_kartlari: [{ tur: "sayac", satir: 1, deger: 5, etiket: "x" }], harita: { genislik_km: 10, birlikler: [{ ...HUN, yerler: [{ satir: 0 }, { satir: 1, bozgun: true }] }, { ...OTT, yerler: [{ satir: 0 }] }] } };
    const wide = structuredClone({ ...last, harita: { ...last.harita, genislik_km: 900 } });
    assert.ok(clearBattleCards(last)[0]!.includes("kart savaştan önceye (0. satır) alındı"));
    assert.deepEqual(last.bilgi_kartlari, [{ tur: "sayac", satir: 0, bitis_satir: 1, deger: 5, etiket: "x" }]);
    assert.deepEqual(clearBattleCards(wide), []);
  });

  await scenario("dialogue in a Short told on the map (Zanzibar, 4 Nov 2026): a badge's one line makes a map scene's dialogue; since 7 Dec 2026 a stage quip too", () => {
    const line = (karakter: string) => ({ karakter, metin: "x", duygu: "notr" });
    const ep = {
      oyuncu_kadrosu: [{ id: "anlatici", gorunur: false }, { id: "khalid", gorunur: true }, { id: "rawson", gorunur: true }],
      sahneler: [
        { id: "s1", satirlar: [line("khalid")] },
        { id: "s2", harita: { merkez: [39.19, -6.16], genislik_km: 30 }, satirlar: [line("anlatici"), line("rawson")] },
        { id: "s3", harita: { merkez: [39.19, -6.16], genislik_km: 8 }, satirlar: [line("anlatici"), line("khalid")] },
        { id: "s4", harita: { merkez: [39.19, -6.16], genislik_km: 8 }, satirlar: [line("anlatici")] },
        { id: "s5", satirlar: [line("rawson"), line("khalid")] },
      ],
    } as unknown as Episode;
    assert.equal(dialogueSceneRatio(ep), 0.2, "a long video as before: only s5");
    assert.equal(dialogueSceneRatio(ep, { short: true }), 0.8, "a Short: s1 (one quip on stage, 7 Dec 2026), s2, s3 (badge lines) and s5; never the narrator alone");
  });

  await scenario("Waterloo (6 Nov 2026): the Prussians placed at Plancenoit, off the writer's map, are taken in — the climax is on screen", () => {
    const harita = {
      merkez: [4.4, 50.7],
      genislik_km: 10,
      birlikler: [
        { taraf: "France", ad: "French infantry", tur: "piyade", kanat: "merkez", renk: "#2f6fb0", sayi: 5, yerler: [{ satir: 0, cephe: [[4.41, 50.695], [4.42, 50.695]] }, { satir: 2, hareket: "ilerle", cephe: [[4.402, 50.699], [4.412, 50.699]] }] },
        { taraf: "United Kingdom", ad: "British squares", tur: "piyade", kanat: "merkez", renk: "#c0392b", sayi: 5, yerler: [{ satir: 0, cephe: [[4.39, 50.705], [4.4, 50.705]] }] },
        { taraf: "Prussia", ad: "Prussian infantry", tur: "piyade", kanat: "sol", renk: "#1f2d55", sayi: 4, yerler: [{ satir: 2, cephe: [[4.45, 50.66], [4.46, 50.66]] }] },
      ],
      rozetler: [{ karakter: "blucher", konum: [4.45, 50.66], satir: 2 }],
    };
    const map = structuredClone(harita) as unknown as Record<string, unknown> & { merkez: [number, number]; genislik_km: number };
    const fixes = fitBattleMap(map, "s3");
    assert.ok(fixes[0]?.includes("haritanın dışında kalan birlik ya da rozet haritaya alındı"), fixes.join("\n"));
    const kmLon = 111.32 * Math.cos((map.merkez[1] * Math.PI) / 180);
    const inside = (p: [number, number]) => Math.abs(p[0] - map.merkez[0]) * kmLon <= map.genislik_km / 2 && Math.abs(p[1] - map.merkez[1]) * 110.57 <= (map.genislik_km * 9) / 16 / 2;
    assert.ok(inside([4.45, 50.66]) && inside([4.39, 50.705]), `Plancenoit and the British line both on the map: ${JSON.stringify([map.merkez, map.genislik_km])}`);
    // Through the normaliser: the second fit (after the tactics) does not crop them out again.
    const ep = { id: "w", baslik: "W", konu: "Waterloo", donem: "1815", oyuncu_kadrosu: [], sahneler: [{ id: "s3", satirlar: [{ karakter: "anlatici", metin: "They attack." }, { karakter: "anlatici", metin: "Hold." }, { karakter: "anlatici", metin: "Blücher's Prussians arrive." }], harita: structuredClone(harita) }] };
    const out = normalizeDraft(ep, []).value as { sahneler: { harita: { merkez: [number, number]; genislik_km: number } }[] };
    const m2 = out.sahneler[0]!.harita;
    const kmLon2 = 111.32 * Math.cos((m2.merkez[1] * Math.PI) / 180);
    assert.ok(Math.abs(4.45 - m2.merkez[0]) * kmLon2 <= m2.genislik_km / 2 && Math.abs(50.66 - m2.merkez[1]) * 110.57 <= (m2.genislik_km * 9) / 16 / 2, `still inside after the tactics: ${JSON.stringify(m2)}`);
  });

  await scenario("Taranto (11 Nov 2026): an invented admiral with a made-up article and a ranked, full-named invented pilot stop the script; the real cast passes", async () => {
    const articles: Record<string, { title: string; text: string }> = {
      "Andrew Cunningham, 1st Viscount Cunningham of Hyndhope": { title: "Andrew Cunningham, 1st Viscount Cunningham of Hyndhope", text: "Admiral of the Fleet Andrew Browne Cunningham ..." },
      "Inigo Campioni": { title: "Inigo Campioni", text: "Inigo Campioni was an Italian admiral ..." },
      "Horatio Nelson": { title: "Horatio Nelson, 1st Viscount Nelson", text: "Vice-Admiral Horatio Nelson ..." },
    };
    const lookup = async (t: string) => articles[t] ?? ("missing" as const);
    const cast = (list: { id: string; ad: string; wiki?: string }[]) => ({ oyuncu_kadrosu: [{ id: "anlatici", ad: "Narrator", gorunur: false }, ...list.map((c) => ({ id: c.id, ad: c.ad, gorunur: true, ...(c.wiki ? { portre: { wiki: c.wiki } } : {}) }))] }) as never;
    const faulty = await inventedPeople(cast([
      { id: "cunningham", ad: "Admiral Andrew Cunningham", wiki: "Andrew Cunningham, 1st Viscount Cunningham of Hyndhope" },
      { id: "pignati", ad: "Admiral Luigi de Pignati", wiki: "Luigi de Pignati" },
      { id: "pilot", ad: "Lt. Bill Jenkins" },
      { id: "sailor", ad: "Giuseppe" },
    ]), lookup);
    assert.equal(faulty.length, 2, faulty.join("\n"));
    assert.ok(faulty[0]!.includes("Luigi de Pignati") && faulty[0]!.includes("not a real person"));
    assert.ok(faulty[1]!.includes("Lt. Bill Jenkins") && faulty[1]!.includes("rank and a full name"));
    // Roles, nationalities and first names are no people; a real one's article must be about them.
    assert.deepEqual(await inventedPeople(cast([{ id: "a", ad: "Admiral Inigo Campioni", wiki: "Inigo Campioni" }, { id: "b", ad: "Swordfish Pilot" }, { id: "c", ad: "Italian Admiral" }, { id: "d", ad: "Cilician Pirate Chief" }, { id: "e", ad: "Captain Giuseppe" }]), lookup), []);
    assert.ok((await inventedPeople(cast([{ id: "a", ad: "Admiral Inigo Campioni", wiki: "Horatio Nelson" }]), lookup))[0]!.includes("someone else"));
    // An offline Wikipedia decides nothing.
    assert.deepEqual(await inventedPeople(cast([{ id: "p", ad: "Admiral Luigi de Pignati", wiki: "Luigi de Pignati" }]), async () => "error" as const), []);
    // Siege of Baghdad (13 Nov 2026): the Safavid commander the verified facts name is real without his own article;
    // the facts must name him in full (a surname alone, or another man, proves nothing).
    const baghdad = "The Safavid commander, Bektash Khan, had made extensive repairs to the fortifications.";
    assert.deepEqual(await inventedPeople(cast([{ id: "b", ad: "Bektash Khan", wiki: "Bektash Khan" }, { id: "s", ad: "General Saru Khan" }]), lookup, `${baghdad}\nKilling their commander Saru Khan in his own tent.`), []);
    assert.equal((await inventedPeople(cast([{ id: "b", ad: "Bektash Khan", wiki: "Bektash Khan" }]), lookup)).length, 1);
    assert.equal((await inventedPeople(cast([{ id: "x", ad: "Imam Quli Khan", wiki: "Imam Quli Khan (Baghdad)" }, { id: "y", ad: "Captain Rustam Mirza" }]), lookup, baghdad)).length, 2);
    // 14 Nov 2026: a name shaped like a nationality (-an, -ic, -ish, -ese) is a role only right before a rank or a role;
    // "Captain Ivan Morgan" read as two nationalities and an invented officer passed.
    assert.equal((await inventedPeople(cast([{ id: "a", ad: "Captain Ivan Morgan" }, { id: "b", ad: "Commander Eric Logan" }, { id: "c", ad: "General Hassan Khan" }]), lookup)).length, 3);
    assert.deepEqual(await inventedPeople(cast([{ id: "a", ad: "Ottoman Pasha" }, { id: "b", ad: "Admiral of the Italian Fleet" }, { id: "c", ad: "General of the Roman Legions" }, { id: "d", ad: "Japanese Admiral" }]), lookup), []);
  });

  await scenario("the Guadalcanal Short's dawn map (12 Nov 2026): the planes a narrator line names fly on it, the ship it tells sunk goes down on it, a dawn map is no night map", async () => {
    const line = (metin: string, karakter = "anlatici") => ({ karakter, metin, duygu: "notr" as const });
    const base = episode();
    // s5-hiei-doomed as the writer left it: one still ship for 9 s, planes and the sinking only on Abe's joke.
    const hiei = { tur: "gemi" as const, renk: "#a39b6a", sayi: 1, konum: [159.91, -9.19] as [number, number], satir: 0, kayip: 1, kayip_satir: 1 };
    const planes = { tur: "ucak" as const, renk: "#5f5f34", sayi: 3, konum: [160.05, -9.42] as [number, number], satir: 1, yol: [[160.05, -9.42], [159.91, -9.19]] as [number, number][], yol_satir: 1, hedef: [159.91, -9.19] as [number, number] };
    const scene = {
      ...base.sahneler[1]!,
      id: "s5-hiei-doomed",
      mekan: "Close map: Savo Sound",
      satirlar: [line("At dawn, U.S. planes from Henderson Field and Enterprise finish off Hiei. Abe has to abandon ship. Hiei is scuttled."), line("Well, there goes my ride home.", base.sahneler[1]!.satirlar[0]!.karakter)],
      harita: { merkez: [159.91, -9.19] as [number, number], genislik_km: 20, zaman: "gece" as const, araclar: [hiei, planes], tarih: [{ satir: 0, metin: "Dawn, 14 Nov 1942" }] },
    };
    const ep = { ...base, donem: "1942", sahneler: [base.sahneler[0]!, scene] } as unknown as Episode;
    const told = vehiclesOnToldLine(ep);
    const h = told.episode.sahneler[1]!.harita!;
    assert.deepEqual([h.araclar![1]!.satir, h.araclar![1]!.yol_satir], [0, 0], "the planes fly with the line that names them");
    assert.equal(h.araclar![0]!.kayip_satir, 0, "Hiei goes down on the line that tells it");
    assert.equal(h.zaman, "safak");
    assert.equal(told.fixes.length, 3, told.fixes.join(" | "));
    assert.ok(validateEpisode(told.episode).ok);
    assert.equal(vehiclesOnToldLine(told.episode).fixes.length, 0, "a second pass changes nothing");
    // MapBuilder times the loss at the told word: "scuttled" is one now (else she sank at the line's start, before the planes).
    assert.ok(TOLD_WORDS.kayip.test("scuttled"));
    // Not named on the line before (a character's line, or the narrator speaking of something else): left alone.
    const quiet = { ...scene, satirlar: [line("Abe's flagship drifts, her rudder jammed."), scene.satirlar[1]!] };
    assert.equal(vehiclesOnToldLine({ ...ep, sahneler: [base.sahneler[0]!, { ...quiet, harita: { ...scene.harita, zaman: undefined } }] } as unknown as Episode).fixes.length, 0);
    // Ships are named on every naval line: a ship's route is never moved by its word.
    const sailing = { ...scene, satirlar: [line("Washington's ships close in."), line("Then they turn.")], harita: { ...scene.harita, zaman: undefined, araclar: [{ ...hiei, kayip: undefined, kayip_satir: undefined, yol: [[159.91, -9.19], [159.95, -9.2]] as [number, number][], yol_satir: 1 }] } };
    assert.equal(vehiclesOnToldLine({ ...ep, sahneler: [base.sahneler[0]!, sailing] } as unknown as Episode).fixes.length, 0);
    // The night battle's date keeps its night, even when its narration tells the sinking "by dawn" (s6).
    const nightLine = line("The next night, Lee's battleships arrive; Kirishima is gone by dawn.");
    assert.equal(vehiclesOnToldLine({ ...ep, sahneler: [base.sahneler[0]!, { ...quiet, satirlar: [nightLine], harita: { ...scene.harita, araclar: [], tarih: [{ satir: 0, metin: "Night, 14–15 Nov 1942" }] } }] } as unknown as Episode).fixes.length, 0);
    assert.equal(vehiclesOnToldLine({ ...ep, sahneler: [base.sahneler[0]!, { ...quiet, satirlar: [nightLine], harita: { ...scene.harita, araclar: [], tarih: undefined } }] } as unknown as Episode).fixes.length, 0, "undated: a line that says night too");
    // The director's pass runs it before aiming the planes.
    assert.equal(directBattleMaps(ep).episode.sahneler[1]!.harita!.araclar![1]!.yol_satir, 0);
  });

  await scenario("the Taranto Short's maps (owner, 11 Nov 2026): planes flying at a sunk ship strike it; the opening map rings the town its first line names and the carrier sails from line 0", async () => {
    const line = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    const base = episode();
    const planes = { tur: "ucak" as const, renk: "#3a7e6b", sayi: 6, konum: [17.23, 40.49] as [number, number], satir: 0, yol: [[17.23, 40.49], [17.25, 40.47]] as [number, number][], yol_satir: 1 };
    const ship = { tur: "gemi" as const, renk: "#b3263a", sayi: 3, konum: [17.25, 40.47] as [number, number], satir: 0, kayip: 1, kayip_satir: 1 };
    const opening = {
      ...base.sahneler[0]!,
      id: "s2-map-intro",
      mekan: "Map: Central Mediterranean",
      satirlar: [line("The night of November 11, 1940. Taranto, Italy: the heart of the Italian battle fleet."), line("From the south, HMS Illustrious launches 21 biplanes."), line("Vintage ones.")],
      harita: { merkez: [17.2, 40.5] as [number, number], genislik_km: 1200, sehirler: [{ ad: "Malta", konum: [14.5, 35.9] as [number, number] }, { ad: "Taranto", konum: [17.25, 40.47] as [number, number] }], kamera: [{ satir: 0, merkez: [17.2, 40.5] as [number, number], genislik_km: 1200 }], araclar: [{ tur: "gemi" as const, renk: "#2e4a7d", sayi: 1, konum: [15.7, 36.9] as [number, number], satir: 1, yol: [[15.7, 36.9], [17.25, 40.47]] as [number, number][], yol_satir: 2 }] },
    };
    const raid = { ...base.sahneler[1]!, id: "s5-harbor-attack", mekan: "Close map: Taranto harbor", satirlar: [line("Torpedoes drop."), line("Two Swordfish are shot down.")], harita: { merkez: [17.25, 40.47] as [number, number], genislik_km: 10, araclar: [planes, { ...planes, konum: [17.27, 40.45] as [number, number], hedef: [17.26, 40.46] as [number, number] }, ship, { ...planes, konum: [17.2, 40.5] as [number, number], yol: [[17.2, 40.5], [17.22, 40.48]] as [number, number][] }] } };
    const ep = { ...base, donem: "1940", sahneler: [opening, raid] } as unknown as Episode;
    // Item 1: the planes flying at the battleship that goes down get it as their target; the writer's target stays, a
    // route ending elsewhere is left alone.
    const aimed = aimPlanesAtShips(ep);
    assert.deepEqual(aimed.episode.sahneler[1]!.harita!.araclar!.map((a) => a.hedef), [[17.25, 40.47], [17.26, 40.46], undefined, undefined]);
    assert.deepEqual(aimed.fixes, ["s5-harbor-attack: araclar[0] uçakları battığı anlatılan gemiyi hedef alır"]);
    assert.ok(validateEpisode(aimed.episode).ok);
    // A ship that is not lost is no target: the planes fly past it.
    assert.equal(aimPlanesAtShips({ ...ep, sahneler: [{ ...raid, harita: { ...raid.harita, araclar: [planes, { ...ship, kayip: undefined, kayip_satir: undefined }] } }] } as unknown as Episode).fixes.length, 0);
    // Item 4: nothing happened on the opening map's line 0 — Taranto (named there, not the map's first city) gets its
    // ring with that line and the carrier sails from it.
    const opened = openOpeningMap(ep);
    const h = opened.episode.sahneler[0]!.harita!;
    assert.deepEqual(h.vurgular, [{ satir: 0, konum: [17.25, 40.47] }]);
    assert.deepEqual([h.araclar![0]!.satir, h.araclar![0]!.yol_satir], [0, 0]);
    assert.equal(opened.fixes.length, 2, opened.fixes.join(" | "));
    assert.ok(validateEpisode(opened.episode).ok);
    assert.equal(opened.episode.sahneler[1], ep.sahneler[1], "only the story's first map");
    assert.equal(openOpeningMap(opened.episode).fixes.length, 0, "a second pass changes nothing: line 0 now moves");
    // A first line that already moves is kept; a route told from line 3 on is told by its own line.
    assert.equal(openOpeningMap({ ...ep, sahneler: [{ ...opening, harita: { ...opening.harita, kamera: [{ satir: 0, merkez: [17.25, 40.47], genislik_km: 300 }] } }] } as unknown as Episode).fixes.length, 0);
    const late = openOpeningMap({ ...ep, sahneler: [{ ...opening, satirlar: [...opening.satirlar, line("Then it sails.")], harita: { ...opening.harita, araclar: [{ ...opening.harita.araclar[0]!, satir: 3, yol_satir: 3 }] } }] } as unknown as Episode);
    assert.deepEqual([late.episode.sahneler[0]!.harita!.araclar![0]!.yol_satir, late.fixes.length], [3, 1]);
    // No city named in line 0: the map's first city.
    assert.deepEqual(openOpeningMap({ ...ep, sahneler: [{ ...opening, satirlar: [line("Night falls on the sea."), ...opening.satirlar.slice(1)] }] } as unknown as Episode).episode.sahneler[0]!.harita!.vurgular, [{ satir: 0, konum: [14.5, 35.9] }]);
    // The director's pass runs both.
    const directed = directBattleMaps(ep);
    assert.ok(directed.episode.sahneler[1]!.harita!.araclar![0]!.hedef && directed.episode.sahneler[0]!.harita!.vurgular?.length === 1);
    // 12 Nov 2026: the writer is told the map's time of day (the night raid was drawn in daylight), and a model's own word
    // for it is mapped, not refused.
    const prompt = writingPrompt({ konu: "Taranto", donem: "1940", hedefSureSn: 60, ton: "mizahi", dil: "en" }, CATALOG);
    assert.ok(prompt.includes(`"zaman": "gece"`) && /searchlights/.test(prompt), "the map's night is in the writer's prompt");
    const night = normalizeDraft({ ...ep, sahneler: [{ ...raid, harita: { ...raid.harita, zaman: "night" } }] }, []);
    assert.equal((night.value as Episode).sahneler[0]!.harita!.zaman, "gece");
    assert.ok(night.fixes.includes(`sahneler[0].harita.zaman "night" → gece`), night.fixes.join(" | "));
    assert.ok(validateEpisode(night.value).ok);
  });

  await scenario("a fleet battle's ships fire at each other (owner, 27 Nov 2026: \"gemi savaşlarını … daha kaliteli yap\"; the Guadalcanal night battle had seven ships and no gun firing): each warship with no target aims at the nearest ship of the other side, from the line both are on", async () => {
    const line = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    const base = episode();
    const us = { tur: "gemi" as const, renk: "#2e4a7d", sayi: 5, konum: [159.95, -9.15] as [number, number], satir: 0 };
    const jp = { tur: "gemi" as const, renk: "#b3263a", sayi: 2, konum: [160.0, -9.1] as [number, number], satir: 1, kayip: 1, kayip_satir: 2 };
    const far = { tur: "gemi" as const, renk: "#b3263a", sayi: 1, konum: [160.05, -9.12] as [number, number], satir: 0 };
    const scene = { ...base.sahneler[0]!, id: "s4-mayhem", satirlar: [line("The fleets collide."), line("Guns roar."), line("Hiei burns.")], harita: { merkez: [160, -9.1] as [number, number], genislik_km: 20, araclar: [us, jp, far] } };
    const ep = { ...base, donem: "1942", sahneler: [scene] } as unknown as Episode;
    const fired = aimShipsAtEnemy(ep);
    const a = fired.episode.sahneler[0]!.harita!.araclar!;
    assert.deepEqual(a[0]!.hedef, [160.0, -9.1], "the nearest enemy group, not the far one");
    assert.equal(a[0]!.ates_satir, 1, "from the line both groups are on");
    assert.deepEqual([a[1]!.hedef, a[2]!.hedef], [[159.95, -9.15], [159.95, -9.15]], "each of the other side's groups answers our fleet");
    assert.deepEqual(a[1]!.ates_satir, 1);
    assert.equal(fired.fixes.length, 3);
    assert.ok(validateEpisode(fired.episode).ok);
    assert.equal(aimShipsAtEnemy(fired.episode).fixes.length, 0, "a second pass changes nothing: every ship has a target");
    // What is left alone: the writer's own target, the same side, a lone fleet, planes and submarines, an age without guns.
    const own = { ...us, hedef: [160.2, -9.0] as [number, number] };
    assert.deepEqual(aimShipsAtEnemy({ ...ep, sahneler: [{ ...scene, harita: { ...scene.harita, araclar: [own, jp] } }] } as unknown as Episode).episode.sahneler[0]!.harita!.araclar![0]!.hedef, [160.2, -9.0]);
    const alone = (araclar: unknown[], donem = "1942") => aimShipsAtEnemy({ ...ep, donem, sahneler: [{ ...scene, harita: { ...scene.harita, araclar } }] } as unknown as Episode).fixes.length;
    assert.equal(alone([us, { ...jp, renk: "#2E4A7D" }]), 0, "same side (colour compared without case)");
    assert.equal(alone([us]), 0, "no enemy on the map");
    assert.equal(alone([us, { ...jp, konum: [160.4, -9.1] as [number, number] }]), 0, "out of a gun's range (about 45 km)");
    assert.equal(aimShipsAtEnemy({ ...ep, sahneler: [{ ...scene, harita: { ...scene.harita, genislik_km: 110 } }] } as unknown as Episode).fixes.length, 0, "on a wide map the fleets are specks: no duel drawn");
    assert.equal(alone([us, { ...jp, tur: "ucak" as const }]), 0, "planes are no ships for the guns (aimPlanesAtShips aims them)");
    assert.equal(alone([{ ...us, tur: "denizalti" as const }, jp]), 1, "only the surface ship fires: the submarine's torpedo is its own story");
    assert.equal(alone([us, jp], "1296"), 0, "no guns before gunpowder");
    assert.equal(alone([{ ...us, tur: "kadirga" as const }, { ...jp, tur: "kadirga" as const }], "1571"), 2, "Lepanto's galleys carried cannon");
    // The map built from it: both groups fire at each other's drawn position and the Mixer hears the guns.
    assert.ok(directBattleMaps(ep).fixes.some((f) => f.includes("en yakın düşman gemisine ateş eder")));
  });

  await scenario("the writer is asked for a named group's step when a narrator line tells it on the move (owner, 27 Nov 2026: \"gemilerin sıralanması anlatıldığı şekilde gitmesi ve hareket etmesi\"): \"the British destroyers dash ahead\" with nothing for them on that line", async () => {
    const line = (metin: string, karakter = "anlatici") => ({ karakter, metin, duygu: "notr" as const });
    const base = episode();
    const destroyers = { tur: "gemi" as const, renk: "#2e4a7d", sayi: 4, konum: [159.9, -9.2] as [number, number], satir: 0, ad: "British destroyers", yol: [[159.9, -9.2], [160.0, -9.2]] as [number, number][], yol_satir: 1 };
    const scene = { ...base.sahneler[0]!, id: "s3-fleets", satirlar: [line("Two fleets meet in the dark."), line("The British destroyers dash ahead in column."), line("Admiral Callaghan swears.", "callaghan"), line("Then the British destroyers turn north and open fire.")], harita: { merkez: [160, -9.2] as [number, number], genislik_km: 20, araclar: [destroyers] } };
    const ask = vehicleStepProblems(scene as never);
    assert.equal(ask.length, 1, ask.join(" | "));
    assert.ok(ask[0]!.includes("line 3") && ask[0]!.includes("\"yerler\"") && ask[0]!.includes("VEHICLE STEPS") && ask[0]!.includes("araclar[0]"), "line 1 has its route; line 3 turns and fires with nothing: asked for line 3 only");
    // A step on that line answers it, so does fire at a target there.
    assert.equal(vehicleStepProblems({ ...scene, harita: { ...scene.harita, araclar: [{ ...destroyers, yerler: [{ satir: 3, yol: [[160.0, -9.25]] as [number, number][] }] }] } } as never).length, 0);
    assert.equal(vehicleStepProblems({ ...scene, harita: { ...scene.harita, araclar: [{ ...destroyers, hedef: [160.1, -9.2] as [number, number], ates_satir: 3 }] } } as never).length, 0, "fire on that line answers it");
    // Not asked: no name to tell it by, a line before the group appears, a character's line, a line that names no one, no motion word.
    assert.equal(vehicleStepProblems({ ...scene, harita: { ...scene.harita, araclar: [{ ...destroyers, ad: undefined }] } } as never).length, 0, "no \"ad\": nothing says which words name it");
    assert.equal(vehicleStepProblems({ ...scene, harita: { ...scene.harita, araclar: [{ ...destroyers, satir: 3, yol: undefined, yol_satir: undefined }] } } as never).length, 0, "appears on that very line");
    assert.equal(vehicleStepProblems({ ...scene, satirlar: [line("Two fleets meet."), line("The British destroyers dash ahead.", "callaghan"), line("The cruisers turn north.")] } as never).length, 0, "a character's words and other groups' are not it");
    assert.equal(vehicleStepProblems({ ...scene, satirlar: [line("Two fleets meet."), line("The British destroyers are old."), line("The British destroyers sit in the dark.")] } as never).length, 0, "no motion word");
    assert.equal(vehicleStepProblems({ ...scene, harita: { ...scene.harita, araclar: [] } } as never).length, 0);
    // It reaches the writer through mapProblems, and the old groups (no "ad") are never asked.
    assert.ok(mapProblems({ ...base, sahneler: [scene] }).some((p) => p.includes("VEHICLE STEPS")));
    assert.ok(!mapProblems({ ...base, sahneler: [{ ...scene, harita: { ...scene.harita, araclar: [{ ...destroyers, ad: undefined }] } }] }).some((p) => p.includes("VEHICLE STEPS")));
    // The writer's prompt tells the fields.
    const prompt = writingPrompt({ konu: "Guadalcanal", donem: "1942", hedefSureSn: 150, ton: "mizahi", dil: "en" }, CATALOG);
    assert.ok(prompt.includes("\"dizilis\"") && prompt.includes("\"yerler\"") && prompt.includes("SHIPS AND PLANES MOVE AS THE NARRATION TELLS IT"), "the prompt names the fields and the rule");
    // A group with its own fire step is not aimed by the studio's duel rule.
    const stepFire = { ...destroyers, yerler: [{ satir: 3, hedef: [160.2, -9.2] as [number, number] }] };
    const foe = { tur: "gemi" as const, renk: "#444444", sayi: 2, konum: [159.96, -9.2] as [number, number], satir: 0 };
    const aimed = aimShipsAtEnemy({ ...base, donem: "1942", sahneler: [{ ...scene, harita: { ...scene.harita, araclar: [stepFire, foe] } }] } as never);
    assert.equal(aimed.episode.sahneler[0]!.harita!.araclar![0]!.hedef, undefined, "a group whose steps fire keeps its own targets");
    assert.ok(aimed.episode.sahneler[0]!.harita!.araclar![1]!.hedef, "the foe, with none, answers");
  });

  await scenario("the Baghdad Short's two greens (owner, 13 Nov 2026, \"haritada ülkelerin rengi aynı\"): a side too close to another shown with it is recoloured everywhere, a side keeps one colour and its shades", () => {
    // The writer's colours: Ottomans #3fae3a (their conquests #7fdc7a, a shade), Safavids #556B2F — both green.
    const unit = (taraf: string, renk: string, ad: string) => ({ taraf, renk, ad, amblem: "kalkan", sayi: 4, yerler: [{ satir: 0, kume: [44.42, 33.35] }] });
    const draft = () => ({
      sahneler: [
        { id: "wide", harita: { merkez: [40, 36], genislik_km: 2000, bolgeler: [{ ad: "Ottoman Empire", renk: "#3fae3a" }, { ad: "Ottoman Conquests 1600–1638", renk: "#7fdc7a" }, { ad: "Safavid Persia", renk: "#556B2F" }], guc: [{ satir: 0, taraflar: [{ ad: "Ottomans", renk: "#3fae3a", sayi: "108,589" }, { ad: "Safavids", renk: "#556B2F", sayi: "~20,000" }] }] } },
        { id: "walls", harita: { merkez: [44.42, 33.35], genislik_km: 6, birlikler: [unit("Ottomans", "#3fae3a", "Janissaries"), unit("Safavids", "#556B2F", "Garrison")], oklar: [{ noktalar: [[44.4, 33.3], [44.42, 33.35]], renk: "#556B2F" }, { noktalar: [[44.4, 33.3], [44.42, 33.35]], renk: "#3fae3a" }] } },
        // The writer's slip: the Ottomans in another green in the last scene.
        { id: "assault", harita: { merkez: [44.42, 33.35], genislik_km: 6, birlikler: [unit("Ottomans", "#2e8b57", "Janissaries"), unit("Safavids", "#556B2F", "Garrison")] } },
      ],
    });
    assert.ok(tooClose("#3fae3a", "#556B2F") && tooClose("#3fae3a", "#206040"), "green and olive, green and dark green: one colour to the eye");
    assert.ok(!tooClose("#3fae3a", "#e67e22") && !tooClose("#c0392b", "#e67e22") && !tooClose("#3fae3a", "#7a64b8"), "green/orange, crimson/orange, green/purple tell apart");
    const d = draft();
    const fixes = sideColours(d.sahneler);
    const [wide, walls, assault] = d.sahneler as unknown as { harita: { bolgeler?: { ad: string; renk: string }[]; birlikler?: { taraf: string; renk: string }[]; guc?: { taraflar: { ad: string; renk: string }[] }[]; oklar?: { renk: string }[] } }[];
    const safavid = wide!.harita.bolgeler![2]!.renk;
    assert.notEqual(safavid.toLowerCase(), "#556b2f", fixes.join(" | "));
    assert.ok(STATE_COLOURS.includes(safavid) && !tooClose(safavid, "#3fae3a") && !tooClose(safavid, "#7fdc7a"), `a palette colour far from both Ottoman greens: ${safavid}`);
    // The same new colour on the side everywhere: its state, its bar, its blocks in both scenes, its arrow.
    assert.deepEqual([wide!.harita.guc![0]!.taraflar[1]!.renk, walls!.harita.birlikler![1]!.renk, assault!.harita.birlikler![1]!.renk, walls!.harita.oklar![0]!.renk], [safavid, safavid, safavid, safavid]);
    // The Ottomans keep their colour, their conquests stay their lighter shade, and their blocks are one colour.
    assert.deepEqual([wide!.harita.bolgeler![0]!.renk, wide!.harita.bolgeler![1]!.renk, walls!.harita.birlikler![0]!.renk, assault!.harita.birlikler![0]!.renk, walls!.harita.oklar![1]!.renk], ["#3fae3a", "#7fdc7a", "#3fae3a", "#3fae3a", "#3fae3a"]);
    assert.ok(fixes.some((f) => f.includes('"Ottomans"') && f.includes("#2e8b57 → #3fae3a")) && fixes.some((f) => f.includes("Safavid") && f.includes(`→ ${safavid}`)), fixes.join(" | "));
    // Colours that already tell apart are left alone; so is a side the writer named twice in one colour (Venice's state,
    // the Venetians' blocks), and a side's shade that is also a palette step.
    const calm = { sahneler: [{ harita: { bolgeler: [{ ad: "Roman Republic", renk: "#c0392b" }, { ad: "Carthage", renk: "#e67e22" }, { ad: "Republic of Venice", renk: "#4f86c6" }], birlikler: [unit("Venetians", "#4f86c6", "Fleet"), unit("Ottomans", "#3fae3a", "Navy")] } }] };
    assert.deepEqual(sideColours(calm.sahneler), []);
    // Two sides fighting in one scene in the very same colour are still two sides.
    const twins = { sahneler: [{ harita: { birlikler: [unit("Hungarians", "#c0392b", "Knights"), unit("Ottomans", "#c0392b", "Sipahis")] } }] };
    assert.equal(sideColours(twins.sahneler).length, 1);
    assert.notEqual(twins.sahneler[0]!.harita.birlikler[1]!.renk, "#c0392b");
    assert.equal(twins.sahneler[0]!.harita.birlikler[0]!.renk, "#c0392b", "the side introduced first keeps its colour");
    // Two states (or two armies) on one map in the very same colour are two sides: one hex used to join them into one
    // side, never told apart; a state and its army in its colour stay one side.
    const states = { sahneler: [{ harita: { bolgeler: [{ ad: "Ottoman Empire", renk: "#3fae3a" }, { ad: "Safavid Empire", renk: "#3fae3a" }], ordular: [{ ad: "Army of Murad IV", renk: "#3fae3a" }] } }] };
    const stateFixes = sideColours(states.sahneler);
    assert.equal(stateFixes.length, 1, stateFixes.join(" | "));
    assert.deepEqual([states.sahneler[0]!.harita.bolgeler[0]!.renk, states.sahneler[0]!.harita.ordular[0]!.renk], ["#3fae3a", "#3fae3a"], "the first state and the army in its colour keep it");
    assert.ok(!tooClose(states.sahneler[0]!.harita.bolgeler[1]!.renk, "#3fae3a"), states.sahneler[0]!.harita.bolgeler[1]!.renk);
    const armies = { sahneler: [{ harita: { ordular: [{ ad: "Army of Hannibal", renk: "#c0392b" }, { ad: "Army of Scipio", renk: "#c0392b" }] } }] };
    assert.equal(sideColours(armies.sahneler).length, 1);
    assert.notEqual(armies.sahneler[0]!.harita.ordular[1]!.renk, "#c0392b");
    // Wired into the draft normaliser.
    const n = normalizeDraft(draft(), []);
    const out = n.value as { sahneler: { harita: { bolgeler?: { renk: string }[] } }[] };
    assert.equal(out.sahneler[0]!.harita.bolgeler![2]!.renk, safavid, n.fixes.join(" | "));
  });

  await scenario("the main character closes every video with a subscribe invitation (owner, 13 Nov 2026, the Baghdad Short ended on the narrator)", () => {
    const cast = [{ id: "anlatici", ad: "Narrator", gorunur: false }, { id: "murad", ad: "Murad IV", gorunur: true }, { id: "soldier", ad: "Soldier", gorunur: true }];
    const line = (karakter: string, metin: string) => ({ karakter, metin, duygu: "notr" as const });
    const base = { oyuncu_kadrosu: cast, sahneler: [
      { id: "s1", satirlar: [line("murad", "Forty days!"), line("murad", "Attack!"), line("soldier", "Run!")] },
      { id: "s6", sahne_duzeni: [{ karakter: "soldier", x: 0.6 }], satirlar: [line("anlatici", "Murad builds a kiosk.")] },
    ] } as unknown as Episode;
    assert.equal(mainCharacter(base), "murad");
    // Named in the topic wins over the most lines (the Baghdad Short picked the Safavid soldier).
    assert.equal(mainCharacter({ ...base, oyuncu_kadrosu: [...cast, { id: "bektash", ad: "Bektash Khan", gorunur: true }] } as unknown as Episode, "1638 Siege of Baghdad: Bektash Khan holds"), "bektash");
    const added = ensureClosingLine(base, "en", "Crowns & Doodles");
    const last = added.episode.sahneler.at(-1)!;
    assert.equal(last.satirlar.at(-1)!.karakter, "murad");
    assert.ok(/subscribe to Crowns & Doodles/.test(last.satirlar.at(-1)!.metin), last.satirlar.at(-1)!.metin);
    assert.ok(last.sahne_duzeni!.some((b) => b.karakter === "murad"), "the main character is put on stage");
    // A narrator invitation the writer wrote is handed to the main character; one already his is left alone.
    const narrated = { ...base, sahneler: [base.sahneler[0]!, { ...base.sahneler[1]!, satirlar: [line("anlatici", "Subscribe for more sieges!")] }] } as Episode;
    const handed = ensureClosingLine(narrated, "en", "Crowns & Doodles").episode.sahneler.at(-1)!.satirlar;
    assert.deepEqual([handed.length, handed[0]!.karakter, handed[0]!.metin], [1, "murad", "Subscribe for more sieges!"]);
    assert.deepEqual(ensureClosingLine(ensureClosingLine(base, "en", "C").episode, "en", "C").fixes, []);
    // A map ending gets no new speaker (one without a badge cannot speak there).
    const mapEnd = { ...base, sahneler: [base.sahneler[0]!, { ...base.sahneler[1]!, harita: { merkez: [0, 0], genislik_km: 10 } }] } as unknown as Episode;
    assert.deepEqual(ensureClosingLine(mapEnd, "en", "C").fixes, []);
    assert.ok(closingText("tr", "Crowns & Doodles").metin.includes("abone"));
  });

  await scenario("I7 a Short's question number and its big sayac number are one figure (owner, 26 Nov 2026: Stalingrad Short title 290,000, card 270,556)", () => {
    const ep = {
      soru: "Why Couldn't 290,000 Axis Troops Escape Stalingrad?",
      sahneler: [{ id: "s1", satirlar: [{ karakter: "anlatici", metin: "Why Couldn't 290,000 Axis Troops Escape Stalingrad?" }], bilgi_kartlari: [{ tur: "sayac", satir: 0, deger: 270556, etiket: "Axis trapped" }] }],
    };
    assert.deepEqual(questionNumberClash(ep), { question: 290000, card: 270556 });
    assert.match(questionProblems(ep).join(" | "), /says 290,000 but the "sayac" card shows 270,556[^]*QUESTION TITLE/);
    // The same figure, an unrelated magnitude, or no number in the question: no ask.
    assert.equal(questionNumberClash({ ...ep, sahneler: [{ ...ep.sahneler[0]!, bilgi_kartlari: [{ tur: "sayac", deger: 290000 }] }] }), undefined);
    assert.equal(questionNumberClash({ ...ep, sahneler: [{ ...ep.sahneler[0]!, bilgi_kartlari: [{ tur: "sayac", deger: 750 }] }] }), undefined);
    assert.equal(questionNumberClash({ ...ep, soru: "Why Did Stalingrad Become a Trap?" }), undefined);
  });

  await scenario("I8 the writer is told where siege guns stand and when a wall breaks (owner, 27 Nov 2026: 'kuşatmaları daha kaliteli yap — konumlandırmaları'): outside the wall in range, the breach on or after the line that fires them, the burning town from its breach", () => {
    const prompt = writingPrompt({ konu: "Fall of Constantinople", donem: "1453", hedefSureSn: 150, ton: "mizahi", dil: "en" }, CATALOG);
    const flat = prompt.split(/[ \n]+/).join(" ");
    for (const want of ["the guns OUTSIDE the wall, 0.3–0.6 km before the stretch they pound", "never inside the walls, never a mile off", '"ates_satir" on the line that tells the bombardment', "never before they fire", '"yanma_satir" on the line of its fall']) assert.ok(flat.includes(want), want);
  });

  await scenario("I9 stock AI phrasing in the narration is asked back in the repair round, plainly and by line (30 Nov 2026 unslop): patterns hit, real history does not, the prompt forbids it", async () => {
    type Sc = { id: string; satirlar: { karakter: string; metin: string }[] };
    const eps = (...scenes: Sc[]) => ({ sahneler: scenes }) as unknown as Episode;
    const one = (metin: string, karakter = "anlatici") => eps({ id: "s1", satirlar: [{ karakter, metin }] });
    const hit = (metin: string, karakter?: string) => slopHits(one(metin, karakter)).map((h) => h.label);
    // True positives, one per habit; a character's line counts too, and stage directions are not read.
    for (const metin of [
      "It was not just a battle, but a test of will.",
      "That's not about power, it's about survival.",
      "It's not a retreat, it's a statement of courage.",
      "The old wall serves as a testament to Rome's pride.",
      "Their stand is a testament to human will.",
      "Today we delve into the siege of Tyre.",
      "The city was a tapestry of cultures and creeds.",
      "A rich tapestry of tribes lived there.",
      "In the annals of history, few sieges were longer.",
      "Little did they know, the pass was already taken.",
      "The stage was set for the final clash.",
      "This was a pivotal moment for the young king.",
      "That night forever changed the course of history.",
      "In a world where kings fought kings, he stood alone.",
      "The longbow was a real game-changer.",
      "It is worth noting that the fort had no well.",
      "The envoys had to navigate the complexities of the court.",
      "Egypt has a rich history of river wars.",
      "His name echoes through history to this day.",
      "They fought with courage, sacrifice and resilience.",
      "But here's the thing: nobody had told the fleet.",
      "Let's dive into the story of the last stand.",
      "And that, dear viewer, is why you never trust a Greek.",
      "Rome — the city — the republic — the empire — fell slowly.",
      "Tarihin akışını sonsuza dek değiştirdi.",
      "Bilmiyorlardı ki köprü çoktan yıkılmıştı.",
      "Sahne hazırdı.",
      "Cesaret, fedakârlık ve direnç hikayesi.",
    ]) assert.ok(hit(metin).length >= 1, `should trip: ${metin}`);
    assert.deepEqual(hit("[spoken: calm] We will hold the line.", "mehmed"), [], "stage direction text and plain speech are clean");
    assert.ok(hit("This is a game-changer, my lord!", "halil").length === 1, "a character's line counts as well as the narrator's");
    // False-positive guards: real history, deadpan jokes and ordinary words.
    for (const metin of [
      "The Battle of the Nile was not a siege but a naval battle.",
      "It was not a retreat, it was a rout.",
      "The Bayeux Tapestry shows the English line breaking.",
      "The Bayeux Tapestry of 1070 is almost 70 meters long.",
      "Nelson set the stage for a night attack at anchor.",
      "Not only the walls but the harbor chain held.",
      "The ships navigate the strait at night.",
      "A turning point came when the Spanish gunpowder ran out.",
      "He fought with courage and then ran away.",
      "Gold, silver and slaves filled the ships.",
      "Courage, he said, was a thing for other people.",
      "The echo of the guns rolled across the valley.",
      "The rich harbor town paid in silver.",
      "Dear Mehmed, the walls are still standing.",
      "Zafer, Mehmed'in ordusunun oldu.",
      "Kale dört ayda bitti.",
      "Rome — Caesar's city — was loud.",
    ]) assert.deepEqual(hit(metin), [], `must stay clean: ${metin}`);
    // Dashes: one in a line is fine; a pile in a line, or five across a scene, is asked once.
    assert.deepEqual(slopHits(eps({ id: "s1", satirlar: [{ karakter: "anlatici", metin: "He — the king — won." }, { karakter: "anlatici", metin: "Then — silence." }] })), []);
    assert.equal(slopHits(eps({ id: "s1", satirlar: [{ karakter: "anlatici", metin: "He — and she — and they — fled." }] }))[0]!.label, "em-dash pile-up");
    const scene = eps({ id: "s1", satirlar: ["A — b — c.", "D — e — f.", "G — h.", "I."].map((metin) => ({ karakter: "anlatici", metin })) });
    assert.equal(slopHits(scene).length, 1, "five dashes over a scene: one ask, on its first dashed line");
    // The ask names scene, line, phrase and wants a plain concrete rewrite; at most three, one habit each first.
    const many = eps({ id: "s7", satirlar: [{ karakter: "anlatici", metin: "Fine." }, { karakter: "anlatici", metin: "The stage was set. Little did they know." }, { karakter: "anlatici", metin: "A real game-changer, and a testament to him." }, { karakter: "halil", metin: "Let's dive in!" }] });
    const asks = slopProblems(many);
    assert.equal(asks.length, 3);
    assert.match(asks[0]!, /^scene "s7" line 2 uses a stock AI phrase "(?:the stage was set|little did they know)" \([^)]*\): say it plainly and concretely[^]*AI SLOP$/);
    assert.deepEqual(slopProblems(episode()), [], "the fixture episode is clean");
    assert.deepEqual(slopProblems({}), []);
    // The writer is told in the prompt (both languages).
    const en = writingPrompt({ konu: "Fall of Constantinople", donem: "1453", hedefSureSn: 150, ton: "mizahi", dil: "en" }, CATALOG);
    assert.ok(en.includes("NO AI-SLOP PHRASES") && en.includes("a testament to") && en.includes("courage, sacrifice and resilience"));
    assert.ok(writingPrompt({ konu: "x", donem: "1453", hedefSureSn: 150, ton: "mizahi", dil: "tr" }, CATALOG).includes("YAPAY ZEKÂ KALIPLARI YOK"));
    // Through writeScript: a slop line is asked back in one repair round and the plain rewrite stays.
    const sloppy = JSON.parse(validJson()) as { sahneler: { satirlar: { metin: string }[] }[] };
    sloppy.sahneler[0]!.satirlar[1]!.metin = "Hisar 1452 yazında tamamlandı; little did they know, bu bir dönüm noktasıydı.";
    const writer = new FakeProvider([JSON.stringify(sloppy), validJson(), JSON.stringify({ iddialar: [] })]);
    const b = new V3Budget({ providers: { openai: writer } });
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: b });
    assert.equal(out.repairs, 1);
    assert.ok(/AI SLOP/.test(writer.calls[1]!.prompt) && writer.calls[1]!.prompt.includes('little did they know'), "the repair prompt carries the ask");
    assert.deepEqual(slopProblems(out.episode), []);
  });

  await scenario("I10 a comic script's narration that runs on like a news report is asked back for its satirical voice (Mizah brain, 4 Dec 2026): long flat runs only, mizahi only, a mark or a character breaks the run", async () => {
    type Line = { karakter: string; metin: string };
    const news = (n: number, from = 0): Line[] => Array.from({ length: n }, (_, i) => ({ karakter: "anlatici", metin: `In ${1400 + from + i} the army marched ${10 + i} kilometers north.` }));
    const eps = (ton: string, ...scenes: { id: string; satirlar: Line[] }[]) => ({ ton, oyuncu_kadrosu: [{ id: "anlatici", gorunur: false }, { id: "mehmed", gorunur: true }], sahneler: scenes }) as unknown as Episode;
    // A run crossing two scenes counts once, from its first line.
    const flat = eps("mizahi", { id: "s1", satirlar: [{ karakter: "mehmed", metin: "Build it." }, ...news(4)] }, { id: "s2", satirlar: news(NEWS_RUN_MIN - 4, 4) });
    assert.deepEqual(newsRuns(flat), [{ sahne: "s1", satir: 1, lines: NEWS_RUN_MIN }]);
    assert.equal(newsRuns(eps("mizahi", { id: "s1", satirlar: news(NEWS_RUN_MIN - 1) })).length, 0, "one line under the threshold is clean");
    assert.deepEqual(newsRuns(eps("ciddi", { id: "s1", satirlar: news(20) })), [], "a serious script is never asked");
    assert.deepEqual(newsRuns(eps("epik", { id: "s1", satirlar: news(20) })), []);
    // Any satirical mark or a visible character's line in the middle splits the run.
    for (const metin of ["Great plan, said nobody.", "Why north?", "They didn't bring boots.", "Spoiler: it rained.", "Turns out the map was upside down.", "Tabii ki kimse dinlemedi.", "Vay canına, yine kaybettiler."]) {
      const broken = eps("mizahi", { id: "s1", satirlar: [...news(5), { karakter: "anlatici", metin }, ...news(5, 5)] });
      assert.deepEqual(newsRuns(broken), [], `a mark breaks the run: ${metin}`);
    }
    assert.deepEqual(newsRuns(eps("mizahi", { id: "s1", satirlar: [...news(5), { karakter: "mehmed", metin: "March." }, ...news(5, 5)] })), []);
    // Stage directions are not read: "(sighs?)" is no mark.
    assert.equal(newsRuns(eps("mizahi", { id: "s1", satirlar: [...news(5), { karakter: "anlatici", metin: "(really?) The army marched on." }, ...news(5, 5)] })).length, 1);
    // The asks: longest run first, at most SATIRE_MAX_ASKS, scene and line named.
    const three = eps("mizahi", { id: "a", satirlar: news(8) }, { id: "b", satirlar: [{ karakter: "mehmed", metin: "Hm." }, ...news(12)] }, { id: "c", satirlar: [{ karakter: "mehmed", metin: "Hm." }, ...news(9)] });
    const asks = satireProblems(three);
    assert.equal(asks.length, SATIRE_MAX_ASKS);
    assert.match(asks[0]!, /^from scene "b" line 2, 12 narrator lines in a row read like a plain news report: [^]*never joke about real victims — NEWS TONE$/);
    assert.match(asks[1]!, /^from scene "c" line 2, 9 /);
    assert.deepEqual(satireProblems(episode()), [], "the fixture episode is clean");
    assert.deepEqual(satireProblems({}), []);
    // Through writeScript: a news-like draft is asked back in one repair round and the satirical rewrite stays.
    const dry = JSON.parse(validJson()) as { sahneler: { satirlar: { karakter: string; metin: string; duygu: string; kaynak: string[] }[] }[] };
    dry.sahneler[0]!.satirlar = Array.from({ length: NEWS_RUN_MIN }, () => ({ karakter: "anlatici", metin: "Hisar 1452 yazında tamamlandı.", duygu: "notr", kaynak: ["avunduk-2008"] }));
    const writer = new FakeProvider([JSON.stringify(dry), validJson(), JSON.stringify({ iddialar: [] })]);
    const b = new V3Budget({ providers: { openai: writer } });
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: b });
    assert.equal(out.repairs, 1);
    assert.ok(/NEWS TONE/.test(writer.calls[1]!.prompt), "the repair prompt carries the ask");
    assert.deepEqual(satireProblems(out.episode), []);
  });

  await scenario("I11 common historical misconceptions, resource scarcity and uniform lethality (10 Dec 2026): myths trip unless debunked or hedged, repair loop asks them back, bank prompts carry scarcity and uniform-hazard rules", async () => {
    const one = (metin: string, rivayet?: boolean) => ({ sahneler: [{ id: "s1", satirlar: [{ karakter: "anlatici", metin, ...(rivayet ? { rivayet: true } : {}) }] }] });
    // Affirmative myths trip:
    assert.equal(misconceptionHits(one("Roman nobles feasted all night and went to the vomitorium to vomit."))[0]?.id, "roman-vomitorium");
    assert.equal(misconceptionHits(one("Viking warriors charged ashore in their horned helmets."))[0]?.id, "viking-horned-helmets");
    assert.equal(misconceptionHits(one("Napoleon was a very short man at just 5 foot 2."))[0]?.id, "napoleon-short");
    assert.equal(misconceptionHits(one('Marie Antoinette replied, "Let them eat cake!"'))[0]?.id, "marie-antoinette-cake");
    assert.equal(misconceptionHits(one("In the Middle Ages everyone believed the Earth was flat."))[0]?.id, "medieval-flat-earth");
    assert.equal(misconceptionHits(one("In Salem they burned witches at the stake."))[0]?.id, "salem-burned-witches");
    assert.equal(misconceptionHits(one("Orta Çağ'da demir bakire işkence aleti kullanılıyordu."))[0]?.id, "medieval-iron-maiden");
    // Debunked or hedged lines stay clean:
    assert.deepEqual(misconceptionHits(one("Contrary to popular myth, a Roman vomitorium was a stadium exit passage, not a room for vomiting.")), []);
    assert.deepEqual(misconceptionHits(one("Sanılanın aksine Vikingler boynuzlu miğfer giymedi.")), []);
    assert.deepEqual(misconceptionHits(one('Legend attributes "Let them eat cake" to Marie Antoinette.', true)), []);
    assert.deepEqual(misconceptionHits(one("No witches were burned at the stake in Salem; nineteen were hanged.")), []);
    // Through writeScript repair loop:
    const mythic = JSON.parse(validJson()) as { sahneler: { satirlar: { metin: string }[] }[] };
    mythic.sahneler[0]!.satirlar[1]!.metin = "Hisar biterken Vikingler boynuzlu miğferleriyle geçti.";
    const writer = new FakeProvider([JSON.stringify(mythic), validJson(), JSON.stringify({ iddialar: [] })]);
    const b = new V3Budget({ providers: { openai: writer } });
    const out = await writeScript({ brief: { konu: "x", donem: "1452", hedefSureSn: 14, ton: "mizahi", dil: "tr" }, catalog: CATALOG, writer: { provider: "openai", model: "gpt-4.1" }, checker: { provider: "openai", model: "gpt-4.1" }, budget: b });
    assert.equal(out.repairs, 1);
    assert.ok(/COMMON MISCONCEPTION/.test(writer.calls[1]!.prompt), "repair prompt flags the historical misconception");
    assert.deepEqual(misconceptionProblems(out.episode), []);
    // Writer & fact-check prompt checks for scarcity, uniform lethality, sumptuary laws and misconception rule 6:
    const wp = writingPrompt({
      konu: "1914 Battle of the Frontiers",
      donem: "1914",
      hedefSureSn: 150,
      ton: "ciddi",
      dil: "en",
      kaynakBankasi: { kaynaklar: [{ id: "k1", kunye: "Archive 1914" }], olgular: [{ metin: "French infantry wore madder-red trousers without steel helmets and ran short of shells.", kaynak: "k1" }] },
    }, CATALOG);
    assert.ok(wp.includes(RESOURCE_SCARCITY_RULE.trim()) && wp.includes(UNIFORM_LETHALITY_RULE.trim()) && wp.includes(SUMPTUARY_LAW_NOTES));
    assert.match(factCheckPrompt(validJson(), "en"), /6\. Common historical misconceptions:/);
  });

  console.log(`V3 script smoke: PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
