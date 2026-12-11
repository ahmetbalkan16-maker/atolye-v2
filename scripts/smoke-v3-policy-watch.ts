/**
 * V3 smoke: the weekly re-read of YouTube's monetisation policy pages (owner, 30 Nov 2026). A fake fetch, no network:
 * the first reading is stored, the same text again does nothing, a changed text writes exactly one measured proposal
 * for the research brain. Run: npx tsx scripts/smoke-v3-policy-watch.ts
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TASK_BRAIN } from "../src/lib/v3/council/BrainCouncilFeed";
import { normalizePolicyText, POLICY_MIN_CHARS, POLICY_PAGES, type PolicyFetch, policyDiff, policyHash, policyDir, readPolicyState, runPolicyWatch } from "../src/lib/v3/council/PolicyWatch";
import { CYCLE_TASKS, listProposals, TASK_EVERY_H, TASK_NAMES, taskDue, type CycleRecord } from "../src/lib/v3/council/SelfImprovement";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  scenarios++;
  console.log(`  ✓ ${name}`);
}

const SENTENCES = Array.from({ length: 30 }, (_, i) => `Rule number ${i + 1} says that content showing graphic violence for shock value is not suitable for most advertisers.`);
const page = (sentences: readonly string[], noise = "abc123") => `<html><head><title>x</title><script>var nonce="${noise}"</script><style>p{color:red}</style></head><body><nav>menu</nav><main>${sentences.map((s) => `<p>${s}</p>`).join("\n")}</main><div data-id="a1b2c3d4e5f6g7h8i9j0k1l2m3n4">${noise}</div></body></html>`;

/** A fake fetch serving the page for each URL from `bodies`, counting the calls. */
function fake(bodies: Record<string, string | { code: string }>) {
  const urls: string[] = [];
  const fetchText: PolicyFetch = async (url) => {
    urls.push(url);
    const b = bodies[url];
    if (b === undefined) return { ok: false, code: "AYAS_FETCH_HTTP_STATUS", message: "404" };
    return typeof b === "string" ? { ok: true, body: b } : { ok: false, code: b.code, message: "refused" };
  };
  return { fetchText, urls };
}

const allPages = (body: string): Record<string, string> => Object.fromEntries(POLICY_PAGES.map((p) => [p.url, body]));

