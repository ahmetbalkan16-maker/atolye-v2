import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * The sanctioned versioned installer + verified rollback path for the hash-pinned Node.js runtime
 * (owner block closed 2026-12-03: "açık kalan blokuda kapat" — until this file existed the
 * OWNER_PINNED_RUNTIME Node.js update had no safe installer/rollback route, so 26.13.1 -> 26.14.0
 * was deliberately not applied).
 *
 * Why every guard exists:
 * - phone access pins node.exe by SHA-256 (ayas-prebuilt-runtime.mjs), so an upgrade must re-qualify
 *   the manifest, and the qualification may only ever differ from the old one in the two node fields;
 * - the access supervisor restarts the live origin by itself, and a running node.exe image locks the
 *   file the MSI replaces, so the supervised trees are quiesced first and restarted only after the
 *   new manifest passes the full check. The updater itself must therefore run from a COPY of node.exe
 *   (D:\ÜRETİM\private\node-runner\node.exe, prepared by --plan), never from C:\Program Files\nodejs;
 * - nothing is stopped while a V3 order is calisiyor/bekliyor, while V3 work runs under the watcher,
 *   while an update executor/trial/publication runs, or while the live app has a busy child job
 *   (mirror of scripts/ayas-publish-live.ps1 Get-BusyChildren);
 * - the winget "Gating" pin that stops a silent upgrade from breaking phone access is removed for the
 *   install and re-added (Gating, exact version) afterwards;
 * - the official node.exe hash comes from nodejs.org SHASUMS256 (`win-x64/node.exe`), the staged MSIs
 *   are hash-checked against it at plan time and again at apply time;
 * - rollback never depends on winget or the network: the target MSI is uninstalled (the older MSI
 *   refuses to install over a newer one: LaunchCondition `NOT WIX_DOWNGRADE_DETECTED`), then the
 *   staged, SHA-256-verified older MSI is installed, the byte-archived manifest is restored and the
 *   route cache (which the running live app regenerates and which breaks --check) is cleared;
 * - any failure after the supervised trees were stopped runs the recovery path (restore manifest,
 *   re-add pin, restart through the Startup shortcuts, or full rollback when node may have changed).
 *
 * Modes (effectful only here, never imported by a mapped surface):
 *   node scripts/ayas-node-runtime-update.mjs --plan --to <version>       (run with the installed node)
 *   <runner>\node.exe scripts/ayas-node-runtime-update.mjs --apply        (runner printed by --plan)
 *   <runner>\node.exe scripts/ayas-node-runtime-update.mjs --rollback
 *   node scripts/ayas-node-runtime-update.mjs --verify
 * Owner approval (latest decision in the update-approvals store for this exact installed->target
 * pair, channel OWNER_PINNED_RUNTIME) is re-read by --plan AND by --apply: a withdrawal between the
 * two refuses the install.
 */

const NODE_EXE = 'C:\\Program Files\\nodejs\\node.exe';
const NODE_PREFIX = 'C:\\Program Files\\nodejs\\';
const WINGET_ID = 'OpenJS.NodeJS.LTS';
const CANONICAL_ROOT = 'D:\\ÜRETİM\\Atolye\\atolye-v2';
const PRODUCTION_ATOLYE = 'D:\\ÜRETİM\\Atolye';
const PRIVATE_ROOT = 'D:\\ÜRETİM\\private';
const RUNNER_DIR = path.win32.join(PRIVATE_ROOT, 'node-runner');
const RUNNER_EXE = path.win32.join(RUNNER_DIR, 'node.exe');
const CHECKER = path.join(CANONICAL_ROOT, 'scripts', 'ayas-prebuilt-runtime.mjs');
const CLOUDFLARED_EXE = 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe';
const TUNNEL_CONFIG = 'D:\\ÜRETİM\\private\\cloudflared\\config.yml';
const ACCESS_STATE_DIR = 'D:\\ÜRETİM\\private\\AtolyeAyasAccess';
const MANIFEST_FILE = path.join(ACCESS_STATE_DIR, 'prebuilt-runtime-v1.json');
const PUBLISHED_FILE = path.join(ACCESS_STATE_DIR, 'published-application-v1.json');
const APPROVALS_FILE = path.join(CANONICAL_ROOT, 'data', 'brain', 'self-improvement', 'update-approvals', 'state.json');
const RECEIPTS_BASE = 'D:\\ÜRETİM\\private\\ayas-receipts';
const DIST_BASE = 'https://nodejs.org/dist';
const GATE_URL = 'https://ayas.atolyeayas.com';
const ORIGIN_GATE = 'http://127.0.0.1:3000';
const VBS_ACCESS = path.join(CANONICAL_ROOT, 'scripts', 'ayas-access-hidden.vbs');
const VBS_OBSERVER = path.join(CANONICAL_ROOT, 'scripts', 'ayas-observer-hidden.vbs');
const VBS_WATCHER = path.join(CANONICAL_ROOT, 'scripts', 'atolye-v3-yapim-hidden.vbs');
const STARTUP_ACCESS = 'AYAS Access Online.lnk';
const STARTUP_OBSERVER = 'AYAS Autonomy Observer.lnk';
const STARTUP_WATCHER = 'Atolye V3 Yapim.lnk';
/** Orphaned (parent gone) node images of this machine's own supervised trees; descendants are classified by ancestry. */
const ORPHAN_OWNED_PATTERNS = ['yapim.ts izle', 'ayas-autonomy-daemon', 'ayas-discovery-daemon'];
/** A live executor/trial/publication job must be gone before anything is quiesced. */
const BUSY_PATTERNS = ['ayas-update-executor', 'ayas-update-trial', 'ayas-publish-live'];
/** The only things the V3 watcher tree may contain while idle (its own launcher chain). */
const WATCHER_IDLE_FRAGMENT = 'yapim.ts izle';
const WATCHER_IDLE_HELPERS = new Set(['conhost.exe', 'esbuild.exe']);
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

class NodeUpdateError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'NodeUpdateError';
    this.code = code;
  }
}

function fail(code, detail) { throw new NodeUpdateError(code, detail); }

function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

/** Windows path containment, case-insensitive the way the file system is (path.win32.relative). */
function isUnder(child, parent) {
  const relative = path.win32.relative(path.win32.resolve(parent), path.win32.resolve(child));
  return relative !== '' && relative !== '..' && !relative.startsWith('..\\') && !path.win32.isAbsolute(relative);
}

/** ASCII-only prefix comparison (never lower-cases a Turkish path: "İ" would grow to two characters). */
function startsWithAsciiIgnoreCase(text, asciiPrefix) {
  return String(text).slice(0, asciiPrefix.length).toLowerCase() === asciiPrefix.toLowerCase();
}

/** Command-line fragment test that survives case and slash differences; upper-casing both sides keeps Ü/İ stable. */
function commandHas(command, fragment) {
  if (!fragment) return false;
  const norm = (value) => String(value || '').replace(/\//g, '\\').toUpperCase();
  return norm(command).includes(norm(fragment));
}

function sha256File(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) fail('AYAS_NODE_UPDATE_ARTIFACT_UNSAFE', file);
  const hash = crypto.createHash('sha256');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    let size;
    while ((size = fs.readSync(fd, buffer, 0, buffer.length, null))) hash.update(buffer.subarray(0, size));
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8' });
    fs.renameSync(temporary, file);
  } finally {
    if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
  }
}

function readJson(file, code) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { fail(code, `${file} (${error instanceof Error ? error.message : String(error)})`); }
}

function compareNodeVersions(a, b) {
  const left = String(a).split('.').map(Number);
  const right = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const l = Number.isFinite(left[i]) ? left[i] : 0;
    const r = Number.isFinite(right[i]) ? right[i] : 0;
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}

function assertTargetNewer(installed, target) {
  if (!VERSION_PATTERN.test(String(target))) fail('AYAS_NODE_UPDATE_ARGUMENT_INVALID', `--to ${target}`);
  if (compareNodeVersions(target, installed) <= 0) fail('AYAS_NODE_UPDATE_TARGET_NOT_NEWER', `${installed} -> ${target}`);
}

/** The latest owner decision for this exact pair decides; WITHDRAW after APPROVE refuses. */
function latestApprovalFor(decisions, installed, target) {
  if (!Array.isArray(decisions)) fail('AYAS_NODE_UPDATE_APPROVALS_UNREADABLE', 'decisions is not an array');
  const matching = decisions.filter((item) => item && item.sourceId === 'nodejs' &&
    item.installedVersion === installed && item.targetVersion === target &&
    item.applyChannel === 'OWNER_PINNED_RUNTIME');
  matching.sort((left, right) => String(left.decidedAt || '').localeCompare(String(right.decidedAt || '')));
  return matching.length ? matching[matching.length - 1] : null;
}

