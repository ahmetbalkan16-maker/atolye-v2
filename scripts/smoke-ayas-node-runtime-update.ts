import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  activeV3Orders, assertRunnerOutsideInstalledNode, classifyProcesses, commandHas, isGatingPinAt, isUnder, msiName,
  officialNodeExeSha, parseNodeUpdateArgs, parseShasums, pinStateFor, preflightRefusals, requireOwnerApproval,
  restoreManifestAfterFailure, v3WorkRootFrom, validatePlan, verifyShasums,
} from "./ayas-node-runtime-update.mjs";

/**
 * Pure parts of the Node.js runtime updater (scripts/ayas-node-runtime-update.mjs): SHASUMS parsing, winget pin parsing,
 * process classification by ancestry (with the Turkish Ü/İ path of this machine), busy and V3-order refusals, manifest
 * restore idempotence, plan/receipt path containment. Synthetic process tables and a TEMP directory only: no process is
 * listed or stopped, no network, no winget, no MSI, no production state.
 */

const ROOT = "D:\\ÜRETİM\\Atolye\\atolye-v2";
const BUNDLE = "D:\\ÜRETİM\\Atolye\\ayas-live-36526b44";
const NODE = "C:\\Program Files\\nodejs\\node.exe";
const options = {
  selfPid: 9000, nodePrefix: "C:\\Program Files\\nodejs\\", bundleRoot: BUNDLE,
  vbsAccess: `${ROOT}\\scripts\\ayas-access-hidden.vbs`, vbsObserver: `${ROOT}\\scripts\\ayas-observer-hidden.vbs`,
  vbsWatcher: `${ROOT}\\scripts\\atolye-v3-yapim-hidden.vbs`,
};

type Row = { ProcessId: number; ParentProcessId: number; Name: string; ExecutablePath: string | null; CommandLine: string };
const row = (ProcessId: number, ParentProcessId: number, Name: string, CommandLine: string, ExecutablePath: string | null = null): Row =>
  ({ ProcessId, ParentProcessId, Name, ExecutablePath, CommandLine });

/** A machine in its normal idle state: access supervisor + origin, observer + discovery job, V3 watcher chain, the updater itself. */
function idleMachine(): Row[] {
  return [
    row(1, 0, "explorer.exe", "C:\\Windows\\explorer.exe"),
    row(100, 1, "wscript.exe", `"C:\\Windows\\System32\\wscript.exe" //NoLogo "${ROOT}\\scripts\\ayas-access-hidden.vbs"`),
    row(101, 100, "powershell.exe", `powershell.exe -NoProfile -File "${ROOT}\\scripts\\ayas-access-daemon.ps1" -Continuous`),
    row(102, 101, "node.exe", `"${NODE}" "${BUNDLE}\\node_modules\\next\\dist\\bin\\next" start "${BUNDLE}" -p 3000`, NODE),
    row(103, 102, "conhost.exe", "conhost.exe 0x4"),
    row(110, 1, "wscript.exe", `"C:\\Windows\\System32\\wscript.exe" //B //NoLogo "${ROOT}\\scripts\\ayas-observer-hidden.vbs"`),
    row(111, 110, "powershell.exe", `powershell.exe -Command "& '${ROOT}\\scripts\\ayas-autonomy-daemon.ps1' -Continuous"`),
    row(112, 111, "node.exe", `"${NODE}" npx-cli.js tsx scripts/ayas-autonomy-daemon.ts --continuous`, NODE),
    row(113, 112, "node.exe", `"${NODE}" ${ROOT}\\scripts\\ayas-discovery-daemon.ts --next-expected-at 2026-12-03T14:22:17.200Z`, NODE),
    row(120, 1, "wscript.exe", `"C:\\Windows\\System32\\wscript.exe" //B //NoLogo "${ROOT}\\scripts\\atolye-v3-yapim-hidden.vbs"`),
    row(121, 120, "cmd.exe", `cmd.exe /c npx tsx scripts\\v3\\yapim.ts izle >> "D:\\ÜRETİM\\private\\logs\\atolye-v3-yapim.log" 2>&1`),
    row(122, 121, "node.exe", `"${NODE}" npx-cli.js tsx scripts\\v3\\yapim.ts izle`, NODE),
    row(123, 122, "node.exe", `"${NODE}" tsx\\dist\\cli.mjs scripts\\v3\\yapim.ts izle`, NODE),
    row(9000, 8000, "node.exe", "D:\\ÜRETİM\\private\\node-runner\\node.exe scripts\\ayas-node-runtime-update.mjs --apply", "D:\\ÜRETİM\\private\\node-runner\\node.exe"),
    row(8000, 1, "powershell.exe", "powershell.exe"),
  ];
}