async function main(): Promise<void> {
  await scenario("normalising keeps the words and drops scripts, markup, entities, nonces and spacing; the hash follows the words only", () => {
    const a = normalizePolicyText(page(SENTENCES, "n0nc3one0123456789abcdef0123"));
    const b = normalizePolicyText(page(SENTENCES, "n0nc3two9876543210fedcba9876"));
    assert.equal(a, b, "a page that rewrites its nonce on every load is the same page");
    assert.equal(policyHash(a), policyHash(b), "assert.equal(policyHash(a), policyHash(b))");
    assert.ok(!a.includes("var nonce") && !a.includes("color:red") && !a.includes("<p>"), "assert.ok(!a.includes(\"var nonce\") && !a.includes(\"color:red\") && !a.includes(\"<p>\"))");
    assert.match(a, /rule number 1 says that content showing graphic violence/);
    assert.equal(normalizePolicyText("<p>Fish &amp; chips&nbsp;and&#33;</p>"), "fish & chips and!.".replace(/\.$/, "."), "entities are decoded");
    assert.notEqual(policyHash(normalizePolicyText(page([...SENTENCES, "A new rule was added about repetitive content."]))), policyHash(a));
    const d = policyDiff(a, normalizePolicyText(page([...SENTENCES.slice(1), "A new rule was added about repetitive content."])));
    assert.equal(d.added.length, 1, "assert.equal(d.added.length, 1)");
    assert.equal(d.removed.length, 1, "assert.equal(d.removed.length, 1)");
  });

  await scenario("the first run stores every page and writes nothing; the same text again does nothing", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-policy-"));
    const web = fake(allPages(page(SENTENCES)));
    const first = await runPolicyWatch({ workRoot: root, fetchText: web.fetchText, now: new Date("2026-12-01T10:00:00Z") });
    assert.deepEqual(first.pages.map((p) => p.status), ["stored", "stored", "stored"], "assert.deepEqual(first.pages.map((p) => p.status), [\"stored\", \"stored\", \"stored\"])");
    assert.equal(first.proposals, 0, "assert.equal(first.proposals, 0)");
    assert.equal(first.failed, false, "assert.equal(first.failed, false)");
    assert.equal((await listProposals(root)).length, 0, "assert.equal((await listProposals(root)).length, 0)");
    for (const p of POLICY_PAGES) assert.ok(existsSync(path.join(policyDir(root), `${p.id}.json`)) && existsSync(path.join(policyDir(root), `${p.id}.txt`)), "assert.ok(existsSync(path.join(policyDir(root), `${p.id}.json`)) && existsSync(path.join(policyDir(root), `${p.id}.txt`)))");
    const second = await runPolicyWatch({ workRoot: root, fetchText: web.fetchText, now: new Date("2026-12-08T10:00:00Z") });
    assert.deepEqual(second.pages.map((p) => p.status), ["unchanged", "unchanged", "unchanged"], "assert.deepEqual(second.pages.map((p) => p.status), [\"unchanged\", \"unchanged\", \"unchanged\"])");
    assert.equal((await listProposals(root)).length, 0, "assert.equal((await listProposals(root)).length, 0)");
    const state = (await readPolicyState(root, "advertiser-friendly"))!.state;
    assert.equal(state.checkedAt, "2026-12-08T10:00:00.000Z", "assert.equal(state.checkedAt, \"2026-12-08T10:00:00.000Z\")");
    assert.equal(state.changedAt, undefined, "assert.equal(state.changedAt, undefined)");
    assert.equal(web.urls.length, 6, "each page is fetched once a pass");
  });

  await scenario("a changed page writes exactly one measured proposal for the research brain, then is quiet again", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-policy-"));
    await runPolicyWatch({ workRoot: root, fetchText: fake(allPages(page(SENTENCES))).fetchText, now: new Date("2026-12-01T10:00:00Z") });
    const bodies = allPages(page(SENTENCES));
    const NEW_RULE = "Channels that upload many near identical videos in a row may lose monetization as inauthentic content.";
    bodies[POLICY_PAGES[0]!.url] = page([...SENTENCES, NEW_RULE]);
    const changed = await runPolicyWatch({ workRoot: root, fetchText: fake(bodies).fetchText, now: new Date("2026-12-08T10:00:00Z") });
    assert.deepEqual(changed.pages.map((p) => p.status), ["changed", "unchanged", "unchanged"], "assert.deepEqual(changed.pages.map((p) => p.status), [\"changed\", \"unchanged\", \"unchanged\"])");
    assert.equal(changed.proposals, 1, "assert.equal(changed.proposals, 1)");
    const list = await listProposals(root);
    assert.equal(list.length, 1, "exactly one proposal");
    const p = list[0]!.proposal;
    assert.equal(p.beyin, "arastirma", "assert.equal(p.beyin, \"arastirma\")");
    assert.equal(p.kaynakTuru, "olcum", "assert.equal(p.kaynakTuru, \"olcum\")");
    assert.match(p.baslik, /YouTube politika sayfası değişti \(Advertiser-friendly content guidelines\)/);
    assert.match(p.baslik, /inauthentic content/);
    assert.match(p.neden, /1 cümle eklendi, 0 cümle kalktı/);
    assert.match(p.neden, /ad-suitability\.json/);
    assert.ok(p.ayasOneriyor, "a measured finding passes the evidence gate and reaches AYAS ÖNERİYOR");
    const again = await runPolicyWatch({ workRoot: root, fetchText: fake(bodies).fetchText, now: new Date("2026-12-15T10:00:00Z") });
    assert.deepEqual(again.pages.map((x) => x.status), ["unchanged", "unchanged", "unchanged"], "assert.deepEqual(again.pages.map((x) => x.status), [\"unchanged\", \"unchanged\", \"unchanged\"])");
    assert.equal((await listProposals(root)).length, 1, "the same changed text does not write a second proposal");
    assert.equal((await readPolicyState(root, "advertiser-friendly"))!.state.changedAt, "2026-12-08T10:00:00.000Z", "assert.equal((await readPolicyState(root, \"advertiser-friendly\"))!.state.changedAt, \"2026-12-08T10:00:00.000Z\")");
  });

  await scenario("a bare id the page rewrites (19-21 digits) is no policy change, even against a text stored by the older filter", async () => {
    const withId = (id: string) => page([...SENTENCES.slice(0, 10), id, ...SENTENCES.slice(10)]);
    assert.equal(normalizePolicyText(withId("329492480750831512.")), normalizePolicyText(page(SENTENCES)), "a digits-only id is dropped");
    assert.match(normalizePolicyText(page([...SENTENCES, "In 2026 channels with 1,000 subscribers can apply."])), /in 2026 channels with 1,000 subscribers/, "short numbers in a rule stay");
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-policy-"));
    // What the older filter stored: the id still inside the text, and the hash of that text.
    const oldText = normalizePolicyText(page(SENTENCES)).replace("rule number 11", "17040217380252026261. rule number 11");
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(policyDir(root), { recursive: true });
    for (const p of POLICY_PAGES) {
      writeFileSync(path.join(policyDir(root), `${p.id}.txt`), oldText);
      writeFileSync(path.join(policyDir(root), `${p.id}.json`), JSON.stringify({ id: p.id, url: p.url, hash: policyHash(oldText), chars: oldText.length, checkedAt: "2026-12-03T10:00:00.000Z" }));
    }
    const r = await runPolicyWatch({ workRoot: root, fetchText: fake(allPages(withId("329492480750831512."))).fetchText, now: new Date("2026-12-11T10:00:00Z") });
    assert.deepEqual(r.pages.map((p) => p.status), ["unchanged", "unchanged", "unchanged"], "only the id changed: not a policy change");
    assert.equal(r.proposals, 0, "assert.equal(r.proposals, 0)");
    assert.equal((await listProposals(root)).length, 0, "assert.equal((await listProposals(root)).length, 0)");
    const stored = (await readPolicyState(root, "advertiser-friendly"))!;
    assert.ok(!stored.text.includes("17040217380252026261"), "the stored text is rewritten without the id");
    assert.equal(stored.state.hash, policyHash(normalizePolicyText(page(SENTENCES))), "assert.equal(stored.state.hash, ...)");
  });

  await scenario("a page that cannot be read fails the task (retried next cycle); an optional one is only told; a shell is not a policy", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-policy-"));
    const bodies = allPages(page(SENTENCES));
    delete bodies[POLICY_PAGES[1]!.url];
    const a = await runPolicyWatch({ workRoot: root, fetchText: fake(bodies).fetchText });
    assert.equal(a.failed, true, "assert.equal(a.failed, true)");
    assert.deepEqual(a.pages.map((p) => p.status), ["stored", "failed", "stored"], "assert.deepEqual(a.pages.map((p) => p.status), [\"stored\", \"failed\", \"stored\"])");
    const optionalOnly = allPages(page(SENTENCES));
    delete optionalOnly[POLICY_PAGES[2]!.url];
    const b = await runPolicyWatch({ workRoot: mkdtempSync(path.join(os.tmpdir(), "v3-policy-")), fetchText: fake(optionalOnly).fetchText });
    assert.equal(b.failed, false, "the Shorts page is optional");
    assert.equal(b.pages[2]!.status, "failed", "assert.equal(b.pages[2]!.status, \"failed\")");
    const shell = await runPolicyWatch({ workRoot: mkdtempSync(path.join(os.tmpdir(), "v3-policy-")), fetchText: fake(allPages("<html><body>Loading…</body></html>")).fetchText });
    assert.equal(shell.failed, true, "assert.equal(shell.failed, true)");
    assert.match(shell.pages[0]!.note, new RegExp(`only \\d+ characters`));
    assert.ok(POLICY_MIN_CHARS > 100, "assert.ok(POLICY_MIN_CHARS > 100)");
    const refused = await runPolicyWatch({ workRoot: mkdtempSync(path.join(os.tmpdir(), "v3-policy-")), fetchText: fake(Object.fromEntries(POLICY_PAGES.map((p) => [p.url, { code: "AYAS_FETCH_RATE_LIMITED" }]))).fetchText });
    assert.equal(refused.failed, true, "assert.equal(refused.failed, true)");
    assert.match(refused.summary, /AYAS_FETCH_RATE_LIMITED/);
    assert.equal(await readPolicyState(mkdtempSync(path.join(os.tmpdir(), "v3-policy-")), "advertiser-friendly"), undefined, "assert.equal(await readPolicyState(mkdtempSync(path.join(os.tmpdir(), \"v3-policy-\")), \"advertiser-friendly\"), undefined)");
  });

  await scenario("a proposal that cannot be written leaves the old text, so the change is found again", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-policy-"));
    await runPolicyWatch({ workRoot: root, fetchText: fake(allPages(page(SENTENCES))).fetchText, now: new Date("2026-12-01T10:00:00Z") });
    const bodies = allPages(page(SENTENCES));
    bodies[POLICY_PAGES[0]!.url] = page([...SENTENCES, "Another new rule about shock value content and advertisers."]);
    // A work root whose proposal folder is a file: proposeDevelopment cannot write there.
    const proposals = path.join(root, "_kutuphane", "gelisim", "oneriler");
    const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
    rmSync(proposals, { recursive: true, force: true });
    mkdirSync(path.dirname(proposals), { recursive: true });
    writeFileSync(proposals, "blocked");
    const r = await runPolicyWatch({ workRoot: root, fetchText: fake(bodies).fetchText, now: new Date("2026-12-08T10:00:00Z") });
    assert.equal(r.pages[0]!.status, "failed", "assert.equal(r.pages[0]!.status, \"failed\")");
    assert.equal(r.failed, true, "assert.equal(r.failed, true)");
    assert.equal(r.proposals, 0, "assert.equal(r.proposals, 0)");
    assert.equal(readFileSync(path.join(policyDir(root), "advertiser-friendly.txt"), "utf8").includes("another new rule"), false, "the stored text is still the old one");
    rmSync(proposals, { force: true });
    const retry = await runPolicyWatch({ workRoot: root, fetchText: fake(bodies).fetchText, now: new Date("2026-12-08T14:00:00Z") });
    assert.equal(retry.pages[0]!.status, "changed", "assert.equal(retry.pages[0]!.status, \"changed\")");
    assert.equal(retry.proposals, 1, "assert.equal(retry.proposals, 1)");
  });

  await scenario("the task is weekly and wired: a cycle task, a Turkish name, a brain, the idle loop's own branch with the safe fetch", () => {
    assert.ok((CYCLE_TASKS as readonly string[]).includes("policyWatch"), "assert.ok((CYCLE_TASKS as readonly string[]).includes(\"policyWatch\"))");
    assert.equal(TASK_EVERY_H.policyWatch, 168, "assert.equal(TASK_EVERY_H.policyWatch, 168)");
    assert.ok(TASK_NAMES.policyWatch.length > 10, "assert.ok(TASK_NAMES.policyWatch.length > 10)");
    assert.equal(TASK_BRAIN.policyWatch, "arastirma", "assert.equal(TASK_BRAIN.policyWatch, \"arastirma\")");
    const done = (day: number): CycleRecord[] => [{ basla: "x", bitis: new Date(Date.UTC(2026, 11, day)).toISOString(), maliyetUsd: 0, gorevler: [{ gorev: "policyWatch", sonuc: "tamam", ayrinti: "x", bitis: new Date(Date.UTC(2026, 11, day)).toISOString() }] }];
    assert.equal(taskDue(done(1), "policyWatch", Date.UTC(2026, 11, 4)), false, "not within the week");
    assert.equal(taskDue(done(1), "policyWatch", Date.UTC(2026, 11, 9)), true, "after the week");
    assert.equal(taskDue([], "policyWatch"), true, "assert.equal(taskDue([], \"policyWatch\"), true)");
    const failed: CycleRecord[] = [{ basla: "x", bitis: "2026-12-01T00:00:00Z", maliyetUsd: 0, gorevler: [{ gorev: "policyWatch", sonuc: "hata", ayrinti: "x", bitis: "2026-12-01T00:00:00Z" }] }];
    assert.equal(taskDue(failed, "policyWatch", Date.UTC(2026, 11, 2)), true, "an error is retried next cycle");
    const loop = readFileSync(path.join(process.cwd(), "scripts", "v3", "gelisim.ts"), "utf8");
    assert.match(loop, /task === "policyWatch"[\s\S]*runPolicyWatch\(\{ workRoot: paths\.workRoot, fetchText: safeFetchText \}\)/);
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
