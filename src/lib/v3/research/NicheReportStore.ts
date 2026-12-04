import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import type { NicheReport } from "./NicheTypes";

/**
 * Where the niche analyst's daily reports live and how they are read back (owner, 4 Dec 2026: "güncel günlük rapor").
 * `<workRoot>/_kutuphane/nis/rapor-YYYY-MM-DD.json` is each day's report, `son.json` a copy of the newest.
 *
 * This file imports ONLY node:fs, node:path and a types file on purpose: the live AYAS server reads the report through it
 * (the console shows it), and the live server must never reach ExperienceMemory, Proc, the idle loop or anything else that
 * starts a process. The smoke `smoke-v3-niche.ts` reads this source and fails when another import appears.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REPORT_RE = /^rapor-(\d{4}-\d{2}-\d{2})\.json$/;

export const nicheDir = (workRoot: string): string => path.join(workRoot, "_kutuphane", "nis");
export const nicheReportFile = (workRoot: string, date: string): string => path.join(nicheDir(workRoot), `rapor-${date}.json`);
export const nicheLatestFile = (workRoot: string): string => path.join(nicheDir(workRoot), "son.json");

async function writeAtomic(file: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, text);
  await fs.rename(`${file}.tmp`, file);
}

/** A report file's content as a report; anything else is an error naming the file (never silently an empty report). */
function asReport(raw: unknown, file: string): NicheReport {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Partial<NicheReport>) : undefined;
  if (!o || typeof o.date !== "string" || !DATE_RE.test(o.date) || typeof o.generatedAt !== "string" || !Array.isArray(o.categories)) {
    throw new Error(`V3_NICHE_REPORT_UNREADABLE: ${file}: not a niche report (date, generatedAt, categories)`);
  }
  return o as NicheReport;
}

async function readReportFile(file: string): Promise<NicheReport | undefined> {
  if (!existsSync(file)) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(file, "utf8"));
  } catch (e) {
    throw new Error(`V3_NICHE_REPORT_UNREADABLE: ${file}: ${(e as Error).message}`);
  }
  return asReport(raw, file);
}

/** Saves the day's report and makes it the latest (both atomically: a temp file and a rename). */
export async function writeNicheReport(workRoot: string, report: NicheReport): Promise<void> {
  if (!DATE_RE.test(report.date)) throw new Error(`V3_NICHE_REPORT_DATE: "${report.date}" is not YYYY-MM-DD`);
  const text = `${JSON.stringify(report, null, 2)}\n`;
  await writeAtomic(nicheReportFile(workRoot, report.date), text);
  await writeAtomic(nicheLatestFile(workRoot), text);
}

/** The latest report (`son.json`), or undefined before the first one. An unreadable file throws V3_NICHE_REPORT_UNREADABLE. */
export async function readLatestNicheReport(workRoot: string): Promise<NicheReport | undefined> {
  return readReportFile(nicheLatestFile(workRoot));
}

/** One day's report (`date` is YYYY-MM-DD), or undefined when that day has none. */
export async function readNicheReport(workRoot: string, date: string): Promise<NicheReport | undefined> {
  if (!DATE_RE.test(date)) return undefined;
  return readReportFile(nicheReportFile(workRoot, date));
}

/** The days that have a report, oldest first. */
export async function listNicheReportDates(workRoot: string): Promise<string[]> {
  const dir = nicheDir(workRoot);
  if (!existsSync(dir)) return [];
  return (await fs.readdir(dir)).map((f) => REPORT_RE.exec(f)?.[1]).filter((d): d is string => !!d).sort();
}

/**
 * The newest report that actually holds videos: a day the scout could not read YouTube (dead connection, no quota) leaves
 * a report with a `skipped` reason and no data, and the console can fall back to the last day that had some.
 */
export async function readLatestUsableNicheReport(workRoot: string): Promise<NicheReport | undefined> {
  const dates = await listNicheReportDates(workRoot);
  for (const date of dates.reverse()) {
    const report = await readNicheReport(workRoot, date);
    if (report && !report.skipped && report.categories.some((c) => c.top.length > 0)) return report;
  }
  return undefined;
}
