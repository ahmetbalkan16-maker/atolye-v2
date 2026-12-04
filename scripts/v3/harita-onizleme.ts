/**
 * V3 harita önizleme: bir bölümün haritalı sahnesini seslendirmeden, üretimin kendi harita yoluyla (tarihî sınırlar,
 * kabartma zemin, yönetmen planı, Remotion) resim ya da sessiz hareketli klip olarak çizer. Senaryo yazarı, kalite
 * beyni ya da AYAS bir harita anlatımını videodan önce görmek için kullanır; Claude/Codex gerekmez.
 *
 *   npx tsx scripts/v3/harita-onizleme.ts --bolum <episode.json> [--sahne <sahne id>] [--kare <saniye>,…] [--video]
 *        [--dil en|tr] [--dogrula] [--onizleme] [--dikey] [--gorunus dikey|egik|ikisi] [--cikti <klasör>]
 *
 * Satır süreleri kelime sayısından (dakikada ~155 kelime) tahmin edilir. Varsayılan: her satırın sonuna yakın birer
 * kare (o satırla gelen her şey ekranda). --dikey: Short olarak 1080×1920 — üretimdeki gibi: varsayılan "dondur" düzeninde
 * 16:9 çizilip çeyrek tur döndürülür (Format.shortsLayout, owner 12 Kas 2026); ATOLYE_V3_SHORTS_BICIM=dikey ile eski dikey
 * pencere. Örnek:
 * content/v3/ornekler/harita-nigbolu-1396.json.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { crowdCast, toRenderCast } from "../../src/lib/v3/costumes/CastMapper";
import { loadAccessories } from "../../src/lib/v3/costumes/CostumePackLoader";
import { applyParts, costumeRootsFor } from "../../src/lib/v3/costumes/PartDesigner";
import { buildRenderPlan } from "../../src/lib/v3/director/Director";
import { type Episode, MAP_LOOKS, type MapLook } from "../../src/lib/v3/episode/EpisodeTypes";
import { assertEpisode } from "../../src/lib/v3/episode/EpisodeValidator";
import { loadSnapshot, withAtlasYears, yearLabel } from "../../src/lib/v3/maps/HistoricalBorders";
import { withRouteZoom } from "../../src/lib/v3/maps/RouteZoom";
import { loadMapData, type Polygon, withBothViews } from "../../src/lib/v3/maps/MapBuilder";
import { mapGroundFor } from "../../src/lib/v3/maps/MapGround";
import { closeSiteLookup, hasCloseMap, prepareCloseMaps } from "../../src/lib/v3/maps/CloseSite";
import { periodEndYear } from "../../src/lib/v3/backgrounds/HistorySources";
import { checkEpisodePlaces, wikipediaPlaces } from "../../src/lib/v3/maps/PlaceCheck";
import { mapStageFor, rotatedShortArgs, SHORTS_SIZE, shortsLayout } from "../../src/lib/v3/render/Format";
import { PREVIEW_SCALE, renderWithRemotion } from "../../src/lib/v3/render/RemotionRunner";
import { buildTimeline, DEFAULT_TIMELINE, type LineAudio } from "../../src/lib/v3/timeline/Timeline";
import { splitDirections } from "../../src/lib/v3/tts/StageDirections";
import { runChecked } from "../../src/lib/v3/util/Proc";
import { loadV3Settings, resolveV3Paths } from "../../src/lib/v3/V3Paths";

const FPS = 30;
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

/** A line's spoken length without a voice: ~155 words a minute, at least 2.5 s. */
function estimatedSeconds(text: string): number {
  const words = splitDirections(text).speech.split(/\s+/).filter(Boolean).length;
  return Math.max(2.5, Math.round((words / 2.6) * 10) / 10);
}

