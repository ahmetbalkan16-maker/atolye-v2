/**
 * V3 smoke: the developer brain's side brains (owner standing order, 8 Dec 2026) — the free model first, then
 * Antigravity, then Claude; a reached limit is kept on disk and the next engine takes over, and a job waits for the
 * earliest reset only when every engine is at its limit. The develop scenario uses fake engines in a temp git repo:
 * no network, no real model, no real engine.
 * Run: npx tsx scripts/smoke-v3-yan-beyinler.ts
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { type DeveloperDeps, develop } from "../src/lib/v3/council/Developer";
import { nextJob, waitingForLimit } from "../src/lib/v3/council/DevQueue";
import { decideProposal, listProposals, proposeDevelopment, type DevProposal } from "../src/lib/v3/council/SelfImprovement";
import {
  availableChain,
  earliestReset,
  markSideWaiting,
  readSideState,
  sideChain,
  SIDE_LIMIT_PROBLEM,
  sideLimitUntil,
  SIDE_RECHECK_MS,
  sideStateFile,
  type SideBrain,
  type SideState,
} from "../src/lib/v3/council/SideBrains";
import { runProcess } from "../src/lib/v3/util/Proc";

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

const NOW = Date.parse("2026-12-08T12:00:00.000Z");
const ISO = (ms: number) => new Date(ms).toISOString();
const FUTURE = ISO(NOW + 3_600_000);
const LATER = ISO(NOW + 7_200_000);
const LATEST = ISO(NOW + 10_800_000);

const CHAIN: readonly SideBrain[] = ["ucretsiz", "antigravity", "claude"];

/** A temp git checkout with a V3 file, so develop can branch a worktree from it. */
async function tempRepo(base: string): Promise<string> {
  const repo = path.join(base, "repo");
  mkdirSync(path.join(repo, "src", "lib", "v3"), { recursive: true });
  writeFileSync(path.join(repo, ".gitignore"), "/node_modules\n");
  writeFileSync(path.join(repo, "src", "lib", "v3", "a.ts"), "export const a = 1;\n");
  const g = async (args: string[]) => {
    const r = await runProcess("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo });
    assert.equal(r.code, 0, `${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  await g(["init", "-q", "-b", "main"]);
  await g(["add", "-A"]);
  await g(["commit", "-q", "-m", "init"]);
  return repo;
}

/** An approved proposal in the queue (what the evening would build). */
async function approvedJob(work: string): Promise<DevProposal> {
  await proposeDevelopment(work, { beyin: "kurgu", baslik: "Change a", neden: "n", kaynak: "ep1", kaynakTuru: "olcum" });
  const id = (await listProposals(work))[0]!.proposal.id;
  await decideProposal(work, id, "onaylandi");
  return (await listProposals(work))[0]!.proposal;
}

/** A fake engine: consumes the packet, then runs `body` (a small Node script). */
const fakeEngine = (body: string): readonly string[] => [process.execPath, "-e", `process.stdin.resume();process.stdin.on("end",()=>{${body}})`];
const limitedFree = fakeEngine(`console.error("Free usage limit reached");process.exit(3)`);
const limitedAgy = fakeEngine(`console.error("quota exceeded, 429");process.exit(3)`);
const limitedClaude = fakeEngine(`console.error("You've hit your session limit · resets 9:40pm (Europe/Istanbul)");process.exit(1)`);
const okAgy = fakeEngine(`require("fs").writeFileSync("src/lib/v3/yan-beyin.ts","export const x = 1;\\n");console.log("antigravity yazdı")`);
/** The free engine writes half a file, then refuses the brief for privacy (the adapter's exit code 4). */
const refusedFree = fakeEngine(`require("fs").writeFileSync("src/lib/v3/yarim.ts","export const y = 1;\\n");console.error("Antigravity işi reddedildi: the brief mentions a token");process.exit(4)`);
const brokenFree = fakeEngine(`console.error("opencode bulunamadı: yok");process.exit(1)`);
const brokenAgy = fakeEngine(`console.error("agy bulunamadı: yok");process.exit(1)`);
const brokenClaude = fakeEngine(`console.error("claude gerçek bir hatayla durdu");process.exit(1)`);

/** develop() reads the chain from process.env; the scenarios need the default chain (all three). */
async function withDefaultChain<T>(fn: () => Promise<T>): Promise<T> {
  const saved = process.env.ATOLYE_V3_YAN_BEYINLER;
  process.env.ATOLYE_V3_YAN_BEYINLER = "ucretsiz,antigravity,claude";
  try {
    return await fn();
  } finally {
    if (saved === undefined) delete process.env.ATOLYE_V3_YAN_BEYINLER;
    else process.env.ATOLYE_V3_YAN_BEYINLER = saved;
  }
}

async function main() {
  await scenario("A sideChain defaults to free, Antigravity, Claude", () => {
    assert.deepEqual(sideChain("v3", {}), ["ucretsiz", "antigravity", "claude"]);
    assert.deepEqual(sideChain("ayas", {}), ["ucretsiz", "claude"], "a main-AYAS job never goes to Antigravity");
  });

  await scenario("B ATOLYE_V3_YAN_BEYINLER: 0/off is Claude only, a list picks and orders, unknown names are ignored", () => {
    assert.deepEqual(sideChain("v3", { ATOLYE_V3_YAN_BEYINLER: "0" }), ["claude"]);
    assert.deepEqual(sideChain("v3", { ATOLYE_V3_YAN_BEYINLER: "off" }), ["claude"]);
    assert.deepEqual(sideChain("v3", { ATOLYE_V3_YAN_BEYINLER: "OFF" }), ["claude"]);
    assert.deepEqual(sideChain("v3", { ATOLYE_V3_YAN_BEYINLER: "claude,ucretsiz" }), ["claude", "ucretsiz"]);
    assert.deepEqual(sideChain("v3", { ATOLYE_V3_YAN_BEYINLER: "ucretsiz,hocus,antigravity" }), ["ucretsiz", "antigravity"]);
    assert.deepEqual(sideChain("v3", { ATOLYE_V3_YAN_BEYINLER: "hocus,pocus" }), ["claude"], "an empty result is Claude");
    assert.deepEqual(sideChain("ayas", { ATOLYE_V3_YAN_BEYINLER: "antigravity" }), ["claude"], "Antigravity alone leaves AYAS with Claude");
    assert.deepEqual(sideChain("ayas", { ATOLYE_V3_YAN_BEYINLER: "ucretsiz,antigravity,claude" }), ["ucretsiz", "claude"]);
  });

  await scenario("C the state file round-trips and a missing one is empty", async () => {
    const work = mkdtempSync(path.join(os.tmpdir(), "v3-yan-beyin-state-"));
    assert.deepEqual(await readSideState(work), {}, "no file yet");
    await markSideWaiting(work, "ucretsiz", FUTURE);
    assert.deepEqual(await readSideState(work), { ucretsiz: { bekle: FUTURE } });
    await markSideWaiting(work, "antigravity", LATER);
    assert.deepEqual(await readSideState(work), { ucretsiz: { bekle: FUTURE }, antigravity: { bekle: LATER } });
    assert.equal(existsSync(`${sideStateFile(work)}.tmp`), false, "the write is atomic (tmp renamed away)");
    writeFileSync(sideStateFile(work), "{broken");
    await assert.rejects(readSideState(work), /yan-beyinler\.json bozuk/, "a corrupt state is an Error, not {}");
  });

  await scenario("D availableChain leaves out an engine whose reset is ahead and keeps one already reset", () => {
    assert.deepEqual(availableChain(CHAIN, { antigravity: { bekle: FUTURE } }, 1, NOW), ["ucretsiz", "claude"]);
    assert.deepEqual(availableChain(CHAIN, { antigravity: { bekle: ISO(NOW - 60_000) } }, 1, NOW), ["ucretsiz", "antigravity", "claude"]);
    assert.deepEqual(availableChain(CHAIN, {}, 1, NOW), ["ucretsiz", "antigravity", "claude"], "attempt 1 keeps the order");
  });

  await scenario("E attempt 2 starts from Claude, the last engine, then the rest", () => {
    assert.deepEqual(availableChain(CHAIN, {}, 2, NOW), ["claude", "ucretsiz", "antigravity"]);
    assert.deepEqual(availableChain(CHAIN, { claude: { bekle: FUTURE } }, 2, NOW), ["ucretsiz", "antigravity"], "a waiting Claude is still skipped");
    assert.deepEqual(availableChain(["claude"], {}, 2, NOW), ["claude"]);
  });

  await scenario("F earliestReset only when every engine of the chain waits", () => {
    const all: SideState = { ucretsiz: { bekle: LATER }, antigravity: { bekle: FUTURE }, claude: { bekle: LATEST } };
    assert.equal(earliestReset(CHAIN, all, NOW), FUTURE, "the earliest of the three");
    assert.equal(earliestReset(CHAIN, { ucretsiz: { bekle: FUTURE }, antigravity: { bekle: LATER } }, NOW), undefined, "Claude is free");
    assert.equal(earliestReset(CHAIN, { ucretsiz: { bekle: ISO(NOW - 60_000) }, antigravity: { bekle: LATER }, claude: { bekle: LATEST } }, NOW), undefined, "one already reset");
    assert.equal(earliestReset(["ucretsiz", "claude"], all, NOW), LATER, "only the chain's own engines count (Antigravity's earlier reset is not in it)");
  });

  await scenario("G sideLimitUntil matches a free/Antigravity limit and leaves Claude to usageLimitUntil", () => {
    const now = new Date(NOW);
    const recheck = new Date(NOW + SIDE_RECHECK_MS).toISOString();
    assert.equal(sideLimitUntil("ucretsiz", "Free usage limit reached", now), recheck);
    assert.equal(sideLimitUntil("antigravity", "quota exceeded (429)", now), recheck);
    assert.equal(sideLimitUntil("ucretsiz", "resource_exhausted", now), recheck);
    assert.equal(sideLimitUntil("ucretsiz", "the change is built", now), undefined);
    assert.equal(sideLimitUntil("claude", "Free usage limit reached", now), undefined, "Claude's own reset text is read by usageLimitUntil");
  });

  await scenario("H a free limit is recorded on disk and Antigravity's build is kept as its motor", async () => {
    const base = mkdtempSync(path.join(os.tmpdir(), "v3-yan-beyin-develop-"));
    const repo = await tempRepo(base);
    const work = path.join(base, "runtime");
    const job = await approvedJob(work);
    const deps: DeveloperDeps = {
      repoRoot: repo,
      workRoot: work,
      worktreeRoot: path.join(base, "gelistirme"),
      checks: [[process.execPath, "-e", "0"]],
      sideAgents: { ucretsiz: limitedFree, antigravity: okAgy, claude: fakeEngine(`console.log("claude çağrılmamalı");process.exit(9)`) },
      log: () => {},
    };
    const done = await withDefaultChain(() => develop(job, deps));
    assert.equal(done.durum, "hazir", JSON.stringify(done.is));
    assert.equal(done.is?.motor, "antigravity");
    assert.equal(done.is?.deneme, 1, "the kept build is a real try");
    assert.deepEqual(done.is?.dosyalar, ["src/lib/v3/yan-beyin.ts"]);
    const state = await readSideState(work);
    assert.ok(state.ucretsiz?.bekle && Date.parse(state.ucretsiz.bekle) > Date.now(), "the free engine waits for its recheck");
    assert.equal(state.antigravity, undefined, "the engine that worked is not marked waiting");
    const record = path.join(work, "_kutuphane", "gelisim", "isler", job.id);
    assert.ok(existsSync(path.join(record, "ajan-1-ucretsiz.log")), "each engine's transcript is kept");
    assert.ok(existsSync(path.join(record, "ajan-1-antigravity.log")));
    assert.equal(existsSync(path.join(base, "gelistirme", job.id)), false, "the worktree is gone");
  });

  await scenario("I when every engine is limited the job waits for the earliest reset and the try is not counted", async () => {
    const base = mkdtempSync(path.join(os.tmpdir(), "v3-yan-beyin-limited-"));
    const repo = await tempRepo(base);
    const work = path.join(base, "runtime");
    const job = await approvedJob(work);
    const deps: DeveloperDeps = {
      repoRoot: repo,
      workRoot: work,
      worktreeRoot: path.join(base, "gelistirme"),
      checks: [[process.execPath, "-e", "0"]],
      sideAgents: { ucretsiz: limitedFree, antigravity: limitedAgy, claude: limitedClaude },
      log: () => {},
    };
    const done = await withDefaultChain(() => develop(job, deps));
    assert.deepEqual([done.durum, done.is?.deneme], ["onaylandi", 0], "the try is not counted");
    assert.ok(done.is?.bekle && Date.parse(done.is.bekle) > Date.now(), "the job waits for a reset");
    assert.equal(waitingForLimit(done), true);
    assert.equal(done.is?.sorunlar?.[0], SIDE_LIMIT_PROBLEM);
    assert.equal(nextJob([done]), undefined, "no other job runs into the same limits");
    const state = await readSideState(work);
    assert.ok(state.ucretsiz?.bekle && state.antigravity?.bekle && state.claude?.bekle, "all three waits are kept");
    assert.equal(nextJob([done], Date.parse(done.is!.bekle!) + 1)?.id, job.id, "it is first again after the earliest reset");
    assert.equal(existsSync(path.join(base, "gelistirme", job.id)), false, "the worktree is gone");
  });

  await scenario("J an engine that cannot run is skipped and the next one builds from a clean tree", async () => {
    const base = mkdtempSync(path.join(os.tmpdir(), "v3-yan-beyin-skip-"));
    const repo = await tempRepo(base);
    const work = path.join(base, "runtime");
    const job = await approvedJob(work);
    const logs: string[] = [];
    const deps: DeveloperDeps = {
      repoRoot: repo,
      workRoot: work,
      worktreeRoot: path.join(base, "gelistirme"),
      checks: [[process.execPath, "-e", "0"]],
      sideAgents: { ucretsiz: refusedFree, antigravity: okAgy, claude: fakeEngine(`console.log("claude çağrılmamalı");process.exit(9)`) },
      log: (s) => logs.push(s),
    };
    const done = await withDefaultChain(() => develop(job, deps));
    assert.equal(done.durum, "hazir", JSON.stringify(done.is));
    assert.equal(done.is?.motor, "antigravity");
    assert.equal(done.is?.deneme, 1, "a skipped engine does not count as a real try");
    assert.deepEqual(done.is?.dosyalar, ["src/lib/v3/yan-beyin.ts"], "the skipped engine's half-written file was reset away");
    assert.ok(logs.some((l) => l.includes("ücretsiz model") && l.includes("çalışamadı")), "the log names the skipped engine and why");
    const state = await readSideState(work);
    assert.equal(state.ucretsiz, undefined, "a skipped engine is not marked waiting");
    assert.equal(state.antigravity, undefined, "the engine that worked is not marked waiting");
    const record = path.join(work, "_kutuphane", "gelisim", "isler", job.id);
    assert.ok(existsSync(path.join(record, "ajan-1-ucretsiz.log")), "the skipped engine's transcript is kept");
    assert.equal(existsSync(path.join(base, "gelistirme", job.id)), false, "the worktree is gone");
  });

  await scenario("K when every engine exits with a real error the job fails with all reasons", async () => {
    const base = mkdtempSync(path.join(os.tmpdir(), "v3-yan-beyin-fail-"));
    const repo = await tempRepo(base);
    const work = path.join(base, "runtime");
    const job = await approvedJob(work);
    const deps: DeveloperDeps = {
      repoRoot: repo,
      workRoot: work,
      worktreeRoot: path.join(base, "gelistirme"),
      checks: [[process.execPath, "-e", "0"]],
      sideAgents: { ucretsiz: brokenFree, antigravity: brokenAgy, claude: brokenClaude },
      log: () => {},
    };
    const done = await withDefaultChain(() => develop(job, deps));
    assert.equal(done.durum, "yapilamadi", JSON.stringify(done.is));
    assert.equal(done.is?.bekle, undefined, "nothing is waiting for a reset");
    const sorunlar = done.is?.sorunlar ?? [];
    assert.ok(sorunlar.some((s) => s.includes("ücretsiz model") && s.includes("çıkış kodu 1")), JSON.stringify(sorunlar));
    assert.ok(sorunlar.some((s) => s.includes("Antigravity") && s.includes("çıkış kodu 1")), JSON.stringify(sorunlar));
    assert.ok(sorunlar.some((s) => s.startsWith("ajan çıkış kodu 1")), "Claude's own error keeps its line");
    assert.equal(sorunlar.length, 3, "every engine's reason is kept");
    assert.deepEqual(await readSideState(work), {}, "no engine is marked waiting");
    assert.equal(existsSync(path.join(base, "gelistirme", job.id)), false, "the worktree is gone");
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
