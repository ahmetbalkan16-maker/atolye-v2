import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { AYAS_EXECUTOR_DRAIN_BUDGET_MS, AYAS_EXECUTOR_DRAIN_MAX_EXTRA_RUNS, ayasExecutorDrainNext, ayasExecutorMayDrain, ayasExecutorReport } from "../src/lib/brain/autonomy/AyasExecutorDrain";

let count = 0;
async function scenario(name: string, test: () => void | Promise<void>) { await test(); count++; if (process.env.SMOKE_TRACE === "1") console.log(`PASS ${count}: ${name}`); }

const base = { ok: true, extraRuns: 0, elapsedMs: 0, repoClean: true } as const;

async function main(): Promise<void> {
  await scenario("a finished code-lane item lets the next one follow; a grace approval only for a code build", () => {
    for (const status of ["CODE_APPLY_COMPLETED", "CODE_APPLY_STALE", "CODE_APPLY_REFUSED"]) assert.equal(ayasExecutorMayDrain(JSON.stringify({ status, jobId: "j" })), true, status);
    assert.equal(ayasExecutorMayDrain(JSON.stringify({ status: "GRACE_APPROVED", kind: "code", id: "j" })), true, "assert.equal(ayasExecutorMayDrain(JSON.stringify({ status: \"GRACE_APPROVED\", kind: \"code\", id: \"j\" })), true)");
    for (const kind of ["update", "micro-batch", "proposal"]) assert.equal(ayasExecutorMayDrain(JSON.stringify({ status: "GRACE_APPROVED", kind })), false, kind);
  });

  await scenario("anything else ends the drain: waiting, failures, live publish, updates, idle, busy, not a report", () => {
    for (const status of ["CODE_APPLY_WAITING", "CODE_APPLY_FAILED", "GRACE_FAILED", "AUTO_LIVE_PUBLISHED", "LIVE_PUBLISHED", "APPLY_COMPLETED", "IDLE", "BUSY", "SKIPPED_DIRTY_TREE", "NO_ACCESS_KEY", "DRY_RUN"]) {
      assert.equal(ayasExecutorMayDrain(JSON.stringify({ status, kind: "code" })), false, status);
    }
    assert.equal(ayasExecutorMayDrain("Command failed: node …"), false, "assert.equal(ayasExecutorMayDrain(\"Command failed: node …\"), false)");
    assert.equal(ayasExecutorMayDrain(""), false, "assert.equal(ayasExecutorMayDrain(\"\"), false)");
    assert.equal(ayasExecutorReport('{"kind":"code"}'), undefined, "assert.equal(ayasExecutorReport('{\"kind\":\"code\"}'), undefined)");
  });

  await scenario("bounded: a failed run, a dirty tree, the run cap and the time budget each stop it", () => {
    const done = JSON.stringify({ status: "CODE_APPLY_COMPLETED" });
    assert.equal(ayasExecutorDrainNext({ ...base, summary: done }), true, "assert.equal(ayasExecutorDrainNext({ ...base, summary: done }), true)");
    assert.equal(ayasExecutorDrainNext({ ...base, summary: done, ok: false }), false, "assert.equal(ayasExecutorDrainNext({ ...base, summary: done, ok: false }), false)");
    assert.equal(ayasExecutorDrainNext({ ...base, summary: done, repoClean: false }), false, "assert.equal(ayasExecutorDrainNext({ ...base, summary: done, repoClean: false }), false)");
    assert.equal(ayasExecutorDrainNext({ ...base, summary: done, extraRuns: AYAS_EXECUTOR_DRAIN_MAX_EXTRA_RUNS }), false, "assert.equal(ayasExecutorDrainNext({ ...base, summary: done, extraRuns: AYAS_EXECUTOR_DRAIN_MAX_EXTRA_RUNS }), false)");
    assert.equal(ayasExecutorDrainNext({ ...base, summary: done, elapsedMs: AYAS_EXECUTOR_DRAIN_BUDGET_MS }), false, "assert.equal(ayasExecutorDrainNext({ ...base, summary: done, elapsedMs: AYAS_EXECUTOR_DRAIN_BUDGET_MS }), false)");
  });

  await scenario("the observer asks the drain after its executor run and still spawns the executor as a separate process", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "scripts", "ayas-autonomy-daemon.ts"), "utf8");
    assert.match(src, /ayasExecutorDrainNext\(\{ ok: updates\.ok, summary: updates\.summary/);
    assert.match(src, /updates = runAyasUpdateExecutor\(\);/);
    assert.match(src, /repoClean: git\(\["status", "--porcelain"\]\)\.length === 0/);
  });

  console.log(`AYAS executor drain smoke: PASS (${count} scenarios)`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
