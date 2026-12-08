/**
 * Smoke: the guards that decide what the free worker may hand to Antigravity (a Google service that may use prompts
 * and code to improve its products). No process, no network.
 * Run: npx tsx scripts/smoke-free-worker-guards.ts
 */
import assert from "node:assert/strict";
import { agyBriefRefusal, agyPathRefusal, opencodeOut } from "./free-worker-guards.mjs";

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

scenario("OpenCode counts as out unless it answered pong", () => {
  assert.equal(opencodeOut("pong"), false);
  assert.equal(opencodeOut("Free usage limit reached"), true);
  assert.equal(opencodeOut(""), true);
  assert.equal(opencodeOut(undefined), true);
});

console.log(`PASS (${scenarios} scenarios)`);
