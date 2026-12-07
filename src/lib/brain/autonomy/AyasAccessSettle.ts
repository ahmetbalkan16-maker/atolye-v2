import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Whether the phone access has settled, for heavy disk work that can wait (owner, 7 Dec 2026, "a+b+c yap"): after that
 * morning's logon the access supervisor hashed the live snapshot on the D: HDD for 34 minutes instead of ~12 while the
 * patch discovery checked out a new ~100 MB sandbox worktree about every five minutes (five left behind in 30 minutes),
 * and the owner could not reach AYAS from the phone. A sandbox only waits; nothing here stops or changes the access.
 *
 * Returns the reason to wait, or undefined when the work may start. Waits while `recovery-state.json` says anything but
 * "healthy", or while a `ayas-prebuilt-runtime.mjs` check runs (the supervisor's boot check, or a live publication's).
 * No state file (another machine, a test fixture) and a failed process query never wait: this protects the disk, it is
 * not a safety gate, and it must not stall discovery where the access does not exist.
 */
export interface AyasAccessSettleDeps {
  /** Test seam: the recovery state's text, or undefined when there is none. */
  readonly readState?: () => string | undefined;
  /** Test seam: the command lines of the running processes. */
  readonly commandLines?: () => Promise<readonly string[]>;
}

/** `<production>\private\AtolyeAyasAccess\recovery-state.json`, beside the canonical repo's parent (as ayas-publish-live.ps1 finds it). */
export const ayasRecoveryStateFile = (repoRoot: string): string => path.join(path.dirname(path.dirname(path.resolve(repoRoot))), "private", "AtolyeAyasAccess", "recovery-state.json");

const PREBUILT_CHECK = /ayas-prebuilt-runtime\.mjs["']?\s+--(check|qualify)\b/i;
const PROCESS_QUERY_TIMEOUT_MS = 20_000;

async function windowsCommandLines(): Promise<readonly string[]> {
  if (process.platform !== "win32") return [];
  const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { $_.CommandLine }"], { encoding: "utf8", windowsHide: true, timeout: PROCESS_QUERY_TIMEOUT_MS, maxBuffer: 4_000_000 });
  return stdout.split(/\r?\n/).filter(Boolean);
}

export async function ayasAccessSettleWait(repoRoot: string, deps: AyasAccessSettleDeps = {}): Promise<string | undefined> {
  const file = ayasRecoveryStateFile(repoRoot);
  const text = deps.readState ? deps.readState() : fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;
  if (text === undefined) return undefined;
  let result: unknown;
  try {
    result = (JSON.parse(text) as { readonly result?: unknown }).result;
  } catch {
    return "telefon erişiminin durum dosyası okunamadı";
  }
  if (result !== "healthy") return `telefon erişimi henüz sağlıklı değil (${typeof result === "string" ? result : "bilinmiyor"})`;
  let lines: readonly string[];
  try {
    lines = await (deps.commandLines ?? windowsCommandLines)();
  } catch {
    return undefined;
  }
  return lines.some((l) => PREBUILT_CHECK.test(l)) ? "erişim denetçisi canlı kopyayı doğruluyor" : undefined;
}
