/**
 * V3 smoke: the YouTube package follows the video's category (owner, 3 Dec 2026: "YouTube'daki açıklamaları, etiketleri,
 * düzeltilmesi gereken ne varsa düzelt"). Offline: a fake model reply goes through packagePrompt and readPackage for each
 * category recipe; no model, no network, no upload. Run: npx tsx scripts/smoke-v3-category-seo.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { loadAdRules } from "../src/lib/v3/council/AdSuitability";
import type { Episode } from "../src/lib/v3/episode/EpisodeTypes";
import { YOUTUBE_CATEGORY_EDUCATION, uploadMeta } from "../src/lib/v3/publish/YoutubeUpload";
import { loadRecipe, recipeIds, recipeYoutube, validateRecipe } from "../src/lib/v3/research/CategoryRecipe";
import type { KategoriTarifi } from "../src/lib/v3/research/CategorySelector";
import { lintPackageAds } from "../src/lib/v3/thumbnail/PackageLint";
import { categoryDescriptionBlock, categoryDescriptionLines, packagePrompt, readPackage } from "../src/lib/v3/thumbnail/YoutubePackage";

let scenarios = 0;
function scenario(name: string, fn: () => void) {
  try {
    fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
  console.log(`  ✓ ${name}`);
}

const contentRoot = path.join(process.cwd(), "content", "v3");
const adRules = loadAdRules(contentRoot);

/** The playlist titles of docs/v3/08_YOUTUBE_KANALI.md ("Çok kategorili kanal"), the owner's, typed into Studio by hand. */
const PLAYLISTS: Record<string, string> = {
  "tarih-savas": "Battles & Empires — Animated War History",
  "tarih-olay": "Heists, Hoaxes & Turning Points",
  ekonomi: "Money & Markets — Animated Economic History",
  siyaset: "Power & Politics — Animated Political History",
  bilim: "Discoveries — Animated History of Science",
  uzay: "Space Race & Beyond — Animated Space History",
  icatlar: "Inventions That Changed the World — Animated History",
};

const episode = {
  id: "t",
  baslik: "The Great Test Event",
  konu: "A test event",
  donem: "1929",
  sahneler: [
    { id: "s1", mekan: "the exchange", yazi_karti: [{ metin: "PANIC", stil: "kelime" }], satirlar: [{ karakter: "anlatici", metin: "In 1929 everything changed." }] },
    { id: "s2", mekan: "the street", satirlar: [{ karakter: "anlatici", metin: "People ran." }] },
    { id: "s3", mekan: "the bank", satirlar: [{ karakter: "anlatici", metin: "Doors closed." }] },
  ],
} as unknown as Episode;

const answer = JSON.stringify({
  basliklar: ["The Great Test Event: 1929 Panic", "Test Event Explained"],
  kapak_basliklari: ["DOORS CLOSED", "WHO RAN?"],
  bolumler: ["The Exchange", "The Street", "The Bank"],
  etiketler: ["great test event", "history animation", "1929", "panic", "Test Person"],
  hashtagler: ["#TestEvent", "#History", "#Shorts"],
  aciklama_giris: "In 1929 the great test event shook a whole country within a week.",
});

const war = loadRecipe(contentRoot, "tarih-savas");
const recipeOf = (id: string): KategoriTarifi => loadRecipe(contentRoot, id);