async function main() {
  const file = arg("--bolum");
  if (!file) throw new Error("Kullanım: npx tsx scripts/v3/harita-onizleme.ts --bolum <episode.json> [--sahne <id>] [--kare 3,12.5] [--video]");
  loadV3Settings();
  const paths = resolveV3Paths();
  let full = assertEpisode(JSON.parse(await fs.readFile(file, "utf8")));
  // --dogrula: the places checked against Wikipedia first, as the production does after the script.
  if (process.argv.includes("--dogrula")) {
    const checked = await checkEpisodePlaces(full, wikipediaPlaces(path.join(paths.workRoot, "_onbellek", "wikipedia")));
    for (const x of checked.fixes) console.log(`konum: ${x.ad} ${x.km} km uzaktaydı → ${x.kaynak} [${x.to.join(", ")}]`);
    if (checked.unchecked.length) console.log(`konum: denetlenemedi (Wikipedia'ya ulaşılamadı): ${checked.unchecked.join(", ")}`);
    else if (!checked.fixes.length) console.log("konum: bütün şehir ve savaşlar Wikipedia ile uyumlu");
    full = assertEpisode(checked.episode);
  }
  const bordersDir = path.join(paths.mapsDir, "historical");
  // Atlas years the atlas lacks move to the nearest snapshot with the state, as the production does.
  const atlas = await withAtlasYears(full, async (y, name) => (await loadSnapshot(bordersDir, y)).has(name));
  for (const x of atlas.moved) console.log(`harita: "${x.ad}" için ${yearLabel(x.from)} atlası yok → ${yearLabel(x.to)} sınırları (${x.sahne})`);
  const zoom = withRouteZoom(atlas.episode);
  for (const id of zoom.scenes) console.log(`harita: ${id} sahnesinde ok çok kısaydı → kamera oka yaklaşır`);
  full = zoom.episode;
  // --gorunus dikey|egik|ikisi: the previewed scene's view as the writer would ask it (SceneMap.gorunus).
  const look = arg("--gorunus");
  if (look !== undefined) {
    if (!(MAP_LOOKS as readonly string[]).includes(look)) throw new Error(`--gorunus: ${MAP_LOOKS.join(" | ")}`);
    const only = arg("--sahne");
    full = { ...full, sahneler: full.sahneler.map((s) => (s.harita?.merkez && (!only || s.id === only) ? { ...s, harita: { ...s.harita, gorunus: look as MapLook } } : s)) };
  }
  // Both views over the video's maps, as the production does (MapBuilder.withBothViews), before the close maps' worlds.
  const views = withBothViews(full);
  for (const id of views.scenes) console.log(`harita: ${id} düz açılıp eğik görünüşe geçer (videoda iki görünüş de olsun)`);
  full = views.episode;
  // The close maps' walls and castles on their real traces, as the production does (OpenStreetMap, kept in the library).
  if (hasCloseMap(full)) {
    const site = await prepareCloseMaps(full, closeSiteLookup(paths, (s) => console.log(s)), periodEndYear(full.donem));
    for (const n of site.notes) console.log(`yakın harita: ${n.sahne} "${n.ad}": ${n.ayrinti}`);
    full = assertEpisode(site.episode);
  }
  const want = arg("--sahne");
  const scene = full.sahneler.find((s) => (want ? s.id === want : s.harita?.merkez && s.harita.genislik_km));
  if (!scene?.harita?.merkez || !scene.harita.genislik_km) throw new Error(want ? `${want}: haritalı sahne değil` : "bölümde haritalı sahne yok");
  // Parts the script ordered ("yeni:…") and the wardrobe has not drawn yet are left off, as the production does
  // without its wardrobe step (a script fresh from --yalniz-senaryo still previews).
  const episode: Episode = applyParts({ ...full, sahneler: [scene] }, new Map());
  const out = path.resolve(arg("--cikti") ?? path.join(paths.workRoot, "harita-onizleme", `${full.id}-${scene.id}`));
  const pub = path.join(out, "public");
  await fs.mkdir(pub, { recursive: true });

  const years = [...new Set((scene.harita.bolgeler ?? []).flatMap((b) => (b.tarihi ? [b.tarihi.yil] : [])))];
  const historical = new Map<number, Map<string, Polygon[]>>();
  for (const y of years) historical.set(y, await loadSnapshot(bordersDir, y));
  const base = await loadMapData(paths.mapsDir);
  // The close battle map's own coast and elevation, or the wide map's relief.
  // --dikey: a Short as its layout makes it — a native vertical Short's map is drawn on its tall stage (Format.mapStageFor).
  const vertical = process.argv.includes("--dikey");
  const layout = shortsLayout();
  const ground = await mapGroundFor(paths, scene.harita, pub, base.land, (s) => console.log(s), mapStageFor(vertical, layout));
  const relief = ground.relief;
  // A produced episode's own voice timings (its folder's ses.json lengths and senkron.json words, one list per scene):
  // lines as long as they were spoken and their words where they fell, so map events on a told word preview where the
  // video has them. (After a retouch round they are that round's voices.)
  const folder = path.dirname(path.resolve(arg("--bolum")!));
  const si = full.sahneler.indexOf(scene);
  const readList = <T>(name: string) =>
    fs
      .readFile(path.join(folder, name), "utf8")
      .then((s) => JSON.parse(s) as T)
      .catch(() => undefined);
  const lengths = (await readList<{ satirlar?: { duration: number }[][] }>("ses.json"))?.satirlar?.[si];
  const synced = (await readList<Pick<LineAudio, "visemes" | "words" | "lipSync">[][]>("senkron.json"))?.[si];
  const real =
    lengths?.length === scene.satirlar.length && synced?.length === scene.satirlar.length
      ? synced.map((s, i): LineAudio => ({ file: "sessiz.wav", duration: lengths[i]!.duration, visemes: s.visemes, words: s.words, lipSync: s.lipSync }))
      : undefined;
  if (real) console.log(`önizleme: ${scene.id} satırlarının gerçek ses süreleri ve kelime zamanları (ses.json, senkron.json)`);
  const audio = real ?? scene.satirlar.map((l): LineAudio => ({ file: "sessiz.wav", duration: estimatedSeconds(l.metin), visemes: [{ t: 0, v: "X" }], words: [], lipSync: "rms" }));
  const timeline = buildTimeline(episode, [audio], { ...DEFAULT_TIMELINE, introS: 0 });
  const cast = [...toRenderCast(episode.oyuncu_kadrosu, "kukla", episode.donem), ...crowdCast(episode, "kukla")];
  const plan = buildRenderPlan({
    ...(relief ? { reliefs: new Map([[scene.id, relief]]) } : {}),
    ...(ground.reliefDetails?.length ? { reliefDetails: new Map([[scene.id, ground.reliefDetails]]) } : {}),
    ...(ground.coast ? { coasts: new Map([[scene.id, ground.coast]]) } : {}),
    mapData: { ...base, ...(historical.size ? { historical } : {}) },
    episode,
    timeline,
    cast,
    accessories: await loadAccessories(costumeRootsFor(paths), cast),
    // The map draws over the whole frame; the background is never seen (the relief, or the flat map).
    backgrounds: [{ src: relief ?? "bos.png", kind: "archival" }],
    inserts: [undefined],
    language: arg("--dil") === "tr" ? "tr" : "en",
    fps: FPS,
    width: 1920,
    height: 1080,
    showCaptions: false,
    endCard: false,
    // A native vertical Short (default) on its tall map stage; the old vertical window only in its own layout; a "dondur"
    // Short is the 16:9 picture turned afterwards (below).
    ...(vertical && layout !== "dondur" ? { output: SHORTS_SIZE, short: true } : {}),
    ...(vertical && layout === "dogal" ? { mapStage: mapStageFor(true, layout), ...(full.soru ? { question: full.soru } : {}) } : {}),
    log: (s) => console.log(s.trim()),
  });
  // A "dondur" Short as production makes it: the finished 16:9 file turned a quarter clockwise (Format.rotatedShortArgs).
  const turn = async (file: string, still: boolean) => {
    if (!vertical || layout !== "dondur") return;
    const tmp = `${file}.don${path.extname(file)}`;
    await runChecked(paths.ffmpeg, still ? ["-v", "error", "-y", "-i", file, "-vf", "transpose=clock", tmp] : rotatedShortArgs(file, tmp));
    await fs.rename(tmp, file);
  };
  const planFile = path.join(out, "plan.json");
  await fs.writeFile(planFile, JSON.stringify({ plan }));
  const scale = process.argv.includes("--onizleme") ? { scale: PREVIEW_SCALE } : {};
  if (process.argv.includes("--video")) {
    const mp4 = path.join(out, `${scene.id}.mp4`);
    let last = "";
    await renderWithRemotion(paths, { planFile, publicDir: pub, out: mp4, kind: "video", muted: true, ...scale, onLine: (l) => {
      const m = /Rendered (\d+)\/(\d+)/.exec(l);
      if (m && m[1] !== last && Number(m[1]) % 150 === 0) console.log(`  render ${m[1]}/${m[2]}`);
      if (m) last = m[1]!;
    } });
    await turn(mp4, false);
    console.log(`video (${(plan.durationInFrames / FPS).toFixed(1)} sn, sessiz): ${mp4}`);
  }
  const asked = arg("--kare")?.split(",").map(Number).filter((s) => Number.isFinite(s));
  const frames = asked?.length ? asked.map((s) => Math.round(s * FPS)) : process.argv.includes("--video") ? [] : timeline.lines.map((l) => Math.round((l.end - 0.3) * FPS));
  for (const fr of frames) {
    const png = path.join(out, `${scene.id}-${String(fr).padStart(5, "0")}.png`);
    await renderWithRemotion(paths, { planFile, publicDir: pub, out: png, kind: "still", frame: Math.min(plan.durationInFrames - 1, Math.max(0, fr)), ...scale });
    await turn(png, true);
    console.log(`kare ${(fr / FPS).toFixed(1)} sn: ${png}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
