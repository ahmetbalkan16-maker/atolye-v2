/**
 * V3 smoke: what a topic-category recipe does to the video's pictures, referee, cover, music and transitions
 * (owner plan 13, 30 Nov 2026). Fake fetch only (no network); war and no-recipe stay exactly as the studio always was.
 * Run: npx tsx scripts/smoke-v3-category-media.ts
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chroniclingCandidates, findPeriodCandidates, insertCaption, isHistoricalMapQuery, locMapCandidates, mapPlaceSearchQueries, mapPlaceTerms, nasaCandidates, rankMapsByPlaceName, reservePrioritySlots, sourceName } from "../src/lib/v3/backgrounds/HistorySources";
import { judgePrompt, mapPlaceNameCriterion, type SceneForJudge } from "../src/lib/v3/backgrounds/BackgroundJudge";
import type { CommonsCandidate } from "../src/lib/v3/backgrounds/CommonsProvider";
import { judgeLicense } from "../src/lib/v3/backgrounds/LicenseFilter";
import { allowedTransition, autoTransition } from "../src/lib/v3/director/Director";
import type { Episode } from "../src/lib/v3/episode/EpisodeTypes";
import { compositionCaption, composeBeds, type CompositionRequest } from "../src/lib/v3/mix/MusicComposer";
import { musicLeanOf, prioritySourcesOf, recognisabilityAsked, sourceOrderOf, thumbnailStyleOf, transitionsOf } from "../src/lib/v3/research/CategoryMedia";
import { loadRecipe } from "../src/lib/v3/research/CategoryRecipe";
import { thumbnailPlans } from "../src/lib/v3/thumbnail/ThumbnailDesigner";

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

const CONTENT = path.join(process.cwd(), "content", "v3");
const recipe = (id: string) => loadRecipe(CONTENT, id);

/** A fetch that answers by address prefix and counts every call; an unknown address is an empty JSON object. */
function fakeFetch(routes: Record<string, () => { status?: number; body?: unknown; text?: string }>) {
  const calls: string[] = [];
  const fetchFn = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    const r = key ? routes[key]!() : { body: {} };
    const status = r.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      json: async () => {
        if (r.text !== undefined) return JSON.parse(r.text);
        return r.body;
      },
    } as unknown as Response;
  }) as typeof fetch;
  return { fetchFn, calls };
}

async function withFetch<T>(fetchFn: typeof fetch, run: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = fetchFn;
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}

const NASA_BODY = {
  collection: {
    items: [
      {
        data: [{ nasa_id: "as13-62-8929", title: "Apollo 13 Service Module", description: "View of the damaged service module", date_created: "1970-04-17T00:00:00Z", center: "JSC", photographer: "Apollo 13 crew", media_type: "image" }],
        links: [{ href: "https://images-assets.nasa.gov/image/as13-62-8929/as13-62-8929~thumb.jpg", rel: "preview", render: "image" }],
      },
      // No usable picture link: left out, not guessed.
      { data: [{ nasa_id: "noimg", title: "No picture", media_type: "image" }], links: [] },
      // A video record: left out.
      { data: [{ nasa_id: "vid", title: "Film", media_type: "video" }], links: [{ href: "https://images-assets.nasa.gov/video/vid/vid~thumb.jpg", rel: "preview", render: "image" }] },
    ],
  },
};

const LOC_BODY = {
  items: [
    { id: "/lccn/sn83030214/1929-10-30/ed-1/seq-1/", title: "New-York evening post. [volume]", date: "19291030", place_of_publication: "New York", ocr_eng: "STOCKS CRASH" },
    { id: "/lccn/sn83030214/1912-04-16/ed-1/seq-1/", title: "New-York tribune. [volume]", date: "19120416", place_of_publication: "New York", ocr_eng: "TITANIC SINKS" },
    { id: "/somewhere/else/", title: "Bad id", date: "19120416" },
  ],
};

