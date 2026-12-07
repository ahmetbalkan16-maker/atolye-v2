import fs from "node:fs";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { bindAyasConstitutionRun, readAyasOwnerConstitution } from "../src/lib/ayas/governance/AyasOwnerConstitutionReader";

import { collectAyasMachineTelemetry } from "../src/lib/ayas/machine/AyasMachineTelemetry";
import { evaluateAyasMachineHealth } from "../src/lib/ayas/machine/AyasMachineHealthGuard";
import { loadBrainConsoleSnapshot } from "../src/lib/brain/ui/BrainConsoleSnapshot";
import { createAyasAutonomyObserver } from "../src/lib/brain/autonomy/AyasAutonomyObserver";
import { acquireAyasObserverLock, releaseAyasObserverLock } from "../src/lib/brain/autonomy/AyasObserverSingletonLock";
import { ayasExecutorDrainNext } from "../src/lib/brain/autonomy/AyasExecutorDrain";

const root = process.cwd();
const autonomyDir = path.join(root, "data", "brain", "autonomy");
const lockFile = path.join(autonomyDir, "daemon.lock");
const stateFile = path.join(autonomyDir, "daemon-state.json");
let categoryStudyChild: ChildProcess | undefined;
let categoryStudyNextCheckAt = 0;
const CATEGORY_STUDY_CHECK_MS = 5 * 60_000;

function git(args: readonly string[]): string { return execFileSync("git", [...args], { cwd: root, encoding: "utf8", windowsHide: true }).trim(); }
function graphifyFresh(head: string): boolean {
  try {
    if (!fs.statSync(path.join(root, ".graphify", "graph.json")).isFile()) return false;
    const branch = JSON.parse(fs.readFileSync(path.join(root, ".graphify", "branch.json"), "utf8")) as { readonly lastAnalyzedHead?: unknown; readonly stale?: unknown };
    return branch.lastAnalyzedHead === head && branch.stale === false;
  } catch { return false; }
}

