#!/usr/bin/env node
/**
 * Side-brain adapter for the developer brain (owner standing order, 8 Dec 2026: "yan beyinlere görev paylaşımı yap"):
 * it plugs into the agent slot of Developer.develop. The task packet comes in on STDIN, the summary goes out on
 * STDOUT, exit code 0 on success; the working directory is the job's own git worktree.
 *
 *   node scripts/v3/yan-beyin-ajan.mjs ucretsiz
 *   node scripts/v3/yan-beyin-ajan.mjs antigravity
 *
 * ucretsiz: the free, zero-retention OpenCode model (the same call scripts/free-worker.mjs makes) with the permission
 * config shared through free-worker-guards.mjs; when its free limit is reached it tries the second free model once.
 * antigravity: the Antigravity CLI, but only on allow-listed code (a sparse checkout) and never for a brief that names
 * something private — Google may use and read what it is given (its terms read 8 Dec 2026).
 *
 * The studio commits the work itself (develop reads the working tree), so neither engine is asked to run git.
 * No secrets are printed; every child process has a timeout.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { agyBriefRefusal, AGY_ALLOWED, PERMISSIONS } from "../free-worker-guards.mjs";

const TASK_FILE = ".yan-beyin-gorev.md";
const FREE_PROMPT = "Read the attached file completely and carry out the task. Work only in this directory.";
const AGY_PROMPT = "Read .yan-beyin-gorev.md completely and carry out the task. Work only in this directory. Do not run git, tsc or smoke scripts (the studio runs the checks afterwards).";

const OPENCODE_EXE = path.join(process.env.APPDATA ?? "", "npm", "node_modules", "@opencode", "cli", "bin", "opencode.exe");
const AGY_EXE = "D:/URETIM/private/agy/bin/agy.exe";
const TEMP_DIR = "D:\\ÜRETİM\\private\\temp";
const FREE_WORKER_DIR = "D:\\ÜRETİM\\private\\free-worker";
const FREE_MODELS = ["opencode/deepseek-v4.1-flash-free", "opencode/hy4-flash-free"];
const FREE_TIMEOUT_MS = 40 * 60_000;
const AGY_TIMEOUT_MS = 40 * 60_000;
const GIT_TIMEOUT_MS = 120_000;

/** The usage-limit text of both free engines (neither names its reset time). */
const LIMIT = /free usage limit reached|usage limit reached|rate limit|quota|resource.?exhausted|too many requests|\b429\b/i;

/** The rules of the free worker (scripts/free-worker.mjs), except that the studio commits the work, not the model. */
const RULES = `You are a free worker inside the Atölye repository. Rules (non-negotiable):
- Work only in the current directory (a git worktree on your own branch). Do NOT run git and do not commit, push, pull or switch branches; the studio reads your changes from the working tree and commits them itself.
- Read AGENTS.md and the skill named in the brief (under .claude/skills/) before changing code.
- All new code, identifiers, file names, JSON fields and comments are in English.
- Never lower-case a file path (the repo lives under D:\\ÜRETİM; "İ" breaks).
- No silent catch blocks; fail closed; small backward-compatible changes; do not touch files the brief does not name unless required.
- Do not read or print secrets, .env files or anything under private/. Do not call paid APIs. Do not start video productions or renders.
- Finish with a short report: files changed, what you could not do.`;

/** A failure with the exit code the adapter reports (3: limit, 4: refused for privacy, 1/2: a real fault). */
class Fail extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", reject);
  });
}

/** Runs one child without a shell; its timeout kills the whole tree so no orphan keeps editing the worktree. */
function run(command, args, { env, timeoutMs }) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const child = spawn(command, args, { cwd: process.cwd(), shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      stdout += d;
    });
    child.stderr.on("data", (d) => {
      stderr += d;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `${stderr}${e.message}`, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr, timedOut });
    });
  });
}