function requireOwnerApproval(decisions, installed, target) {
  assertTargetNewer(installed, target);
  const latest = latestApprovalFor(decisions, installed, target);
  if (!latest) fail('AYAS_NODE_UPDATE_APPROVAL_REQUIRED', `no OWNER_PINNED_RUNTIME decision for ${installed} -> ${target}`);
  if (latest.decision !== 'APPROVE') fail('AYAS_NODE_UPDATE_APPROVAL_REQUIRED', `latest decision is ${latest.decision}`);
  return latest;
}

function parseShasums(text) {
  const table = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^([a-f0-9]{64}) [ *](.+)$/.exec(line.trim());
    if (match) table.set(match[2], match[1]);
  }
  if (table.size === 0) fail('AYAS_NODE_UPDATE_SHASUMS_UNREADABLE', 'no sha256 lines');
  return table;
}

function verifyShasums(shasumsText, fileName, actualSha) {
  const expected = parseShasums(shasumsText).get(fileName);
  if (!expected) fail('AYAS_NODE_UPDATE_SHASUMS_ENTRY_MISSING', fileName);
  if (expected !== actualSha) fail('AYAS_NODE_UPDATE_HASH_MISMATCH', `${fileName}: expected ${expected}, got ${actualSha}`);
  return expected;
}

/** The official node.exe hash of a release: SHASUMS256 carries `win-x64/node.exe` itself, so no archive is needed. */
function officialNodeExeSha(shasumsText) {
  const sha = parseShasums(shasumsText).get('win-x64/node.exe');
  if (!sha) fail('AYAS_NODE_UPDATE_SHASUMS_ENTRY_MISSING', 'win-x64/node.exe');
  return sha;
}

function msiName(version) { return `node-v${version}-x64.msi`; }
function msiPath(stageDir, version) { return path.join(stageDir, msiName(version)); }

function parseNodeUpdateArgs(argv) {
  const options = { mode: null, to: null, receipts: null };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--plan' || token === '--apply' || token === '--rollback' || token === '--verify') {
      if (options.mode) fail('AYAS_NODE_UPDATE_ARGUMENT_INVALID', 'more than one mode');
      options.mode = token.slice(2);
    } else if (token === '--to') {
      options.to = argv[++i];
      if (!options.to) fail('AYAS_NODE_UPDATE_ARGUMENT_INVALID', '--to needs a version');
    } else if (token === '--receipts') {
      options.receipts = argv[++i];
      if (!options.receipts) fail('AYAS_NODE_UPDATE_ARGUMENT_INVALID', '--receipts needs a directory');
    } else {
      fail('AYAS_NODE_UPDATE_ARGUMENT_INVALID', token);
    }
  }
  if (!options.mode) fail('AYAS_NODE_UPDATE_ARGUMENT_INVALID', 'mode required: --plan|--apply|--rollback|--verify');
  if (options.mode === 'plan' && !options.to) fail('AYAS_NODE_UPDATE_ARGUMENT_INVALID', '--plan needs --to <version>');
  if (options.to && !VERSION_PATTERN.test(options.to)) fail('AYAS_NODE_UPDATE_ARGUMENT_INVALID', `--to ${options.to}`);
  if (options.receipts) {
    if (!path.win32.isAbsolute(options.receipts)) fail('AYAS_NODE_UPDATE_ARGUMENT_INVALID', '--receipts must be absolute');
    if (!isUnder(options.receipts, PRIVATE_ROOT)) fail('AYAS_NODE_UPDATE_ARGUMENT_INVALID', `--receipts must be under ${PRIVATE_ROOT}`);
  }
  return options;
}

function receiptsRootFor(target, override) {
  if (override) return path.resolve(override);
  return path.join(RECEIPTS_BASE, `node-runtime-update-${target || 'plan'}`);
}

/** apply/rollback must not run from the node.exe the MSI replaces (an image in use blocks the file swap). */
function assertRunnerOutsideInstalledNode(execPath = process.execPath) {
  if (startsWithAsciiIgnoreCase(execPath, NODE_PREFIX)) {
    fail('AYAS_NODE_UPDATE_RUNNER_IS_INSTALLED_NODE',
      `this process runs from ${execPath}, which the installer replaces. Run --plan first (it copies node.exe to ${RUNNER_EXE}) and start this mode with that copy: ` +
      `& '${RUNNER_EXE}' '${fileURLToPath(import.meta.url)}' --apply`);
  }
}

/** Plan paths come from a user-writable file that later feeds elevated msiexec: they must stay inside the private root. */
function validatePlan(plan) {
  if (!plan || plan.schema !== 'ayas-node-runtime-update-plan:v1') fail('AYAS_NODE_UPDATE_PLAN_REQUIRED', 'run --plan first');
  if (!VERSION_PATTERN.test(String(plan.target)) || !plan.before || !VERSION_PATTERN.test(String(plan.before.version))) {
    fail('AYAS_NODE_UPDATE_PLAN_INVALID', 'versions');
  }
  for (const key of ['stageDir', 'archiveDir', 'logsDir']) {
    if (typeof plan[key] !== 'string' || !isUnder(plan[key], PRIVATE_ROOT)) fail('AYAS_NODE_UPDATE_PLAN_INVALID', `${key} outside ${PRIVATE_ROOT}`);
  }
  if (typeof plan.bundleRoot !== 'string' || !isUnder(plan.bundleRoot, PRODUCTION_ATOLYE)) fail('AYAS_NODE_UPDATE_PLAN_INVALID', 'bundleRoot');
  if (plan.nodeExe !== NODE_EXE) fail('AYAS_NODE_UPDATE_PLAN_INVALID', 'nodeExe');
  const allowed = new Set([msiName(plan.target), msiName(plan.before.version)]);
  if (!Array.isArray(plan.artifacts) || plan.artifacts.length !== 2 ||
      !plan.artifacts.every((item) => allowed.has(item.name) && /^[a-f0-9]{64}$/.test(String(item.sha256)))) {
    fail('AYAS_NODE_UPDATE_PLAN_INVALID', 'artifacts');
  }
  if (!plan.expected || !/^[a-f0-9]{64}$/.test(String(plan.expected.nodeSha256)) || !/^[a-f0-9]{64}$/.test(String(plan.before.nodeSha256))) {
    fail('AYAS_NODE_UPDATE_PLAN_INVALID', 'node hashes');
  }
  return plan;
}

function artifactSha(plan, name) {
  const found = plan.artifacts.find((item) => item.name === name);
  if (!found) fail('AYAS_NODE_UPDATE_ARTIFACT_MISSING', name);
  return found.sha256;
}

/** Mirror of the access daemon's Test-AccessGateResponse (307 + enforced + expected login target). */
function isGateResponse(status, gateHeader, location, routePath) {
  const expectedNext = routePath === '/' ? '%2F' : '%2Fbrain';
  return status === 307 && String(gateHeader || '').toLowerCase() === 'enforced' && location === `/login?next=${expectedNext}`;
}

/** V3 orders the way yapim.ts reads them: <workRoot>/_kutuphane/siparisler/*.json, durum calisiyor|bekliyor. */
function v3WorkRootFrom(env, envFileText, repoRoot) {
  if (env && env.ATOLYE_V3_WORK_ROOT) return env.ATOLYE_V3_WORK_ROOT;
  for (const raw of String(envFileText || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq > 0 && line.slice(0, eq).trim() === 'ATOLYE_V3_WORK_ROOT') {
      const value = line.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
      if (value) return value;
    }
  }
  return path.join(repoRoot, 'output', 'v3');
}

function activeV3Orders(orders) {
  return (Array.isArray(orders) ? orders : []).filter((order) => order && (order.durum === 'calisiyor' || order.durum === 'bekliyor'));
}

function readV3Orders() {
  const envFile = path.join(CANONICAL_ROOT, '.env.v3.local');
  const text = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  const workRoot = v3WorkRootFrom(process.env, text, CANONICAL_ROOT);
  const dir = path.join(workRoot, '_kutuphane', 'siparisler');
  if (!fs.existsSync(dir)) return [];
  const orders = [];
  for (const name of fs.readdirSync(dir).filter((item) => item.endsWith('.json')).sort()) {
    try { orders.push({ id: name, ...JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) }); }
    catch { /* a half-written file is skipped, exactly like listOrders */ }
  }
  return orders;
}

