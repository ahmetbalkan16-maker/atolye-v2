/**
 * Smoke: the shared temp folder's sweep (TempSweep; owner, 7 Dec 2026). Old mkdtemp test folders go, hand-named work
 * files, AYAS's patch sandboxes, young folders and a junction's target stay. No network, no model.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { sharedTempDir, SWEEP_NAME, sweepCandidates, sweepTemp } from "../src/lib/v3/util/TempSweep";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>) {
  await fn();
  scenarios++;
  console.log(`  ok - ${name}`);
}

const DAY = 24 * 3_600_000;

async function main() {
  await scenario("the name shape: suites' mkdtemp folders only", () => {
    for (const n of ["ayas-proposal-approval-x1Y2z3", "v-beceri-AbC123", "v3-motion-q9w8e7", "puppeteer_dev_chrome_profile-Ab12Cd", "ayas-guard-tx-1a2b3c"]) assert.ok(SWEEP_NAME.test(n), n);
    for (const n of ["lale", "bagdat-inceleme", "msg.txt", "live-publish-3b11cc05", "gaug-onizleme3", "edit.mjs"]) assert.ok(!SWEEP_NAME.test(n), n);
  });

  await scenario("candidates: old and of the right shape, oldest first; patch sandboxes and young folders never", () => {
    const now = Date.parse("2026-12-07T12:00:00Z");
    const got = sweepCandidates([
      { name: "v-yt-sec-AAAAAA", mtimeMs: now - 5 * DAY },
      { name: "ayas-health-BBBBBB", mtimeMs: now - 10 * DAY },
      { name: "v-kurul-CCCCCC", mtimeMs: now - 1 * DAY },
      { name: "ayas-patch-sandbox-763961a1-c267-415a-b630-a83444b3852c", mtimeMs: now - 30 * DAY },
      { name: "bagdat-inceleme", mtimeMs: now - 30 * DAY },
    ], now);
    assert.deepEqual(got, ["ayas-health-BBBBBB", "v-yt-sec-AAAAAA"], "assert.deepEqual(got, [\"ayas-health-BBBBBB\", \"v-yt-sec-AAAAAA\"])");
  });

  await scenario("the shared temp folder is <production>\\private\\temp beside the repo's parent", () => {
    assert.equal(sharedTempDir(path.join("D:", "P", "Atolye", "atolye-v2")), path.join("D:", "P", "private", "temp"), "assert.equal(sharedTempDir(path.join(\"D:\", \"P\", \"Atolye\", \"atolye-v2\")), path.join(\"D:\", \"P\", \"private\", \"temp\"))");
  });

  await scenario("a real sweep removes old test folders, keeps the rest, and never follows a junction", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "sweep-smoke-"));
    try {
      const temp = path.join(root, "temp");
      const precious = path.join(root, "precious");
      mkdirSync(temp);
      mkdirSync(precious);
      writeFileSync(path.join(precious, "keep.txt"), "x");
      const old = (Date.now() - 5 * DAY) / 1000;
      const make = (name: string, aged: boolean) => {
        const p = path.join(temp, name);
        mkdirSync(p);
        writeFileSync(path.join(p, "f.txt"), "x");
        if (aged) utimesSync(p, old, old);
        return p;
      };
      const linked = make("v-beceri-AbC123", false);
      symlinkSync(precious, path.join(linked, "data"), "junction");
      utimesSync(linked, old, old);
      make("ayas-guard-tx-1a2b3c", true);
      make("v-kurul-Zz9Yy8", false);
      make("ayas-patch-sandbox-0720006f-fb74-4b69-9138-bc1ad5db88f7", true);
      make("lale", true);
      const r = await sweepTemp(temp);
      assert.equal(r.silinen, 2, "assert.equal(r.silinen, 2)");
      assert.equal(r.hata, 0, "assert.equal(r.hata, 0)");
      assert.ok(!existsSync(linked) && !existsSync(path.join(temp, "ayas-guard-tx-1a2b3c")), "assert.ok(!existsSync(linked) && !existsSync(path.join(temp, \"ayas-guard-tx-1a2b3c\")))");
      for (const n of ["v-kurul-Zz9Yy8", "ayas-patch-sandbox-0720006f-fb74-4b69-9138-bc1ad5db88f7", "lale"]) assert.ok(existsSync(path.join(temp, n)), n);
      assert.ok(existsSync(path.join(precious, "keep.txt")), "the junction's target stays");
      assert.match(r.ozet, /^temp temizliği: 2 eski test klasörü silindi; klasörde 3 öğe$/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  await scenario("a run past its time stops and says so", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "sweep-smoke-"));
    try {
      const old = (Date.now() - 5 * DAY) / 1000;
      for (const n of ["v-a-AAAAAA", "v-b-BBBBBB"]) {
        mkdirSync(path.join(root, n));
        utimesSync(path.join(root, n), old, old);
      }
      const r = await sweepTemp(root, { maxMs: -1 });
      assert.equal(r.silinen, 0, "assert.equal(r.silinen, 0)");
      assert.equal(r.yarim, true, "assert.equal(r.yarim, true)");
      assert.match(r.ozet, /süre doldu/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
