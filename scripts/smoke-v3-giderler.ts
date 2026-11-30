/**
 * V3 smoke: the expense table (ExpenseLedger + scripts/v3/giderler.ts). Synthetic temp folders only — no real runtime
 * data, no network, no spend.
 * Run: npx tsx scripts/smoke-v3-giderler.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildLedger,
  expandFixedCosts,
  isTrialFolder,
  monthOfFolder,
  monthsBetween,
  parseFixedCosts,
  recordFromAyasUsage,
  recordFromMaliyet,
  recordsFromCycles,
  recordsFromWriteExams,
  renderCsv,
  renderMarkdown,
  renderText,
  sumCell,
  usageFromProposals,
  type SpendRecord,
} from "../src/lib/v3/finance/ExpenseLedger";

let scenarios = 0;
const ok = (name: string, fn: () => void) => {
  try {
    fn();
  } catch (e) {
    throw new Error(`${name}: ${(e as Error).message}`);
  }
  scenarios++;
};

const meta = (over: Record<string, unknown> = {}) => ({ kaynak: "f.json", ay: "2026-11", video: "v1", kategori: "video" as const, ...over });
const maliyet = (costs: unknown[], total?: number) => ({ tavanUsd: 1, toplamUsd: total ?? costs.reduce<number>((a, c) => a + (typeof c === "number" ? c : 0), 0), adimlar: costs.map((c, i) => ({ step: `s${i}`, provider: "openai", model: "gpt-4.1-mini", costUsd: c })) });

// A. a video's ledger is summed from its steps; an unpriced step stays unknown, never zero.
ok("A sum", () => {
  const r = recordFromMaliyet(maliyet([0.1, 0.25, 0.000182]), meta());
  assert.equal(r.tutar, 0.350182);
  assert.equal(r.paraBirimi, "USD");
  assert.equal(r.adim, 3);
  assert.equal(r.bilinmeyen, undefined);
});
ok("A2 unknown step", () => {
  const r = recordFromMaliyet(maliyet([0.1, undefined, "x"]), meta());
  assert.equal(r.tutar, 0.1);
  assert.equal(r.bilinmeyen, 2);
  const l = buildLedger([r], []);
  assert.equal(sumCell(l.aylik[0]!.usd, (n) => `$${n}`), "$0.1 + 2 bilinmiyor");
  assert.equal(l.videolar[0]!.bilinmeyen, 2);
});
ok("A3 unreadable ledger is unknown, not zero", () => {
  const r = recordFromMaliyet({ foo: 1 }, meta());
  assert.equal(r.tutar, null);
  assert.equal(sumCell(buildLedger([r], []).aylik[0]!.usd, (n) => `$${n}`), "bilinmiyor");
});
ok("A4 toplamUsd mismatch is said, steps win", () => {
  const r = recordFromMaliyet(maliyet([0.2], 0.5), meta());
  assert.equal(r.tutar, 0.2);
  assert.match(r.not ?? "", /toplamUsd/);
});

// B. months and trial folders.
ok("B month of folder", () => {
  assert.deepEqual(monthOfFolder("20261127T145623-x"), { ay: "2026-11", kaynak: "klasör adı" });
  assert.equal(monthOfFolder("mohac-taktik-v2-2026-10-26")?.ay, "2026-10");
  assert.equal(monthOfFolder("deneme-hannibal-1", "2026-10-22T07:00:00Z")?.kaynak, "yapım raporu");
  assert.equal(monthOfFolder("deneme-hannibal-1", undefined, "2026-09-01T00:00:00Z")?.kaynak, "dosya tarihi");
  assert.equal(monthOfFolder("deneme-hannibal-1"), undefined);
  assert.equal(monthOfFolder("20261327T145623-x"), undefined);
});
ok("B2 trial folders", () => {
  assert.equal(isTrialFolder("deneme-hannibal-1"), true);
  assert.equal(isTrialFolder("olcut-rubicon-2"), true);
  assert.equal(isTrialFolder("20261022T075847-sezar-in-rubicon-u-gecmesi"), false);
  assert.equal(isTrialFolder("denemelik"), false);
});
ok("B3 monthsBetween crosses a year", () => assert.deepEqual(monthsBetween("2026-11", "2027-02"), ["2026-11", "2026-12", "2027-01", "2027-02"]));

// C. monthly rows by category; deneme apart from video; totals per month; --ay.
const rows: SpendRecord[] = [
  recordFromMaliyet(maliyet([0.5]), meta({ video: "a", ay: "2026-10" })),
  recordFromMaliyet(maliyet([0.25]), meta({ video: "b", ay: "2026-11" })),
  recordFromMaliyet(maliyet([0.125]), meta({ video: "b", ay: "2026-11", onceki: true })),
  recordFromMaliyet(maliyet([0.75]), meta({ video: "deneme-x", ay: "2026-11", kategori: "deneme" })),
  ...recordsFromCycles([{ basla: "2026-11-02T10:00:00Z", bitis: "2026-11-02T10:05:00Z", maliyetUsd: 0.0625 }, { bitis: "2026-12-01T00:00:00Z", maliyetUsd: 0.5 }, { bitis: "bozuk", maliyetUsd: 9 }], "donguler.jsonl"),
];
ok("C monthly rows", () => {
  const l = buildLedger(rows, []);
  const cell = (ay: string, kat: string) => l.aylik.find((r) => r.ay === ay && r.kategori === kat)?.usd?.toplam;
  assert.equal(cell("2026-10", "video"), 0.5);
  assert.equal(cell("2026-11", "video"), 0.375);
  assert.equal(cell("2026-11", "deneme"), 0.75);
  assert.equal(cell("2026-11", "beyin"), 0.0625);
  assert.equal(cell("2026-12", "beyin"), 0.5);
  assert.equal(l.aylik.length, 5, "a cycle with an unreadable date is not invented into a month");
  assert.deepEqual(l.aylik.map((r) => r.ay), ["2026-10", "2026-11", "2026-11", "2026-11", "2026-12"]);
  assert.equal(l.aylik.filter((r) => r.ay === "2026-11").map((r) => r.kategori).join(), "video,beyin,deneme", "category order: video, brain, trial");
  const t = (ay: string) => l.aylikToplam.find((r) => r.ay === ay)?.usd?.toplam;
  assert.equal(t("2026-11"), 1.1875);
  assert.equal(t("2026-10"), 0.5);
});
ok("C2 per video keeps earlier attempts apart and trials in their own group", () => {
  const l = buildLedger(rows, []);
  const b = l.videolar.find((v) => v.video === "b")!;
  assert.equal(b.anaUsd, 0.25);
  assert.equal(b.oncekiUsd, 0.125);
  assert.equal(b.toplamUsd, 0.375);
  assert.equal(l.videolar.find((v) => v.video === "deneme-x")!.kategori, "deneme");
  assert.equal(l.videolar.some((v) => v.video === "deneme-x" && v.kategori === "video"), false);
});
ok("C3 --ay keeps one month", () => {
  const l = buildLedger(rows, [{ ay: "2026-10", yazan: "claude", deneme: 1, is: "a" }, { ay: "2026-11", yazan: "claude", deneme: 2, is: "b" }], { ay: "2026-11" });
  assert.equal(l.ay, "2026-11");
  assert.ok(l.aylik.every((r) => r.ay === "2026-11"));
  assert.ok(l.videolar.every((v) => v.ay === "2026-11"));
  assert.equal(l.kullanim.length, 1);
});

// D. currencies stay apart; unknown currency is counted, never summed.
ok("D currencies", () => {
  const recs: SpendRecord[] = [
    { kaynak: "s", kategori: "sabit", ay: "2026-11", durum: "gerceklesen", paraBirimi: "USD", tutar: 20, baslik: "Claude" },
    { kaynak: "s", kategori: "sabit", ay: "2026-11", durum: "gerceklesen", paraBirimi: "TRY", tutar: 300, baslik: "Elektrik" },
    { kaynak: "s", kategori: "sabit", ay: "2026-11", durum: "gerceklesen", paraBirimi: null, tutar: 99, baslik: "Canva" },
    { kaynak: "s", kategori: "sabit", ay: "2026-11", durum: "gerceklesen", paraBirimi: "TRY", tutar: null, baslik: "İnternet" },
  ];
  const r = buildLedger(recs, []).aylik[0]!;
  assert.equal(r.usd?.toplam, 20);
  assert.equal(r.try?.toplam, 300);
  assert.equal(r.try?.bilinmeyen, 1);
  assert.equal(r.paraBirimiBilinmeyen, 1, "99 of unknown currency is not added to any column");
  assert.equal(sumCell(r.try, (n) => `${n} TL`), "300 TL + 1 bilinmiyor");
});
ok("D2 realised and estimated are separate rows and totals", () => {
  const recs: SpendRecord[] = [
    { kaynak: "s", kategori: "sabit", ay: "2026-11", durum: "gerceklesen", paraBirimi: "USD", tutar: 20 },
    { kaynak: "s", kategori: "sabit", ay: "2026-11", durum: "tahmin", paraBirimi: "USD", tutar: 30 },
  ];
  const l = buildLedger(recs, []);
  assert.equal(l.aylik.length, 2);
  assert.equal(l.aylikToplam.find((t) => t.durum === "gerceklesen")?.usd?.toplam, 20);
  assert.equal(l.aylikToplam.find((t) => t.durum === "tahmin")?.usd?.toplam, 30);
});

// E. fixed costs.
ok("E fixed costs expand", () => {
  const items = parseFixedCosts({
    giderler: [
      { ad: "Claude", kategori: "Abonelik", tutar: 100, para_birimi: "USD", donem: "aylik", baslangic: "2026-09", bitis: "2026-10" },
      { ad: "Canva", kategori: "Abonelik", tutar: null, para_birimi: null, donem: "aylik", baslangic: "2026-10" },
      { ad: "OpenAI yükleme", kategori: "Kredi yüklemesi", tutar: 10, para_birimi: "USD", donem: "tek", baslangic: "2026-11" },
      { ad: "Elektrik", kategori: "Elektrik", tutar: null, para_birimi: "TRY", donem: "aylik", baslangic: null },
      { ad: "Plan", kategori: "Abonelik", tutar: 5, para_birimi: "USD", donem: "tek", baslangic: "2026-11", durum: "tahmin" },
    ],
  });
  const { records, donemsiz } = expandFixedCosts(items, "2026-11", "sabit.json");
  assert.equal(records.filter((r) => r.baslik === "Claude").map((r) => r.ay).join(), "2026-09,2026-10", "bitis stops a monthly cost");
  assert.equal(records.filter((r) => r.baslik === "Canva").map((r) => r.ay).join(), "2026-10,2026-11");
  assert.equal(records.filter((r) => r.baslik === "OpenAI yükleme").length, 1);
  assert.equal(donemsiz.length, 1, "no start month: listed apart, not put in a month");
  assert.equal(donemsiz[0]!.tutar, null);
  const l = buildLedger(records, [], { donemsiz });
  const nov = l.aylik.filter((r) => r.ay === "2026-11");
  assert.equal(nov.find((r) => r.kategori === "kredi")?.usd?.toplam, 10);
  const novTotal = l.aylikToplam.find((t) => t.ay === "2026-11" && t.durum === "gerceklesen")!;
  assert.equal(novTotal.usd, null, "the cash top-up is not in the total (USD) — only Canva (unknown currency) is");
  assert.equal(novTotal.paraBirimiBilinmeyen, 1);
  assert.equal(l.aylikToplam.find((t) => t.ay === "2026-11" && t.durum === "tahmin")?.usd?.toplam, 5);
  assert.equal(sumCell(l.aylik.find((r) => r.ay === "2026-10" && r.kategori === "sabit")?.usd ?? null, (n) => `$${n}`), "$100");
});
ok("E2 unknown amount stays bilinmiyor in every month", () => {
  const { records } = expandFixedCosts(parseFixedCosts([{ ad: "Canva", kategori: "Abonelik", tutar: null, para_birimi: "USD", donem: "aylik", baslangic: "2026-10" }]), "2026-12", "s");
  const l = buildLedger(records, []);
  assert.equal(l.aylik.length, 3);
  assert.ok(l.aylik.every((r) => sumCell(r.usd, (n) => `$${n}`) === "bilinmiyor"));
});
ok("E3 sabit-giderler.json is validated", () => {
  assert.throws(() => parseFixedCosts({}), /dizi/);
  assert.throws(() => parseFixedCosts([{ ad: "x", tutar: -1, donem: "tek" }]), /tutar/);
  assert.throws(() => parseFixedCosts([{ ad: "x", tutar: 1, para_birimi: "EUR", donem: "tek" }]), /para_birimi/);
  assert.throws(() => parseFixedCosts([{ ad: "x", donem: "yillik" }]), /donem/);
  assert.throws(() => parseFixedCosts([{ ad: "x", donem: "tek", baslangic: "2026-13" }]), /baslangic/);
  assert.throws(() => parseFixedCosts([{ donem: "tek" }]), /"ad"/);
});
ok("E4 the shipped sabit-giderler.json is valid and carries the obvious entries", () => {
  // The owner fills the amounts in, so only the shape and the entries are pinned, never a value.
  const items = parseFixedCosts(JSON.parse(readFileSync(path.join(process.cwd(), "content", "v3", "sabit-giderler.json"), "utf8")));
  assert.ok(items.length >= 3);
  assert.ok(items.some((i) => /Claude/.test(i.ad)) && items.some((i) => /OpenAI/.test(i.ad)) && items.some((i) => /Canva/.test(i.ad)));
  assert.equal(items.find((i) => /OpenAI/.test(i.ad))?.kategori.toLowerCase().includes("kredi"), true, "the top-up stays out of the usage total");
});

// F. copies, exams, old line, usage.
ok("F a copied ledger is counted once", () => {
  const a = recordFromMaliyet(maliyet([0.3, 0.2]), meta({ video: "bolum" }));
  const b = recordFromMaliyet(maliyet([0.3, 0.2]), meta({ video: "karsilastirma-kopya", kategori: "deneme" }));
  const l = buildLedger([a, b], []);
  assert.equal(l.videolar.length, 1);
  assert.equal(l.aylik.length, 1);
  assert.match(l.notlar.join("\n"), /iki kez sayılmadı/);
});
ok("F2 write exams inside a cycle are not counted twice", () => {
  const cycles = [{ basla: "2026-11-05T10:00:00.000Z", bitis: "2026-11-05T10:10:00.000Z", maliyetUsd: 0.3 }];
  const exams = [{ tarih: "2026-11-05T10:03:00.000Z", maliyetUsd: 0.2 }, { tarih: "2026-11-06T04:38:54.907Z", maliyetUsd: 0.28 }, { tarih: "2026-11-07T00:00:00Z" }];
  const recs = recordsFromWriteExams(exams, cycles, "yazma.jsonl");
  assert.equal(recs.length, 2);
  assert.equal(recs[0]!.tutar, 0.28);
  assert.equal(recs[1]!.tutar, null, "an exam without a cost is unknown, not 0");
});
ok("F3 old line: known price, free provider, unpriced openai", () => {
  const r = recordFromAyasUsage(
    {
      createdAt: "2026-08-30T00:00:00Z",
      records: [
        { provider: "openai", pricingStatus: "known", estimatedCost: 0.25, createdAt: "2026-08-30T08:00:00Z" },
        { provider: "ollama", pricingStatus: "free", estimatedCost: 0, createdAt: "2026-08-30T09:00:00Z" },
        { provider: "mock", createdAt: "2026-08-30T09:00:00Z" },
        { provider: "openai", status: "success", createdAt: "2026-08-30T09:00:00Z" },
        { provider: "openai", status: "failed", createdAt: "2026-08-30T09:00:00Z" },
      ],
    },
    { kaynak: "ai-usage.json", proje: "p" },
  )!;
  assert.equal(r.tutar, 0.25);
  assert.equal(r.bilinmeyen, 2);
  assert.equal(r.ay, "2026-08");
  assert.equal(r.kategori, "ayasv2");
  assert.equal(recordFromAyasUsage({}, { kaynak: "x", proje: "p" }), undefined);
});
ok("F4 Claude usage is usage, not money", () => {
  const usage = usageFromProposals([
    { proposal: { id: "p1", is: { deneme: 2, baslangic: "2026-11-06T13:40:36Z", kayit: "isler/p1", yazan: "claude" } } },
    { proposal: { id: "p2", is: { deneme: 0, baslangic: "2026-11-06T13:40:36Z", ozet: "Zaten vardı" } } },
    { proposal: { id: "p3", is: { deneme: 1, baslangic: "2026-11-07T13:40:36Z", kayit: "isler/p3", yazan: "cirak" } } },
    { id: "p4" },
  ]);
  assert.equal(usage.length, 2, "an answer that ran no agent is not a job");
  const l = buildLedger([], usage);
  assert.deepEqual(l.kullanim.map((u) => [u.yazan, u.is, u.deneme]), [["cirak", 1, 1], ["claude", 1, 2]]);
  assert.equal(l.aylik.length, 0, "no money row for Claude");
});

// G. output: BOM, semicolons, decimal comma, quoting; Turkish text.
ok("G csv for Turkish Excel", () => {
  const recs: SpendRecord[] = [
    recordFromMaliyet(maliyet([0.739847]), meta({ video: "a;b", baslik: 'Bir "tırnaklı" başlık; noktalı virgüllü', ay: "2026-11" })),
    { kaynak: "s", kategori: "sabit", ay: "2026-11", durum: "gerceklesen", paraBirimi: "TRY", tutar: null, baslik: "İnternet" },
  ];
  const csv = renderCsv(buildLedger(recs, [{ ay: "2026-11", yazan: "claude", deneme: 2, is: "x" }], { donemsiz: [{ ad: "Canva", kategori: "Abonelik", tutar: null, paraBirimi: null, donem: "aylik" }] }));
  assert.equal(csv.charCodeAt(0), 0xfeff, "UTF-8 BOM");
  assert.ok(csv.startsWith("﻿Bölüm;Dönem;Kategori / klasör;Başlık;Durum;USD;TRY;Not\r\n"));
  assert.ok(csv.includes(";0,739847;"), "decimal comma");
  assert.ok(!csv.includes("0.739847"));
  assert.ok(csv.includes('"a;b"') && csv.includes('"Bir ""tırnaklı"" başlık; noktalı virgüllü"'), "fields with ; or \" are quoted");
  assert.ok(csv.includes(";bilinmiyor;"), "unknown stays bilinmiyor");
  assert.ok(csv.includes("Kullanım;2026-11;Claude Code"));
  assert.ok(csv.includes("Dönemi yazılmamış;;Canva;Abonelik;;bilinmiyor;bilinmiyor"));
  assert.ok(csv.endsWith("\r\n"));
  for (const line of csv.slice(1).split("\r\n").filter((l) => l && !l.includes('"'))) assert.equal(line.split(";").length, 8, line);
});
ok("G2 text and markdown carry the rules", () => {
  const l = buildLedger(rows, [], { notlar: ["Okundu: x"] });
  const text = renderText(l);
  assert.match(text, /GİDER TABLOSU/);
  assert.match(text, /kur çevrilmedi/);
  assert.match(text, /Video üretimi \(OpenAI\)/);
  assert.match(text, /Okundu: x/);
  const md = renderMarkdown(l, "2026-11-30T00:00:00Z");
  assert.match(md, /^# Gider tablosu/);
  assert.match(md, /## Aylık toplam/);
  assert.match(md, /\| 2026-11 \| Deneme\/ölçüm \| gerçekleşen \| \$0\.7500 \| - \|/);
});

// H. the command line, on synthetic folders.
ok("H cli end to end", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "giderler-"));
  try {
    const work = path.join(root, "v3");
    const ep = path.join(work, "bolumler", "20261105T101010-the-test-video");
    mkdirSync(path.join(ep, "onceki-deneme-1"), { recursive: true });
    writeFileSync(path.join(ep, "maliyet.json"), JSON.stringify(maliyet([0.4, 0.1])));
    writeFileSync(path.join(ep, "onceki-deneme-1", "maliyet.json"), JSON.stringify(maliyet([0.05])));
    writeFileSync(path.join(ep, "episode.json"), JSON.stringify({ baslik: "The Test Video" }));
    const trial = path.join(work, "bolumler", "deneme-abc");
    mkdirSync(trial, { recursive: true });
    writeFileSync(path.join(trial, "maliyet.json"), JSON.stringify(maliyet([0.3])));
    writeFileSync(path.join(trial, "yapim-raporu.json"), JSON.stringify({ tarih: "2026-10-03T00:00:00Z" }));
    const gelisim = path.join(work, "_kutuphane", "gelisim");
    mkdirSync(path.join(gelisim, "gelistirici"), { recursive: true });
    writeFileSync(path.join(gelisim, "donguler.jsonl"), `${JSON.stringify({ basla: "2026-11-06T01:00:00Z", bitis: "2026-11-06T01:05:00Z", maliyetUsd: 0.02 })}\nnot json\n`);
    writeFileSync(path.join(gelisim, "gelistirici", "yazma.jsonl"), `${JSON.stringify({ tarih: "2026-11-06T01:02:00Z", maliyetUsd: 0.01 })}\n`);
    const ayas = path.join(root, "data");
    mkdirSync(path.join(ayas, "projects", "p1"), { recursive: true });
    writeFileSync(path.join(ayas, "projects", "p1", "ai-usage.json"), JSON.stringify({ createdAt: "2026-08-01T00:00:00Z", records: [{ provider: "openai", pricingStatus: "known", estimatedCost: 0.5, createdAt: "2026-08-01T00:00:00Z" }] }));
    const fixed = path.join(root, "sabit.json");
    writeFileSync(fixed, JSON.stringify([{ ad: "Claude", kategori: "Abonelik", tutar: null, para_birimi: "USD", donem: "aylik", baslangic: "2026-11" }]));
    const out = path.join(root, "cikti");
    const stdout = execFileSync(process.execPath, [path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs"), path.join(process.cwd(), "scripts", "v3", "giderler.ts"), "--calisma", work, "--ayas-veri", ayas, "--sabit", fixed, "--cikti", out], { encoding: "utf8", timeout: 120_000, windowsHide: true });
    assert.match(stdout, /GİDER TABLOSU/);
    assert.match(stdout, /2026-11 +Video üretimi \(OpenAI\) +gerçekleşen +\$0\.5500/, "0.4 + 0.1 own + 0.05 earlier attempt");
    assert.match(stdout, /2026-10 +Deneme\/ölçüm +gerçekleşen +\$0\.3000/);
    assert.match(stdout, /2026-11 +Beyin döngüleri \/ araştırma +gerçekleşen +\$0\.0200/, "the exam inside the cycle is not added again");
    assert.match(stdout, /2026-11 +Sabit abonelikler +gerçekleşen +bilinmiyor/);
    assert.match(stdout, /2026-08 +Eski AYAS belgesel hattı \(V2, OpenAI\) +gerçekleşen +\$0\.5000/);
    assert.match(stdout, /1 satır okunamadı/);
    const csv = readFileSync(path.join(out, "gider-tablosu.csv"));
    assert.deepEqual([...csv.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.match(csv.toString("utf8"), /Video;2026-11;20261105T101010-the-test-video;The Test Video;gerçekleşen;0,55;;önceki denemeler dahil: 0,05 USD/);
    assert.match(readFileSync(path.join(out, "gider-tablosu.md"), "utf8"), /^# Gider tablosu/);
    const only = execFileSync(process.execPath, [path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs"), path.join(process.cwd(), "scripts", "v3", "giderler.ts"), "--calisma", work, "--ayas-veri", ayas, "--sabit", fixed, "--cikti", out, "--ay", "2026-10"], { encoding: "utf8", timeout: 120_000, windowsHide: true });
    assert.match(only, /GİDER TABLOSU — 2026-10/);
    assert.ok(!/2026-11 +Video/.test(only));
    assert.throws(() => execFileSync(process.execPath, [path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs"), path.join(process.cwd(), "scripts", "v3", "giderler.ts"), "--calisma", path.join(root, "yok"), "--cikti", out], { encoding: "utf8", stdio: "pipe", timeout: 120_000, windowsHide: true }), /Command failed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

console.log(`PASS (${scenarios} scenarios)`);