/**
 * Pure classifier. Everything is decided by ancestry, never by whether a path string matched:
 * - roots: the three hidden-launcher wscript trees and their daemon shells (access supervisor, observer, V3 watcher);
 * - descendants of the access or observer root are this machine's own supervised work and die with their root
 *   (the origin app, ayas-discovery-daemon, the autonomy tsx chain...);
 * - descendants of the watcher root other than its idle launcher chain are V3 work (an order, an idle improvement
 *   cycle, a developer job): a refusal, never a kill;
 * - a node.exe of the installed prefix outside every root is an orphan of ours only for the known patterns,
 *   otherwise foreign (a refusal);
 * - the updater itself and its ancestors are never touched; a root among them is a refusal.
 */
function classifyProcesses(processes, options) {
  const byPid = new Map();
  for (const item of processes) byPid.set(Number(item.ProcessId), item);
  const selfChain = new Set();
  for (let pid = options.selfPid, depth = 0; pid && depth < 40 && !selfChain.has(pid); depth += 1) {
    selfChain.add(pid);
    const item = byPid.get(pid);
    pid = item ? Number(item.ParentProcessId) : 0;
  }
  const kindOfRoot = (item) => {
    const name = String(item.Name || '').toLowerCase();
    const command = String(item.CommandLine || '');
    if (name === 'wscript.exe') {
      if (commandHas(command, options.vbsAccess)) return 'access';
      if (commandHas(command, options.vbsObserver)) return 'observer';
      if (commandHas(command, options.vbsWatcher)) return 'watcher';
    }
    if (name === 'powershell.exe') {
      if (command.includes('ayas-access-daemon.ps1')) return 'access';
      if (command.includes('ayas-autonomy-daemon.ps1')) return 'observer';
    }
    if (name === 'cmd.exe' && command.includes(WATCHER_IDLE_FRAGMENT)) return 'watcher';
    return null;
  };
  const rootKinds = new Map();
  for (const item of processes) {
    const pid = Number(item.ProcessId);
    const kind = pid ? kindOfRoot(item) : null;
    if (kind) rootKinds.set(pid, kind);
  }
  const groupOf = (pid) => {
    const seen = new Set();
    for (let current = pid, depth = 0; current && depth < 40 && !seen.has(current); depth += 1) {
      seen.add(current);
      if (rootKinds.has(current)) return rootKinds.get(current);
      const item = byPid.get(current);
      current = item ? Number(item.ParentProcessId) : 0;
    }
    return null;
  };
  const roots = { access: [], observer: [], watcher: [] };
  const members = { access: [], observer: [], watcher: [] };
  const orphans = [];
  const foreign = [];
  const watcherWork = [];
  const selfUnderRoot = [...selfChain].filter((pid) => groupOf(pid));
  for (const item of processes) {
    const pid = Number(item.ProcessId);
    if (!pid || selfChain.has(pid)) continue;
    const name = String(item.Name || '').toLowerCase();
    const command = String(item.CommandLine || '');
    if (rootKinds.has(pid)) { roots[rootKinds.get(pid)].push(pid); continue; }
    const group = groupOf(pid);
    if (group === 'watcher') {
      if (!WATCHER_IDLE_HELPERS.has(name) && !command.includes(WATCHER_IDLE_FRAGMENT)) {
        watcherWork.push({ pid, command: command.slice(0, 300) });
      } else members.watcher.push(pid);
      continue;
    }
    if (group) { members[group].push(pid); continue; }
    const executable = String(item.ExecutablePath || '');
    if (name === 'node.exe' && startsWithAsciiIgnoreCase(executable, options.nodePrefix)) {
      const orphan = ORPHAN_OWNED_PATTERNS.some((fragment) => command.includes(fragment)) ||
        (options.bundleRoot && commandHas(command, `${options.bundleRoot}\\node_modules\\next\\dist\\bin\\next`));
      if (orphan) orphans.push(pid);
      else foreign.push({ pid, command: command.slice(0, 300) });
    }
  }
  const busy = processes
    .filter((item) => !selfChain.has(Number(item.ProcessId)) && BUSY_PATTERNS.some((fragment) => String(item.CommandLine || '').includes(fragment)))
    .map((item) => ({ pid: Number(item.ProcessId), command: String(item.CommandLine || '').slice(0, 300) }));
  const originCli = `${options.bundleRoot}\\node_modules\\next\\dist\\bin\\next`;
  const origins = processes.filter((item) => String(item.Name || '').toLowerCase() === 'node.exe' && commandHas(item.CommandLine, originCli))
    .map((item) => Number(item.ProcessId));
  const liveAppBusy = processes
    .filter((item) => origins.includes(Number(item.ParentProcessId)) && String(item.Name || '').toLowerCase() !== 'conhost.exe')
    .map((item) => ({ pid: Number(item.ProcessId), name: String(item.Name || ''), command: String(item.CommandLine || '').slice(0, 300) }));
  // wscript before its children so a launcher retry loop (60 s) can never respawn a stopped tree.
  const wscriptFirst = (pids) => [...pids].sort((left, right) => {
    const rank = (pid) => (String(byPid.get(pid) && byPid.get(pid).Name).toLowerCase() === 'wscript.exe' ? 0 : 1);
    return rank(left) - rank(right);
  });
  return {
    roots, members, orphans, foreign, watcherWork, busy, liveAppBusy, selfUnderRoot,
    killOrder: {
      observer: wscriptFirst(roots.observer),
      rest: [...wscriptFirst(roots.watcher), ...wscriptFirst(roots.access), ...orphans],
    },
  };
}

/** Everything that forbids stopping the machine's trees right now; empty means quiet. */
function preflightRefusals(classification, orders) {
  const refusals = [];
  const list = (items) => items.map((item) => `${item.pid} ${item.command || item.name || ''}`).join(' | ');
  if (classification.selfUnderRoot.length) refusals.push({ code: 'AYAS_NODE_UPDATE_SELF_UNDER_SUPERVISED_TREE', detail: classification.selfUnderRoot.join(',') });
  const active = activeV3Orders(orders);
  if (active.length) refusals.push({ code: 'AYAS_NODE_UPDATE_V3_ORDER_ACTIVE', detail: active.map((order) => `${order.id || order.konu || '?'}:${order.durum}`).join(', ') });
  if (classification.watcherWork.length) refusals.push({ code: 'AYAS_NODE_UPDATE_V3_WORK_RUNNING', detail: list(classification.watcherWork) });
  if (classification.busy.length) refusals.push({ code: 'AYAS_NODE_UPDATE_EXECUTOR_BUSY', detail: list(classification.busy) });
  if (classification.liveAppBusy.length) refusals.push({ code: 'AYAS_NODE_UPDATE_LIVE_APP_JOB_RUNNING', detail: list(classification.liveAppBusy) });
  if (classification.foreign.length) refusals.push({ code: 'AYAS_NODE_UPDATE_FOREIGN_PROCESS', detail: list(classification.foreign) });
  return refusals;
}

const TRANSIENT_REFUSALS = new Set(['AYAS_NODE_UPDATE_EXECUTOR_BUSY', 'AYAS_NODE_UPDATE_LIVE_APP_JOB_RUNNING']);

function quiesceOptions(bundleRoot) {
  return {
    selfPid: process.pid, nodePrefix: NODE_PREFIX, bundleRoot,
    vbsAccess: VBS_ACCESS, vbsObserver: VBS_OBSERVER, vbsWatcher: VBS_WATCHER,
  };
}

function listProcesses() {
  // UTF-8 console output: the default OEM code page turns Ü/İ of D:\ÜRETİM into U+FFFD and no path fragment would match.
  const command = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; $v=Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine; ConvertTo-Json -InputObject @($v) -Compress';
  const output = execFileSync('powershell.exe', ['-NoProfile', '-Command', command], {
    encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 64 * 1024 * 1024,
  });
  if (!output.trim()) return [];
  const parsed = JSON.parse(output);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function runElevated(filePath, argumentLine, timeoutMs) {
  const command = `$p=Start-Process -FilePath '${filePath.replace(/'/g, "''")}' -ArgumentList '${argumentLine.replace(/'/g, "''")}' -Verb RunAs -Wait -PassThru; exit $p.ExitCode`;
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', command], {
      encoding: 'utf8', windowsHide: true, timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, status: 0, rebootPending: false, output: '' };
  } catch (error) {
    const stderr = String(error.stderr || '');
    const declined = /canceled by the user|operation was canceled|elevation.*denied/i.test(stderr);
    if (error.code === 'ETIMEDOUT' || declined) {
      fail('AYAS_NODE_UPDATE_ELEVATION_REFUSED', declined ? 'UAC declined' : 'elevation timed out');
    }
    const status = typeof error.status === 'number' ? error.status : 1;
    // ERROR_SUCCESS_REBOOT_REQUIRED (3010) and ERROR_SUCCESS_RESTART_REQUIRED (1641) are installs that worked.
    if (status === 3010 || status === 1641) return { ok: true, status, rebootPending: true, output: '' };
    return { ok: false, status, rebootPending: false, output: stderr.slice(-2000) };
  }
}

