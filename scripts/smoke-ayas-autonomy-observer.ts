import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createAyasAutonomyObserver } from "../src/lib/brain/autonomy/AyasAutonomyObserver";
import { readAyasApprovalInboxProposals, AyasApprovalInboxReaderError } from "../src/lib/brain/autonomy/AyasApprovalInboxReader";
import { loadAyasApprovalInboxView } from "../src/lib/brain/autonomy/AyasApprovalInboxView";

let count = 0;
function scenario(name: string, fn: () => void | Promise<void>) { return Promise.resolve(fn()).then(() => { count += 1; if (process.env.SMOKE_TRACE === "1") console.log(`PASS ${count}: ${name}`); }); }
function root() { return fs.mkdtempSync(path.join(os.tmpdir(), "ayas-observer-")); }
function read(relPath: string): string { return fs.readFileSync(path.join(process.cwd(), relPath), "utf8"); }

async function main() {
  await scenario("normal observation reaches OBSERVING", () => {
    const observer = createAyasAutonomyObserver({ now: () => "2026-09-15T12:00:00.000Z" });
    assert.equal(observer.state.phase, "STARTING", "assert.equal(observer.state.phase, \"STARTING\")");
    observer.observe({ now: "2026-09-15T12:00:00.000Z", branch: "wip/test", head: "abc", repoClean: true, graphifyFresh: true, machineAction: "ALLOW", gaps: [] });
    assert.equal(observer.state.phase, "OBSERVING", "assert.equal(observer.state.phase, \"OBSERVING\")");
  });

  await scenario("machine health PAUSE pauses the observer", () => {
    const observer = createAyasAutonomyObserver();
    observer.observe({ now: "2026-09-15T12:00:00.000Z", branch: "wip/test", head: "abc", repoClean: true, graphifyFresh: true, machineAction: "PAUSE", gaps: [] });
    assert.equal(observer.state.phase, "PAUSED_MACHINE_HEALTH", "assert.equal(observer.state.phase, \"PAUSED_MACHINE_HEALTH\")");
    assert.match(observer.state.lastError ?? "", /PAUSE/);
  });

  await scenario("machine health STOP OWN WORKLOAD pauses the observer", () => {
    const observer = createAyasAutonomyObserver();
    observer.observe({ now: "2026-09-15T12:00:00.000Z", branch: "wip/test", head: "abc", repoClean: true, graphifyFresh: true, machineAction: "STOP OWN WORKLOAD", gaps: [] });
    assert.equal(observer.state.phase, "PAUSED_MACHINE_HEALTH", "assert.equal(observer.state.phase, \"PAUSED_MACHINE_HEALTH\")");
    assert.match(observer.state.lastError ?? "", /STOP OWN WORKLOAD/);
  });

  await scenario("dirty repo pauses the observer", () => {
    const observer = createAyasAutonomyObserver();
    observer.observe({ now: "2026-09-15T12:00:00.000Z", branch: "wip/test", head: "abc", repoClean: false, graphifyFresh: true, machineAction: "ALLOW", gaps: [] });
    assert.equal(observer.state.phase, "PAUSED_DIRTY_REPO", "assert.equal(observer.state.phase, \"PAUSED_DIRTY_REPO\")");
  });

  await scenario("observer state survives restart via an isolated state file", () => {
    const workspace = root();
    const stateFile = path.join(workspace, "observer-state.json");
    const first = createAyasAutonomyObserver({ stateFile, now: () => "2026-09-15T12:00:00.000Z" });
    first.observe({ now: "2026-09-15T12:00:00.000Z", branch: "wip/test", head: "abc", repoClean: true, graphifyFresh: true, machineAction: "ALLOW", gaps: [] });
    const second = createAyasAutonomyObserver({ stateFile });
    assert.equal(second.state.phase, "OBSERVING", "assert.equal(second.state.phase, \"OBSERVING\")");
  });

  await scenario("observation HEAD/branch/Graphify binding is persisted and survives restart", () => {
    const workspace = root();
    const stateFile = path.join(workspace, "observer-state.json");
    const first = createAyasAutonomyObserver({ stateFile, now: () => "2026-09-15T12:00:00.000Z" });
    first.observe({ now: "2026-09-15T12:00:00.000Z", branch: "wip/test", head: "abc123", repoClean: true, graphifyFresh: true, machineAction: "ALLOW", gaps: [] });
    const persisted = JSON.parse(fs.readFileSync(stateFile, "utf8")) as Record<string, unknown>;
    assert.equal(persisted.lastObservationHead, "abc123", "assert.equal(persisted.lastObservationHead, \"abc123\")");
    assert.equal(persisted.lastObservationBranch, "wip/test", "assert.equal(persisted.lastObservationBranch, \"wip/test\")");
    assert.equal(persisted.lastObservationGraphifyFresh, true, "assert.equal(persisted.lastObservationGraphifyFresh, true)");
    const second = createAyasAutonomyObserver({ stateFile });
    assert.equal(second.state.lastObservationHead, "abc123", "assert.equal(second.state.lastObservationHead, \"abc123\")");
  });

  await scenario("paused observations still record the HEAD they saw", () => {
    const observer = createAyasAutonomyObserver();
    observer.observe({ now: "2026-09-15T12:00:00.000Z", branch: "wip/test", head: "def456", repoClean: false, graphifyFresh: false, machineAction: "ALLOW", gaps: [] });
    assert.equal(observer.state.phase, "PAUSED_DIRTY_REPO", "assert.equal(observer.state.phase, \"PAUSED_DIRTY_REPO\")");
    assert.equal(observer.state.lastObservationHead, "def456", "assert.equal(observer.state.lastObservationHead, \"def456\")");
    assert.equal(observer.state.lastObservationGraphifyFresh, false, "assert.equal(observer.state.lastObservationGraphifyFresh, false)");
    observer.observe({ now: "2026-09-15T12:05:00.000Z", branch: "wip/test", head: "fed789", repoClean: true, graphifyFresh: true, machineAction: "PAUSE", gaps: [] });
    assert.equal(observer.state.phase, "PAUSED_MACHINE_HEALTH", "assert.equal(observer.state.phase, \"PAUSED_MACHINE_HEALTH\")");
    assert.equal(observer.state.lastObservationHead, "fed789", "assert.equal(observer.state.lastObservationHead, \"fed789\")");
  });

  await scenario("a state file written before the HEAD binding existed still loads", () => {
    const workspace = root();
    const stateFile = path.join(workspace, "observer-state.json");
    fs.writeFileSync(stateFile, JSON.stringify({ schemaVersion: "1", phase: "OBSERVING", updatedAt: "2026-09-15T12:00:00.000Z", heartbeatCount: 7, lastObservationAt: "2026-09-15T12:00:00.000Z" }));
    const observer = createAyasAutonomyObserver({ stateFile });
    assert.equal(observer.state.heartbeatCount, 7, "assert.equal(observer.state.heartbeatCount, 7)");
    assert.equal(observer.state.lastObservationHead, undefined, "assert.equal(observer.state.lastObservationHead, undefined)");
    observer.observe({ now: "2026-09-15T12:05:00.000Z", branch: "wip/test", head: "abc123", repoClean: true, graphifyFresh: true, machineAction: "ALLOW", gaps: [] });
    assert.equal(observer.state.heartbeatCount, 8, "assert.equal(observer.state.heartbeatCount, 8)");
    assert.equal(observer.state.lastObservationHead, "abc123", "assert.equal(observer.state.lastObservationHead, \"abc123\")");
  });

  await scenario("corrupt observer state file fails loudly", () => {
    const workspace = root();
    const stateFile = path.join(workspace, "observer-state.json");
    fs.writeFileSync(stateFile, "not json");
    assert.throws(() => createAyasAutonomyObserver({ stateFile }));
  });

  await scenario("observer module has no import of the execution gate, approval store, or any mutation API", () => {
    const src = read("src/lib/brain/autonomy/AyasAutonomyObserver.ts");
    assert.doesNotMatch(src, /AyasExecutionGateStore|AyasApprovalInboxStore|consumeApproval|executeApproved|createProposal|\bdiscover\s*\(|\bdecide\s*\(/);
  });

  await scenario("observer factory exposes no discover/decide/executeApproved/inbox surface", () => {
    const observer = createAyasAutonomyObserver() as unknown as Record<string, unknown>;
    for (const key of ["discover", "decide", "executeApproved", "inbox", "transition"]) {
      assert.equal(key in observer, false, `observer must not expose "${key}"`);
    }
  });

  await scenario("runner imports only the observer module — no daemon, no approval store, no execution gate", () => {
    const src = read("scripts/ayas-autonomy-daemon.ts");
    assert.doesNotMatch(src, /AyasAutonomyDaemon\b|AyasApprovalInboxStore|AyasExecutionGateStore|approval-inbox/);
    assert.match(src, /createAyasAutonomyObserver/);
  });

  await scenario("runner never calls discover(), decide(), or executeApproved()", () => {
    const src = read("scripts/ayas-autonomy-daemon.ts");
    assert.doesNotMatch(src, /\.discover\s*\(|\.decide\s*\(|\.executeApproved\s*\(/);
  });

  await scenario("runner cannot write production/pipeline state", () => {
    const src = read("scripts/ayas-autonomy-daemon.ts");
    assert.doesNotMatch(src, /git\s+(add|commit|push)|production:acceptance:(execute|resume)|writeFileSync\([^)]*data[\\/]projects/i);
  });

  await scenario("continuous observer dispatches only the isolated hourly category-study command behind health, clean-tree and fresh-Graphify gates", () => {
    const src = read("scripts/ayas-autonomy-daemon.ts");
    assert.ok(src.includes('path.join(root, "scripts", "v3", "gelisim.ts")'), "assert.ok(src.includes('path.join(root, \"scripts\", \"v3\", \"gelisim.ts\")'))");
    assert.ok(src.includes('script, "kategori-izle"'), "assert.ok(src.includes('script, \"kategori-izle\"'))");
    assert.ok(src.includes("if (!gate.continuous)"), "assert.ok(src.includes(\"if (!gate.continuous)\"))");
    assert.ok(src.includes('gate.machineAction !== "ALLOW"'), "assert.ok(src.includes('gate.machineAction !== \"ALLOW\"'))");
    assert.ok(src.includes('git(["status", "--porcelain"])'), "assert.ok(src.includes('git([\"status\", \"--porcelain\"])'))");
    assert.ok(src.includes("graphifyFresh(currentHead)"), "assert.ok(src.includes(\"graphifyFresh(currentHead)\"))");
    assert.ok(src.includes("const CATEGORY_STUDY_CHECK_MS = 5 * 60_000"), "the observer cheaply rechecks after a new order or owner setting change");
    assert.ok(!src.includes('path.join(root, "scripts", "v3", "yapim.ts")'), "never starts the video-production watcher");
    const study = read("scripts/v3/gelisim.ts");
    assert.ok(study.includes('if (process.env.ATOLYE_V3_GELISIM === "0")'), "the child's owner opt-out is enforced after V3 settings load");
  });

  await scenario("/brain legacy approval panel delegates to the single Gelişim Merkezi implementation", () => {
    const src = read("src/components/brain/AyasApprovalInboxPanel.tsx");
    assert.match(src, /<AyasDevelopmentCenter inbox=\{inbox\}/);
    assert.doesNotMatch(src, />ONAYLA</);
  });

  await scenario("no Stage 7A file references the execution gate — it cannot be reached from this sprint's code", () => {
    const files = [
      "src/lib/brain/autonomy/AyasAutonomyObserver.ts",
      "scripts/ayas-autonomy-daemon.ts",
      "src/components/brain/AyasApprovalInboxPanel.tsx",
      "src/components/brain/BrainCoreConsole.tsx",
      "app/brain/page.tsx",
    ];
    for (const file of files) {
      assert.doesNotMatch(read(file), /AyasExecutionGateStore/, `${file} must not reference the execution gate`);
    }
  });

  await scenario("missing inbox file returns a safe empty/display state", () => {
    const workspace = root();
    assert.deepEqual(readAyasApprovalInboxProposals({ rootDir: workspace }), [], "assert.deepEqual(readAyasApprovalInboxProposals({ rootDir: workspace }), [])");
  });

  await scenario("corrupt inbox JSON fails loudly at the reader boundary (not silently reinterpreted)", () => {
    const workspace = root();
    fs.mkdirSync(path.join(workspace, "autonomy"), { recursive: true });
    fs.writeFileSync(path.join(workspace, "autonomy", "approval-inbox.json"), "not json");
    assert.throws(() => readAyasApprovalInboxProposals({ rootDir: workspace }), AyasApprovalInboxReaderError);
  });

  await scenario("wrong-schema inbox JSON fails loudly at the reader boundary", () => {
    const workspace = root();
    fs.mkdirSync(path.join(workspace, "autonomy"), { recursive: true });
    fs.writeFileSync(path.join(workspace, "autonomy", "approval-inbox.json"), JSON.stringify({ schemaVersion: "99", proposals: [] }));
    assert.throws(() => readAyasApprovalInboxProposals({ rootDir: workspace }), AyasApprovalInboxReaderError);
  });

  await scenario("loadAyasApprovalInboxView degrades to disconnected (never throws) on a corrupt real-path inbox file", () => {
    const workspace = root();
    const cwd = process.cwd();
    fs.mkdirSync(path.join(workspace, "data", "brain", "autonomy"), { recursive: true });
    fs.writeFileSync(path.join(workspace, "data", "brain", "autonomy", "approval-inbox.json"), "not json");
    process.chdir(workspace);
    try {
      const view = loadAyasApprovalInboxView();
      assert.equal(view.connected, false, "assert.equal(view.connected, false)");
      assert.deepEqual(view.pending, [], "assert.deepEqual(view.pending, [])");
      assert.ok(view.error, "assert.ok(view.error)");
    } finally {
      process.chdir(cwd);
    }
  });

  await scenario("read-only inbox reader and view import no Store/Daemon/Gate module", () => {
    for (const file of ["src/lib/brain/autonomy/AyasApprovalInboxReader.ts", "src/lib/brain/autonomy/AyasApprovalInboxView.ts"]) {
      assert.doesNotMatch(read(file), /AyasApprovalInboxStore|AyasAutonomyDaemon|AyasExecutionGateStore|consumeApproval|createProposal|\.decide\s*\(|executeApproved|authorizationId/, `${file} must stay authority-free`);
    }
  });

  await scenario("read-only inbox reader exposes no mutating API", () => {
    const src = read("src/lib/brain/autonomy/AyasApprovalInboxReader.ts");
    assert.doesNotMatch(src, /export function (createProposal|decide|consumeApproval|recordResult|save)\b/);
  });

  await scenario("app/brain/observerActions.ts imports no Package B module and is the sole source of refreshAyasApprovalInbox for the UI", () => {
    const src = read("app/brain/observerActions.ts");
    assert.doesNotMatch(src, /AyasApprovalInboxStore|decideAyasApproval|\bfrom\s+"\.\/actions"/);
    assert.match(src, /refreshAyasApprovalInbox/);
  });

  await scenario("/brain delegates to AyasConsolePage, whose inbox refresh comes from observerActions independently of the decision actions", () => {
    const page = read("app/brain/page.tsx");
    assert.match(page, /import\s+\{\s*AyasConsolePage\s*\}\s+from\s+"@\/components\/brain\/AyasConsolePage"/);
    assert.match(page, /<AyasConsolePage\b/);
    const src = read("src/components/brain/AyasConsolePage.tsx");
    const observerImport = src.match(/import\s*\{([^}]+)\}\s*from\s*"\.\.\/\.\.\/\.\.\/app\/brain\/observerActions"/);
    assert.ok(observerImport, "console must import the read-only observer actions");
    assert.match(observerImport[1], /\brefreshAyasApprovalInbox\b/);
    assert.match(src, /refreshApprovalInbox=\{refreshAyasApprovalInbox\}/);
    const actionsImport = src.match(/import\s*\{([^}]+)\}\s*from\s*"\.\.\/\.\.\/\.\.\/app\/brain\/actions"/);
    assert.ok(actionsImport, "separate decision action wiring must remain present");
    assert.doesNotMatch(actionsImport[1], /\brefreshAyasApprovalInbox\b/);
  });

  await scenario("the observer runner and observer module remain unreachable from authorization/execution APIs", () => {
    const files = [
      "src/lib/brain/autonomy/AyasAutonomyObserver.ts",
      "src/lib/brain/autonomy/AyasApprovalInboxReader.ts",
      "src/lib/brain/autonomy/AyasApprovalInboxView.ts",
      "app/brain/observerActions.ts",
      "scripts/ayas-autonomy-daemon.ts",
    ];
    for (const file of files) {
      assert.doesNotMatch(read(file), /consumeApproval|createProposal|authorizationId|AyasExecutionGateStore/, `${file} must not reach authorization/execution APIs`);
    }
  });

  console.log(`AYAS autonomy observer smoke: PASS (${count} scenarios)`);
  console.log(JSON.stringify({ status: "PASS", suite: "ayas-autonomy-observer", scenarios: count }));
}
main().catch((error) => { console.error("AYAS autonomy observer smoke FAILED:", error); process.exitCode = 1; });