let scenarios = 0;
const scenario = (name: string, body: () => void) => { body(); scenarios += 1; console.log(`ok ${name}`); };

scenario("SHASUMS: parse, official node.exe entry, mismatch and missing entry refuse", () => {
  const sums = [
    `${"a".repeat(64)}  node-v26.14.0-x64.msi`,
    `${"b".repeat(64)}  node-v26.14.0-win-x64.zip`,
    `${"c".repeat(64)}  win-x64/node.exe`,
  ].join("\n");
  assert.equal(parseShasums(sums).size, 3);
  assert.equal(officialNodeExeSha(sums), "c".repeat(64));
  assert.equal(verifyShasums(sums, msiName("26.14.0"), "a".repeat(64)), "a".repeat(64));
  assert.throws(() => verifyShasums(sums, msiName("26.14.0"), "d".repeat(64)), /AYAS_NODE_UPDATE_HASH_MISMATCH/);
  assert.throws(() => verifyShasums(sums, "node-v26.14.0-x86.msi", "a".repeat(64)), /SHASUMS_ENTRY_MISSING/);
  assert.throws(() => officialNodeExeSha(`${"a".repeat(64)}  node-v26.14.0-x64.msi`), /SHASUMS_ENTRY_MISSING/);
  assert.throws(() => parseShasums("not a shasums file"), /SHASUMS_UNREADABLE/);
});

scenario("winget pin rows: Gating at a version, Blocking is not Gating, absent and unpinned", () => {
  const gating = "Node.js OpenJS.NodeJS.LTS 26.13.1 winget Gating   26.13.1";
  assert.deepEqual({ ...pinStateFor(gating), line: undefined }, { pinned: true, type: "Gating", version: "26.13.1", line: undefined });
  assert.equal(isGatingPinAt(pinStateFor(gating), "26.13.1"), true);
  assert.equal(isGatingPinAt(pinStateFor(gating), "26.14.0"), false);
  const blocking = "Node.js OpenJS.NodeJS.LTS 26.14.0 winget Blocking";
  assert.equal(pinStateFor(blocking)?.type, "Blocking");
  assert.equal(isGatingPinAt(pinStateFor(blocking), "26.14.0"), false);
  assert.equal(pinStateFor("Name Id Version Source Pin type Pinned version\n------\nOther Vendor.Other 1.0.0 winget Gating 1.0.0"), null);
  assert.equal(pinStateFor("Node.js OpenJS.NodeJS.LTS 26.13.1 winget")?.pinned, false);
});

scenario("idle machine: roots by launcher, descendants by ancestry (Ü/İ path), no refusals, observer stopped first", () => {
  const cls = classifyProcesses(idleMachine(), options);
  assert.deepEqual(cls.roots.access.sort(), [100, 101]);
  assert.deepEqual(cls.roots.observer.sort(), [110, 111]);
  assert.deepEqual(cls.roots.watcher.sort(), [120, 121]);
  assert.ok((cls.members.access as number[]).includes(102), "origin app is the access supervisor's descendant");
  assert.ok((cls.members.observer as number[]).includes(113), "ayas-discovery-daemon under the observer is ours");
  assert.ok((cls.members.watcher as number[]).includes(123));
  assert.deepEqual(cls.watcherWork, []);
  assert.deepEqual(cls.foreign, []);
  assert.deepEqual(cls.selfUnderRoot, []);
  assert.deepEqual(preflightRefusals(cls, []), []);
  assert.deepEqual(cls.killOrder.observer, [110, 111], "wscript before its daemon shell");
  assert.deepEqual(cls.killOrder.rest.slice(0, 2), [120, 121]);
  assert.ok(!cls.killOrder.rest.includes(9000) && !cls.killOrder.observer.includes(9000), "the updater is never a target");
});