function runWinget(args, timeoutMs = 300000) {
  try {
    const output = execFileSync('winget', args, { encoding: 'utf8', windowsHide: true, timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, status: 0, output: String(output).slice(-2000) };
  } catch (error) {
    return { ok: false, status: typeof error.status === 'number' ? error.status : 1, output: String(error.stdout || error.stderr || '').slice(-2000) };
  }
}

function pinListText() {
  const result = runWinget(['pin', 'list'], 120000);
  return result.output || '';
}

/** `winget pin list` row: `Node.js OpenJS.NodeJS.LTS 26.13.1 winget Gating 26.13.1` (Gating = pinned to one version). */
function pinStateFor(text) {
  const line = String(text).split(/\r?\n/).find((row) => row.includes(WINGET_ID));
  if (!line) return null;
  const typeMatch = /\b(Gating|Blocking|Pinning)\b/i.exec(line);
  if (!typeMatch) return { pinned: false, type: null, version: null, line };
  const after = line.slice(typeMatch.index + typeMatch[0].length);
  const versionMatch = /(\d+(?:\.\d+)+(?:\.\*)?)/.exec(after);
  const type = typeMatch[1][0].toUpperCase() + typeMatch[1].slice(1).toLowerCase();
  return { pinned: true, type, version: versionMatch ? versionMatch[1] : null, line };
}

function isGatingPinAt(pin, version) {
  return Boolean(pin && pin.pinned && pin.type === 'Gating' && pin.version === version);
}

function ensureGatingPin(version) {
  let pin = pinStateFor(pinListText());
  if (isGatingPinAt(pin, version)) return pin;
  if (pin && pin.pinned) runWinget(['pin', 'remove', '--id', WINGET_ID, '--exact'], 120000);
  const added = runWinget(['pin', 'add', '--id', WINGET_ID, '--exact', '--version', version, '--accept-source-agreements'], 120000);
  pin = pinStateFor(pinListText());
  if (!added.ok || !isGatingPinAt(pin, version)) fail('AYAS_NODE_UPDATE_PIN_ADD_FAILED', JSON.stringify(pin));
  return pin;
}

function installedNodeVersion() {
  const output = execFileSync(NODE_EXE, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const version = String(output).trim().replace(/^v/, '');
  if (!VERSION_PATTERN.test(version)) fail('AYAS_NODE_UPDATE_NODE_VERSION_MISMATCH', output);
  return version;
}

function currentNodeOrNull() {
  try { return { version: installedNodeVersion(), sha: sha256File(NODE_EXE) }; }
  catch { return null; }
}

function resolveBundleRoot() {
  if (!fs.existsSync(PUBLISHED_FILE)) return CANONICAL_ROOT;
  const publication = readJson(PUBLISHED_FILE, 'AYAS_NODE_UPDATE_PUBLICATION_UNREADABLE');
  const application = path.resolve(String(publication.applicationRoot || ''));
  if (publication.schemaVersion !== 1 || !path.isAbsolute(application) || !isUnder(application, PRODUCTION_ATOLYE)) {
    fail('AYAS_NODE_UPDATE_PUBLICATION_INVALID', application);
  }
  return application;
}

async function probeGate(base, routePath) {
  try {
    const response = await fetch(base + routePath, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    return { status: response.status, gate: response.headers.get('x-ayas-access-gate'), location: response.headers.get('location') };
  } catch (error) {
    return { status: 0, gate: null, location: null, error: error instanceof Error ? error.message : String(error) };
  }
}

async function gateHealthy(base) {
  const home = await probeGate(base, '/');
  const brain = await probeGate(base, '/brain');
  return isGateResponse(home.status, home.gate, home.location, '/') &&
    isGateResponse(brain.status, brain.gate, brain.location, '/brain');
}

async function publicGateNote() {
  try { return (await gateHealthy(GATE_URL)) ? 'healthy' : 'unreachable'; }
  catch { return 'unknown'; }
}

function runChecker(mode, bundleRoot) {
  try {
    const output = execFileSync(NODE_EXE, [CHECKER, mode, bundleRoot, MANIFEST_FILE, CLOUDFLARED_EXE, TUNNEL_CONFIG], {
      encoding: 'utf8', windowsHide: true, timeout: 300000, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, status: 0, output: String(output).trim().slice(-2000) };
  } catch (error) {
    return { ok: false, status: typeof error.status === 'number' ? error.status : 1, output: String(error.stderr || error.stdout || '').trim().slice(-2000) };
  }
}

function clearRouteCache(bundleRoot) {
  const cache = path.join(bundleRoot, '.next', 'server', 'route-cache');
  if (!fs.existsSync(cache)) return 'absent';
  const stat = fs.lstatSync(cache);
  if (!stat.isDirectory() || stat.isSymbolicLink()) return 'skipped-unsafe';
  const parkDir = path.join(bundleRoot, '.next', 'cache');
  fs.mkdirSync(parkDir, { recursive: true });
  const parked = path.join(parkDir, `route-cache-cleared-${Date.now()}-${process.pid}`);
  fs.renameSync(cache, parked);
  try { fs.rmSync(parked, { recursive: true, force: true }); }
  catch (error) { fail('AYAS_NODE_UPDATE_ROUTE_CACHE_CLEAR_FAILED', error instanceof Error ? error.message : String(error)); }
  return 'cleared';
}

async function downloadFile(url, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.part`;
  try {
    let response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(180000), redirect: 'follow' });
    } catch (error) {
      fail('AYAS_NODE_UPDATE_DOWNLOAD_FAILED', `${url} (${error instanceof Error ? error.message : String(error)})`);
    }
    if (!response.ok) fail('AYAS_NODE_UPDATE_DOWNLOAD_FAILED', `${url} -> HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(temporary, data);
    fs.renameSync(temporary, destination);
    return data.length;
  } finally {
    if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
  }
}

async function fetchText(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000), redirect: 'follow' });
    if (!response.ok) fail('AYAS_NODE_UPDATE_DOWNLOAD_FAILED', `${url} -> HTTP ${response.status}`);
    return await response.text();
  } catch (error) {
    if (error instanceof NodeUpdateError) throw error;
    fail('AYAS_NODE_UPDATE_DOWNLOAD_FAILED', `${url} (${error instanceof Error ? error.message : String(error)})`);
  }
}

function ensureStaged(name, url, shasums, stageDir) {
  const destination = path.join(stageDir, name);
  const expected = parseShasums(shasums).get(name);
  if (!expected) fail('AYAS_NODE_UPDATE_SHASUMS_ENTRY_MISSING', name);
  if (fs.existsSync(destination) && sha256File(destination) === expected) {
    return { name, url, sha256: expected, file: destination, bytes: fs.statSync(destination).size, reused: true };
  }
  return { name, url, sha256: expected, file: destination, pending: true };
}

async function materialize(record) {
  if (!record.pending) return record;
  const bytes = await downloadFile(record.url, record.file);
  const actual = sha256File(record.file);
  if (actual !== record.sha256) fail('AYAS_NODE_UPDATE_HASH_MISMATCH', `${record.name}: staged ${actual}, expected ${record.sha256}`);
  return { ...record, bytes, reused: false };
}

/** The qualification manifest may only ever differ in nodeExecutable/nodeHash. */
function assertManifestNodeOnlyChange(before, after, expectedNodeSha, expectedNodeExe) {
  const normalize = (value) => {
    const copy = JSON.parse(JSON.stringify(value));
    delete copy.nodeExecutable;
    delete copy.nodeHash;
    return copy;
  };
  if (JSON.stringify(normalize(before)) !== JSON.stringify(normalize(after))) {
    const fields = ['buildHead', 'buildId', 'lockHash', 'installedNext', 'lockedNext', 'cloudflaredHash', 'tunnelConfigHash'];
    const drift = fields.filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
    const treeDrift = (before.build && after.build && before.build.hash !== after.build.hash) ||
      (before.dependencies && after.dependencies && before.dependencies.hash !== after.dependencies.hash);
    fail('AYAS_NODE_UPDATE_MANIFEST_DRIFT', `tree/source drift${drift.length ? `: ${drift.join(',')}` : ''}${treeDrift ? ' (tree hash)' : ''}`);
  }
  if (after.nodeExecutable !== expectedNodeExe) fail('AYAS_NODE_UPDATE_MANIFEST_DRIFT', `nodeExecutable ${after.nodeExecutable}`);
  if (after.nodeHash !== expectedNodeSha) fail('AYAS_NODE_UPDATE_NODE_HASH_MISMATCH', `manifest records ${after.nodeHash}, expected ${expectedNodeSha}`);
}

