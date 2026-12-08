#!/usr/bin/env node
/**
 * Free worker: lets a free, zero-retention model (OpenCode) do a bounded coding task in its own git worktree, so
 * Claude only writes the brief and reviews the result (owner, 3 Dec 2026: "ücretsiz kullanabileceğimiz ne varsa
 * kullanalım ama kontrolü sende olsun").
 *
 *   node scripts/free-worker.mjs run --name <slug> --brief <brief.md> [--model <id>] [--base <ref>] [--minutes 60]
 *   node scripts/free-worker.mjs clean --name <slug>
 *   node scripts/free-worker.mjs run --name <slug> --brief <brief.md> --engine auto|agy --public --paths a.ts,b.ts
 *     (Antigravity CLI as the second engine: only allow-listed, harmless paths — see free-worker-guards.mjs)
 *
 * Guards:
 * - only models whose provider keeps no data and does not train on it (OpenCode Console docs, read 3 Dec 2026);
 *   any other model id is refused (fail closed);
 * - the worker runs in D:\ÜRETİM\Atolye\gelistirme\free-<slug> on branch free/<slug>; it commits there, never pushes;
 * - a permission config (OPENCODE_CONFIG, private server) denies reading or editing env/key/credential files and denies git push/merge/
 *   reset/rebase/checkout of other branches; no .env file is copied into the worktree;
 * - the log goes to D:\ÜRETİM\private\free-worker\<slug>.log; Claude reviews the diff and runs the smokes before merging.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { agyBriefRefusal, agyPathRefusal, opencodeOut } from "./free-worker-guards.mjs";

const ZERO_RETENTION_MODELS = ["opencode/deepseek-v4.1-flash-free", "opencode/hy4-flash-free"];
const DEFAULT_MODEL = ZERO_RETENTION_MODELS[0];
const DEV_ROOT = "D:\\ÜRETİM\\Atolye\\gelistirme";
const CANONICAL = "D:\\ÜRETİM\\Atolye\\atolye-v2";
const LOG_DIR = "D:\\ÜRETİM\\private\\free-worker";
const TEMP_DIR = "D:\\ÜRETİM\\private\\temp";
const OPENCODE_EXE = path.join(process.env.APPDATA ?? "", "npm", "node_modules", "@opencode", "cli", "bin", "opencode.exe");
const STALL_MINUTES = 20;
const AGY_EXE = "D:/URETIM/private/agy/bin/agy.exe";
const OPENCODE_PRESENT = fs.existsSync(OPENCODE_EXE);

// OpenCode 2.4.4 reads this `permission` object form (proven 3 Dec 2026: a denied `git push` came back "Permission denied:
// shell" and the run went on). It is handed over through OPENCODE_CONFIG to a private (--standalone) server: an
// opencode.jsonc inside the worktree made the shared background service hang every run without a word.
const SECRET_FILES = ["*.env*", "*.key", "*.pem", "*credentials*", "*secret*", "*token*.json", "*private*"];
const FORBIDDEN_SHELL = ["git push*", "git merge*", "git reset*", "git rebase*", "git checkout*", "git switch*", "git worktree*", "git branch -D*", "rm -rf*", "Remove-Item*"];
const PERMISSIONS = {
  $schema: "https://opencode.ai/config.json",
  permission: {
    edit: { "*": "allow", ...Object.fromEntries(SECRET_FILES.map((p) => [p, "deny"])) },
    read: { "*": "allow", ...Object.fromEntries(SECRET_FILES.map((p) => [p, "deny"])) },
    bash: { "*": "allow", ...Object.fromEntries(FORBIDDEN_SHELL.map((p) => [p, "deny"])) },
  },
};

const RULES = `You are a free worker inside the Atölye repository. Rules (non-negotiable):
- Work only in the current directory (a git worktree on your own branch). Commit your work there with git commit; never push, merge, reset or switch branches.
- Read AGENTS.md and the skill named in the brief (under .claude/skills/) before changing code.
- All new code, identifiers, file names, JSON fields and comments are in English.
- Never lower-case a file path (the repo lives under D:\\ÜRETİM; "İ" breaks).
- No silent catch blocks; fail closed; small backward-compatible changes; do not touch files the brief does not name unless required.
- Before committing run: npx tsc --noEmit, and every smoke script the brief lists (npx tsx scripts/<name>.ts). Report failures honestly.
- Do not read or print secrets, .env files or anything under private/. Do not call paid APIs. Do not start video productions or renders.
- Finish with a short report: files changed, commands run with PASS/FAIL, what you could not do.`;

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function fail(message) {
  console.error(`FREE_WORKER: ${message}`);
  process.exit(1);
}

function git(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 120_000 });
  if (r.status !== 0) fail(`git ${args.join(" ")} failed: ${(r.stderr || r.stdout || "").trim().slice(0, 400)}`);
  return r.stdout.trim();
}

function powershell(script) {
  const r = spawnSync("powershell", ["-NoProfile", "-Command", `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`], { encoding: "utf8", timeout: 120_000 });
  if (r.status !== 0) fail(`powershell failed: ${(r.stderr || r.stdout || "").trim().slice(0, 400)}`);
  return r.stdout.trim();
}

const junctions = (wt) => [path.join(wt, "node_modules"), path.join(wt, "remotion-v3", "node_modules")];

function clean(slug) {
  const wt = path.join(DEV_ROOT, `free-${slug}`);
  // Junctions first, so removing the worktree can never reach the canonical node_modules.
  for (const j of junctions(wt)) if (fs.existsSync(j)) powershell(`(Get-Item -LiteralPath '${j}' -Force).Delete()`);
  if (fs.existsSync(wt)) git(["worktree", "remove", "--force", wt], process.cwd());
  console.log(`cleaned ${wt} (branch free/${slug} kept for review)`);
}

async function run(slug) {
  if (!OPENCODE_PRESENT) fail(`opencode not found at ${OPENCODE_EXE}`);
  const model = arg("--model", DEFAULT_MODEL);
  if (!ZERO_RETENTION_MODELS.includes(model)) fail(`model ${model} is not on the zero-retention list (${ZERO_RETENTION_MODELS.join(", ")})`);
  const briefFile = arg("--brief");
  if (!briefFile || !fs.existsSync(briefFile)) fail("--brief <file> is required");
  const base = arg("--base", "HEAD");
  const minutes = Math.min(Math.max(Number(arg("--minutes", "60")) || 60, 5), 180);
  const wt = path.join(DEV_ROOT, `free-${slug}`);
  if (fs.existsSync(wt)) fail(`${wt} already exists; review it or run clean first`);

  git(["worktree", "add", "-b", `free/${slug}`, wt, base], process.cwd());
  powershell(`New-Item -ItemType Junction -Path '${junctions(wt)[0]}' -Target '${path.join(CANONICAL, "node_modules")}' | Out-Null; New-Item -ItemType Junction -Path '${junctions(wt)[1]}' -Target '${path.join(CANONICAL, "remotion-v3", "node_modules")}' | Out-Null`);
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const logFile = path.join(LOG_DIR, `${slug}.log`);
  const log = fs.createWriteStream(logFile);
  // The instructions travel as an attached file, never on a command line: through a Windows shell a multi-line prompt
  // was split at its first line break and the worker waited forever on half a sentence (3 Dec 2026).
  const promptFile = path.join(LOG_DIR, `${slug}.prompt.md`);
  const configFile = path.join(LOG_DIR, `${slug}.opencode.json`);
  fs.writeFileSync(configFile, `${JSON.stringify(PERMISSIONS, null, 2)}
`);
  fs.writeFileSync(promptFile, `${RULES}\n\n--- BRIEF ---\n${fs.readFileSync(briefFile, "utf8")}`);
  console.log(`free worker ${slug}: ${model}, ${wt}, up to ${minutes} min, log ${logFile}`);

  const child = spawn(OPENCODE_EXE, ["run", "--standalone", "--archived", "--auto", "--title", `free-${slug}`, "-m", model, "-f", promptFile, "--", "Read the attached instructions file completely and carry out the task it describes, following every rule in it."], {
    cwd: wt,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, OPENCODE_CONFIG: configFile, TEMP: TEMP_DIR, TMP: TEMP_DIR, NPM_CONFIG_CACHE: "D:\\ÜRETİM\\private\\npm-cache" },
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  const stop = (why) => {
    log.write(`\nFREE_WORKER: ${why}\n`);
    console.log(`FREE_WORKER ${slug}: ${why}`);
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
  };
  const timer = setTimeout(() => stop(`stopped after ${minutes} min`), minutes * 60_000);
  // A stuck worker is stopped: no file in the worktree changed and no commit for STALL_MINUTES.
  let lastState = "";
  let lastChange = Date.now();
  const watch = setInterval(() => {
    const state = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: wt, encoding: "utf8" }).stdout + spawnSync("git", ["rev-parse", "HEAD"], { cwd: wt, encoding: "utf8" }).stdout + String(fs.statSync(logFile).size);
    if (state !== lastState) {
      lastState = state;
      lastChange = Date.now();
    } else if (Date.now() - lastChange > STALL_MINUTES * 60_000) stop(`stalled: nothing changed for ${STALL_MINUTES} min`);
  }, 60_000);
  const code = await new Promise((resolve) => child.on("close", resolve));
  clearTimeout(timer);
  clearInterval(watch);
  const commits = spawnSync("git", ["log", "--oneline", `${base === "HEAD" ? git(["rev-parse", "HEAD"], process.cwd()) : base}..free/${slug}`], { cwd: wt, encoding: "utf8" }).stdout.trim();
  const dirty = spawnSync("git", ["status", "--short"], { cwd: wt, encoding: "utf8" }).stdout.trim();
  console.log(`exit ${code}\ncommits:\n${commits || "(none)"}\nuncommitted:\n${dirty || "(none)"}\nreview: git -C "${wt}" diff ${base}`);
}

/** One-line check that OpenCode's free models still answer (its limit is account-wide, 3 Dec 2026). */
function opencodeAlive() {
  if (!OPENCODE_PRESENT) return false;
  const r = spawnSync(OPENCODE_EXE, ["run", "--standalone", "-m", ZERO_RETENTION_MODELS[1], "Reply with exactly: pong"], { encoding: "utf8", timeout: 120_000, env: { ...process.env, TEMP: TEMP_DIR, TMP: TEMP_DIR } });
  return !opencodeOut(`${r.stdout ?? ""}${r.stderr ?? ""}`);
}

