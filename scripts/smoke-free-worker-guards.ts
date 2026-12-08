/**
 * Smoke: the guards that decide what the free worker may hand to Antigravity (a Google service that may use prompts
 * and code to improve its products). No process, no network.
 * Run: npx tsx scripts/smoke-free-worker-guards.ts
 */
import assert from "node:assert/strict";
import { agyBriefRefusal, agyPathRefusal, agySparsePatterns, opencodeOut, AGY_ALLOWED, AGY_DENIED } from "./free-worker-guards.mjs";

let scenarios = 0;
function scenario(name: string, fn: () => void) {
  try {
    fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
}

scenario("allowed V3 utility and smoke paths pass", () => {
  assert.equal(agyPathRefusal(["src/lib/v3/util/Gpu.ts", "scripts/smoke-v3-gpu.ts", "docs/v3/FAZ_RAPORLARI.md"]), undefined);
  assert.equal(agyPathRefusal(["scripts\\v3\\vaka.ts"]), undefined, "backslashes are normalised");
});

scenario("publishing, brains, orders and accounts are refused even inside V3", () => {
  for (const p of ["src/lib/v3/publish/YoutubeAuth.ts", "src/lib/v3/council/QualityGate.ts", "src/lib/v3/orders/ProductionOrders.ts", "src/lib/v3/youtube/x.ts"]) {
    assert.match(agyPathRefusal([p]) ?? "", /deny-list/, p);
  }
});

scenario("everything outside the allow-list is refused", () => {
  for (const p of ["src/lib/production/ProductionAcceptance.ts", "src/lib/ayas/x.ts", "app/api/x/route.ts", ".env.local", "data/projects/a.json", "package.json", "src/lib/brain/x.ts"]) {
    assert.match(agyPathRefusal([p]) ?? "", /allow-list/, p);
  }
});

scenario("an empty list, a parent-folder escape and an absolute path are refused", () => {
  assert.match(agyPathRefusal([]) ?? "", /required/);
  assert.match(agyPathRefusal(["src/lib/v3/../production/x.ts"]) ?? "", /not repo-relative/);
  assert.match(agyPathRefusal(["D:/ÜRETİM/x.ts"]) ?? "", /not repo-relative/);
  assert.match(agyPathRefusal(["/etc/passwd"]) ?? "", /not repo-relative/);
});

scenario("a brief that names a secret, account or AYAS internals is refused", () => {
  for (const b of ["read .env.local and fix it", "use the refresh token", "change the AYAS approval", "see private/logs", "the OAuth client.json"]) {
    assert.ok(agyBriefRefusal(b), b);
  }
  assert.equal(agyBriefRefusal("Add a unit scenario for waitForFreeGpuMemory in smoke-v3-gpu.ts"), undefined);
});

scenario("the Antigravity sparse checkout includes the allow-list and negates every denied folder", () => {
  const patterns = agySparsePatterns();
  assert.ok(patterns.includes("src/lib/v3/"), "an allow-list folder is included");
  assert.ok(patterns.includes("scripts/smoke-v3-*"), "the smoke prefix stays a glob");
  assert.ok(patterns.includes("AGENTS.md") && patterns.includes("tsconfig.json"), "the repo root files are included");
  for (const root of AGY_ALLOWED.filter((p) => p.endsWith("/"))) {
    for (const denied of AGY_DENIED) {
      const expected = `!${root}${denied.slice(1)}`;
      assert.ok(patterns.includes(expected), `${expected} is missing`);
    }
  }
  for (const name of ["council", "publish", "orders", "youtube", "auth", "secrets"]) {
    assert.ok(patterns.includes(`!src/lib/v3/${name}/`), `${name} must be excluded under the V3 library`);
  }
  assert.equal(patterns.some((p) => p.startsWith("!") && !AGY_DENIED.some((d) => p.includes(d))), false, "every negation comes from the deny-list");
});

scenario("OpenCode counts as out unless it answered pong", () => {
  assert.equal(opencodeOut("pong"), false);
  assert.equal(opencodeOut("Free usage limit reached"), true);
  assert.equal(opencodeOut(""), true);
  assert.equal(opencodeOut(undefined), true);
});

console.log(`PASS (${scenarios} scenarios)`);