function assertPlanCurrent(plan, current) {
  if (!plan || plan.schema !== 'ayas-node-runtime-update-plan:v1') fail('AYAS_NODE_UPDATE_PLAN_REQUIRED', 'run --plan first');
  if (plan.target !== current.target) fail('AYAS_NODE_UPDATE_PLAN_STALE', `target ${plan.target} != ${current.target}`);
  if (plan.before.version !== current.version) fail('AYAS_NODE_UPDATE_PLAN_STALE', `installed ${plan.before.version} != ${current.version}`);
  if (plan.before.nodeSha256 !== current.nodeSha256) fail('AYAS_NODE_UPDATE_PLAN_STALE', 'node.exe changed since plan');
}

function buildPlanRecord(input) {
  return {
    schema: 'ayas-node-runtime-update-plan:v1',
    createdAt: new Date().toISOString(),
    target: input.target,
    nodeExe: NODE_EXE,
    arch: process.arch,
    approval: {
      decisionId: input.approval.decisionId,
      decidedAt: input.approval.decidedAt,
      itemHash: input.approval.itemHash || null,
      decision: input.approval.decision,
    },
    before: input.before,
    expected: input.expected,
    artifacts: input.artifacts,
    runner: input.runner || null,
    quiesce: input.quiesce,
    bundleRoot: input.bundleRoot,
    stageDir: input.stageDir,
    archiveDir: input.archiveDir,
    logsDir: input.logsDir,
  };
}

function killTree(pid, strict) {
  try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (error) {
    const status = typeof error.status === 'number' ? error.status : 1;
    // 128 = already gone (a child ended with its parent).
    if (strict && status !== 128) fail('AYAS_NODE_UPDATE_QUIESCE_FAILED', `taskkill ${pid} -> ${status}`);
  }
}

function classifyNow(bundleRoot) {
  return classifyProcesses(listProcesses(), quiesceOptions(bundleRoot));
}

function failWith(refusals) {
  fail(refusals[0].code, refusals.map((item) => `${item.code}: ${item.detail}`).join(' || '));
}

/** Waits for transient jobs (executor, trial, publication, live-app child) to end; anything else refuses at once. */
function waitUntilIdle(bundleRoot, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const refusals = preflightRefusals(classifyNow(bundleRoot), readV3Orders());
    if (!refusals.length) return;
    const hard = refusals.filter((item) => !TRANSIENT_REFUSALS.has(item.code));
    if (hard.length || Date.now() >= deadline) failWith(hard.length ? hard : refusals);
    sleepSync(5000);
  }
}

function assertQuiesced(bundleRoot) {
  const deadline = Date.now() + 20000;
  for (;;) {
    const cls = classifyNow(bundleRoot);
    const leftover = [...cls.roots.access, ...cls.roots.observer, ...cls.roots.watcher, ...cls.orphans];
    if (!leftover.length && !cls.foreign.length) return;
    if (Date.now() >= deadline) {
      fail(leftover.length ? 'AYAS_NODE_UPDATE_PROCESSES_RUNNING' : 'AYAS_NODE_UPDATE_FOREIGN_PROCESS',
        leftover.length ? leftover.join(',') : cls.foreign.map((item) => `${item.pid} ${item.command}`).join(' | '));
    }
    sleepSync(1000);
  }
}

/**
 * Stops the observer first (nothing new can be started), re-checks for jobs, then the watcher, the access
 * supervisor with its origin, and our own orphans. `recovery` skips the refusals: it is only used to get back to a
 * working state and still never touches foreign processes.
 */
function quiesce(bundleRoot, { recovery = false } = {}) {
  let cls = classifyNow(bundleRoot);
  if (!recovery) {
    const refusals = preflightRefusals(cls, readV3Orders());
    if (refusals.length) failWith(refusals);
  }
  const stopped = [];
  for (const pid of cls.killOrder.observer) { killTree(pid, !recovery); stopped.push(pid); }
  cls = classifyNow(bundleRoot);
  if (!recovery) {
    const refusals = preflightRefusals(cls, readV3Orders());
    if (refusals.length) failWith(refusals);
  }
  for (const pid of [...cls.killOrder.observer, ...cls.killOrder.rest]) { killTree(pid, !recovery); stopped.push(pid); }
  if (!recovery) assertQuiesced(bundleRoot);
  else sleepSync(2000);
  return { stopped };
}

function startViaStartup(shortcutName, vbs) {
  const startupDir = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
  const shortcut = path.join(startupDir, shortcutName);
  let viaShell = false;
  if (fs.existsSync(shortcut)) {
    try {
      const args = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        `[Console]::OutputEncoding=[Text.Encoding]::UTF8; (New-Object -ComObject WScript.Shell).CreateShortcut('${shortcut.replace(/'/g, "''")}').Arguments`],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 });
      viaShell = commandHas(args, path.basename(vbs));
    } catch { viaShell = false; }
  }
  // Through the Windows shell, exactly like logon and ayas-publish-live.ps1 Start-Supervisor: a tree started as a
  // child of this console/agent session can be ended together with it.
  const child = viaShell
    ? spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'), [shortcut], { detached: true, stdio: 'ignore', windowsHide: true })
    : spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe'), ['//B', '//NoLogo', vbs], { cwd: CANONICAL_ROOT, detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  return viaShell ? 'startup-shortcut' : 'wscript-fallback';
}

async function waitFor(description, predicate, timeoutMs, intervalMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await predicate()) return true;
    if (Date.now() >= deadline) fail('AYAS_NODE_UPDATE_WAIT_TIMEOUT', description);
    await new Promise((resolve) => { setTimeout(resolve, intervalMs); });
  }
}

function processMatches(fragment) {
  return listProcesses().some((item) => String(item.CommandLine || '').includes(fragment));
}

/** Access supervisor and origin first (health-gated), then observer and V3 watcher. */
async function restartSupervisedTrees(steps) {
  const access = startViaStartup(STARTUP_ACCESS, VBS_ACCESS);
  await waitFor('origin gate', async () => gateHealthy(ORIGIN_GATE), 240000);
  stepLog(steps, 'origin-healthy', true, access);
  const observer = startViaStartup(STARTUP_OBSERVER, VBS_OBSERVER);
  const watcher = startViaStartup(STARTUP_WATCHER, VBS_WATCHER);
  await waitFor('observer', () => processMatches('ayas-observer-hidden.vbs'), 60000);
  await waitFor('watcher', () => processMatches('atolye-v3-yapim-hidden.vbs'), 60000);
  stepLog(steps, 'daemons-restarted', true, `observer=${observer} watcher=${watcher}`);
  return { access, observer, watcher };
}

/** Puts the archived manifest back. Idempotent: without an archive nothing is moved, so a second call cannot lose the manifest. */
function restoreManifestAfterFailure(archiveDir, manifestFile = MANIFEST_FILE) {
  const archived = path.join(archiveDir, 'prebuilt-runtime-v1.json.before');
  if (!fs.existsSync(archived)) return 'no-archive';
  if (fs.existsSync(manifestFile)) {
    const failed = path.join(archiveDir, 'prebuilt-runtime-v1.json.failed');
    fs.rmSync(failed, { force: true });
    fs.renameSync(manifestFile, failed);
  }
  fs.renameSync(archived, manifestFile);
  return 'restored';
}

function stepLog(steps, name, ok, detail) {
  steps.push({ name, ok, at: new Date().toISOString(), detail });
  const mark = ok ? 'TAMAM' : 'HATA';
  console.log(`[${mark}] ${name}${detail ? `: ${detail}` : ''}`);
}

function prepareRunner(expectedSha) {
  fs.mkdirSync(RUNNER_DIR, { recursive: true });
  if (!fs.existsSync(RUNNER_EXE) || sha256File(RUNNER_EXE) !== expectedSha) fs.copyFileSync(NODE_EXE, RUNNER_EXE);
  const actual = sha256File(RUNNER_EXE);
  if (actual !== expectedSha) fail('AYAS_NODE_UPDATE_RUNNER_HASH_MISMATCH', actual);
  return { path: RUNNER_EXE, sha256: actual };
}