const scene = (extra: Partial<SceneForJudge> = {}): SceneForJudge => ({ konu: "The Eiffel Tower", donem: "1889", mekan: "Paris", tr: "Eyfel", en: "Eiffel Tower", anlatim: "A tower rises over Paris.", ...extra });
const cand: { title: string; description: string; source: string } = { title: "File:Terrace.jpg", description: "A terrace", source: "commons" };

function episodeWith(leads: string[]): Episode {
  return {
    id: "ep",
    baslik: "Title",
    sahneler: [
      { id: "s1", satirlar: [{ karakter: leads[0], metin: "a" }] },
      { id: "s2", satirlar: [{ karakter: leads[0], metin: "b" }, { karakter: leads[1], metin: "c" }] },
    ],
  } as unknown as Episode;
}
const set = (kind: "set" | "archival", name: string) => ({ src: `bg/${name}.jpg`, kind }) as const;

async function main() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "v3-catmedia-"));
  try {
    await scenario("A: source order per category; war, no recipe and general-only recipes search as always", () => {
      assert.equal(sourceOrderOf(undefined), undefined, "no recipe");
      assert.equal(sourceOrderOf(recipe("tarih-savas")), undefined, "war");
      assert.deepEqual(sourceOrderOf(recipe("uzay")), ["nasa", "general"], "space asks NASA first");
      assert.deepEqual(sourceOrderOf(recipe("bilim")), ["general", "nasa"], "science: the general search, then NASA");
      for (const id of ["ekonomi", "siyaset", "tarih-olay", "icatlar"]) assert.deepEqual(sourceOrderOf(recipe(id)), ["general", "newspaper"], `${id}: newspapers after the general search`);
      assert.deepEqual(prioritySourcesOf(recipe("uzay")), ["nasa"]);
      for (const id of ["ekonomi", "siyaset", "tarih-olay", "bilim", "icatlar", "tarih-savas"]) assert.deepEqual(prioritySourcesOf(recipe(id)), [], `${id}: no source is asked first`);
      assert.deepEqual(prioritySourcesOf(undefined), []);
    });

    await scenario("B: NASA candidates: parsing, public-domain credit, no guessing, one cached request", async () => {
      const cache = path.join(tmp, "nasa");
      const { fetchFn, calls } = fakeFetch({ "https://images-api.nasa.gov/search": () => ({ body: NASA_BODY }) });
      const first = await withFetch(fetchFn, () => nasaCandidates(cache, "Apollo 13"));
      assert.equal(first.length, 1, "the video and the picture-less record are left out");
      const c = first[0]!;
      assert.equal(c.source, "nasa");
      assert.equal(c.year, 1970);
      assert.equal(c.downloadUrl, "https://images-assets.nasa.gov/image/as13-62-8929/as13-62-8929~large.jpg");
      assert.equal(c.previewUrl, "https://images-assets.nasa.gov/image/as13-62-8929/as13-62-8929~medium.jpg");
      assert.match(c.credit.author, /NASA$/);
      assert.equal(c.credit.attributionRequired, false);
      assert.equal(judgeLicense(c.credit.license).ok, true, "the licence filter accepts it");
      assert.equal(sourceName(c), "NASA");
      assert.match(calls[0]!, /q=Apollo\+13&media_type=image/);
      const again = await withFetch(fetchFn, () => nasaCandidates(cache, "Apollo 13"));
      assert.equal(again.length, 1);
      assert.equal(calls.length, 1, "the second search is served from the cache");
    });

    await scenario("C: Chronicling America: parsing, pre-1929 only, Cloudflare/403 fail soft with the reason", async () => {
      const cache = path.join(tmp, "loc");
      const ok = fakeFetch({ "https://chroniclingamerica.loc.gov/search/pages/results/": () => ({ body: LOC_BODY }) });
      const got = await withFetch(ok.fetchFn, () => chroniclingCandidates(cache, "stock market crash"));
      assert.equal(got.length, 1, "a 1929 page and a malformed id are not taken");
      const c = got[0]!;
      assert.equal(c.source, "chronicling");
      assert.equal(c.year, 1912);
      assert.equal(c.title, "Chronicling America: New-York tribune., 1912-04-16");
      assert.equal(c.downloadUrl, "https://chroniclingamerica.loc.gov/lccn/sn83030214/1912-04-16/ed-1/seq-1.jpg");
      assert.equal(c.credit.license, "Public domain");
      assert.equal(judgeLicense(c.credit.license).ok, true);
      assert.equal(sourceName(c), "Library of Congress");
      assert.match(ok.calls[0]!, /andtext=stock\+market\+crash&format=json/);
      assert.equal((await withFetch(ok.fetchFn, () => chroniclingCandidates(cache, "stock market crash"))).length, 1);
      assert.equal(ok.calls.length, 1, "cached");
      // Cloudflare answers with a web page: the JSON read fails.
      const html = fakeFetch({ "https://chroniclingamerica.loc.gov/": () => ({ text: "<html>Just a moment...</html>" }) });
      await assert.rejects(() => withFetch(html.fetchFn, () => chroniclingCandidates(path.join(tmp, "loc-html"), "x")), /LOC_BLOCKED/);
      const denied = fakeFetch({ "https://chroniclingamerica.loc.gov/": () => ({ status: 403 }) });
      await assert.rejects(() => withFetch(denied.fetchFn, () => chroniclingCandidates(path.join(tmp, "loc-403"), "x")), /LOC_BLOCKED/);
      assert.equal(existsSync(path.join(tmp, "loc-403")), false, "a refused answer is never cached");
    });

    await scenario("D: findPeriodCandidates follows the recipe's order and never fails on a blocked source", async () => {
      const routes = {
        "https://images-api.nasa.gov/search": () => ({ body: NASA_BODY }),
        "https://chroniclingamerica.loc.gov/": () => ({ status: 403 }),
      };
      const run = (cacheName: string, sourceOrder?: readonly ("general" | "nasa" | "newspaper")[]) => withFetch(fakeFetch(routes).fetchFn, () => findPeriodCandidates(path.join(tmp, cacheName), { query: "Apollo 13" }, 1970, { env: {}, ...(sourceOrder ? { sourceOrder } : {}) }));
      const plain = await run("d1");
      assert.ok(!plain.report.some((r) => /NASA|Chronicling/.test(r)), "no recipe: neither new source is asked");
      const space = await run("d2", sourceOrderOf(recipe("uzay")));
      assert.match(space.report[0]!, /^NASA "Apollo 13": 1$/, "NASA is searched first");
      assert.equal(space.candidates[0]!.source, "nasa", "and its picture heads the judging order");
      assert.ok(space.report.some((r) => r.startsWith("Europeana")), "the general search still runs");
      const money = await run("d3", sourceOrderOf(recipe("ekonomi")));
      const names = money.report.map((r) => r.split(" ")[0]);
      assert.ok(names.indexOf("Chronicling") > names.indexOf("Europeana"), "newspapers after the general search");
      assert.ok(money.report.some((r) => /^Chronicling America "Apollo 13": hata \(LOC_BLOCKED/.test(r)), money.report.join(" | "));
      assert.ok(!money.report.some((r) => /^NASA/.test(r)), "an economy video does not ask NASA");
      const war = await run("d4", sourceOrderOf(recipe("tarih-savas")));
      assert.deepEqual(war.report, plain.report, "war: the report, hence the search, is the old one");
    });

    await scenario("E: reservePrioritySlots keeps the asked-for sources in the judge's window, nothing else moves", () => {
      const mk = (name: string, source: CommonsCandidate["source"]) => ({ name, source });
      const list = [mk("a", "commons"), mk("b", "commons"), mk("c", "commons"), mk("d", "commons"), mk("n1", "nasa"), mk("n2", "nasa")];
      const out = reservePrioritySlots(list, 4, ["nasa"], 2);
      assert.deepEqual(out.map((x) => x.name), ["a", "b", "n1", "n2", "c", "d"]);
      assert.deepEqual(reservePrioritySlots(list, 4, [], 2).map((x) => x.name), list.map((x) => x.name), "no source asked: as given");
      assert.deepEqual(reservePrioritySlots(list, 5, ["nasa"], 1).map((x) => x.name), list.map((x) => x.name), "already inside the window");
    });

    await scenario("F: referee asks for recognisability only when the recipe asks (and never for war)", () => {
      assert.equal(recognisabilityAsked(undefined), false);
      assert.equal(recognisabilityAsked(recipe("tarih-savas")), false, "war's taninirlik flag is not acted on");
      for (const id of ["uzay", "bilim", "ekonomi", "siyaset", "tarih-olay", "icatlar"]) assert.equal(recognisabilityAsked(recipe(id)), true, id);
      const plain = judgePrompt(scene(), cand, "arsiv");
      const asked = judgePrompt(scene({ taninirlik: true }), cand, "arsiv");
      assert.ok(!/recognisable at first glance/.test(plain), "unchanged without the flag");
      assert.equal(judgePrompt(scene({ taninirlik: false }), cand, "arsiv"), plain, "byte for byte");
      assert.match(asked, /the opening picture must make the subject \("The Eiffel Tower"\) recognisable at first glance/);
      assert.match(asked, /"puan" is at most 4/, "a terrace photo cannot score 10");
      assert.ok(asked.replace(/- Recognisability[^\n]*\n/, "") === plain, "only that one criterion is added");
    });

    await scenario("G: cover style leans the plans per category; war, no recipe and unknown styles are unchanged", () => {
      const ep = episodeWith(["a", "b"]);
      const sets = [set("set", "s1"), set("archival", "photo")];
      const heads = ["H0", "H1", "H2"];
      const base = thumbnailPlans(ep, ["a", "b"], sets, heads);
      assert.deepEqual(base.map((p) => p.ad), ["portre", "catisma", "portre-2"]);
      assert.equal(thumbnailStyleOf(undefined), undefined);
      assert.equal(thumbnailStyleOf(recipe("tarih-savas")), undefined, "war has no style lean");
      assert.deepEqual(thumbnailPlans(ep, ["a", "b"], sets, heads, thumbnailStyleOf(recipe("tarih-savas"))), base);
      assert.deepEqual(thumbnailPlans(ep, ["a", "b"], sets, heads, "harita-baslikli"), base);
      assert.deepEqual(thumbnailPlans(ep, ["a", "b"], sets, heads, "no-such-style"), base);
      const style = (id: string) => thumbnailStyleOf(recipe(id));
      assert.equal(style("ekonomi"), "rakam-baslikli");
      const money = thumbnailPlans(ep, ["a", "b"], sets, heads, style("ekonomi"));
      assert.equal(money[0]!.ad, "portre");
      assert.equal(money[0]!.zoom, 1.9, "one huge face");
      const politics = thumbnailPlans(ep, ["a", "b"], sets, heads, style("siyaset"));
      assert.equal(politics[0]!.ad, "catisma", "the two sides first");
      assert.equal(politics.length, 3);
      const event = thumbnailPlans(ep, ["a", "b"], sets, heads, style("tarih-olay"));
      assert.equal(event[0]!.background.kind, "archival", "the famous picture is the cover's ground");
      assert.equal(event[0]!.zoom, 1.2);
      const science = thumbnailPlans(ep, ["a", "b"], sets, heads, style("bilim"));
      assert.deepEqual([science[0]!.ad, science[0]!.poses[0]!.facing, science[0]!.poses[0]!.x], ["portre", "right", 0.3]);
      const space = thumbnailPlans(ep, ["a", "b"], sets, heads, style("uzay"));
      assert.equal(space[0]!.background.kind, "archival");
      assert.equal(space[0]!.poses[0]!.x, 0.8, "the character small in a corner");
      assert.ok(new Set([money[0]!.zoom, event[0]!.zoom, science[0]!.zoom, space[0]!.zoom]).size > 1, "the styles differ");
      assert.equal(thumbnailPlans(episodeWith(["a", "b"]), [], sets, heads, "rakam-baslikli").length, 0, "no lead, no plan");
      // A single lead has no face-off: the politics style leaves the plans as they were.
      assert.deepEqual(thumbnailPlans(ep, ["a"], sets, heads, "manşet-baslikli"), thumbnailPlans(ep, ["a"], sets, heads));
    });

    await scenario("H: music caption leans per category; war and no recipe compose the same text as before", async () => {
      const ep = { donem: "1889", konu: "Eiffel" };
      const old = compositionCaption(ep, "calm");
      assert.equal(compositionCaption(ep, "calm", undefined), old);
      assert.equal(musicLeanOf(undefined), undefined);
      assert.equal(musicLeanOf(recipe("tarih-savas")), undefined, "war: 'savas' is no bed, nothing added");
      const leans = ["uzay", "bilim", "ekonomi", "siyaset", "tarih-olay", "icatlar"].map((id) => musicLeanOf(recipe(id)));
      assert.ok(leans.every((l) => typeof l === "string" && l.length > 10), "every non-war recipe has a lean");
      assert.equal(new Set(leans).size, 4, "one phrase per bed (siyaset and tarih-olay share the dramatic bed, bilim and icatlar the historical one)");
      const leaned = compositionCaption(ep, "calm", musicLeanOf(recipe("uzay")));
      assert.notEqual(leaned, old);
      assert.match(leaned, /Category colour: spacious and awe-struck/);
      assert.ok(leaned.endsWith("No vocals, no singing, no lyrics, clean mix, loopable."), "the no-vocals rule stays last");
      // composeBeds hands the lean to the composer's request.
      const asked: CompositionRequest[] = [];
      const composer = { compose: async (r: CompositionRequest) => (asked.push(r), { problems: ["fake"] }) };
      const segs = [{ start: 0, end: 30, mood: "calm" as const, track: { file: "x", mood: "calm" as const } }];
      await composeBeds(segs as never, { id: "e", ...ep }, composer as never, () => {}, "wry and light");
      await composeBeds(segs as never, { id: "e", ...ep }, composer as never, () => {});
      assert.match(asked[0]!.caption, /Category colour: wry and light\./);
      assert.equal(asked[asked.length - 1]!.caption, old, "no lean: the old caption");
    });

    await scenario("I: transitions come from the recipe; without one autoTransition is as before", () => {
      const a = { duygu: "notr", mekan: "Paris", harita: undefined } as never;
      const sameMood = { duygu: "notr", mekan: "Paris", harita: undefined } as never;
      const otherPlace = { duygu: "notr", mekan: "Rome", harita: undefined } as never;
      const otherMood = { duygu: "mutlu", mekan: "Paris", harita: undefined } as never;
      // No list: the studio's own choice.
      assert.equal(autoTransition(a, sameMood), "cozul");
      assert.equal(autoTransition(a, otherPlace), "kaydir");
      assert.equal(autoTransition(a, otherMood), "murekkep");
      assert.equal(autoTransition(undefined, sameMood), "kes");
      assert.equal(transitionsOf(undefined), undefined);
      assert.equal(transitionsOf(recipe("tarih-savas")), undefined, "war keeps every transition");
      const t = (id: string) => transitionsOf(recipe(id))!;
      assert.deepEqual(t("uzay"), ["cozul", "kes"]);
      // Space: dissolve and cut only.
      assert.equal(autoTransition(a, sameMood, t("uzay")), "cozul");
      assert.equal(autoTransition(a, otherPlace, t("uzay")), "cozul", "a slide becomes a dissolve");
      assert.equal(autoTransition(a, otherMood, t("uzay")), "cozul", "an ink iris becomes a dissolve");
      // Money: cut and slide only.
      assert.equal(autoTransition(a, sameMood, t("ekonomi")), "kes", "a dissolve becomes a plain cut");
      assert.equal(autoTransition(a, otherPlace, t("ekonomi")), "kaydir");
      assert.equal(autoTransition(a, otherMood, t("ekonomi")), "kaydir");
      // Politics: cut and white flash.
      assert.equal(autoTransition(a, otherMood, t("siyaset")), "beyaz", "a mood change flashes white");
      assert.equal(autoTransition(a, otherPlace, t("siyaset")), "kes");
      // Every answer is on the recipe's list, for every category, every case.
      for (const id of ["uzay", "bilim", "ekonomi", "siyaset", "tarih-olay", "icatlar"]) for (const sc of [sameMood, otherPlace, otherMood]) assert.ok(t(id).includes(autoTransition(a, sc, t(id))), `${id}`);
      assert.equal(allowedTransition("kaydir", ["murekkep"]), "murekkep", "nothing near on the list: its first");
      assert.equal(allowedTransition("kaydir", undefined), "kaydir");
    });

    await scenario("J: Library of Congress Geography and Map Division (ortam-223): map queries expand to pre-1929 LoC digitized maps, non-map queries stay untouched", async () => {
      assert.equal(isHistoricalMapQuery("Siege plan of Constantinople 1453"), true);
      assert.equal(isHistoricalMapQuery("1815 Waterloo battle map"), true);
      assert.equal(isHistoricalMapQuery("Apollo 13"), false);
      const mapBody = {
        results: [
          {
            id: "http://www.loc.gov/item/2006627687/",
            title: "Plan of the Battle of Waterloo",
            date: "1816",
            contributor: ["William Siborne"],
            description: ["Engraved topographic plan of the battlefield"],
            online_format: ["image"],
            image_url: [
              "https://tile.loc.gov/image-services/iiif/service:gmd:gmd5:g5834:g5834w:ct001/full/pct:12.5/0/default.jpg",
              "https://tile.loc.gov/image-services/iiif/service:gmd:gmd5:g5834:g5834w:ct001/full/pct:50/0/default.jpg",
            ],
          },
          {
            id: "http://www.loc.gov/item/modern/",
            title: "Modern tourist map",
            date: "1965",
            online_format: ["image"],
            image_url: ["https://tile.loc.gov/modern.jpg"],
          },
        ],
      };
      const cache = path.join(tmp, "loc-maps");
      const ok = fakeFetch({ "https://www.loc.gov/maps/": () => ({ body: mapBody }) });
      const got = await withFetch(ok.fetchFn, () => locMapCandidates(cache, "Waterloo battle map"));
      assert.equal(got.length, 1, "post-1928 map excluded");
      assert.equal(got[0]!.source, "loc-maps");
      assert.equal(got[0]!.year, 1816);
      assert.equal(sourceName(got[0]!), "Library of Congress Geography and Map Division");
      assert.equal(insertCaption(got[0]!, "en"), "Plan of the Battle of Waterloo, William Siborne, 1816 · Source: Library of Congress Geography and Map Division");
      const found = await withFetch(ok.fetchFn, () => findPeriodCandidates(path.join(tmp, "loc-maps-period"), { query: "Waterloo battle map" }, 1816, { env: {} }));
      assert.ok(found.report.some((r) => r === 'LOC Maps "Waterloo battle map": 1'), found.report.join(" | "));
      // Automated place-name map search and vision toponym criterion (ortam-227).
      assert.deepEqual(mapPlaceTerms("Old siege plan of the fortress", "Map: Belgrade, Serbia"), ["Belgrade", "Serbia", "fortress"]);
      assert.deepEqual(mapPlaceSearchQueries("18th century siege plan", "Map: Belgrade, Serbia"), ["18th century siege plan", "Belgrade map"]);
      const ranked = rankMapsByPlaceName(
        [
          { title: "LOC Map: General map of Danube provinces", description: "Danube river" },
          { title: "LOC Map: Plan of Belgrade 1717", description: "Siege of Belgrade fortress" },
        ],
        ["Belgrade"],
      );
      assert.equal(ranked[0]!.title, "LOC Map: Plan of Belgrade 1717");
      assert.equal(mapPlaceNameCriterion(scene(), cand), "", "non-map candidates keep exact judge prompt");
      assert.match(judgePrompt(scene({ en: "Waterloo battle map", mekan: "Waterloo" }), { title: "LOC Map: Plan", source: "loc-maps" }, "arsiv"), /Map place names.*Waterloo/);
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
