/**
 * Where the studio's real spend records are read from (owner, 30 Nov 2026: "muhasebe için bize gider tablosu"): every
 * video's `maliyet.json`, the brains' idle cycles and the apprentice's exams, the old documentary line's `ai-usage.json`,
 * the development queue (Claude usage) and the owner's fixed costs. Read-only, no model, no network. One reader shared by
 * the expense table (`scripts/v3/giderler.ts`) and the Depo agent's monthly totals (`depo/DepoIngest.ts`), so the two can
 * never count differently. Process side: it reads the runtime root's files, it is never imported by the live server.
 */
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  expandFixedCosts,
  isTrialFolder,
  monthOfFolder,
  parseFixedCosts,
  recordFromAyasUsage,
  recordFromMaliyet,
  recordsFromCycles,
  recordsFromWriteExams,
  usageFromProposals,
  type SpendRecord,
  type UndatedFixed,
  type UsageRecord,
} from "./ExpenseLedger";

export async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse((await fs.readFile(file, "utf8")).replace(/^﻿/, "")) as unknown;
  } catch (e) {
    throw new Error(`${file} okunamadı: ${(e as Error).message}`);
  }
}

/** A JSONL file's lines; unreadable lines are counted so the notes can say it (never dropped silently). */
export async function readJsonl(file: string): Promise<{ readonly rows: unknown[]; readonly bad: number }> {
  const rows: unknown[] = [];
  let bad = 0;
  for (const line of (await fs.readFile(file, "utf8")).split(/\r?\n/).filter(Boolean)) {
    try {
      rows.push(JSON.parse(line) as unknown);
    } catch {
      bad++;
    }
  }
  return { rows, bad };
}