async function modePlan(options) {
  if (process.arch !== 'x64') fail('AYAS_NODE_UPDATE_ARCH_UNSUPPORTED', process.arch);
  const target = options.to;
  const bundleRoot = resolveBundleRoot();
  const installed = installedNodeVersion();
  const approvals = readJson(APPROVALS_FILE, 'AYAS_NODE_UPDATE_APPROVALS_UNREADABLE');
  const approval = requireOwnerApproval(approvals.decisions, installed, target);
  console.log(`[plan] onay: ${approval.decisionId} (${approval.decision}, ${approval.decidedAt})`);

  const receiptsRoot = receiptsRootFor(target, options.receipts);
  const stageDir = path.join(receiptsRoot, 'stage');
  const archiveDir = path.join(receiptsRoot, 'archive');
  const logsDir = path.join(receiptsRoot, 'logs');
  for (const dir of [stageDir, archiveDir, logsDir]) fs.mkdirSync(dir, { recursive: true });

  const artifacts = [];
  const official = {};
  for (const version of [target, installed]) {
    const base = `${DIST_BASE}/v${version}`;
    const shasums = await fetchText(`${base}/SHASUMS256.txt`);
    official[version] = officialNodeExeSha(shasums);
    const name = msiName(version);
    const record = ensureStaged(name, `${base}/${name}`, shasums, stageDir);
    const staged = await materialize(record);
    artifacts.push(staged);
    console.log(`[plan] ${name}: ${staged.reused ? 'arsivde dogrulandi' : 'indirildi'} SHA256 OK (${record.sha256.slice(0, 12)}...)`);
  }
  console.log(`[plan] resmi node.exe SHA256 (SHASUMS win-x64/node.exe): ${official[target]}`);

  const beforeSha = sha256File(NODE_EXE);
  if (official[installed] !== beforeSha) fail('AYAS_NODE_UPDATE_NODE_HASH_MISMATCH', `installed node.exe ${beforeSha} is not the official ${installed} build ${official[installed]}`);
  const manifest = readJson(MANIFEST_FILE, 'AYAS_NODE_UPDATE_MANIFEST_UNREADABLE');
  if (manifest.nodeHash !== beforeSha) {
    fail('AYAS_NODE_UPDATE_MANIFEST_NODE_MISMATCH', `manifest ${manifest.nodeHash} != installed ${beforeSha}; re-qualify before planning`);
  }
  const localGate = await gateHealthy(ORIGIN_GATE);
  if (!localGate) fail('AYAS_NODE_UPDATE_BASELINE_UNHEALTHY', ORIGIN_GATE);
  const tunnelCheck = runChecker('--check-tunnel', bundleRoot);
  if (!tunnelCheck.ok) fail('AYAS_NODE_UPDATE_BASELINE_UNHEALTHY', `--check-tunnel ${tunnelCheck.output}`);

  const pinText = pinListText();
  const pin = pinStateFor(pinText);
  if (!isGatingPinAt(pin, installed)) console.log(`[plan] UYARI: winget pini Gating ${installed} degil: ${JSON.stringify(pin)}`);
  const runner = prepareRunner(beforeSha);
  console.log(`[plan] kurulum kopyasi (calistirici): ${runner.path} (${runner.sha256.slice(0, 12)}...)`);

  const cls = classifyNow(bundleRoot);
  const orders = readV3Orders();
  const refusals = preflightRefusals(cls, orders);
  const inventory = {
    roots: cls.roots, members: Object.fromEntries(Object.entries(cls.members).map(([key, value]) => [key, value.length])),
    orphans: cls.orphans, v3ActiveOrders: activeV3Orders(orders).length,
  };
  if (refusals.length) {
    for (const item of refusals) console.log(`[plan] ENGEL (--apply simdi reddederdi): ${item.code}: ${item.detail.slice(0, 300)}`);
  } else console.log('[plan] on kontrol: sessiz (V3 emri yok, is yok, yabanci node yok).');

  const plan = buildPlanRecord({
    target,
    approval,
    bundleRoot,
    stageDir, archiveDir, logsDir,
    before: {
      version: installed,
      nodeSha256: beforeSha,
      manifestSha256: sha256File(MANIFEST_FILE),
      manifestNodeHash: manifest.nodeHash,
      buildHead: manifest.buildHead,
      buildId: manifest.buildId,
      wingetPins: pinText,
      localGateHealthy: localGate,
      publicGate: await publicGateNote(),
    },
    expected: { version: target, nodeSha256: official[target], nodeExecutable: NODE_EXE },
    artifacts: artifacts.map((item) => ({ name: item.name, url: item.url, sha256: item.sha256, bytes: item.bytes, reused: Boolean(item.reused) })),
    runner,
    quiesce: { inventory, refusals },
  });
  writeJsonAtomic(path.join(receiptsRoot, 'plan.json'), plan);
  console.log(`[plan] makbuz: ${path.join(receiptsRoot, 'plan.json')}`);
  console.log('[plan] TAMAM - kurulum yok. Uygulamak icin (UAC icin PC basinda olun):');
  console.log(`  & '${RUNNER_EXE}' '${fileURLToPath(import.meta.url)}' --apply${options.receipts ? ` --receipts '${options.receipts}'` : ''}`);
}

async function performRollback(receiptsRoot, plan, reason, steps) {
  validatePlan(plan);
  const before = plan.before;
  const bundleRoot = plan.bundleRoot || resolveBundleRoot();
  const oldMsi = msiPath(plan.stageDir, before.version);
  const newMsi = msiPath(plan.stageDir, plan.target);
  if (!fs.existsSync(oldMsi)) fail('AYAS_NODE_UPDATE_ARTIFACT_MISSING', oldMsi);
  if (sha256File(oldMsi) !== artifactSha(plan, msiName(before.version))) fail('AYAS_NODE_UPDATE_HASH_MISMATCH', oldMsi);

  stepLog(steps, 'rollback-quiesce', true, JSON.stringify(quiesce(bundleRoot, { recovery: true }).stopped));
  stepLog(steps, 'rollback-route-cache', true, clearRouteCache(bundleRoot));
  stepLog(steps, 'rollback-manifest', true, restoreManifestAfterFailure(plan.archiveDir));

  const current = currentNodeOrNull();
  if (current && current.version === before.version && current.sha === before.nodeSha256) {
    stepLog(steps, 'rollback-node', true, `already ${before.version}`);
  } else {
    // The older MSI refuses to install over a newer one (LaunchCondition NOT WIX_DOWNGRADE_DETECTED): uninstall first.
    if (current) {
      if (current.version !== plan.target) fail('AYAS_NODE_UPDATE_ROLLBACK_FAILED', `unexpected installed node ${current.version}; neither ${before.version} nor ${plan.target}`);
      if (!fs.existsSync(newMsi) || sha256File(newMsi) !== artifactSha(plan, msiName(plan.target))) fail('AYAS_NODE_UPDATE_ARTIFACT_MISSING', newMsi);
      const removed = runElevated('msiexec.exe', `/x "${newMsi}" /qn /norestart /l*v "${path.join(plan.logsDir, 'rollback-uninstall.log')}"`, 900000);
      // 1605 = product not installed (already gone): fine, the install below decides.
      if (!removed.ok && removed.status !== 1605) {
        stepLog(steps, 'rollback-uninstall', false, `msiexec ${removed.status} ${removed.output}`);
        fail('AYAS_NODE_UPDATE_ROLLBACK_FAILED', `msiexec /x ${removed.status}; target ${newMsi}`);
      }
      stepLog(steps, 'rollback-uninstall', true, `msiexec ${removed.status}${removed.rebootPending ? ' (reboot pending)' : ''}`);
    }
    const installed = runElevated('msiexec.exe', `/i "${oldMsi}" /qn /norestart /l*v "${path.join(plan.logsDir, 'rollback-msi.log')}"`, 900000);
    if (!installed.ok) {
      stepLog(steps, 'rollback-install', false, `msiexec ${installed.status} ${installed.output}`);
      fail('AYAS_NODE_UPDATE_ROLLBACK_FAILED', `msiexec ${installed.status}; payload ${oldMsi}; manifest ${MANIFEST_FILE}`);
    }
    const rolledVersion = installedNodeVersion();
    const rolledSha = sha256File(NODE_EXE);
    if (rolledVersion !== before.version || rolledSha !== before.nodeSha256) {
      stepLog(steps, 'rollback-verify', false, `${rolledVersion} ${rolledSha}`);
      fail('AYAS_NODE_UPDATE_ROLLBACK_FAILED', `expected ${before.version} ${before.nodeSha256}`);
    }
    stepLog(steps, 'rollback-verify', true, `${rolledVersion} ${rolledSha.slice(0, 12)}...`);
  }

  try {
    ensureGatingPin(before.version);
    stepLog(steps, 'rollback-pin', true, `${before.version} Gating`);
  } catch (error) {
    stepLog(steps, 'rollback-pin', false, error instanceof Error ? error.message : String(error));
    fail('AYAS_NODE_UPDATE_ROLLBACK_FAILED', 'winget pin could not be restored');
  }

  const check = runChecker('--check', bundleRoot);
  if (!check.ok) { stepLog(steps, 'rollback-check', false, check.output); fail('AYAS_NODE_UPDATE_ROLLBACK_FAILED', check.output); }
  stepLog(steps, 'rollback-check', true, check.output);

  const restarts = await restartSupervisedTrees(steps);
  const receipt = {
    schema: 'ayas-node-runtime-update-rollback:v1',
    reason, ok: true, at: new Date().toISOString(),
    restored: { version: before.version, nodeSha256: before.nodeSha256 },
    restarts,
    steps,
  };
  writeJsonAtomic(path.join(receiptsRoot, 'rollback.json'), receipt);
  console.log(`[rollback] TAMAM (${reason}); makbuz ${path.join(receiptsRoot, 'rollback.json')}`);
}