// M16 — the discovery/staleness companion runs as an arm's-length child
// process (the same pattern already used above for `git`), NEVER an
// in-process import: this file's own module graph stays free of every
// approval/execution authority surface — a separately tested invariant
// (see smoke-ayas-observer-autostart.ts) — regardless of what the spawned
// script does internally. A failure here never crashes the observer's own
// tick — it is folded into `gaps` exactly like the existing
// loadBrainConsoleSnapshot() failure path below.
function runAyasDiscoveryDaemon(nextExpectedAt?: string): { readonly ok: boolean; readonly summary: string } {
  const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
  const script = path.join(root, "scripts", "ayas-discovery-daemon.ts");
  try {
    // M17 — bumped from 60_000: sandboxed novel-patch discovery (git worktree
    // create + apply + a project-wide `tsc --noEmit` + the generated smoke
    // test itself) can legitimately take longer than the old static-only
    // discovery step did. Still well inside one 300_000ms tick interval, so
    // a slow discovery step can never overlap the next tick.
    const stdout = execFileSync(process.execPath, [tsxCli, script, ...(nextExpectedAt ? ["--next-expected-at", nextExpectedAt] : [])], { cwd: root, encoding: "utf8", windowsHide: true, timeout: 240_000, maxBuffer: 2_000_000, stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, summary: stdout.trim() };
  } catch (error) {
    return { ok: false, summary: error instanceof Error ? error.message : String(error) };
  }
}

// Stage 15B — the durable task recovery sweep, owner-approved on 2026-10-01.
// Same arm's-length child process as the discovery step above: this file
// imports nothing from the durable task runtime. The script runs one
// read-only activity (the Graphify state of the current HEAD) and never
// starts a side effect. A failure is folded into `gaps`; it cannot stop the tick.
function runDurableTaskRecovery(): { readonly ok: boolean; readonly summary: string; readonly needsReview: number } {
  const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
  const script = path.join(root, "scripts", "ayas-durable-task-recovery.ts");
  try {
    // Longer than the step's own 120_000ms bound, so the step's timeout decides, not this one.
    const stdout = execFileSync(process.execPath, [tsxCli, script, "--apply", "--enqueue-head-check"], { cwd: root, encoding: "utf8", windowsHide: true, timeout: 150_000, maxBuffer: 2_000_000, stdio: ["ignore", "pipe", "pipe"] });
    const { report } = JSON.parse(stdout) as { readonly report: { readonly result: string; readonly activityCalls: number; readonly outcomes: Readonly<Record<string, number>>; readonly needsReview: readonly string[] } };
    return { ok: true, summary: JSON.stringify({ result: report.result, activityCalls: report.activityCalls, outcomes: report.outcomes }), needsReview: report.needsReview.length };
  } catch (error) {
    return { ok: false, summary: error instanceof Error ? error.message : String(error), needsReview: 0 };
  }
}

// Owner decisions 2026-10-15 — the update executor: the third arm's-length
// child. It does at most one owner-approved update job (a trial in a separate
// worktree) and exits at once when there is none. Loaded with .env.local
// because an owner approval counts only when its seal verifies under the
// access key; this file itself still imports nothing approval-related.
function runAyasUpdateExecutor(): { readonly ok: boolean; readonly summary: string } {
  const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
  const script = path.join(root, "scripts", "ayas-update-executor.ts");
  try {
    // A trial (npm ci, tsc, lint, build, smokes twice) is long; the executor bounds each step itself.
    const stdout = execFileSync(process.execPath, ["--env-file-if-exists=.env.local", tsxCli, script], { cwd: root, encoding: "utf8", windowsHide: true, timeout: 90 * 60_000, maxBuffer: 2_000_000, stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, summary: stdout.trim().split(/\r?\n/).at(-1) ?? "" };
  } catch (error) {
    return { ok: false, summary: error instanceof Error ? error.message : String(error) };
  }
}

// Owner 2026-11-26 — the security brain ("Bekçi"): the fourth arm's-length child. Read-only measurements of this
// machine; it decides itself which checks are due (most ticks it exits at once with NOT_DUE). Loaded with
// .env.local only to know the passcode's length and the gate mode, never to print or send it.
function runAyasSecurityWatch(): { readonly ok: boolean; readonly summary: string } {
  const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
  const script = path.join(root, "scripts", "ayas-security-watch.ts");
  try {
    const stdout = execFileSync(process.execPath, ["--env-file-if-exists=.env.local", tsxCli, script], { cwd: root, encoding: "utf8", windowsHide: true, timeout: 240_000, maxBuffer: 2_000_000, stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, summary: stdout.trim().split(/\r?\n/).at(-1) ?? "" };
  } catch (error) {
    return { ok: false, summary: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The owner asked for one verified video per category each hour. Dispatch only the isolated study command; never start
 * the production watcher (`yapim.ts izle`), which also polls video generation and publishing orders.
 */
function dispatchV3CategoryStudy(gate: { readonly continuous: boolean; readonly activityAllowed: boolean; readonly machineAction: string }): string {
  if (!gate.continuous) return "SKIPPED_NOT_CONTINUOUS";
  if (!gate.activityAllowed) return "SKIPPED_GOVERNANCE_OR_UPDATE";
  if (gate.machineAction !== "ALLOW") return "SKIPPED_MACHINE_HEALTH";
  if (categoryStudyChild) return "ALREADY_RUNNING";
  if (Date.now() < categoryStudyNextCheckAt) return "SKIPPED_NOT_DUE";
  try {
    const currentHead = git(["rev-parse", "HEAD"]);
    if (git(["status", "--porcelain"]).length !== 0) return "SKIPPED_DIRTY_TREE";
    if (!graphifyFresh(currentHead)) return "SKIPPED_STALE_GRAPHIFY";
    const configured = process.env.ATOLYE_V3_GELISIM ?? (() => {
      try {
        return fs.readFileSync(path.join(root, ".env.v3.local"), "utf8").split(/\r?\n/).find((line) => line.trim().startsWith("ATOLYE_V3_GELISIM="))?.split("=").slice(1).join("=").trim().replace(/^["']|["']$/g, "");
      } catch { return undefined; }
    })();
    if (configured === "0") {
      categoryStudyNextCheckAt = Date.now() + CATEGORY_STUDY_CHECK_MS;
      return "SKIPPED_OWNER_DISABLED";
    }
    const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
    const script = path.join(root, "scripts", "v3", "gelisim.ts");
    const child = spawn(process.execPath, ["--env-file-if-exists=.env.local", tsxCli, script, "kategori-izle"], { cwd: root, windowsHide: true, stdio: "ignore" });
    categoryStudyChild = child;
    categoryStudyNextCheckAt = Date.now() + CATEGORY_STUDY_CHECK_MS;
    child.once("exit", (code) => {
      if (categoryStudyChild === child) categoryStudyChild = undefined;
      if (code !== 0) {
        categoryStudyNextCheckAt = Date.now() + 5 * 60_000;
        console.log(JSON.stringify({ status: "CATEGORY_STUDY_FAILED", exitCode: code }));
      }
    });
    child.once("error", () => {
      if (categoryStudyChild === child) categoryStudyChild = undefined;
      categoryStudyNextCheckAt = Date.now() + 5 * 60_000;
      console.log(JSON.stringify({ status: "CATEGORY_STUDY_FAILED", reason: "SPAWN_ERROR" }));
    });
    return "DISPATCHED_CATEGORY_ONLY_CHILD";
  } catch {
    return "CATEGORY_STUDY_DISPATCH_FAILED";
  }
}

// Owner decisions 2026-10-15 — after an owner-approved update committed a new
// package-lock.json, the update executor leaves this marker. The tree's
// node_modules can be replaced only while no process of this tree holds it,
// i.e. between two launches, so the continuous observer exits with this code
// and its wrapper (ayas-autonomy-daemon.ps1, which alone sets
// AYAS_OBSERVER_SYNC_RESTART=1) syncs before launching again. A marker older
// than this process means the wrapper could not sync at this launch (the tree
// was in use); that is asked again at most hourly. Read with fs only.
const SYNC_RESTART_EXIT_CODE = 75;
const SYNC_RETRY_MS = 60 * 60_000;
const syncMarker = path.join(root, "data", "brain", "self-improvement", "update-trials", "canonical-sync-required.json");
function dependencySyncRestartDue(startedAtMs: number): boolean {
  if (process.env.AYAS_OBSERVER_SYNC_RESTART !== "1") return false;
  let markedAtMs: number;
  try { markedAtMs = fs.statSync(syncMarker).mtimeMs; } catch { return false; }
  return markedAtMs > startedAtMs || Date.now() - startedAtMs >= SYNC_RETRY_MS;
}

async function tick(observer: ReturnType<typeof createAyasAutonomyObserver>, intervalMs: number, continuous: boolean, constitution: ReturnType<typeof bindAyasConstitutionRun>): Promise<{ readonly observation: { readonly machineAction: string }; readonly activityAllowed: boolean }> {
  const now = new Date().toISOString();
  const telemetry = await collectAyasMachineTelemetry({ cwd: root, now: () => now });
  const policy = readAyasOwnerConstitution(root);
  const health = evaluateAyasMachineHealth(telemetry, { stage: "video", ownedActive: false }, policy.state === "ACTIVE" ? policy.policy.rules.maxRamAdmissionPercent : policy.state === "MISSING" ? 90 : NaN);
  const head = git(["rev-parse", "HEAD"]);
  const observation = { now, branch: git(["branch", "--show-current"]), head, repoClean: git(["status", "--porcelain"]).length === 0, graphifyFresh: graphifyFresh(head), machineAction: health.action, gaps: [] as string[] };
  try {
    const snapshot = await loadBrainConsoleSnapshot();
    observation.gaps.push(...snapshot.errors.slice(0, 8));
    if (snapshot.tasks.pendingApproval > 0) observation.gaps.push(`${snapshot.tasks.pendingApproval} task(s) await operator approval`);
  } catch (error) { observation.gaps.push(error instanceof Error ? error.message : String(error)); }
  observer.observe(observation);
  const constitutionRefusal = constitution.refusal();
  if (constitutionRefusal) {
    console.log(JSON.stringify({ status: "CONSTITUTION_HOLD", code: constitutionRefusal, constitution: constitution.evidence, machineAction: observation.machineAction }));
    return { observation, activityAllowed: false }; // observation/cleanup remain available; no new discovery or activity dispatch
  }
  const nextExpectedAt = continuous ? new Date(Date.parse(now) + intervalMs).toISOString() : undefined;
  const discovery = runAyasDiscoveryDaemon(nextExpectedAt);
  if (!discovery.ok) observation.gaps.push(`discovery daemon failed: ${discovery.summary}`);
  const durableTasks = observation.machineAction === "ALLOW" || observation.machineAction === "THROTTLE" ? runDurableTaskRecovery() : { ok: true, summary: "SKIPPED_MACHINE_HEALTH", needsReview: 0 };
  if (!durableTasks.ok) observation.gaps.push(`durable task recovery failed: ${durableTasks.summary}`);
  if (durableTasks.needsReview > 0) observation.gaps.push(`${durableTasks.needsReview} durable task(s) need review`);
  let updates = observation.machineAction === "ALLOW" && observation.repoClean ? runAyasUpdateExecutor() : { ok: true, summary: observation.repoClean ? "SKIPPED_MACHINE_HEALTH" : "SKIPPED_DIRTY_TREE" };
  // Owner 2026-12-07: after a run that finished one code-lane item, the next ready one follows in this tick
  // (AyasExecutorDrain); every run is the same separate executor process with all of its own gates.
  const drainStartedAt = Date.now();
  for (let extraRuns = 0; ayasExecutorDrainNext({ ok: updates.ok, summary: updates.summary, extraRuns, elapsedMs: Date.now() - drainStartedAt, repoClean: git(["status", "--porcelain"]).length === 0 }); extraRuns++) {
    console.log(JSON.stringify({ status: "UPDATE_EXECUTOR_DRAIN", run: extraRuns + 2, previous: updates.summary.slice(0, 200) }));
    updates = runAyasUpdateExecutor();
  }
  if (!updates.ok) observation.gaps.push(`update executor failed: ${updates.summary}`);
  console.log(JSON.stringify({ status: "OBSERVED", phase: observer.state.phase, branch: observation.branch, head: observation.head, repoClean: observation.repoClean, graphifyFresh: observation.graphifyFresh, machineAction: observation.machineAction, gaps: observation.gaps.length, discovery: discovery.ok ? discovery.summary : "FAILED", durableTasks: durableTasks.ok ? durableTasks.summary : "FAILED", updates: updates.ok ? updates.summary : "FAILED", constitution: constitution.evidence }));
  return { observation, activityAllowed: updates.ok };
}

async function main(): Promise<void> {
  const continuous = process.argv.includes("--continuous");
  const intervalArg = process.argv.indexOf("--interval-ms");
  const requestedInterval = intervalArg >= 0 ? Number(process.argv[intervalArg + 1] ?? "300000") : 5 * 60_000;
  if (!Number.isFinite(requestedInterval) || requestedInterval <= 0) throw new Error("AYAS_OBSERVER_INTERVAL_INVALID");
  const intervalMs = Math.max(1_000, requestedInterval);
  await acquireAyasObserverLock(autonomyDir, lockFile);
  process.on("exit", () => releaseAyasObserverLock(lockFile));
  const observer = createAyasAutonomyObserver({ stateFile, now: () => new Date().toISOString() });
  const constitution = bindAyasConstitutionRun(root, "AGENT", randomUUID());
  const startedAtMs = Date.now();
  try {
    do {
      const tickResult = await tick(observer, intervalMs, continuous, constitution);
      // Read-only observation, so it runs even under a constitution hold; kept outside `tick` on purpose.
      const security = runAyasSecurityWatch();
      console.log(JSON.stringify({ status: "SECURITY_WATCH", ok: security.ok, summary: security.summary.slice(0, 400) }));
      const categoryStudy = dispatchV3CategoryStudy({ continuous, activityAllowed: tickResult.activityAllowed, machineAction: tickResult.observation.machineAction });
      if (categoryStudy.endsWith("FAILED")) console.log(JSON.stringify({ status: "CATEGORY_STUDY_DISPATCH_FAILED", result: categoryStudy }));
      if (continuous && dependencySyncRestartDue(startedAtMs)) {
        console.log(JSON.stringify({ status: "DEPENDENCY_SYNC_RESTART", marker: syncMarker }));
        process.exitCode = SYNC_RESTART_EXIT_CODE;
        return;
      }
      if (continuous) await new Promise((resolve) => setTimeout(resolve, intervalMs));
    } while (continuous);
    console.log(JSON.stringify({ status: observer.state.phase, stateFile }));
  } finally { releaseAyasObserverLock(lockFile); }
}
main().catch((error) => { console.error("AYAS autonomy daemon FAILED:", error); process.exitCode = 1; });
