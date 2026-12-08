/**
 * Guards for handing a bounded task to the Antigravity CLI (`agy`) as the free worker's second engine (owner, 8 Dec
 * 2026: "onaylıyorum" — use the zero-cost OpenCode models first and continue with Antigravity when they run out).
 *
 * Why these guards exist: Google's Antigravity terms (read 8 Dec 2026) let Google use prompts, code and conversations on
 * a free individual account to improve its products and let staff and contractors read them, and the opt-out does not
 * stop all use. So only code that is harmless to expose goes there, on an allow-list, never anything about
 * production state, accounts, keys, publishing, or AYAS's inner logic. Pure functions, no I/O (smoke-free-worker-guards.ts).
 */

/** Repo-relative folders and file prefixes the Antigravity worker may be given (forward slashes). */
export const AGY_ALLOWED = ["src/lib/v3/", "scripts/v3/", "scripts/smoke-v3-", "docs/v3/", "remotion-v3/src/", "content/v3/kategoriler/"];

/** Inside the allowed folders these stay out: publishing and accounts, the brains, the order queue. */
export const AGY_DENIED = ["/publish/", "/council/", "/orders/", "/youtube/", "/auth/", "/secrets/"];

/**
 * The sparse-checkout patterns of the Antigravity worktree (scripts/v3/yan-beyin-ajan.mjs): the allow-list's folders,
 * the smoke prefix and the repo's own AGENTS.md/tsconfig.json, then one negated non-cone pattern per denied folder under
 * each allowed folder (`!src/lib/v3/council/`). Non-cone patterns are gitignore-style and a later `!` line excludes,
 * so a denied folder stays out of the working tree even though its parent root is included (proven with a real
 * `git sparse-checkout set --no-cone` on a temp worktree). Pure: no I/O, testable without an engine or a process.
 */
export function agySparsePatterns() {
  const roots = AGY_ALLOWED.filter((p) => p.endsWith("/"));
  const denied = roots.flatMap((root) => AGY_DENIED.map((d) => `!${root}${d.slice(1)}`));
  return [...AGY_ALLOWED.map((p) => (p.endsWith("/") ? p : `${p}*`)), ...denied, "AGENTS.md", "tsconfig.json"];
}

// OpenCode 2.4.4 reads this `permission` object form (proven 3 Dec 2026: a denied `git push` came back "Permission denied:
// shell" and the run went on). It is handed over through OPENCODE_CONFIG to a private (--standalone) server: an
// opencode.jsonc inside the worktree made the shared background service hang every run without a word.
export const SECRET_FILES = ["*.env*", "*.key", "*.pem", "*credentials*", "*secret*", "*token*.json", "*private*"];
export const FORBIDDEN_SHELL = ["git push*", "git merge*", "git reset*", "git rebase*", "git checkout*", "git switch*", "git worktree*", "git branch -D*", "rm -rf*", "Remove-Item*"];
/** The permission config shared with the side-brain adapter (scripts/v3/yan-beyin-ajan.mjs). */
export const PERMISSIONS = {
  $schema: "https://opencode.ai/config.json",
  permission: {
    edit: { "*": "allow", ...Object.fromEntries(SECRET_FILES.map((p) => [p, "deny"])) },
    read: { "*": "allow", ...Object.fromEntries(SECRET_FILES.map((p) => [p, "deny"])) },
    bash: { "*": "allow", ...Object.fromEntries(FORBIDDEN_SHELL.map((p) => [p, "deny"])) },
  },
};

/** Words in a brief that mean it touches something private. */
const PRIVATE_WORDS = /(\.env|token|secret|refresh|client\.json|password|passwor|api[_-]?key|credential|private[\\/]|oauth|cookie|ayas|owner-kurallari|kanal-hedefleri)/i;

const norm = (p) => p.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();

/** A reason the path list may not go to Antigravity, or undefined when every path is allowed. */
export function agyPathRefusal(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return "--paths is required for the agy engine (a comma list of repo paths)";
  for (const raw of paths) {
    const p = norm(raw);
    if (p.includes("..") || /^[a-z]:/.test(p) || p.startsWith("/")) return `path ${raw} is not repo-relative`;
    if (!AGY_ALLOWED.some((a) => p.startsWith(a))) return `path ${raw} is outside the Antigravity allow-list (${AGY_ALLOWED.join(", ")})`;
    if (AGY_DENIED.some((d) => `/${p}`.includes(d))) return `path ${raw} is on the Antigravity deny-list (${AGY_DENIED.join(" ")})`;
  }
  return undefined;
}

/** A reason the brief text may not go to Antigravity, or undefined when it looks harmless. */
export function agyBriefRefusal(brief) {
  const hit = PRIVATE_WORDS.exec(brief);
  return hit ? `the brief mentions "${hit[0]}" — private matters never go to Antigravity` : undefined;
}

/** Whether OpenCode's free models are out: its one-line check did not answer "pong" (limit reached, error, time-out). */
export function opencodeOut(output) {
  return !/\bpong\b/i.test(output ?? "");
}