function main() {
  scenario("every recipe carries a valid youtube block with the owner's playlist name", () => {
    for (const id of recipeIds(contentRoot)) {
      const raw = JSON.parse(readFileSync(path.join(contentRoot, "kategoriler", `${id}.json`), "utf8")) as Record<string, unknown>;
      assert.deepEqual(validateRecipe(raw, id), [], id);
      const y = recipeYoutube(recipeOf(id));
      assert.ok(y, `${id} has youtube`);
      assert.equal(y.playlist, PLAYLISTS[id], `${id}: playlist equals the channel playlist title`);
      assert.ok(y.tagHints.length >= 6 && y.tagHints.length <= 10, `${id}: 6–10 tag hints`);
      assert.equal(y.hashtags.length, 2);
      assert.equal(Object.keys(raw).pop(), "youtube", `${id}: youtube is the last key of the recipe`);
      assert.ok(!y.tagHints.some((t) => /history animation/i.test(t)));
    }
    assert.deepEqual(Object.keys(PLAYLISTS).sort(), recipeIds(contentRoot).sort());
  });

  scenario("validateRecipe refuses a missing or malformed youtube block on any recipe, war included", () => {
    const good = JSON.parse(readFileSync(path.join(contentRoot, "kategoriler", "ekonomi.json"), "utf8")) as Record<string, unknown>;
    const without = { ...good };
    delete without.youtube;
    assert.ok(validateRecipe(without, "ekonomi").some((p) => p.includes('"youtube"')), "missing block");
    const y = good.youtube as Record<string, unknown>;
    assert.ok(validateRecipe({ ...good, youtube: { ...y, hashtags: ["#One"] } }, "ekonomi").some((p) => p.includes("youtube.hashtags")), "one hashtag");
    assert.ok(validateRecipe({ ...good, youtube: { ...y, hashtags: ["#One", "Two"] } }, "ekonomi").some((p) => p.includes("youtube.hashtags")), "no #");
    assert.ok(validateRecipe({ ...good, youtube: { ...y, tagHints: ["a", "b"] } }, "ekonomi").some((p) => p.includes("youtube.tagHints")), "two hints");
    assert.ok(validateRecipe({ ...good, youtube: { ...y, descriptionLine: "" } }, "ekonomi").some((p) => p.includes("descriptionLine")), "empty line");
    assert.ok(validateRecipe({ ...good, youtube: { ...y, playlist: "" } }, "ekonomi").some((p) => p.includes("youtube.playlist")), "empty playlist");
    const warRaw = JSON.parse(readFileSync(path.join(contentRoot, "kategoriler", "tarih-savas.json"), "utf8")) as Record<string, unknown>;
    assert.deepEqual(validateRecipe(warRaw, "tarih-savas"), []);
    const warWithout = { ...warRaw };
    delete warWithout.youtube;
    assert.ok(validateRecipe(warWithout, "tarih-savas").some((p) => p.includes('"youtube"')), "war without the block");
    assert.ok(validateRecipe({ ...warRaw, youtube: { ...(warRaw.youtube as Record<string, unknown>), hashtags: ["#MilitaryHistory"] } }, "tarih-savas").some((p) => p.includes("youtube.hashtags")), "war with one hashtag");
  });

  scenario("no recipe: the prompt and the package are byte for byte what the studio always wrote", () => {
    for (const shorts of [false, true]) {
      assert.match(packagePrompt(episode, shorts), /"history animation"\)\.\n- "hashtagler": 3 hashtags without spaces, starting with "#"\./);
      const plain = readPackage(answer, episode, shorts);
      assert.deepEqual(readPackage(answer, episode, shorts, { adRules }), plain, "package with clean words and the ad rules");
      assert.equal(plain.kategoriSatirlari, undefined);
      assert.equal(plain.oynatmaListesi, undefined);
      assert.equal(categoryDescriptionBlock(plain), "");
      assert.equal(categoryDescriptionLines(undefined), undefined);
    }
    assert.deepEqual(readPackage(answer, episode).hashtagler, ["#TestEvent", "#History", "#Shorts"]);
    assert.deepEqual(readPackage(answer, episode, true).hashtagler, ["#Shorts", "#TestEvent", "#History"]);
    assert.ok(readPackage(answer, episode).etiketler.includes("history animation"));
  });

  scenario("war: its package gets the war tag hints, the MilitaryHistory hashtags and the Battles & Empires playlist", () => {
    const y = recipeYoutube(war)!;
    assert.deepEqual(y.hashtags, ["#MilitaryHistory", "#History"]);
    assert.equal(y.playlist, "Battles & Empires — Animated War History");
    const prompt = packagePrompt(episode, false, war);
    for (const hint of y.tagHints) assert.ok(prompt.includes(hint), `prompt names the war hint "${hint}"`);
    const p = readPackage(answer, episode, false, { recipe: war });
    assert.ok(y.tagHints.filter((h) => p.etiketler.includes(h)).length >= 6, "the war terms are in the tags");
    assert.deepEqual(p.hashtagler, ["#TestEvent", "#MilitaryHistory", "#History"]);
    assert.equal(p.kategoriSatirlari, `${y.descriptionLine}\nPlaylist: Battles & Empires — Animated War History`);
    assert.equal(p.oynatmaListesi, "Battles & Empires — Animated War History");
    assert.equal(categoryDescriptionBlock(p), `${y.descriptionLine}\nPlaylist: Battles & Empires — Animated War History\n\n`);
    assert.equal(categoryDescriptionLines(war), p.kategoriSatirlari);
  });

  for (const id of Object.keys(PLAYLISTS)) {
    scenario(`${id}: the prompt asks for the category's terms, the tags, hashtags and description lines follow the recipe`, () => {
      const recipe = recipeOf(id);
      const y = recipeYoutube(recipe)!;
      const prompt = packagePrompt(episode, false, recipe);
      for (const hint of y.tagHints) assert.ok(prompt.includes(hint), `${id}: prompt names the hint "${hint}"`);
      assert.ok(!prompt.includes('(people, places, events, era, "history animation")'), "the history-only tag instruction is gone");
      assert.match(prompt, /never the generic "history animation"/);
      assert.match(prompt, /"hashtagler": 1 hashtag about this video's own topic/);
      const p = readPackage(answer, episode, false, { recipe });
      assert.ok(!p.etiketler.some((t) => t.toLowerCase() === "history animation"), "no 'history animation' tag");
      assert.ok(p.etiketler.includes("great test event") && p.etiketler.includes("Test Person"), "the topic's own tags stay");
      assert.ok(y.tagHints.filter((h) => p.etiketler.includes(h)).length >= 6, "the recipe's terms are in the tags");
      assert.ok(p.etiketler.length <= 15);
      assert.deepEqual(p.hashtagler, ["#TestEvent", ...y.hashtags], "topic hashtag plus the recipe's two");
      assert.equal(p.kategoriSatirlari, `${y.descriptionLine}\nPlaylist: ${PLAYLISTS[id]}`);
      assert.equal(p.oynatmaListesi, PLAYLISTS[id]);
      assert.equal(categoryDescriptionBlock(p), `${y.descriptionLine}\nPlaylist: ${PLAYLISTS[id]}\n\n`);
      assert.equal(categoryDescriptionLines(recipe), p.kategoriSatirlari);
      assert.deepEqual(p.basliklar, readPackage(answer, episode).basliklar, "titles: the current rules");
      // A topic hashtag that repeats a category hashtag is not added twice; without one the recipe's two stand alone.
      assert.deepEqual(readPackage(JSON.stringify({ ...JSON.parse(answer), hashtagler: [y.hashtags[0]!.toLowerCase()] }), episode, false, { recipe }).hashtagler, y.hashtags);
      // A Short: "#Shorts" first, three in all, the recipe's two after it.
      assert.deepEqual(readPackage(answer, episode, true, { recipe }).hashtagler, ["#Shorts", ...y.hashtags]);
    });
  }

  scenario("a question Short keeps the question's tags first and still gets the category's terms", () => {
    const recipe = recipeOf("ekonomi");
    const y = recipeYoutube(recipe)!;
    const asked = { ...episode, soru: "Why did the market crash in 1929?" } as unknown as Episode;
    const p = readPackage(answer, asked, true, { recipe });
    assert.ok(p.etiketler.some((t) => /why did the market crash/i.test(t)), "question tags");
    assert.ok(y.tagHints.some((h) => p.etiketler.includes(h)), "category terms");
    assert.ok(p.etiketler.length <= 15);
    assert.equal(p.hashtagler[0], "#Shorts");
    assert.equal(p.hashtagler.length, 3);
    assert.match(packagePrompt(asked, true, recipe), /evergreen terms of the video's category/);
  });

  scenario("the upload keeps the Education category for every category", () => {
    assert.equal(YOUTUBE_CATEGORY_EDUCATION, "27");
    for (const id of Object.keys(PLAYLISTS)) {
      const p = readPackage(answer, episode, false, { recipe: recipeOf(id) });
      const meta = uploadMeta({ paket: p, aciklama: `${p.basliklar[0]}\n\nbody\n\n${categoryDescriptionBlock(p)}Sources:\n• x\n`, dil: "en" });
      assert.equal(meta.snippet.categoryId, "27", `${id}: Education`);
      assert.ok(meta.snippet.description.includes(`Playlist: ${PLAYLISTS[id]}`), "the playlist line reaches the description");
      assert.ok(meta.snippet.description.indexOf("Playlist:") < meta.snippet.description.indexOf("Sources:"), "before the credits");
      assert.ok(!meta.snippet.tags.some((t) => t.toLowerCase() === "history animation"));
    }
  });

  scenario("ad-unfriendly words: a clean title replaces a flagged one, flagged tags and hashtags are dropped, what is left is reported", () => {
    const recipe = recipeOf("siyaset");
    const dirty = JSON.stringify({
      basliklar: ["Beheaded at Dawn: 1793 Terror", "The Terror of 1793 Explained"],
      kapak_basliklari: ["HEADS ROLL", "WHO FELL?"],
      etiketler: ["french revolution", "public execution", "guillotine", "1793"],
      hashtagler: ["#Beheading", "#Terror"],
      aciklama_giris: "In 1793 the Terror reached Paris and the Convention lost control within a year.",
    });
    const p = readPackage(dirty, episode, false, { recipe, adRules });
    assert.equal(p.basliklar[0], "The Terror of 1793 Explained", "the clean title goes first and the flagged one is gone");
    assert.ok(!p.basliklar.some((t) => /behead/i.test(t)));
    assert.ok(!p.etiketler.some((t) => /execution|guillotine/i.test(t)), "graphic tags dropped");
    assert.ok(p.etiketler.includes("french revolution") && p.etiketler.includes("1793"));
    assert.equal(p.hashtagler[0], "#Terror", "the clean topic hashtag");
    assert.equal(p.reklamDenetim, undefined, "nothing flagged is left");
    // Without the rules nothing is filtered (the old behaviour).
    assert.ok(readPackage(dirty, episode, false, { recipe }).etiketler.includes("guillotine"));
    // Every title flagged: kept, and the package says so (PackageLint.lintPackageAds, HARD).
    const allDirty = JSON.stringify({ ...JSON.parse(dirty), basliklar: ["Beheaded at Dawn: 1793"] });
    const q = readPackage(allDirty, episode, false, { recipe, adRules });
    assert.ok(q.reklamDenetim?.some((i) => i.kod === "reklam" && i.agirlik === "HARD" && i.metin.startsWith("başlık")), "an ad-unfriendly title is flagged");
    const issues = lintPackageAds(adRules, { basliklar: ["A Calm Title 1900"], etiketler: ["tags are fine"], hashtagler: ["#Fine"], aciklamaGiris: "A calm lead." });
    assert.deepEqual(issues, [], "clean text is not flagged");
    assert.ok(lintPackageAds(adRules, { aciklamaGiris: "He was tortured on screen." }).some((i) => i.metin.startsWith("açıklama girişi")), "the description lead is checked too");
  });

  console.log(`\nV3 category seo smoke: PASS (${scenarios} scenarios)`);
}

main();
