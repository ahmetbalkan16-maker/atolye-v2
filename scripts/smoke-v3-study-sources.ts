/**
 * V3 smoke: the brains' extra study sources (StudySources) — Stack Exchange communities, Medium tag feeds, dev.to. Pure:
 * every request goes through a fake fetchText. Run: npx tsx scripts/smoke-v3-study-sources.ts
 */
import assert from "node:assert/strict";
import { STUDY_BRAIN_ORDER } from "../src/lib/v3/council/BrainWebStudy";
import { devtoTag, extraStudyRecords, type FetchText, mediumTag, parseDevto, parseMediumFeed, parseStack, plainText, STACK_SITES, stackSiteFor } from "../src/lib/v3/research/StudySources";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>) {
  await fn();
  scenarios++;
  console.log(`PASS: ${name}`);
}

const LONG = "Cut on the action: the viewer's eye follows the motion across the cut, so the edit disappears into the movement.";
const STACK = { items: [
  { item_type: "question", question_id: 101, title: "How do I keep pacing tight in &quot;explainer&quot; videos?", body: `<p>${LONG}</p>`, score: 5 },
  { item_type: "answer", question_id: 101, answer_id: 202, title: "How do I keep pacing tight?", body: `<p>Use J-cuts &amp; L-cuts. ${LONG}</p>`, score: 9 },
  { item_type: "question", question_id: 103, title: "Too short", body: "<p>hi</p>" },
] };
const FEED = `<?xml version="1.0"?><rss><channel><title>Sound Design on Medium</title>
<item><title><![CDATA[Foley on a budget]]></title><link>https://medium.com/@someone/foley-on-a-budget-abc123?source=rss</link><content:encoded><![CDATA[<p>${LONG}</p>]]></content:encoded></item>
<item><title><![CDATA[Empty]]></title><link>https://medium.com/@x/empty</link><content:encoded><![CDATA[<p>x</p>]]></content:encoded></item>
</channel></rss>`;
const DEVTO = [{ title: "Rendering Remotion on the GPU", url: "https://dev.to/a/rendering-remotion-gpu-1", description: "How to render Remotion compositions faster with concurrency.", tag_list: ["remotion", "video"] }, { title: "Not dev.to", url: "https://evil.example/x" }];

async function main() {
  await scenario("every studying brain has at least one community, and a query always asks the same one", () => {
    for (const b of STUDY_BRAIN_ORDER) assert.ok(STACK_SITES[b].length >= 1, b);
    assert.equal(stackSiteFor("kurgu", "film editing"), stackSiteFor("kurgu", "film editing"));
    assert.ok(STACK_SITES.kurgu.includes(stackSiteFor("kurgu", "video retention")));
    const spread = new Set(["video retention", "film editing", "storyboard animation", "explainer video", "limited animation"].map((q) => stackSiteFor("kurgu", q)));
    assert.ok(spread.size >= 2, "a brain's queries reach more than one community");
    assert.ok(STACK_SITES.ortam.includes("gis"), "ortam studies GIS/cartography Stack Exchange too");
    assert.equal(stackSiteFor("gelistirici", "ffmpeg"), "stackoverflow");
  });

  await scenario("Stack Exchange: questions and answers with their own links and plain text; a near-empty one is dropped", () => {
    const r = parseStack("video", STACK);
    assert.equal(r.length, 2);
    assert.equal(r[0]!.url, "https://video.stackexchange.com/q/101");
    assert.equal(r[0]!.title, 'How do I keep pacing tight in "explainer" videos?');
    assert.equal(r[1]!.url, "https://video.stackexchange.com/a/202");
    assert.match(r[1]!.text, /^Use J-cuts & L-cuts\./);
    assert.equal(parseStack("stackoverflow", STACK)[0]!.url, "https://stackoverflow.com/q/101");
    assert.deepEqual(parseStack("video", { error_id: 502 }), []);
  });

  await scenario("Medium: tag from the query, article link without tracking, the article's text; thin items dropped", () => {
    assert.equal(mediumTag("Sound design"), "sound-design");
    assert.equal(mediumTag("misconceptions history"), "misconceptions-history");
    const r = parseMediumFeed(FEED);
    assert.equal(r.length, 1);
    assert.equal(r[0]!.url, "https://medium.com/@someone/foley-on-a-budget-abc123");
    assert.equal(r[0]!.title, "Foley on a budget");
    assert.match(r[0]!.text, /Cut on the action/);
  });

  await scenario("dev.to: only dev.to pages, the description and tags as text; tag is the query's first word", () => {
    assert.equal(devtoTag("Node.js performance"), "nodejs");
    assert.equal(devtoTag("Remotion video"), "remotion");
    const r = parseDevto(DEVTO);
    assert.equal(r.length, 1);
    assert.match(r[0]!.text, /concurrency.*Tags: remotion, video/);
    assert.deepEqual(parseDevto({ error: "x" }), []);
  });

  await scenario("a production brain asks its community and Medium; the developer brain asks Stack Overflow and dev.to", async () => {
    const asked: string[] = [];
    const fake: FetchText = async (url) => {
      asked.push(url);
      if (url.includes("api.stackexchange.com")) return { status: 200, text: JSON.stringify(STACK) };
      if (url.includes("medium.com/feed/tag/")) return { status: 200, text: FEED };
      if (url.includes("dev.to/api/articles")) return { status: 200, text: JSON.stringify(DEVTO) };
      return { status: 404, text: "" };
    };
    const a = await extraStudyRecords("ses", "sound design", fake);
    assert.equal(a.records.length, 3);
    assert.deepEqual(a.failures, []);
    assert.ok(asked.some((u) => /site=(sound|music)/.test(u)) && asked.some((u) => u.endsWith("/feed/tag/sound-design")));
    asked.length = 0;
    const d = await extraStudyRecords("gelistirici", "Remotion", fake);
    assert.ok(asked.some((u) => u.includes("site=stackoverflow")) && asked.some((u) => u.includes("dev.to/api/articles?tag=remotion")));
    assert.ok(!asked.some((u) => u.includes("medium.com")));
    assert.equal(d.records.length, 3);
  });

  await scenario("a failing source is named and the other's pages stay; a missing Medium tag is no failure", async () => {
    const down: FetchText = async (url) => (url.includes("stackexchange") ? { status: 502, text: "bad gateway" } : { status: 200, text: FEED });
    const r = await extraStudyRecords("kurgu", "film editing", down);
    assert.equal(r.records.length, 1);
    assert.equal(r.failures.length, 1);
    assert.match(r.failures[0]!, /^stackexchange:\w+: HTTP 502/);
    const noTag: FetchText = async (url) => (url.includes("medium") ? { status: 404, text: "" } : { status: 200, text: JSON.stringify(STACK) });
    const n = await extraStudyRecords("mizah", "running gag", noTag);
    assert.deepEqual(n.failures, []);
    assert.equal(n.records.length, 2);
    const thrown: FetchText = async () => { throw new Error("offline"); };
    const t = await extraStudyRecords("kalite", "safe area video", thrown);
    assert.equal(t.records.length, 0);
    assert.equal(t.failures.length, 2);
  });

  await scenario("HTML to plain text", () => {
    assert.equal(plainText("<p>A &amp; B&#39;s <b>cut</b></p>\n<script>x()</script> end"), "A & B's cut end");
  });

  console.log(`V3 study-sources smoke: PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