/**
 * Antigravity CLI worker (Google; its terms let Google use prompts and code and staff read them, so only the
 * allow-listed folders are checked out: a sparse worktree holds nothing else, and the brief is scanned too).
 */
async function runAgy(slug) {
  if (!fs.existsSync(AGY_EXE)) fail(`agy not found at ${AGY_EXE}`);
  if (!process.argv.includes("--public")) fail("the agy engine needs --public: it confirms the brief and paths are harmless to show Google");
  const paths = (arg("--paths", "") || "").split(",").map((x) => x.trim()).filter(Boolean);
  const pathProblem = agyPathRefusal(paths);
  if (pathProblem) fail(pathProblem);
  const briefFile = arg("--brief");
  if (!briefFile || !fs.existsSync(briefFile)) fail("--brief <file> is required");
  const brief = fs.readFileSync(briefFile, "utf8");
  const briefProblem = agyBriefRefusal(brief);
  if (briefProblem) fail(briefProblem);
  const base = arg("--base", "HEAD");
  const minutes = Math.min(Math.max(Number(arg("--minutes", "30")) || 30, 5), 120);
  const wt = path.join(DEV_ROOT, `free-${slug}`);
  if (fs.existsSync(wt)) fail(`${wt} already exists; review it or run clean first`);

  const baseSha = git(["rev-parse", base], process.cwd());
  git(["worktree", "add", "--no-checkout", "-b", `free/${slug}`, wt, baseSha], process.cwd());
  git(["sparse-checkout", "set", "--no-cone", ...paths, "AGENTS.md", "tsconfig.json"], wt);
  git(["checkout"], wt);
  powershell(`New-Item -ItemType Junction -Path '${junctions(wt)[0]}' -Target '${path.join(CANONICAL, "node_modules")}' | Out-Null`);
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const logFile = path.join(LOG_DIR, `${slug}.log`);
  const briefName = ".free-brief.md";
  fs.writeFileSync(path.join(wt, briefName), `${RULES}
- Only these paths exist in your checkout: ${paths.join(", ")}. Do not look for others.
- Do not run git commands; the wrapper commits your work.

--- BRIEF ---
${brief}`);
  console.log(`free worker ${slug}: Antigravity (agy), ${wt}, up to ${minutes} min, log ${logFile}`);
  const child = spawn(AGY_EXE, ["-p", `Read ${briefName} completely and carry out the task it describes. Work only in this directory.`, "--output-format", "json"], {
    cwd: wt,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, TEMP: TEMP_DIR, TMP: TEMP_DIR, NPM_CONFIG_CACHE: "D:/ÜRETİM/private/npm-cache" },
  });
  const log = fs.createWriteStream(logFile);
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  const timer = setTimeout(() => {
    log.write(`
FREE_WORKER: stopped after ${minutes} min
`);
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
  }, minutes * 60_000);
  const code = await new Promise((resolve) => child.on("close", resolve));
  clearTimeout(timer);
  fs.rmSync(path.join(wt, briefName), { force: true });
  // The wrapper commits (the worker was told not to run git): own branch, never pushed, reviewed before any merge.
  const dirty = spawnSync("git", ["status", "--porcelain"], { cwd: wt, encoding: "utf8" }).stdout.trim();
  if (dirty) {
    git(["add", "-A", "--", ...paths], wt);
    git(["-c", "user.name=free-worker-agy", "-c", "user.email=free-worker@invalid", "commit", "-q", "-m", `free(agy): ${slug}`], wt);
  }
  const files = spawnSync("git", ["diff", "--name-only", `${baseSha}..HEAD`], { cwd: wt, encoding: "utf8" }).stdout.trim();
  const outside = files.split(/\r?\n/).map((f) => f.trim()).filter((f) => f && agyPathRefusal([f]));
  console.log([`exit ${code}`, "changed:", files || "(none)", ...(outside.length ? [`WARNING outside the allow-list: ${outside.join(", ")}`] : []), `review: git -C "${wt}" diff ${baseSha}`].join("\n"));
}

const [command] = process.argv.slice(2);
const slug = arg("--name");
if (!slug || !/^[a-z0-9-]{2,40}$/.test(slug)) fail("--name <slug> (a-z, 0-9, -) is required");
const engine = arg("--engine", "opencode");
if (command === "run" && engine === "agy") await runAgy(slug);
else if (command === "run" && engine === "auto") {
  // OpenCode first (zero cost, zero retention); Antigravity only when its free models are out.
  if (opencodeAlive()) await run(slug);
  else {
    console.log("FREE_WORKER: OpenCode free models are out — continuing with Antigravity");
    await runAgy(slug);
  }
} else if (command === "run") await run(slug);
else if (command === "clean") clean(slug);
else fail("usage: run|clean --name <slug> ...");