export async function dirs(root: string): Promise<string[]> {
  return (await fs.readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
}

const mtimeIso = async (file: string): Promise<string> => (await fs.stat(file)).mtime.toISOString();

/** An episode's title (`episode-siparisli.json`, else `episode.json`). */
export async function episodeTitle(dir: string): Promise<string | undefined> {
  for (const f of ["episode-siparisli.json", "episode.json"]) {
    const file = path.join(dir, f);
    if (!existsSync(file)) continue;
    const j = (await readJson(file)) as { baslik?: unknown };
    if (typeof j.baslik === "string" && j.baslik) return j.baslik;
  }
  return undefined;
}

/** `bolumler/<video>/maliyet.json` (and `onceki-deneme-N/maliyet.json` inside it) and `karsilastirma/<run>/maliyet.json`. */
export async function videoRecords(workRoot: string, notlar: string[]): Promise<SpendRecord[]> {
  const out: SpendRecord[] = [];
  const places: { readonly root: string; readonly group: "bolumler" | "karsilastirma" }[] = [
    { root: path.join(workRoot, "bolumler"), group: "bolumler" },
    { root: path.join(workRoot, "karsilastirma"), group: "karsilastirma" },
  ];
  for (const place of places) {
    if (!existsSync(place.root)) {
      notlar.push(`Bulunamadı: ${place.root}`);
      continue;
    }
    let files = 0;
    for (const name of (await dirs(place.root)).sort()) {
      const dir = path.join(place.root, name);
      const title = await episodeTitle(dir);
      const reportFile = path.join(dir, "yapim-raporu.json");
      const reportDate = existsSync(reportFile) ? ((await readJson(reportFile)) as { tarih?: unknown }).tarih : undefined;
      const candidates: { readonly file: string; readonly onceki: boolean; readonly sub?: string }[] = [{ file: path.join(dir, "maliyet.json"), onceki: false }];
      for (const sub of (await dirs(dir)).filter((d) => /^onceki-deneme-\d+$/.test(d)).sort()) candidates.push({ file: path.join(dir, sub, "maliyet.json"), onceki: true, sub });
      for (const c of candidates) {
        if (!existsSync(c.file)) continue;
        files++;
        const when = monthOfFolder(name, reportDate, await mtimeIso(c.file));
        if (!when) throw new Error(`${c.file}: dönem (ay) bulunamadı`);
        const trial = place.group === "karsilastirma" || isTrialFolder(name);
        out.push(
          recordFromMaliyet(await readJson(c.file), {
            kaynak: c.file,
            ay: when.ay,
            video: name,
            ...(title ? { baslik: title } : {}),
            kategori: trial ? "deneme" : "video",
            ...(c.onceki ? { onceki: true } : {}),
            ...(c.onceki || when.kaynak !== "klasör adı" ? { not: [c.onceki ? `önceki deneme (${c.sub})` : "", when.kaynak !== "klasör adı" ? `ay: ${when.kaynak}` : ""].filter(Boolean).join("; ") } : {}),
          }),
        );
      }
    }
    notlar.push(`Okundu: ${place.root} — ${files} maliyet.json`);
  }
  return out;
}

/** Everything the expense table adds up. */
export interface SpendSources {
  readonly records: SpendRecord[];
  readonly usage: UsageRecord[];
  readonly donemsiz: UndatedFixed[];
  readonly notlar: string[];
}

/**
 * Reads every spend source. `ayasData` is the main app's `data` folder (the old line's `projects/<name>/ai-usage.json`),
 * `fixedFile` the owner's `sabit-giderler.json`; a missing source is named in `notlar`, never guessed.
 */
export async function collectSpend(input: { readonly workRoot: string; readonly ayasData: string; readonly fixedFile: string; readonly now?: Date }): Promise<SpendSources> {
  const { workRoot, ayasData, fixedFile } = input;
  const notlar: string[] = [];
  const records: SpendRecord[] = await videoRecords(workRoot, notlar);

  // The brains' idle cycles and the apprentice's hand-run exams.
  const gelisim = path.join(workRoot, "_kutuphane", "gelisim");
  const cyclesFile = path.join(gelisim, "donguler.jsonl");
  const examsFile = path.join(gelisim, "gelistirici", "yazma.jsonl");
  let cycles: unknown[] = [];
  if (existsSync(cyclesFile)) {
    const r = await readJsonl(cyclesFile);
    cycles = r.rows;
    records.push(...recordsFromCycles(r.rows, cyclesFile));
    notlar.push(`Okundu: ${cyclesFile} — ${r.rows.length} döngü${r.bad ? `, ${r.bad} satır okunamadı` : ""}`);
  } else notlar.push(`Bulunamadı: ${cyclesFile}`);
  if (existsSync(examsFile)) {
    const r = await readJsonl(examsFile);
    const extra = recordsFromWriteExams(r.rows, cycles, examsFile);
    records.push(...extra);
    notlar.push(`Okundu: ${examsFile} — ${r.rows.length} sınav, ${extra.length} tanesi döngü dışı (döngü içindekiler döngünün tutarında)${r.bad ? `, ${r.bad} satır okunamadı` : ""}`);
  } else notlar.push(`Bulunamadı: ${examsFile}`);

  // Claude Code: usage only (a subscription, not metered per call).
  const proposalsDir = path.join(gelisim, "oneriler");
  let usage: UsageRecord[] = [];
  if (existsSync(proposalsDir)) {
    const files = (await fs.readdir(proposalsDir)).filter((f) => f.endsWith(".json"));
    usage = usageFromProposals(await Promise.all(files.map((f) => readJson(path.join(proposalsDir, f)))));
    notlar.push(`Okundu: ${proposalsDir} — ${files.length} öneri, ${usage.length} geliştirme işi (Claude / çırak)`);
  } else notlar.push(`Bulunamadı: ${proposalsDir}`);

  // The old documentary line (V2): data/projects/*/ai-usage.json.
  const projectsDir = path.join(ayasData, "projects");
  if (existsSync(projectsDir)) {
    let n = 0;
    for (const name of (await dirs(projectsDir)).sort()) {
      const file = path.join(projectsDir, name, "ai-usage.json");
      if (!existsSync(file)) continue;
      const projectFile = path.join(projectsDir, name, "project.json");
      const title = existsSync(projectFile) ? ((await readJson(projectFile)) as { title?: unknown }).title : undefined;
      const rec = recordFromAyasUsage(await readJson(file), { kaynak: file, proje: name, ...(typeof title === "string" ? { baslik: title } : {}) });
      if (rec) {
        records.push(rec);
        n++;
      }
    }
    notlar.push(`Okundu: ${projectsDir} — ${n} projenin ai-usage.json'ı (e2e-output test klasörleri okunmadı)`);
  } else notlar.push(`Bulunamadı: ${projectsDir} (--ayas-veri ile verin)`);

  // Fixed costs the owner fills in.
  let donemsiz: UndatedFixed[] = [];
  if (existsSync(fixedFile)) {
    const fixed = parseFixedCosts(await readJson(fixedFile));
    const expanded = expandFixedCosts(fixed, (input.now ?? new Date()).toISOString().slice(0, 7), fixedFile);
    records.push(...expanded.records);
    donemsiz = [...expanded.donemsiz];
    const known = fixed.filter((f) => f.tutar !== null).length;
    notlar.push(`Okundu: ${fixedFile} — ${fixed.length} sabit gider, ${known} tanesinin tutarı yazılmış (kalanı bilinmiyor)`);
  } else notlar.push(`Bulunamadı: ${fixedFile}`);

  return { records, usage, donemsiz, notlar };
}
