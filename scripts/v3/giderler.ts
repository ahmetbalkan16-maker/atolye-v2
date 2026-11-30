/**
 * Gider tablosu (owner, 30 Nov 2026: "muhasebe için bize gider tablosu … video gider, claude kullanım hakları, OpenAI
 * gibi"). Reads the real spend records read-only — every video's `maliyet.json`, the brains' idle cycles and the
 * apprentice's exams, the old documentary line's `ai-usage.json`, the development queue (Claude usage) and
 * `content/v3/sabit-giderler.json` (the owner's fixed costs) — and writes `gider-tablosu.csv` (UTF-8 with BOM,
 * semicolons: opens in Turkish Excel) and `gider-tablosu.md` outside the repository. Nothing is guessed: a number with
 * no record stays "bilinmiyor"; USD and TL are never converted. No model, no network, free.
 *
 *   npx tsx scripts/v3/giderler.ts [--ay YYYY-AA] [--cikti <klasör>] [--calisma <v3 çalışma kökü>] [--ayas-veri <data klasörü>] [--sabit <sabit-giderler.json>]
 */
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { buildLedger, renderCsv, renderMarkdown, renderText } from "../../src/lib/v3/finance/ExpenseLedger";
import { collectSpend } from "../../src/lib/v3/finance/SpendSources";
import { loadV3Settings, resolveV3Paths } from "../../src/lib/v3/V3Paths";

const DEFAULT_OUT = "D:\\ÜRETİM\\private\\muhasebe";

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  loadV3Settings();
  const paths = resolveV3Paths();
  const workRoot = arg("--calisma") ?? paths.workRoot;
  const ayasData = arg("--ayas-veri") ?? path.join(paths.repoRoot, "data");
  const fixedFile = arg("--sabit") ?? path.join(paths.contentRoot, "sabit-giderler.json");
  const outDir = arg("--cikti") ?? DEFAULT_OUT;
  const ay = arg("--ay");
  if (ay !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(ay)) throw new Error(`--ay YYYY-AA olmalı (verilen: ${ay})`);
  if (!existsSync(workRoot)) throw new Error(`V3 çalışma kökü bulunamadı: ${workRoot} (--calisma ile verin)`);

  const { records, usage, donemsiz, notlar } = await collectSpend({ workRoot, ayasData, fixedFile });

  notlar.push(
    "Kayıtlı olmayanlar: elle çalıştırılan `gelistirici.ts` / `referans.ts` beyin harcamaları yalnız ekrana yazılır, dosyaya kaydedilmez (tabloda yok). Claude Code çağrı başına ücretlenmez ve kullanım/maliyet kaydı tutulmaz; yalnız iş sayısı var. Video çağrılarında tarih yoktur: video parası üretimin başladığı aya yazılır.",
  );

  const ledger = buildLedger(records, usage, { ...(ay ? { ay } : {}), donemsiz, notlar });
  const text = renderText(ledger);
  process.stdout.write(text);

  await fs.mkdir(outDir, { recursive: true });
  const write = async (name: string, body: string) => {
    const file = path.join(outDir, name);
    await fs.writeFile(`${file}.tmp`, body);
    await fs.rename(`${file}.tmp`, file);
    console.log(`yazıldı: ${file}`);
  };
  await write("gider-tablosu.csv", renderCsv(ledger));
  await write("gider-tablosu.md", renderMarkdown(ledger, new Date().toISOString()));
}

main().catch((e: Error) => {
  console.error(`giderler: ${e.message}`);
  process.exitCode = 1;
});
