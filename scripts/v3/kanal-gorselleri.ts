/**
 * V3 kanal görselleri: Crowns & Doodles'ın YouTube banner'ı (2560x1440) ve profil resmi (800x800), kendi çöp adam
 * kadromuzla çizilmiş (owner, 3 Aralık 2026). İki PNG durağan kare olarak üretilir; video render'ı yapılmaz.
 *
 *   npx tsx scripts/v3/kanal-gorselleri.ts [--cikti <klasor>] [--yalniz banner|icon]
 *
 * Varsayılan çıktı: D:/ÜRETİM/private/temp/kanal-gorselleri/ (banner.png, icon.png). Render'dan önce GPU sıcaklığı ve
 * çalışan bir V3 siparişi kontrol edilir; ikisinden biri uygun değilse hiçbir şey çizilmez.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { CHANNEL_ART_COMPOSITIONS } from "../../remotion-v3/src/scene/channelArtLayout";
import { packCast } from "../../remotion-v3/src/scene/channelArtCast";
import { costumesRoot, loadAccessories } from "../../src/lib/v3/costumes/CostumePackLoader";
import { listOrders } from "../../src/lib/v3/orders/ProductionOrders";
import { renderWithRemotion } from "../../src/lib/v3/render/RemotionRunner";
import { GPU_START_C, gpuTemperature } from "../../src/lib/v3/util/Gpu";
import { resolveV3Paths } from "../../src/lib/v3/V3Paths";

const DEFAULT_OUT = "D:/ÜRETİM/private/temp/kanal-gorselleri";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const paths = resolveV3Paths();
  const only = arg("--yalniz");
  if (only !== undefined && only !== "banner" && only !== "icon") throw new Error(`--yalniz banner veya icon olmalı, "${only}" verildi`);

  const temp = await gpuTemperature();
  if (temp !== undefined && temp >= GPU_START_C) {
    console.log(`GPU ${temp} °C (sınır ${GPU_START_C} °C altı olmalı): kanal görselleri çizilmedi, soğuyunca yeniden çalıştırın.`);
    process.exitCode = 1;
    return;
  }
  const running = (await listOrders(paths.workRoot)).filter((x) => x.order.durum === "calisiyor");
  if (running.length) {
    console.log(`Çalışan V3 siparişi var (${running.map((x) => x.order.id).join(", ")}): kanal görselleri çizilmedi, sipariş bitince yeniden çalıştırın.`);
    process.exitCode = 1;
    return;
  }

  const outDir = arg("--cikti") ?? DEFAULT_OUT;
  await fs.mkdir(outDir, { recursive: true });
  // The costume-pack parts (beards, a mustache, the chain) come from disk; the hats and props are drawn in code.
  const accessories = await loadAccessories(costumesRoot(paths.repoRoot), packCast());
  const propsFile = path.join(outDir, "kanal-props.json");
  await fs.writeFile(propsFile, JSON.stringify({ accessories }));
  try {
    for (const [name, composition] of [["banner", CHANNEL_ART_COMPOSITIONS.banner], ["icon", CHANNEL_ART_COMPOSITIONS.icon]] as const) {
      if (only && only !== name) continue;
      const out = path.join(outDir, `${name}.png`);
      await renderWithRemotion(paths, { planFile: propsFile, publicDir: path.join(paths.remotionRoot, "public"), out, kind: "still", frame: 0, composition, onLine: (l) => console.log(l) });
      console.log(`yazıldı: ${out}`);
    }
  } finally {
    await fs.rm(propsFile, { force: true });
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});