/** After a failure past the point where the trees were stopped: get phone access back, whatever it takes. */
async function recoverFromFailure(root, plan, steps, state, error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[kurtarma] hata: ${message}`);
  try {
    if (state.nodeMaybeChanged) {
      await performRollback(root, plan, `apply failed: ${message}`, steps);
    } else if (state.quiesced) {
      const bundleRoot = plan.bundleRoot;
      quiesce(bundleRoot, { recovery: true });
      stepLog(steps, 'recover-route-cache', true, clearRouteCache(bundleRoot));
      stepLog(steps, 'recover-manifest', true, restoreManifestAfterFailure(plan.archiveDir));
      if (state.pinRemoved) { ensureGatingPin(plan.before.version); stepLog(steps, 'recover-pin', true, `${plan.before.version} Gating`); }
      const check = runChecker('--check', bundleRoot);
      stepLog(steps, 'recover-check', check.ok, check.output);
      if (!check.ok) fail('AYAS_NODE_UPDATE_RECOVERY_FAILED', check.output);
      await restartSupervisedTrees(steps);
    }
  } catch (recoveryError) {
    const detail = recoveryError instanceof Error ? recoveryError.message : String(recoveryError);
    stepLog(steps, 'recovery', false, detail);
    console.error('[kurtarma] OTOMATIK KURTARMA BASARISIZ - telefon erisimi KAPALI olabilir. Elle:');
    console.error(`  1) ${MANIFEST_FILE} yoksa: ${path.join(plan.archiveDir, 'prebuilt-runtime-v1.json.before')} dosyasini bu yola kopyalayin`);
    console.error(`  2) node surumu ${plan.before.version} degilse: msiexec /x ${msiPath(plan.stageDir, plan.target)} sonra /i ${msiPath(plan.stageDir, plan.before.version)} (yonetici)`);
    console.error(`  3) winget pin add --id ${WINGET_ID} --exact --version ${plan.before.version}`);
    console.error('  4) Baslangic kisayollarini (AYAS Access Online, AYAS Autonomy Observer, Atolye V3 Yapim) acin');
  }
  try {
    writeJsonAtomic(path.join(root, 'apply-failed.json'), { schema: 'ayas-node-runtime-update-apply-failed:v1', at: new Date().toISOString(), error: message, state, steps });
  } catch { /* the console already carries it */ }
}

async function modeApply(options) {
  assertRunnerOutsideInstalledNode();
  const planFile = options.receipts ? path.join(path.resolve(options.receipts), 'plan.json') : findPlanFile(options);
  const plan = validatePlan(readJson(planFile, 'AYAS_NODE_UPDATE_PLAN_REQUIRED'));
  const root = path.dirname(planFile);
  const steps = [];
  const startedAt = new Date().toISOString();

  const runnerSha = sha256File(process.execPath);
  if (runnerSha !== plan.before.nodeSha256 && runnerSha !== plan.expected.nodeSha256) fail('AYAS_NODE_UPDATE_RUNNER_HASH_MISMATCH', `${process.execPath} ${runnerSha}`);
  const installed = installedNodeVersion();
  const nodeSha256 = sha256File(NODE_EXE);
  assertPlanCurrent(plan, { target: plan.target, version: installed, nodeSha256 });

  // Owner may have withdrawn since --plan: the approval is re-read here, not trusted from the plan.
  const approvals = readJson(APPROVALS_FILE, 'AYAS_NODE_UPDATE_APPROVALS_UNREADABLE');
  const approval = requireOwnerApproval(approvals.decisions, installed, plan.target);
  if (approval.decisionId !== plan.approval.decisionId) {
    fail('AYAS_NODE_UPDATE_PLAN_STALE', `approval changed to ${approval.decisionId}`);
  }
  stepLog(steps, 'approval', true, approval.decisionId);

  // Hashes are re-derived from the official SHASUMS256 now, not trusted from the user-writable plan file.
  const officialTarget = await fetchText(`${DIST_BASE}/v${plan.target}/SHASUMS256.txt`);
  const officialBefore = await fetchText(`${DIST_BASE}/v${plan.before.version}/SHASUMS256.txt`);
  const wanted = new Map([[msiName(plan.target), officialTarget], [msiName(plan.before.version), officialBefore]]);
  for (const artifact of plan.artifacts) {
    const file = path.join(plan.stageDir, artifact.name);
    if (!fs.existsSync(file)) fail('AYAS_NODE_UPDATE_ARTIFACT_MISSING', file);
    verifyShasums(wanted.get(artifact.name), artifact.name, sha256File(file));
    if (artifact.sha256 !== parseShasums(wanted.get(artifact.name)).get(artifact.name)) fail('AYAS_NODE_UPDATE_HASH_MISMATCH', `plan hash of ${artifact.name} differs from SHASUMS`);
  }
  if (officialNodeExeSha(officialTarget) !== plan.expected.nodeSha256 || officialNodeExeSha(officialBefore) !== plan.before.nodeSha256) {
    fail('AYAS_NODE_UPDATE_HASH_MISMATCH', 'plan node.exe hashes differ from SHASUMS win-x64/node.exe');
  }
  stepLog(steps, 'artifacts', true, `${plan.artifacts.length} MSI re-verified against SHASUMS256`);

  const archived = path.join(plan.archiveDir, 'prebuilt-runtime-v1.json.before');
  if (fs.existsSync(archived)) fail('AYAS_NODE_UPDATE_ARCHIVE_EXISTS', `${archived} is left from an earlier run; inspect before applying`);

  const bundleRoot = plan.bundleRoot;
  waitUntilIdle(bundleRoot);
  stepLog(steps, 'idle', true, 'no V3 order/work, no job, no foreign node');

  const state = { quiesced: false, manifestArchived: false, pinRemoved: false, nodeMaybeChanged: false };
  let afterVersion;
  let afterSha;
  let newManifest;
  let restarts;
  try {
    state.quiesced = true; // set first: a partly done quiesce is also recovered
    stepLog(steps, 'quiesce', true, JSON.stringify(quiesce(bundleRoot).stopped));
    stepLog(steps, 'route-cache', true, clearRouteCache(bundleRoot));

    fs.renameSync(MANIFEST_FILE, archived);
    state.manifestArchived = true;
    stepLog(steps, 'manifest-archived', true, archived);

    const pinsBefore = pinStateFor(pinListText());
    if (pinsBefore && pinsBefore.pinned) {
      state.pinRemoved = true;
      const removed = runWinget(['pin', 'remove', '--id', WINGET_ID, '--exact'], 120000);
      const afterRemove = pinStateFor(pinListText());
      if (!removed.ok || (afterRemove && afterRemove.pinned)) fail('AYAS_NODE_UPDATE_PIN_REMOVE_FAILED', `${removed.status} ${removed.output}`);
    }
    stepLog(steps, 'pin-removed', true, pinsBefore && pinsBefore.pinned ? `was ${pinsBefore.type} ${pinsBefore.version}` : 'was not pinned');

    state.nodeMaybeChanged = true;
    const install = runElevated('winget.exe',
      `install --id ${WINGET_ID} --exact --version ${plan.target} --silent --accept-package-agreements --accept-source-agreements`, 900000);
    if (!install.ok) { stepLog(steps, 'install', false, `winget ${install.status}`); fail('AYAS_NODE_UPDATE_INSTALL_FAILED', `winget ${install.status}`); }
    stepLog(steps, 'install', true, `winget -> ${plan.target}${install.rebootPending ? ' (reboot pending)' : ''}`);

    afterVersion = installedNodeVersion();
    afterSha = sha256File(NODE_EXE);
    if (afterVersion !== plan.target) fail('AYAS_NODE_UPDATE_NODE_VERSION_MISMATCH', `got ${afterVersion}`);
    if (afterSha !== plan.expected.nodeSha256) fail('AYAS_NODE_UPDATE_NODE_HASH_MISMATCH', `got ${afterSha}`);
    stepLog(steps, 'node-verified', true, `${afterVersion} ${afterSha}`);

    ensureGatingPin(plan.target);
    stepLog(steps, 'pin-added', true, `${plan.target} Gating`);

    const qualify = runChecker('--qualify', bundleRoot);
    if (!qualify.ok) fail('AYAS_NODE_UPDATE_QUALIFY_FAILED', qualify.output);
    stepLog(steps, 're-qualified', true, qualify.output);

    newManifest = readJson(MANIFEST_FILE, 'AYAS_NODE_UPDATE_MANIFEST_UNREADABLE');
    const oldManifest = readJson(archived, 'AYAS_NODE_UPDATE_MANIFEST_UNREADABLE');
    assertManifestNodeOnlyChange(oldManifest, newManifest, plan.expected.nodeSha256, NODE_EXE);
    stepLog(steps, 'manifest-node-only', true, `nodeHash ${newManifest.nodeHash.slice(0, 12)}...`);

    const fullCheck = runChecker('--check', bundleRoot);
    if (!fullCheck.ok) fail('AYAS_NODE_UPDATE_CHECK_FAILED', fullCheck.output);
    stepLog(steps, 'full-check', true, fullCheck.output);

    restarts = await restartSupervisedTrees(steps);
  } catch (error) {
    await recoverFromFailure(root, plan, steps, state, error);
    throw error;
  }

  const tunnelCheck = runChecker('--check-tunnel', bundleRoot);
  stepLog(steps, 'tunnel-check', tunnelCheck.ok, tunnelCheck.output);
  const receipt = {
    schema: 'ayas-node-runtime-update-apply:v1',
    ok: steps.every((step) => step.ok),
    nodeInstalled: true,
    startedAt, completedAt: new Date().toISOString(),
    target: plan.target, approvalDecisionId: approval.decisionId,
    after: {
      version: afterVersion, nodeSha256: afterSha,
      pin: pinStateFor(pinListText()), manifestSha256: sha256File(MANIFEST_FILE),
      manifestNodeHash: newManifest.nodeHash, localGateHealthy: await gateHealthy(ORIGIN_GATE),
      publicGate: await publicGateNote(),
    },
    restarts,
    steps,
  };
  writeJsonAtomic(path.join(root, 'apply.json'), receipt);
  console.log(`[apply] TAMAM: ${plan.before.version} -> ${afterVersion}; makbuz ${path.join(root, 'apply.json')}`);
  console.log('[apply] Telefon erisimiyle bir kez kontrol edin; rollback icin --rollback.');
}

function findPlanFile(options) {
  if (options.to) {
    const candidate = path.join(receiptsRootFor(options.to, null), 'plan.json');
    if (fs.existsSync(candidate)) return candidate;
  }
  if (fs.existsSync(RECEIPTS_BASE)) {
    const candidates = fs.readdirSync(RECEIPTS_BASE)
      .filter((name) => name.startsWith('node-runtime-update-'))
      .map((name) => path.join(RECEIPTS_BASE, name, 'plan.json'))
      .filter((file) => fs.existsSync(file));
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1) fail('AYAS_NODE_UPDATE_PLAN_REQUIRED', `multiple plans: ${candidates.join(', ')}`);
  }
  fail('AYAS_NODE_UPDATE_PLAN_REQUIRED', 'run --plan --to <version> first');
}

async function modeRollback(options) {
  assertRunnerOutsideInstalledNode();
  const planFile = options.receipts ? path.join(path.resolve(options.receipts), 'plan.json') : findPlanFile(options);
  const root = path.dirname(planFile);
  const plan = validatePlan(readJson(planFile, 'AYAS_NODE_UPDATE_PLAN_REQUIRED'));
  const applyFile = path.join(root, 'apply.json');
  const apply = fs.existsSync(applyFile) ? readJson(applyFile, 'AYAS_NODE_UPDATE_RECEIPT_UNREADABLE') : null;
  if (!apply || !apply.nodeInstalled) fail('AYAS_NODE_UPDATE_STATE_MISMATCH', 'no applied install to roll back');
  const runnerSha = sha256File(process.execPath);
  if (runnerSha !== plan.before.nodeSha256 && runnerSha !== plan.expected.nodeSha256) fail('AYAS_NODE_UPDATE_RUNNER_HASH_MISMATCH', `${process.execPath} ${runnerSha}`);
  waitUntilIdle(plan.bundleRoot);
  const steps = [];
  await performRollback(root, plan, 'owner drill (--rollback)', steps);
}

async function modeVerify(options) {
  const planFile = options.receipts ? path.join(path.resolve(options.receipts), 'plan.json') : findPlanFile(options);
  const root = path.dirname(planFile);
  const plan = validatePlan(readJson(planFile, 'AYAS_NODE_UPDATE_PLAN_REQUIRED'));
  const applyFile = path.join(root, 'apply.json');
  const apply = fs.existsSync(applyFile) ? readJson(applyFile, 'AYAS_NODE_UPDATE_RECEIPT_UNREADABLE') : null;
  const applied = Boolean(apply && apply.nodeInstalled);
  const expected = applied ? plan.expected : { version: plan.before.version, nodeSha256: plan.before.nodeSha256 };
  const version = installedNodeVersion();
  const sha = sha256File(NODE_EXE);
  const pin = pinStateFor(pinListText());
  const manifest = readJson(MANIFEST_FILE, 'AYAS_NODE_UPDATE_MANIFEST_UNREADABLE');
  // The full --check cannot pass while the live app runs (it regenerates .next/server/route-cache); the tunnel/runtime pin
  // check plus the node hash comparison below are what a running system can prove.
  const tunnel = runChecker('--check-tunnel', plan.bundleRoot || resolveBundleRoot());
  const localGate = await gateHealthy(ORIGIN_GATE);
  const rows = [
    ['version', version === expected.version, `${version} (beklenen ${expected.version})`],
    ['node.exe sha256', sha === expected.nodeSha256, `${sha.slice(0, 16)}...`],
    ['winget pin', isGatingPinAt(pin, expected.version), JSON.stringify(pin && { pinned: pin.pinned, type: pin.type, version: pin.version })],
    ['manifest nodeHash', manifest.nodeHash === expected.nodeSha256, `${String(manifest.nodeHash).slice(0, 16)}...`],
    ['tunnel/manifest --check-tunnel', tunnel.ok, tunnel.output],
    ['local gate', localGate, ORIGIN_GATE],
  ];
  if (applied) rows.push(['apply receipt', Boolean(apply.ok), apply.completedAt]);
  const ok = rows.every((row) => row[1]);
  for (const row of rows) console.log(`[${row[1] ? 'TAMAM' : 'HATA'}] ${row[0]}: ${row[2]}`);
  writeJsonAtomic(path.join(root, 'verify.json'), {
    schema: 'ayas-node-runtime-update-verify:v1', ok, at: new Date().toISOString(),
    mode: applied ? 'applied' : 'planned', rows: rows.map((row) => ({ check: row[0], ok: row[1], detail: row[2] })),
  });
  if (!ok) fail('AYAS_NODE_UPDATE_STATE_MISMATCH', rows.filter((row) => !row[1]).map((row) => row[0]).join(','));
  console.log(`[verify] TAMAM (${applied ? 'uygulanmis' : 'planlanmis'} durum).`);
}

async function main(argv) {
  const options = parseNodeUpdateArgs(argv);
  if (options.mode === 'plan') await modePlan(options);
  else if (options.mode === 'apply') await modeApply(options);
  else if (options.mode === 'rollback') await modeRollback(options);
  else await modeVerify(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    if (error instanceof NodeUpdateError) console.error(error.message);
    else console.error(`AYAS_NODE_UPDATE_UNEXPECTED: ${error instanceof Error ? error.stack || error.message : String(error)}`);
    process.exitCode = 1;
  });
}

export {
  NodeUpdateError, sha256File, writeJsonAtomic, readJson, compareNodeVersions, assertTargetNewer,
  latestApprovalFor, requireOwnerApproval, parseShasums, verifyShasums, officialNodeExeSha, parseNodeUpdateArgs,
  receiptsRootFor, isGateResponse, classifyProcesses, preflightRefusals, activeV3Orders, v3WorkRootFrom,
  pinStateFor, isGatingPinAt, assertManifestNodeOnlyChange, assertPlanCurrent, buildPlanRecord, validatePlan,
  restoreManifestAfterFailure, assertRunnerOutsideInstalledNode, isUnder, startsWithAsciiIgnoreCase, commandHas, msiName,
};