scenario("mojibake paths (OEM console) match nothing, the real Ü/İ text does; case and slashes do not matter", () => {
  assert.equal(commandHas(`x "${ROOT}\\scripts\\ayas-access-hidden.vbs"`, options.vbsAccess), true);
  assert.equal(commandHas(`x "${ROOT.replace("Ü", "\uFFFD").replace("İ", "\uFFFD")}\\scripts\\ayas-access-hidden.vbs"`, options.vbsAccess), false);
  assert.equal(commandHas(`"${BUNDLE.replace(/\\/g, "/")}/NODE_MODULES/next"`, `${BUNDLE}\\node_modules\\next`), true);
  const broken = idleMachine().map((item) => ({ ...item, CommandLine: item.CommandLine.replace(/Ü/g, "\uFFFD").replace(/İ/g, "\uFFFD") }));
  const cls = classifyProcesses(broken, options);
  assert.ok(cls.foreign.length > 0 || cls.roots.access.length < 2, "a mangled listing must not look like a clean machine");
});

scenario("V3 work under the watcher, a foreign node, a busy job, a busy live-app child and a started-under-root updater all refuse", () => {
  const withOrder = [...idleMachine(), row(130, 123, "node.exe", `"${NODE}" tsx\\dist\\cli.mjs scripts\\atolye-v3.ts uret --konu Roma`, NODE)];
  const codes = (rows: Row[], orders: unknown[] = []) => preflightRefusals(classifyProcesses(rows, options), orders).map((item: { code: string }) => item.code);
  assert.deepEqual(codes(withOrder), ["AYAS_NODE_UPDATE_V3_WORK_RUNNING"]);
  assert.deepEqual(codes([...idleMachine(), row(131, 8000, "node.exe", `"${NODE}" some-other-tool.js`, NODE)]), ["AYAS_NODE_UPDATE_FOREIGN_PROCESS"]);
  assert.deepEqual(codes([...idleMachine(), row(132, 112, "node.exe", `"${NODE}" tsx scripts/ayas-update-executor.ts`, NODE)]), ["AYAS_NODE_UPDATE_EXECUTOR_BUSY"]);
  assert.deepEqual(codes([...idleMachine(), row(133, 102, "node.exe", `"${NODE}" worker.js`, NODE)]), ["AYAS_NODE_UPDATE_LIVE_APP_JOB_RUNNING"]);
  assert.deepEqual(codes(idleMachine()), [], "a conhost child of the origin is not a job");
  const underRoot = idleMachine().map((item) => (item.ProcessId === 8000 ? { ...item, ParentProcessId: 121 } : item));
  assert.deepEqual(codes(underRoot), ["AYAS_NODE_UPDATE_SELF_UNDER_SUPERVISED_TREE"]);
});

scenario("V3 orders: calisiyor and bekliyor refuse, finished ones do not; work root resolution", () => {
  const orders = [{ id: "a", durum: "teslim" }, { id: "b", durum: "hata" }];
  assert.equal(activeV3Orders(orders).length, 0);
  assert.deepEqual(preflightRefusals(classifyProcesses(idleMachine(), options), orders), []);
  for (const durum of ["calisiyor", "bekliyor"]) {
    const refusals = preflightRefusals(classifyProcesses(idleMachine(), options), [...orders, { id: "c", durum }]);
    assert.deepEqual(refusals.map((item: { code: string }) => item.code), ["AYAS_NODE_UPDATE_V3_ORDER_ACTIVE"]);
  }
  assert.equal(v3WorkRootFrom({}, "", ROOT), path.join(ROOT, "output", "v3"));
  assert.equal(v3WorkRootFrom({}, '# c\nATOLYE_V3_WORK_ROOT="D:\\ÜRETİM\\v3"\n', ROOT), "D:\\ÜRETİM\\v3");
  assert.equal(v3WorkRootFrom({ ATOLYE_V3_WORK_ROOT: "E:\\x" }, "ATOLYE_V3_WORK_ROOT=D:\\y", ROOT), "E:\\x");
});

