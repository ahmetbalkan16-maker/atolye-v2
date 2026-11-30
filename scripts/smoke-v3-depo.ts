/**
 * V3 smoke: the Depo agent (DepoStore, DepoIngest, scripts/v3/depo.ts, the Brain console view). Synthetic temp folders and
 * a synthetic git repository only — no real runtime data, no network, no model, no spend.
 * Run: npx tsx scripts/smoke-v3-depo.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadAtolyeBrainsView } from "../src/lib/v3/council/BrainsReport";
import { recordCase } from "../src/lib/v3/council/DevBrain";
import { headingDate, ingestDepo } from "../src/lib/v3/depo/DepoIngest";
import { appendDepo, cleanDepoText, depoDir, depoId, isSensitivePath, loadDepoView, readDepo, searchDepo, summarizeDepo } from "../src/lib/v3/depo/DepoStore";
import { buildLedger, recordFromMaliyet } from "../src/lib/v3/finance/ExpenseLedger";
import { collectSpend } from "../src/lib/v3/finance/SpendSources";

let scenarios = 0;
const scenario = async (name: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
  } catch (e) {
    throw new Error(`${name}: ${(e as Error).message}`);
  }
  scenarios++;
};

const tmp = mkdtempSync(path.join(os.tmpdir(), "v3-depo-"));
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const write = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

// ---- the synthetic world ----
const repo = path.join(tmp, "repo");
const work = path.join(tmp, "work");
const ayasData = path.join(repo, "data");
const handover = path.join(tmp, "handover");
mkdirSync(repo, { recursive: true });
sh(repo, "init", "-q", "-b", "main");
write(path.join(repo, "a.txt"), "1");
sh(repo, "add", "."); sh(repo, "commit", "-q", "-m", "feat(v3): first thing");
write(path.join(repo, "b.txt"), "2");
write(path.join(repo, ".env.local"), "OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwx");
sh(repo, "add", "-f", "."); sh(repo, "commit", "-q", "-m", "fix(v3): the second\n\nbody\n\nDers-gelistirici[x]: Do the thing this way.\nVaka[y]: seen here\nVaka-neden: because");
sh(repo, "checkout", "-q", "-b", "claude/feat");
write(path.join(repo, "c.txt"), "3");
sh(repo, "add", "."); sh(repo, "commit", "-q", "-m", "feat(depo): third on a branch");
const shas = sh(repo, "log", "--all", "--format=%H").trim().split(/\r?\n/);
write(path.join(repo, "ATOLYE_CHECKPOINT.md"), "# CP\n\n## 30 Kasım 2026 (2) — Depo agent built\n\nThe depo agent records things and the first real line of this section follows here.\n\n## 2026-11-26 — Office realism\n\n- Light scenes were added to the office as described in detail.\n\n## Undated old heading\n\nSomething old.\n");
write(path.join(handover, "SESSION_2026-11-30", "RAPOR.md"), "# The handover report\n\nThe first real paragraph of the handover report is here.\n");
write(path.join(handover, "SESSION_2026-11-30", ".env.md"), "# secret\n\nOPENAI_KEY here\n");
write(path.join(handover, "SESSION_2026-11-30", "secrets-notes.md"), "# secrets\n\nnot to be ingested at all\n");
write(path.join(handover, "NOT_A_SESSION", "x.md"), "# not read\n");

const orderId = "20261101T100000-test-battle";
write(path.join(work, "_kutuphane", "siparisler", `${orderId}.json`), JSON.stringify({ id: orderId, konu: "Test battle", donem: "d", sure: "3dk", dil: "en", ton: "mizahi", kaynak: "ayas", olusturuldu: "2026-11-01T10:00:00.000Z", durum: "teslim", bitis: "2026-11-01T11:00:00.000Z", cikti: path.join(work, "bolumler", orderId), yayin: { durum: "planlandi", onay: "2026-11-01T12:00:00.000Z", yayinZamani: "2026-11-03T10:00:00.000Z", videoId: "VID123", url: "https://youtu.be/VID123" } }));
write(path.join(work, "_kutuphane", "siparisler", "20261102T100000-running.json"), JSON.stringify({ id: "20261102T100000-running", konu: "Still running", donem: "d", sure: "3dk", dil: "en", ton: "x", kaynak: "ayas", olusturuldu: "2026-11-02T10:00:00.000Z", durum: "calisiyor" }));
const maliyet = { tavanUsd: 1, toplamUsd: 0.5, adimlar: [{ step: "a", costUsd: 0.25 }, { step: "b", costUsd: 0.25 }] };
write(path.join(work, "bolumler", orderId, "maliyet.json"), JSON.stringify(maliyet));
write(path.join(work, "bolumler", orderId, "youtube.json"), JSON.stringify({ paket: { basliklar: ["Test Battle: The Full Story"] } }));
write(path.join(work, "bolumler", "20261105T100000-short", "yukleme.json"), JSON.stringify({ videoId: "SHORT1", url: "https://youtu.be/SHORT1", yuklendi: "2026-11-05T10:00:00.000Z", baslik: "A Short" }));
write(path.join(work, "_kutuphane", "gelisim", "isler", "job-1", "arastirma.md"), "# Geliştirici beyninin araştırması — A research title\n\nTarih: 2026-11-06T13:54:03.694Z · model: x\n\n**Kararı:** değişiklik gerekiyor\n");
write(path.join(ayasData, "brain", "self-improvement", "update-trials", "auto-live-publish.json"), JSON.stringify({ schemaVersion: 1, attempts: [{ commitSha: "a".repeat(40), status: "PUBLISHED", startedAt: "2026-11-06T10:00:00.000Z", finishedAt: "2026-11-06T10:02:00.000Z", summary: "D:\\path\\secret" }, { commitSha: "b".repeat(40), status: "ROLLED_BACK", startedAt: "2026-11-07T10:00:00.000Z", finishedAt: "2026-11-07T10:02:00.000Z" }] }));
const contentRoot = path.join(repo, "content", "v3");
write(path.join(contentRoot, "sabit-giderler.json"), JSON.stringify({ giderler: [{ ad: "Elektrik", kategori: "Sabit", tutar: 500, para_birimi: "TRY", donem: "tek", baslangic: "2026-11" }] }));
const base = { repoRoot: repo, workRoot: work, contentRoot, ayasData, handoverRoot: handover, anaDal: "main", tumu: true, now: new Date("2026-11-30T12:00:00.000Z") } as const;

async function main() {
  await recordCase(work, { id: "el-1", tarih: "2026-11-13T11:11:31.918Z", kaynak: "el", konu: "siege script", belirti: "Baghdad surrender line went to the wrong commander", beyinler: ["kurgu"] });

  await scenario("store: id is sha1(tur|key), idempotent append, yearly file", async () => {
    const w = path.join(tmp, "w1");
    const input = { tur: "oturum" as const, anahtar: "k1", tarih: "2026-03-04T10:00:00Z", baslik: "Title", ozet: "Sum", isaretci: "p" };
    assert.equal(depoId("oturum", "k1"), depoId("oturum", "k1"));
    assert.notEqual(depoId("oturum", "k1"), depoId("vaka", "k1"));
    const a = await appendDepo(w, [input, { ...input, tarih: "2027-01-01T00:00:00Z", anahtar: "k2" }]);
    assert.equal(a.eklenen, 2);
    const b = await appendDepo(w, [input]);
    assert.equal(b.eklenen, 0);
    assert.equal(b.atlanan, 1);
    assert.deepEqual(readdirSync(depoDir(w)).sort(), ["kayit-2026.jsonl", "kayit-2027.jsonl"]);
    assert.equal((await readDepo(w)).kayitlar.length, 2);
  });

  await scenario("store: summary cut at 300, secrets and e-mails redacted, control characters folded", async () => {
    const w = path.join(tmp, "w2");
    await appendDepo(w, [{ tur: "oturum", anahtar: "k", tarih: "2026-03-04T10:00:00Z", baslik: "T", ozet: `${"x".repeat(400)} sk-abcdefghijklmnopqrstuvwxyz token=abc123 me@example.com`, isaretci: "p" }]);
    const r = (await readDepo(w)).kayitlar[0]!;
    assert.ok(r.ozet.length <= 300);
    const redacted = cleanDepoText("key sk-abcdefghijklmnopqrstuvwxyz, password: hunter2, a.b@c.example\u0007 ok", 300);
    assert.ok(!/sk-abc|hunter2|@c\.example|\u0007/.test(redacted), redacted);
    assert.ok(redacted.includes("[gizli]"));
  });

  await scenario(".env and key paths are refused and never written", async () => {
    for (const p of [".env", "x/.env.local", "D:\\a\\.env.v3.local", "id_rsa", "a/server.pem", "credentials.json", "SESSION/.env.md"]) assert.ok(isSensitivePath(p), p);
    for (const p of ["src/environment.ts", "docs/env-notes.md", "a/b.ts"]) assert.ok(!isSensitivePath(p), p);
    const w = path.join(tmp, "w3");
    const r = await appendDepo(w, [{ tur: "el_raporu", anahtar: "a/.env.md", tarih: "2026-03-04T10:00:00Z", baslik: "T", ozet: "s", isaretci: "D:\\h\\.env.local" }, { tur: "oturum", anahtar: "ok", tarih: "nope", baslik: "T", ozet: "s", isaretci: "p" }, { tur: "maliyet", anahtar: "m", tarih: "2026-03-04T10:00:00Z", baslik: "T", ozet: "s", isaretci: "p", tutar: 3 }]);
    assert.equal(r.eklenen, 0);
    assert.equal(r.reddedilen.length, 3);
    assert.ok(!existsSync(depoDir(w)), "nothing was written");
  });

  await scenario("a bad line is skipped and counted; a line with no newline does not swallow the next record", async () => {
    const w = path.join(tmp, "w4");
    await appendDepo(w, [{ tur: "oturum", anahtar: "k1", tarih: "2026-03-04T10:00:00Z", baslik: "First", ozet: "s", isaretci: "p" }]);
    const file = path.join(depoDir(w), "kayit-2026.jsonl");
    appendFileSync(file, "{not json\n{\"id\":1}\n");
    appendFileSync(file, JSON.stringify({ id: "zz", tur: "oturum", tarih: "2026-03-05T10:00:00Z", baslik: "Cut", ozet: "", isaretci: "p" })); // crash: no newline
    await appendDepo(w, [{ tur: "oturum", anahtar: "k2", tarih: "2026-03-06T10:00:00Z", baslik: "Second", ozet: "s", isaretci: "p" }]);
    const r = await readDepo(w);
    assert.equal(r.bozuk, 2);
    assert.deepEqual(r.kayitlar.map((x) => x.baslik), ["First", "Cut", "Second"]);
    assert.equal((await summarizeDepo(w)).bozuk, 2);
  });

  await scenario("search: finds by words, by phrase and by sha, filters by type, newest first on a tie", async () => {
    const w = path.join(tmp, "w5");
    await appendDepo(w, [
      { tur: "commit", anahtar: "abc1234", tarih: "2026-03-04T10:00:00Z", baslik: "feat(v3): naval steps for ships", ozet: "4 dosya", isaretci: "abc1234def" },
      { tur: "vaka", anahtar: "c1", tarih: "2026-03-05T10:00:00Z", baslik: "naval map", ozet: "ships stood on land", isaretci: "vaka:c1" },
      { tur: "oturum", anahtar: "o1", tarih: "2026-03-06T10:00:00Z", baslik: "Osmanlı kuşatması", ozet: "Constantinople", isaretci: "p" },
    ]);
    const naval = await searchDepo(w, "naval ships");
    assert.deepEqual(naval.map((r) => r.tur).sort(), ["commit", "vaka"]);
    assert.equal((await searchDepo(w, "naval ships", { tur: "vaka" })).length, 1);
    assert.equal((await searchDepo(w, "abc1234"))[0]?.tur, "commit");
    assert.equal((await searchDepo(w, "Osmanli kusatmasi"))[0]?.tur, "oturum", "Turkish letters are folded");
    assert.equal((await searchDepo(w, "zzzz nothing")).length, 0);
  });

  await scenario("headingDate reads Turkish and ISO dates", () => {
    assert.equal(headingDate("30 Kasım 2026 (2) — x"), "2026-11-30T12:00:00.000Z");
    assert.equal(headingDate("2026-11-26 — x"), "2026-11-26T12:00:00.000Z");
    assert.equal(headingDate("AYAS REPORT - 2026-09-12"), "2026-09-12T12:00:00.000Z");
    assert.equal(headingDate("Pipeline Observability UI Layer"), undefined);
    assert.equal(headingDate("3 Ağustos 2026 x"), "2026-08-03T12:00:00.000Z");
  });

  let first: Awaited<ReturnType<typeof ingestDepo>>;
  await scenario("ingest: every source is recorded once; the .env handover files and the running order are not", async () => {
    first = await ingestDepo(base);
    assert.deepEqual(first.hatalar, []);
    const part = (t: string) => first.parcalar.find((p) => p.tur === t)!;
    assert.equal(part("commit").eklenen, 3);
    assert.equal(part("vaka").eklenen, 1);
    assert.equal(part("oturum").eklenen, 2, "two dated headings");
    assert.equal(part("oturum").gecilen, 1, "the undated heading is counted");
    assert.equal(part("el_raporu").eklenen, 1);
    assert.equal(part("el_raporu").reddedilen, 2, ".env.md and secrets-notes.md refused");
    assert.equal(part("video").eklenen, 1);
    assert.equal(part("video").gecilen, 1, "the running order waits");
    assert.equal(part("yayin").eklenen, 2, "an order's upload and a hand-made Short");
    assert.equal(part("arastirma").eklenen, 1);
    assert.equal(part("canli").eklenen, 1, "only the PUBLISHED attempt");
    const all = (await readDepo(work)).kayitlar;
    assert.ok(!all.some((r) => /\.env|secrets-notes|sk-abc/.test(JSON.stringify(r))), "no secret path or key in the book");
    const commit = all.find((r) => r.tur === "commit" && r.isaretci === shas.find((s) => all.some((a) => a.isaretci === s && /the second/.test(a.baslik)))!)!;
    assert.match(commit.ozet, /2 dosya; 1 ders, 1 vaka satırı; dal: main/);
    const branchCommit = all.find((r) => /third on a branch/.test(r.baslik))!;
    assert.match(branchCommit.ozet, /dal: claude\/feat/);
    assert.ok(all.every((r) => r.ozet.length <= 300 && r.isaretci.length <= 260));
  });

  await scenario("ingest: a second pass adds nothing (idempotent)", async () => {
    const before = (await readDepo(work)).kayitlar.length;
    const again = await ingestDepo(base);
    assert.equal(again.eklenen, 0);
    assert.equal((await readDepo(work)).kayitlar.length, before);
    const normal = await ingestDepo({ ...base, tumu: false });
    assert.equal(normal.eklenen, 0, "the default window adds nothing new either");
  });

  await scenario("cost: the video record and the monthly total equal the expense table's own numbers; TRY and USD stay apart", async () => {
    const all = (await readDepo(work)).kayitlar;
    const video = all.find((r) => r.tur === "video")!;
    const ledgerRec = recordFromMaliyet(maliyet, { kaynak: "x", ay: "2026-11", video: orderId, kategori: "video" });
    assert.equal(video.tutar, ledgerRec.tutar);
    assert.equal(video.paraBirimi, "USD");
    assert.equal(video.ay, "2026-11");
    const spend = await collectSpend({ workRoot: work, ayasData, fixedFile: path.join(contentRoot, "sabit-giderler.json"), now: base.now });
    const ledger = buildLedger(spend.records, spend.usage, { donemsiz: spend.donemsiz, notlar: spend.notlar });
    const row = ledger.aylikToplam.find((r) => r.ay === "2026-11" && r.durum === "gerceklesen")!;
    assert.equal(row.usd?.toplam, 0.5);
    assert.equal(row.try?.toplam, 500);
    const s = await summarizeDepo(work);
    const usd = s.aylar.find((a) => a.ay === "2026-11" && a.paraBirimi === "USD")!;
    const tl = s.aylar.find((a) => a.ay === "2026-11" && a.paraBirimi === "TRY")!;
    assert.equal(usd.tutar, row.usd?.toplam);
    assert.equal(tl.tutar, row.try?.toplam);
    assert.equal(s.aylar.length, 2, "one total per currency, never added together");
  });

  await scenario("cost: a changed month total is recorded again and the newest one is the summary", async () => {
    write(path.join(work, "bolumler", orderId, "maliyet.json"), JSON.stringify({ tavanUsd: 1, adimlar: [{ step: "a", costUsd: 0.25 }, { step: "b", costUsd: 0.25 }, { step: "c", costUsd: 0.5 }] }));
    const r = await ingestDepo(base);
    assert.equal(r.parcalar.find((p) => p.tur === "maliyet")!.eklenen, 1, "only the USD total changed");
    const s = await summarizeDepo(work);
    assert.equal(s.aylar.find((a) => a.paraBirimi === "USD")!.tutar, 1);
    assert.equal(s.aylar.find((a) => a.paraBirimi === "TRY")!.tutar, 500);
  });

  await scenario("a source that cannot be read is named and the others still run", async () => {
    const w = path.join(tmp, "w6");
    const r = await ingestDepo({ ...base, workRoot: w, repoRoot: path.join(tmp, "no-such-repo"), handoverRoot: path.join(tmp, "no-handover") });
    assert.ok(r.hatalar.some((h) => h.startsWith("commit:")));
    assert.ok(r.hatalar.some((h) => h.startsWith("checkpoint:")));
    assert.ok(r.hatalar.some((h) => h.startsWith("el raporu:")));
    assert.ok(r.parcalar.some((p) => p.tur === "maliyet"), "the other sources ran");
  });

  await scenario("CLI: ozet, son, ara, ekle against a temp root (Turkish output)", () => {
    const env = { ...process.env, ATOLYE_V3_WORK_ROOT: work };
    const run = (...a: string[]) => execFileSync(process.execPath, ["--import", "tsx", path.join("scripts", "v3", "depo.ts"), ...a], { cwd: process.cwd(), env, encoding: "utf8" });
    assert.match(run("ozet"), /depo: \d+ kayıt/);
    assert.match(run("ara", "Test battle"), /Test battle/);
    assert.match(run("son", "--tur", "canli", "--n", "1"), /Canlıya alındı/);
    assert.match(run("ekle", "--tur", "oturum", "--baslik", "Elle", "--ozet", "elle eklendi", "--isaretci", "yok"), /kaydedildi/);
    assert.throws(() => run("ekle", "--tur", "oturum", "--baslik", "X", "--ozet", "y", "--isaretci", "D:\\a\\.env.local"), /reddedildi/);
    assert.throws(() => run("ara", "x", "--tur", "uydurma"), /bilinmeyen tür/);
  });

  await scenario("Brain console view: counts and last 10; absent when nothing was recorded (old output identical)", async () => {
    const empty = path.join(tmp, "w7");
    mkdirSync(empty, { recursive: true });
    assert.equal(await loadDepoView(empty), undefined);
    const withNone = await loadAtolyeBrainsView(empty);
    assert.equal("depo" in withNone, false);
    const v = await loadAtolyeBrainsView(work);
    assert.ok(v.depo && v.depo.toplam > 10 && v.depo.son.length === 10);
    assert.ok(v.depo.turler.some((t) => t.tur === "commit" && t.adet === 3));
    assert.ok(v.depo.son.every((r, i, a) => i === 0 || a[i - 1]!.tarih >= r.tarih), "newest first");
  });

  await scenario("import closure of DepoStore: no process, network, memory writer or ingest module", () => {
    const root = process.cwd();
    const seen = new Set<string>();
    const queue = [path.join(root, "src/lib/v3/depo/DepoStore.ts")];
    const FORBIDDEN_FILES = /\/(Proc|ExperienceMemory|CommitLessons|DepoIngest|SpendSources|DevResearch|MeaningCache)\.ts$/;
    const SPAWNS = /from\s+["'](?:node:)?child_process["']|require\(["'](?:node:)?child_process["']\)/;
    const NETWORK = /(?<![.\w])fetch\s*\(|from\s+["'](?:node:)?https?["']|new\s+WebSocket\b/;
    const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const rel = path.relative(root, file).replace(/\\/g, "/");
      assert.ok(!FORBIDDEN_FILES.test(`/${rel}`), `${rel} must not be reachable from DepoStore`);
      const text = readFileSync(file, "utf8");
      assert.ok(!SPAWNS.test(text), `${rel} starts processes`);
      assert.ok(!NETWORK.test(stripComments(text)), `${rel} uses the network`);
      for (const m of text.matchAll(/(?:from|import)\s+["'](\.[^"']+)["']/g)) {
        const base = path.resolve(path.dirname(file), m[1]!);
        const next = [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((c) => existsSync(c));
        if (next) queue.push(next);
      }
    }
    assert.ok(seen.has(path.join(root, "src/lib/v3/depo/DepoStore.ts")), "the walk started at DepoStore");
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

main()
  .catch((e: Error) => {
    console.error(e.stack ?? e.message);
    process.exitCode = 1;
  })
  .finally(() => rmSync(tmp, { recursive: true, force: true }));