async function runFree() {
  if (!fs.existsSync(OPENCODE_EXE)) throw new Fail(1, `opencode bulunamadı: ${OPENCODE_EXE}`);
  fs.mkdirSync(FREE_WORKER_DIR, { recursive: true });
  const configFile = path.join(FREE_WORKER_DIR, "yan-beyin.opencode.json");
  fs.writeFileSync(configFile, `${JSON.stringify(PERMISSIONS, null, 2)}\n`);
  const env = { ...process.env, TEMP: TEMP_DIR, TMP: TEMP_DIR, OPENCODE_CONFIG: configFile };
  for (const model of FREE_MODELS) {
    const r = await run(OPENCODE_EXE, ["run", "--standalone", "--archived", "--auto", "--title", "yan-beyin", "-m", model, "-f", TASK_FILE, "--", FREE_PROMPT], { env, timeoutMs: FREE_TIMEOUT_MS });
    const output = `${r.stdout}\n${r.stderr}`;
    if (LIMIT.test(output)) {
      process.stderr.write(`yan-beyin: ${model} ücretsiz kullanım sınırında — ${(r.stderr || r.stdout).trim().slice(-300)}\n`);
      continue;
    }
    if (r.timedOut) throw new Fail(1, `${model} ${FREE_TIMEOUT_MS / 60_000} dakikada bitmedi`);
    if (r.code !== 0) throw new Fail(r.code || 1, `${model} çıkış kodu ${r.code}: ${(r.stderr || r.stdout).trim().slice(-400)}`);
    return r.stdout;
  }
  throw new Fail(3, `ücretsiz model kullanım sınırı doldu (free usage limit reached): ${FREE_MODELS.join(", ")}`);
}

/** The sparse-checkout patterns of the Antigravity allow-list (its folder entries, plus the smoke prefix and the repo root files). */
function agyPatterns() {
  return [...AGY_ALLOWED.map((p) => (p.endsWith("/") ? p : `${p}*`)), "AGENTS.md", "tsconfig.json"];
}

async function runAgy(task) {
  const refusal = agyBriefRefusal(task);
  if (refusal) throw new Fail(4, `Antigravity işi reddedildi: ${refusal}`);
  if (!fs.existsSync(AGY_EXE)) throw new Fail(1, `agy bulunamadı: ${AGY_EXE}`);
  let sparse = false;
  try {
    const set = await run("git", ["sparse-checkout", "set", "--no-cone", ...agyPatterns()], { env: process.env, timeoutMs: GIT_TIMEOUT_MS });
    if (set.code !== 0) throw new Fail(1, `git sparse-checkout set başarısız: ${(set.stderr || set.stdout).trim().slice(-400)}`);
    sparse = true;
    const r = await run(AGY_EXE, ["-p", AGY_PROMPT, "--output-format", "json"], { env: { ...process.env, TEMP: TEMP_DIR, TMP: TEMP_DIR }, timeoutMs: AGY_TIMEOUT_MS });
    if (r.timedOut) throw new Fail(1, `agy ${AGY_TIMEOUT_MS / 60_000} dakikada bitmedi`);
    let parsed;
    try {
      parsed = JSON.parse(r.stdout);
    } catch (e) {
      throw new Fail(1, `agy çıktısı JSON değil: ${(e).message.slice(0, 200)}`);
    }
    if (parsed?.status !== "SUCCESS" || LIMIT.test(`${r.stdout}\n${r.stderr}`)) {
      const limited = LIMIT.test(`${r.stdout}\n${r.stderr}`);
      const why = String(parsed?.error ?? parsed?.message ?? "").trim() || `${r.stderr || r.stdout}`.trim();
      throw new Fail(3, `Antigravity başaramadı (durum ${parsed?.status ?? "?"}${limited ? ", usage limit reached" : ""}): ${why.slice(-400)}`);
    }
    return String(parsed?.response ?? "");
  } finally {
    // The checks that follow must see the whole tree again: the sparse checkout is always undone.
    if (sparse) {
      const back = await run("git", ["sparse-checkout", "disable"], { env: process.env, timeoutMs: GIT_TIMEOUT_MS });
      if (back.code !== 0) throw new Fail(1, `git sparse-checkout disable başarısız: ${(back.stderr || back.stdout).trim().slice(-400)}`);
    }
  }
}

async function main() {
  const engine = process.argv[2];
  if (engine !== "ucretsiz" && engine !== "antigravity") throw new Fail(2, "kullanım: node scripts/v3/yan-beyin-ajan.mjs ucretsiz|antigravity");
  const task = await readStdin();
  fs.writeFileSync(TASK_FILE, `${RULES}\n\n--- BRIEF ---\n${task}`);
  try {
    const summary = engine === "ucretsiz" ? await runFree() : await runAgy(task);
    process.stdout.write(summary.trim() ? summary : "(değişiklik yok — özet yok)");
  } finally {
    // develop() lists every untracked file as a change: the task file must never survive the run.
    fs.rmSync(TASK_FILE, { force: true });
  }
}

main().catch((e) => {
  process.stderr.write(`yan-beyin: ${e instanceof Fail ? e.message : (e?.message ?? String(e))}\n`);
  process.exitCode = e instanceof Fail ? e.code : 1;
});