scenario("manifest restore is idempotent: a second call never loses the manifest", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "node-update-smoke-"));
  try {
    const archive = path.join(temp, "archive");
    fs.mkdirSync(archive);
    const manifest = path.join(temp, "prebuilt-runtime-v1.json");
    assert.equal(restoreManifestAfterFailure(archive, manifest), "no-archive");
    fs.writeFileSync(manifest, "intact");
    assert.equal(restoreManifestAfterFailure(archive, manifest), "no-archive");
    assert.equal(fs.readFileSync(manifest, "utf8"), "intact");
    fs.renameSync(manifest, path.join(archive, "prebuilt-runtime-v1.json.before"));
    fs.writeFileSync(manifest, "new-qualification");
    assert.equal(restoreManifestAfterFailure(archive, manifest), "restored");
    assert.equal(fs.readFileSync(manifest, "utf8"), "intact");
    assert.equal(fs.readFileSync(path.join(archive, "prebuilt-runtime-v1.json.failed"), "utf8"), "new-qualification");
    assert.equal(restoreManifestAfterFailure(archive, manifest), "no-archive");
    assert.equal(fs.readFileSync(manifest, "utf8"), "intact");
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

scenario("runner must live outside C:\\Program Files\\nodejs; receipts and plan paths stay under the private root", () => {
  assert.throws(() => assertRunnerOutsideInstalledNode(NODE), /RUNNER_IS_INSTALLED_NODE/);
  assert.throws(() => assertRunnerOutsideInstalledNode("c:\\program files\\nodejs\\node.exe"), /RUNNER_IS_INSTALLED_NODE/);
  assert.doesNotThrow(() => assertRunnerOutsideInstalledNode("D:\\ÜRETİM\\private\\node-runner\\node.exe"));
  assert.equal(isUnder("D:\\ÜRETİM\\private\\x", "D:\\ÜRETİM\\private"), true);
  assert.equal(isUnder("D:\\ÜRETİM\\private", "D:\\ÜRETİM\\private"), false);
  assert.equal(isUnder("D:\\ÜRETİM\\private\\..\\evil", "D:\\ÜRETİM\\private"), false);
  assert.equal(parseNodeUpdateArgs(["--verify", "--receipts", "D:\\ÜRETİM\\private\\ayas-receipts\\x"]).mode, "verify");
  assert.throws(() => parseNodeUpdateArgs(["--verify", "--receipts", "C:\\Users\\x"]), /must be under/);
  assert.throws(() => parseNodeUpdateArgs(["--verify", "--receipts", "relative"]), /absolute/);
  assert.throws(() => parseNodeUpdateArgs(["--plan"]), /--plan needs --to/);
  const sha = "e".repeat(64);
  const goodPlan = {
    schema: "ayas-node-runtime-update-plan:v1", target: "26.14.0", nodeExe: NODE,
    before: { version: "26.13.1", nodeSha256: sha }, expected: { nodeSha256: sha },
    stageDir: "D:\\ÜRETİM\\private\\ayas-receipts\\p\\stage", archiveDir: "D:\\ÜRETİM\\private\\ayas-receipts\\p\\archive",
    logsDir: "D:\\ÜRETİM\\private\\ayas-receipts\\p\\logs", bundleRoot: BUNDLE,
    artifacts: [{ name: msiName("26.14.0"), sha256: sha }, { name: msiName("26.13.1"), sha256: sha }],
  };
  assert.doesNotThrow(() => validatePlan(goodPlan));
  assert.throws(() => validatePlan({ ...goodPlan, stageDir: "C:\\Users\\x\\stage" }), /PLAN_INVALID/);
  assert.throws(() => validatePlan({ ...goodPlan, artifacts: [{ name: "evil.msi", sha256: sha }, goodPlan.artifacts[1]] }), /PLAN_INVALID/);
});

scenario("owner approval: the latest decision for the exact pair decides, WITHDRAW refuses", () => {
  const decision = (decisionValue: string, decidedAt: string) => ({
    sourceId: "nodejs", installedVersion: "26.13.1", targetVersion: "26.14.0", applyChannel: "OWNER_PINNED_RUNTIME",
    decision: decisionValue, decidedAt, decisionId: `d-${decidedAt}`,
  });
  assert.equal(requireOwnerApproval([decision("APPROVE", "2026-12-01T00:00:00Z")], "26.13.1", "26.14.0").decision, "APPROVE");
  assert.throws(() => requireOwnerApproval([decision("APPROVE", "2026-12-01T00:00:00Z"), decision("WITHDRAW", "2026-12-02T00:00:00Z")], "26.13.1", "26.14.0"), /APPROVAL_REQUIRED/);
  assert.equal(requireOwnerApproval([decision("WITHDRAW", "2026-12-01T00:00:00Z"), decision("APPROVE", "2026-12-02T00:00:00Z")], "26.13.1", "26.14.0").decision, "APPROVE");
  assert.throws(() => requireOwnerApproval([], "26.13.1", "26.14.0"), /APPROVAL_REQUIRED/);
  assert.throws(() => requireOwnerApproval([decision("APPROVE", "2026-12-01T00:00:00Z")], "26.13.1", "26.13.1"), /TARGET_NOT_NEWER/);
});

console.log(`PASS (${scenarios} scenarios)`);
