import { existsSync, promises as fs } from "node:fs";
import path from "node:path";

/**
 * The topic category a production was made under, for the brains' learning (owner plan 30 Nov 2026, "kendini geliştirme
 * kategoriye göre"): the `kategori` the category selector wrote into the production's `kategori-cozumu.json`. A lesson, a
 * measured video or a council note carries it as `category`, so a war Short's lessons are read first by the next war
 * Short and not by a space video. Reads one small file; nothing is written.
 */

/** A recipe id as the selector writes it ("tarih-savas", "bilim"); anything else is no category (the schema's placeholder). */
export const CATEGORY_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** `kategori` of `<dir>/kategori-cozumu.json`; undefined when the file or the id is absent. A broken file throws. */
export async function readProductionCategory(dir: string | undefined): Promise<string | undefined> {
  if (!dir) return undefined;
  const file = path.join(dir, "kategori-cozumu.json");
  if (!existsSync(file)) return undefined;
  let json: { kategori?: unknown };
  try {
    json = JSON.parse(await fs.readFile(file, "utf8")) as { kategori?: unknown };
  } catch (e) {
    throw new Error(`V3_CATEGORY_UNREADABLE: ${file}: ${(e as Error).message}`);
  }
  return typeof json.kategori === "string" && CATEGORY_ID.test(json.kategori) ? json.kategori : undefined;
}
