import { CLOSE_MAP_MAX_KM, type Episode, type SceneMap, type UnitFormation } from "../episode/EpisodeTypes";
import { periodEndYear } from "../episode/Period";
import { isShorts } from "../render/Format";
import { SNAPSHOT_YEARS } from "../maps/HistoricalBorders";
import { mapSpeakers } from "../maps/MapSpeakers";
import { wordStem } from "../maps/NarratedMoves";
import { distanceKm } from "../maps/PlaceCheck";
import { mapActionLines } from "../maps/MapBuilder";
import { isSiegeMap, shipLacks, siegeMapLacks, siegePlaceKey } from "../maps/SiegeMap";
import { ambushMapLacks, fogLacks } from "../maps/AmbushMap";
import { type LandTest, unitsOnWater } from "../maps/LandUnits";
import type { MapMode } from "../research/CategoryRecipe";

/**
 * What the map rules may look at besides the episode: `onLand` — the map's land test on [lon, lat] (Natural Earth's land
 * and lakes at script time; ScriptEngineInput.onLand). Without it no unit is asked off the water. `mode` — the category's
 * map mode (research/CategoryRecipe.mapModeOf); absent is war, the studio's old behaviour: only war asks that every voyage,
 * march or crossing be drawn on a map.
 */
export interface MapRuleContext {
  readonly onLand?: LandTest;
  readonly mode?: MapMode;
}

/**
 * How far from Natural Earth's land a unit must stand to count as in the water (km): its 1:50m coast is a kilometre or
 * two off at a close map's scale, so a front on the real shore is never asked off it.
 */
export function waterToleranceKm(widthKm: number): number {
  return Math.max(1.5, widthKm * 0.05);
}

/** Lines telling a siege or walls (English and Turkish stems). */
const SIEGE = /\b(?:siege|besieg\w*|walls?|ramparts?|breach\w*|fortress|castle|citadel|gates?)\b|kuşat|sur(?:lar|u|ları)?\b|kale|hisar|gedik/iu;

/** A formation's middle. */
function formationAt(y: UnitFormation): [number, number] | undefined {
  if ("kume" in y) return [y.kume[0], y.kume[1]];
  if ("kusatma" in y) return [y.kusatma[0], y.kusatma[1]];
  if ("cephe" in y && y.cephe.length) return [y.cephe.reduce((a, p) => a + p[0], 0) / y.cephe.length, y.cephe.reduce((a, p) => a + p[1], 0) / y.cephe.length];
  return undefined;
}

/**
 * The close battle map's own rules (owner, 23 Oct 2026, after the 1453 benchmark): the armies are on it; on a line with
 * losses both sides stand close enough to meet (the defenders fell at the walls while the attackers waited 1.5 km off);
 * a story of a siege has its walls or castle. A siege's map is the real siege (owner, 20 Nov 2026, after the Constantinople
 * Short: "no camp, no troop moves or tactics, no ships hauled, no realism"): what it lacks of it is asked in one line
 * (SiegeMap.siegeMapLacks; `first`: the first map of its place, which shows the siege line), and a close map whose lines
 * tell a fleet or ships hauled over land gets them on the map (SiegeMap.shipLacks).
 */
function closeMapProblems(s: Episode["sahneler"][number], first = true, ctx: MapRuleContext = {}, episodeText = ""): string[] {
  const h = s.harita!;
  const out: string[] = [];
  const sides = h.birlikler ?? [];
  // A fleet battle's close map may have only its ships (Belgrade's fourth trial: the Danube blockade broken).
  if (!sides.length && !(h.araclar?.length)) out.push(`close map "${s.id}" has no armies: give each side its "birlikler" tokens (fronts, clusters, a siege ring) and move them with the lines — CLOSE BATTLE MAP`);
  // Where each side stands on a line: its latest formation at or before it.
  const at = (u: (typeof sides)[number], line: number) => {
    const y = [...u.yerler].filter((f) => f.satir <= line).sort((a, b) => b.satir - a.satir)[0];
    return y ? formationAt(y) : undefined;
  };
  const meet = Math.max(0.8, h.genislik_km! * 0.08);
  for (const u of sides)
    for (const y of u.yerler) {
      if (!(y.kayip ?? 0)) continue;
      const here = formationAt(y);
      // A rout's losses fall as the side flees (Belgrade's fourth trial: the Ottomans lost two more on their way back to
      // camp): where it came from on that line counts as where the fight is.
      const from = at(u, y.satir - 1);
      const near = sides.filter((o) => o.taraf !== u.taraf).map((o) => at(o, y.satir)).filter((p): p is [number, number] => Boolean(p));
      if (here && near.length && near.every((p) => distanceKm(here, p) > meet && (!from || distanceKm(from, p) > meet))) out.push(`close map "${s.id}": "${u.taraf}" loses tokens on line ${y.satir} but no enemy stands within ${Math.round(meet * 10) / 10} km then: give the other side a formation on line ${y.satir} right against it (across a wall: attackers just outside, defenders just inside) — UNITS AND VEHICLES`);
    }
  // A siege told in the lines, set at a fortress (the Belgrade run's "Close map: Belgrade Fortress and battlefield"), or
  // with a castle standing on the map as a single building.
  const siege = SIEGE.test(s.mekan ?? "") || s.satirlar.some((l) => SIEGE.test(l.metin)) || (h.yapilar ?? []).some((b) => b.tur === "kale");
  if (!(h.surlar?.length) && siege) out.push(`close map "${s.id}" tells a siege or walls but draws none: give the walls ("surlar" with "noktalar" and "osm_ad") or the castle ("kale": {"merkez", "km"}), its gates and the breach on its line — CLOSE BATTLE MAP`);
  out.push(...tacticsProblems(s, siege));
  const lacks = [...siegeMapLacks(s, first), ...shipLacks(s)];
  if (lacks.length) out.push(`close map "${s.id}"${isSiegeMap(h) ? " is a siege but" : ""} lacks ${lacks.join("; ")} — SIEGE CLOSE MAP`);
  // An ambush's map (owner, 20 Nov 2026, the Lake Trasimene Short): the road, the column on it, the named ambushers.
  const ambush = ambushMapLacks(s);
  if (ambush.length) out.push(`close map "${s.id}" is an ambush but lacks ${ambush.join("; ")} — AMBUSH CLOSE MAP`);
  const fog = fogLacks(s, episodeText);
  if (fog.length) out.push(`close map "${s.id}" lacks ${fog.join("; ")} — FOG`);
  // Land armies on land: a unit in a lake or the sea is a slip, unless that step drives it into the water.
  if (ctx.onLand)
    for (const w of unitsOnWater(h, ctx.onLand, waterToleranceKm(h.genislik_km!)))
      out.push(`close map "${s.id}": "${w.name}" stands in the water on line ${w.satir} (near [${w.at.map((n) => Math.round(n * 1000) / 1000).join(", ")}]): put that formation on the land beside it (the shore, the road) — or, only where the sources tell them driven or fleeing into the water and drowning, mark that step "suya": true — UNITS AND VEHICLES`);
  return out;
}

/** The kinds of troops a unit's name or strength label speaks of (English and Turkish stems). */
const KIND_WORDS: readonly RegExp[] = [
  /\b(?:infantry|foot(?:men|soldiers)?|janissar\w*|legion\w*|hoplites?|swords?men|men-at-arms)\b|piyade|yeniçeri/iu,
  /\b(?:cavalry|horse(?:men)?|knights?|riders?|sipahis?|hussars?|cuirassiers?|dragoons?|lancers?)\b|süvari|atlı/iu,
  /\b(?:archers?|bowmen|crossbow\w*)\b|okçu/iu,
  /\b(?:musket\w*|rifle\w*|arquebus\w*|fusiliers?)\b|tüfek/iu,
  /\b(?:artillery|cannons?|guns|batter(?:y|ies))\b|topçu/iu,
];

/**
 * The close battle's tactics (owner, 26 Oct 2026, after Kosovo: one block a side, "Janissaries, infantry, cavalry" on
 * it — "askerlerin ne asker olduğu belli olması lazım … taktik olması lazım"): on a field battle where the sides fight,
 * each side is its bodies of troops by kind, and one entry is never two kinds.
 */
function tacticsProblems(s: Episode["sahneler"][number], siege: boolean): string[] {
  const units = s.harita!.birlikler ?? [];
  const out: string[] = [];
  for (const [ui, u] of units.entries()) {
    const words = `${u.ad ?? ""} ${u.etiket ?? ""}`;
    const kinds = KIND_WORDS.filter((re) => re.test(words)).length;
    if (kinds >= 2) out.push(`close map "${s.id}": birlikler[${ui}] ("${words.trim()}") is several kinds of troops in one block: give each kind its own unit ("tur", "ad", "kanat") in the same "taraf", colour and emblem — UNITS AND VEHICLES`);
  }
  // The battle told step by step (owner, 26 Oct 2026, after the Mohács trial: the whole battle in one narrator line, the
  // units moving on the commanders' jokes after it): each tactical move falls on a narrator line that tells it, and
  // several moves are not packed into one line.
  const moves = units.flatMap((u) => u.yerler.filter((y, yi) => yi > 0 && ((y.hareket !== undefined && y.hareket !== "tut") || y.bozgun)).map((y) => ({ u, satir: y.satir })));
  const spoken = [...new Set(moves.filter((m) => s.satirlar[m.satir] && s.satirlar[m.satir]!.karakter !== "anlatici").map((m) => m.satir))].sort((a, b) => a - b);
  const told = new Set(moves.map((m) => m.satir));
  if (moves.length >= 2 && (spoken.length || (moves.length >= 3 && told.size === 1)))
    out.push(`close map "${s.id}": the battle is not told step by step — ${spoken.length ? `units move on line${spoken.length > 1 ? "s" : ""} ${spoken.join(", ")}, spoken by a character, not the narrator` : `${moves.length} moves are packed into line ${[...told][0]}`}: give each tactical step its own narrator line (the charge; the hold; the sweep round the flank; the rout) with that unit's "hareket" on that very line; a commander's quip may follow a step, never carry it — CLOSE BATTLE MAP`);
  const fought = units.some((u) => u.yerler.some((y) => (y.kayip ?? 0) > 0));
  if (!fought || siege) return out;
  const sides = [...new Set(units.map((u) => u.taraf))];
  const lone = sides.filter((t) => units.filter((u) => u.taraf === t).length < 2);
  if (sides.length >= 2 && lone.length) out.push(`close map "${s.id}" is a field battle but ${lone.map((t) => `"${t}"`).join(" and ")} ${lone.length > 1 ? "are" : "is"} one block: split each side into its real order of battle — 3–5 units of one kind each ("tur"), each with "ad" and "kanat" (merkez, sol, sag, on, arka; coordinates only for the merkez), and tell every tactical step as a unit's "hareket" on its line (hucum/kusat with "hedef", ilerle, geri) — UNITS AND VEHICLES`);
  return out;
}

/** Lines telling a battle's decisive fight: the assault, the breach, the rout, a fleet broken (English and Turkish stems). */
const CLIMAX = /\b(?:storm(?:s|ed)?|breach(?:es|ed)?|assault(?:s|ed)?|charg(?:e|es|ed)|fl(?:ee|ees|ed)|rout(?:s|ed)?|retreat(?:s|ed)?|push(?:es|ed)? (?:them )?back|repuls(?:e|es|ed)|s[au]nk|smash(?:es|ed)?|overr[au]n|captur(?:e|es|ed)|surrender(?:s|ed)?)\b|hücum|saldır|kaçt|bozgun|püskürt|teslim|gedik/iu;

/** A battle or a siege named in a scene (English and Turkish stems). */
const BATTLE = /\b(?:battle|battlefield|siege|besieg\w*)\b|savaş(?:ı|ında)?\b|muharebe|kuşatma/iu;

/**
 * The battle itself on the close map (owner, 23 Oct 2026, after the Belgrade trial: the writer drew the armies on the
 * close map, then told the assault, the breach and the Ottoman flight in a character scene — no token ever fell). When
 * the story tells a fight and has a close map with armies, some line of a close map has losses.
 */
function climaxProblems(scenes: Episode["sahneler"]): string[] {
  const close = scenes.filter((s) => s.harita?.merkez && s.harita.genislik_km !== undefined && s.harita.genislik_km <= CLOSE_MAP_MAX_KM && (s.harita.birlikler?.length ?? 0) > 0);
  const told = scenes.flatMap((s) => s.satirlar.map((l, i) => ({ s, i, l }))).filter(({ l }) => CLIMAX.test(l.metin));
  // A battle the story tells (its decisive fight, or a battle marked on a map) with no close map at all (the first AYAS
  // trial of 23 Oct 2026: three still regional maps and six character scenes, not one token on a battlefield).
  const battle = scenes.find((s) => (s.harita?.savaslar?.length ?? 0) > 0 || BATTLE.test(`${s.mekan ?? ""} ${s.satirlar.map((l) => l.metin).join(" ")}`));
  if (!close.length) return battle && told.length ? [`the story tells a battle ("${told[0]!.l.metin.slice(0, 60)}") but no close battle map shows it: give the battlefield its own close map ("genislik_km" 6–40) with both armies' "birlikler" (kinds "tur", fronts "hatlar"), the commander's plan as "oklar" with "stil": "plan", and the fight line by line with "kayip" and the beaten side's "bozgun" — CLOSE BATTLE MAP`] : [];
  const fought = (s: Episode["sahneler"][number]) => s.harita!.birlikler!.some((u) => u.yerler.some((y) => (y.kayip ?? 0) > 0)) || (s.harita!.araclar ?? []).some((a) => (a.kayip ?? 0) > 0);
  if (!told.length) return [];
  const off = (x: (typeof told)[number]) => ` — scene "${x.s.id}" line ${x.i} tells it off the map ("${x.l.metin.slice(0, 60)}")`;
  const fight = `on each fight line give both sides a formation side by side with "kayip" (tokens lost), the breach on its line ("surlar[].gedik"), the beaten side's tokens falling back, lost ships or guns with their "kayip" + "kayip_satir"; a character scene may come before (the council) or after (the reaction), never instead — CLOSE BATTLE MAP`;
  if (!close.some(fought)) {
    const away = told.find(({ s }) => !close.includes(s));
    return [`the battle's climax is never seen on the close map "${close[0]!.id}"${away ? off(away) : ""}: tell the assault, the breach and the rout ON the close map, line by line — ${fight}`];
  }
  // The assault on the walls told in a character scene while no close map shows the walls fought over (Belgrade's
  // second trial: the close map showed the Danube battle, the storming of the walls was told in "Belgrade walls").
  const assault = told.find(({ s, l }) => !s.harita?.merkez && SIEGE.test(l.metin));
  const walls = close.some((s) => (s.harita!.surlar?.length ?? 0) > 0 && (fought(s) || s.harita!.surlar!.some((w) => w.gedik)));
  return assault && !walls ? [`the assault on the walls is never seen on a close map${off(assault)}: give a close map of the walls ("surlar" or the castle) and tell the assault there, line by line — ${fight}`] : [];
}

/**
 * A map drawn with the atlas of a year after the story (the Kosovo 1389 trial: the 1400 atlas painted Serbia and the
 * Kosovo field Ottoman, so Lazar waited for the battle inside the Ottoman Empire — the map showed the result before
 * the battle). When the story tells a battle or a conquest, the writer is asked to draw the other side's state as it
 * was then (its own region wins its provinces over the atlas), or to use the atlas year before the story.
 */
function laterAtlasProblems(episode: Episode): string[] {
  const year = typeof episode.donem === "string" ? periodEndYear(episode.donem) : undefined;
  if (year === undefined) return [];
  const before = [...SNAPSHOT_YEARS].reverse().find((y) => y <= year);
  const fights = episode.sahneler.some((s) => s.satirlar.some((l) => CLIMAX.test(l.metin) || MOVES.test(l.metin)) || BATTLE.test(s.mekan ?? ""));
  if (!fights) return [];
  return episode.sahneler.flatMap((s) => {
    const later = (s.harita?.bolgeler ?? []).find((b) => b.tarihi && b.tarihi.yil > year);
    if (!later) return [];
    const others = (s.harita?.bolgeler ?? []).filter((b) => b !== later && !b.tarihi?.yil);
    return others.length
      ? []
      : [`map scene "${s.id}" uses the atlas of ${later.tarihi!.yil} for "${later.ad}", after the story (${year}): it may already show what the story changes (a conquest, a battle's outcome). Give the other side's state as it was in ${year} as its own region with "noktalar" (a rough outline; it takes its provinces over the atlas)${before !== undefined ? `, or use the atlas of ${before} and draw the gains since` : ""} — MAPS`];
  });
}

/** Close-map speakers the studio cannot seat on the map (no badge, no side of theirs among the tokens). */
function unplacedSpeakers(episode: Episode): string[] {
  const out: string[] = [];
  for (const s of episode.sahneler) {
    if (!s.harita?.merkez || s.harita.genislik_km === undefined || s.harita.genislik_km > CLOSE_MAP_MAX_KM) continue;
    for (const id of mapSpeakers(s, episode.oyuncu_kadrosu).unplaced) out.push(`close map "${s.id}": "${id}" speaks on the map but has no badge there and no side among the tokens: give them a "rozetler" entry where they stand (their army, their tent, the walls) from their first line — they speak from the badge, the battle stays in view`);
  }
  return out;
}

/** Something happens on the map: a camera move, a route, a march, a battle, tokens moving or falling, a border change. */
function mapLives(h: SceneMap): boolean {
  return (
    (h.kamera?.length ?? 0) > 0 ||
    (h.oklar?.length ?? 0) > 0 ||
    (h.savaslar?.length ?? 0) > 0 ||
    (h.rozetler ?? []).some((r) => (r.yol?.length ?? 0) > 0) ||
    (h.ordular ?? []).some((o) => (o.yol?.length ?? 0) > 0) ||
    (h.cizgiler ?? []).some((c) => (c.satir ?? 0) > 0) ||
    (h.birlikler ?? []).some((u) => u.yerler.length > 1 || u.yerler.some((y) => (y.kayip ?? 0) > 0)) ||
    (h.araclar ?? []).some((a) => (a.yol?.length ?? 0) > 0 || a.hedef !== undefined || (a.kayip ?? 0) > 0) ||
    (h.surlar ?? []).some((w) => w.gedik !== undefined) ||
    (h.bolgeler ?? []).some((b) => (b.satir ?? 0) > 0 || b.bitis_satir !== undefined || b.yayilma !== undefined)
  );
}

/**
 * A Short's map share (owner, 3 Nov 2026: "like the long video, ~70% map, the rest the characters' close-ups — look at
 * DFT Tarih's Shorts"). Ten of them, frame by frame: the battle and campaign Shorts 96–100% map (Pelekanon 1329, 1.3M
 * views: 12% wide map, 87% close battle map, people speaking as badges), the question Shorts 33–67% map; the two built on
 * character close-ups (74–85%) were the channel's least watched. Raised on 23 Nov 2026 (owner, "bütün planları uygula",
 * after Knowledgia's Shorts — 52 of them, every one a vertical map from start to end, median 1.86 M views): a Short opens
 * on its question over the map and is told there; the stick figures speak from their badges and play at most one short
 * payoff scene. A Short wholly on the map is no fault.
 */
export const SHORT_MAP_SHARE = { min: 0.8, aim: 0.9, max: 1 } as const;

/** A Short shorter than this is one scene and a punchline: no room for a hook, a map and a payoff, so no shares. */
export const SHORT_SHARES_FROM_S = 30;

/**
 * From this length every map scene of a Short marks its picture line (owner, 11 Nov 2026: the real photographs of the
 * Gallipoli video, wanted in the 3-minute Shorts). A shorter Short has no time for a picture on each map.
 */
export const SHORT_PICTURES_FROM_S = 90;

/**
 * Every Short (from SHORT_SHARES_FROM_S) asks at least this many real picture moments (owner, 27 Nov 2026: "shorts
 * videolarında da gerçek fotoğraf kullanılsın, en azından 3 tane"): the 60 s Shorts since 23 Nov were under
 * SHORT_PICTURES_FROM_S and asked none.
 */
export const SHORT_MIN_PICTURES = 3;

/**
 * A Short's opening scene never puts its real picture on its first lines (owner, 27 Nov 2026, after the Gaugamela Short:
 * "giriş çok önemli … ne anlattığını göstermesi gerekiyor"): there the Immortals relief stood 4.5–8.5 s over the stakes
 * line "Alexander's 47,000 face a Persian army…" — the 4–10 s window where most viewers swipe — while the map should have
 * shown the two armies facing. Lines below this index (the question and the stakes line) stay on the moving map.
 */
export const OPENING_PICTURE_FLOOR = 2;

/**
 * Moves a Short's opening picture off the question and the stakes line (OPENING_PICTURE_FLOOR): to the scene's first
 * narrator line from there on, else the mark is dropped (another scene can carry the picture). Logged as a fix.
 */
export function keepOpeningOnMap(episode: Episode, targetS: number, mode: MapMode = "war"): { episode: Episode; fixes: string[] } {
  const s = episode.sahneler[0];
  // Only a war opens on its map (owner, 30 Nov 2026, the Eiffel Short): a category with its own opening picture keeps it on the first lines.
  if (mode !== "war" || !isShorts(targetS) || !s?.harita?.merkez || s.ara_goruntu_satir === undefined || s.ara_goruntu_satir >= OPENING_PICTURE_FLOOR) return { episode, fixes: [] };
  const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur).map((c) => c.id));
  const satir = s.satirlar.findIndex((l, i) => i >= OPENING_PICTURE_FLOOR && !visible.has(l.karakter));
  const moved = { ...s };
  if (satir >= 0) moved.ara_goruntu_satir = satir;
  else delete (moved as { ara_goruntu_satir?: number }).ara_goruntu_satir;
  const fix = satir >= 0
    ? `${s.id}: açılış resmi ${s.ara_goruntu_satir}. satırdaydı (soru/tehlike satırı haritada kalır) — ${satir}. satıra`
    : `${s.id}: açılış resmi ${s.ara_goruntu_satir}. satırdaydı ve sonrasında anlatıcı satırı yok — işaret kaldırıldı`;
  return { episode: { ...episode, sahneler: [moved, ...episode.sahneler.slice(1)] }, fixes: [fix] };
}

/** The picture moments a script asks for: each map scene's marked line, each "gorseller" entry, each photo scene. */
export function pictureMoments(episode: Episode): number {
  const scenes = Array.isArray(episode?.sahneler) ? episode.sahneler : [];
  return scenes.reduce((a, s) => a + (s.harita?.merkez && s.ara_goruntu_satir !== undefined ? 1 : 0) + (s.kip === "fotograf" ? 1 : 0) + (s.gorseller?.length ?? 0), 0);
}

/**
 * The owner's shares for a long video (23 Oct 2026, after DFT Tarih): ~75–80% map, ~15% stick figures, 6–10% period
 * pictures. Asked of each chapter of a long episode (two minutes or so): too much of it on the stage, or a mostly-map
 * chapter with no picture moment marked. A Short (`shorts`) is asked its own share (SHORT_MAP_SHARE). Both map shares are
 * war's: a `mode` other than war (a category whose recipe makes maps optional or forbids them) is never asked to put the
 * story on a map, only for its real pictures.
 */
export function shareProblems(episode: Episode, shorts = false, mode: MapMode = "war"): string[] {
  const scenes = Array.isArray(episode?.sahneler) ? episode.sahneler : [];
  const total = scenes.reduce((a, s) => a + (s.sure_hedef ?? 0), 0);
  const map = scenes.filter((s) => s.harita?.merkez);
  const onStage = total - map.reduce((a, s) => a + (s.sure_hedef ?? 0), 0);
  if (shorts) {
    if (total <= 0) return [];
    const share = 1 - onStage / total;
    const pct = Math.round(share * 100);
    const aim = Math.round(SHORT_MAP_SHARE.aim * 100);
    if (mode === "war" && share < SHORT_MAP_SHARE.min) return [`map scenes take ${pct}% of this Short (aim ~${aim}%): open on the question over the map and tell it on the map — a few seconds of the wider map for where it happens, then the close map where it happens (ships sail, tokens close in and fall, arrows strike, line by line; a character's quip from their badge) — with at most one short character scene (about 8 s) for the payoff — SHARES OF A SHORT`];
    // Real period pictures (owner, 11 Nov 2026, after the Gallipoli video): an unmarked map scene is never searched.
    const unmarked = total >= SHORT_PICTURES_FROM_S ? map.filter((s) => s.ara_goruntu_satir === undefined) : [];
    if (unmarked.length) return [`map scene${unmarked.length > 1 ? "s" : ""} ${unmarked.map((s) => `"${s.id}"`).join(", ")} mark${unmarked.length > 1 ? "" : "s"} no "ara_goruntu_satir": every map scene of a Short marks one narrator line whose moment gets its real period picture (and its "arka_plan_sorgusu" searches for it) — REAL PERIOD PICTURES`];
    const opening = scenes[0];
    const openingAsk = mode === "war" && opening?.harita?.merkez && opening.ara_goruntu_satir !== undefined && opening.ara_goruntu_satir < OPENING_PICTURE_FLOOR ? [`scene "${opening.id}" puts its real picture on line ${opening.ara_goruntu_satir} ("ara_goruntu_satir"): the first ${OPENING_PICTURE_FLOOR} lines of a Short (the question and the stakes line) show the map moving — the two sides facing, the first move — never a still picture; mark a later narrator line — OPENING ON THE MAP`] : [];
    const asked = pictureMoments(episode);
    if (total >= SHORT_SHARES_FROM_S && asked < SHORT_MIN_PICTURES) {
      const ask = mode === "war"
        ? `mark a narrator line "ara_goruntu_satir" on the map scenes and give the key narrator lines "gorseller" — the moment's real photograph, painting or archive film, a few seconds each over the map narration`
        : `give the key narrator lines "gorseller" (and mark a map scene's "ara_goruntu_satir" if it has one) — the moment's real photograph, painting, banknote, headline, document or archive film, a few seconds each over the narration`;
      return [...openingAsk, `this Short asks ${asked} real picture moment${asked === 1 ? "" : "s"} (at least ${SHORT_MIN_PICTURES}): ${ask} — REAL PERIOD PICTURES`];
    }
    return openingAsk;
  }
  if (total < 90) return [];
  const out: string[] = [];
  if (mode === "war" && onStage / total > 0.35) out.push(`character scenes take ${Math.round((onStage / total) * 100)}% of this part (aim ~15%): tell more of it on the map — the march, the camp, the battle line by line on the close map — and keep one short character scene for the council, the quarrel or the reaction — SHARES OF A LONG VIDEO`);
  if (map.length && !map.some((s) => s.ara_goruntu_satir !== undefined)) out.push(`no map scene marks "ara_goruntu_satir": give one map scene the line whose moment gets its period picture (and its "arka_plan_sorgusu" for that picture) — PERIOD IMAGES`);
  return out;
}

/**
 * The last resort for a Short's map scene the writer left unmarked after its rounds (owner, 11 Nov 2026: real period
 * pictures in the Shorts, as in the Gallipoli video): its first narrator line — not a character's, whose line a picture
 * never covers — becomes the picture line, and the scene's own "arka_plan_sorgusu" searches for it. A scene with no
 * narrator line, or one with no search, stays as it is. Logged as a fix.
 */
export function markMapPictures(episode: Episode, targetS: number): { episode: Episode; fixes: string[] } {
  if (!isShorts(targetS) || targetS < SHORT_SHARES_FROM_S) return { episode, fixes: [] };
  const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur).map((c) => c.id));
  const fixes: string[] = [];
  // A Short under SHORT_PICTURES_FROM_S marks only as many map scenes as it lacks for SHORT_MIN_PICTURES (owner, 27 Nov 2026).
  let short = targetS >= SHORT_PICTURES_FROM_S ? Infinity : SHORT_MIN_PICTURES - pictureMoments(episode);
  const sahneler = episode.sahneler.map((s, si) => {
    if (short <= 0 || !s.harita?.merkez || s.ara_goruntu_satir !== undefined || !s.arka_plan_sorgusu?.en?.trim()) return s;
    // The opening's question and stakes line stay on the moving map (OPENING_PICTURE_FLOOR).
    const satir = s.satirlar.findIndex((l, i) => (si > 0 || i >= OPENING_PICTURE_FLOOR) && !visible.has(l.karakter));
    if (satir < 0) return s;
    short -= 1;
    fixes.push(`${s.id}: harita sahnesi dönem görseli satırı işaretlememişti; ${satir}. satır (anlatıcı) işaretlendi`);
    return { ...s, ara_goruntu_satir: satir };
  });
  return fixes.length ? { episode: { ...episode, sahneler }, fixes } : { episode, fixes };
}

/**
 * The same last resort for one chapter of a long video (owner, 14 Nov 2026: the Shorts' improvements in the long video
 * too): the long video's shares ask one picture moment per chapter (shareProblems, 6–10% period pictures), and a chapter
 * whose repair rounds left every map scene unmarked was never searched for a picture. Its longest map scene with a search
 * gets its first narrator line marked. A chapter with a marked map scene, or no map scene that can take one, stays.
 */
export function markOnePicture(episode: Episode): { episode: Episode; fixes: string[] } {
  const maps = episode.sahneler.filter((s) => s.harita?.merkez);
  if (!maps.length || maps.some((s) => s.ara_goruntu_satir !== undefined)) return { episode, fixes: [] };
  const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur).map((c) => c.id));
  const pick = maps
    .filter((s) => s.arka_plan_sorgusu?.en?.trim() && s.satirlar.some((l) => !visible.has(l.karakter)))
    .sort((a, b) => (b.sure_hedef ?? 0) - (a.sure_hedef ?? 0))[0];
  if (!pick) return { episode, fixes: [] };
  const satir = pick.satirlar.findIndex((l) => !visible.has(l.karakter));
  return {
    episode: { ...episode, sahneler: episode.sahneler.map((s) => (s === pick ? { ...s, ara_goruntu_satir: satir } : s)) },
    fixes: [`${pick.id}: bölümün hiçbir harita sahnesi dönem görseli satırı işaretlememişti; ${satir}. satır (anlatıcı) işaretlendi`],
  };
}

/**
 * The last resort for a map on which the writer left nothing happening after its repair rounds (Belgrade's fourth trial:
 * the outro's two states, still): the camera closes in on the scene's place — its first city or battle, else the map's
 * centre — over its second line (or its only one), so the picture moves with the words. Logged as a fix.
 */
export function livenStillMaps(episode: Episode): { episode: Episode; fixes: string[] } {
  const fixes: string[] = [];
  const sahneler = episode.sahneler.map((s) => {
    const h = s.harita;
    if (!h?.merkez || !h.genislik_km || mapLives(h)) return s;
    const target = h.savaslar?.[0]?.konum ?? h.sehirler?.[0]?.konum ?? h.merkez;
    const satir = Math.min(1, Math.max(0, s.satirlar.length - 1));
    fixes.push(`${s.id}: haritada hiçbir şey olmuyordu; kamera ${satir}. satırda yerine yaklaşır`);
    return { ...s, harita: { ...h, kamera: [{ satir, merkez: [target[0], target[1]] as [number, number], genislik_km: Math.round(h.genislik_km * 0.55) }] } };
  });
  return fixes.length ? { episode: { ...episode, sahneler }, fixes } : { episode, fixes };
}

/** A ruler's fall told in a line: killed, slain, captured, executed (English and Turkish stems). */
const FALL = /\b(?:killed|slain|dies|died|dead|captured|assassinated|executed|beheaded|murdered|falls in battle|fell in battle)\b|öldü|öldürül|şehit|esir düş|idam/iu;
/** A side breaking: collapses, flees, routed (English and Turkish stems). */
const ROUT = /\b(?:collaps(?:e|es|ed)|fl(?:ee|ees|ed)|rout(?:s|ed)?|breaks?|broke|scatter(?:s|ed)?|retreat(?:s|ed)?|withdr[ae]w(?:s|n)?|runs? away|f[ae]lls? apart|falling apart|crumbl(?:e|es|ed)|disintegrat(?:e|es|ed))\b|bozgun|kaçt|kaçış|dağıl|geri çekil/iu;
/** A side going forward: charges, attacks, counterattacks, storms (English and Turkish stems). */
const ADVANCE = /\b(?:charg(?:e|es|ed)|attack(?:s|ed)?|counterattack(?:s|ed)?|counter-attack(?:s|ed)?|assault(?:s|ed)?|advanc(?:e|es|ed)|push(?:es|ed)?|storm(?:s|ed)?|smash(?:es|ed)?)\b|hücum|saldır|ilerle/iu;

/** The name a line uses for a cast member: their first name word (≥ 3 letters, titles skipped). */
function nameWord(ad: string): string | undefined {
  return ad.split(/[^\p{L}]+/u).find((w) => w.length >= 3 && !/^(sultan|prince|king|emperor|tsar|czar|khan|lord|sir|general|admiral|duke|count|pope|saint|the)$/i.test(w));
}

const mentions = (text: string, word: string | undefined) => !!word && new RegExp(`(^|[^\\p{L}])${word}`, "iu").test(text);

/** A death told (not a capture: a captured ruler is led away, not struck down). */
const KILLED = /\b(?:killed|slain|dies|died|dead|assassinated|executed|beheaded|murdered|stabbed to death|falls in battle|fell in battle)\b|öldü|öldürül|şehit|idam/iu;
/** Words before it that keep the death from having happened ("would be killed", "tries to kill", "nearly died"). */
const NOT_YET = /\b(?:will|would|could|might|may|nearly|almost|tries|tried|try|plans?|planned|plots?|plotted|if|unless)\b/iu;
/** Turkish says it on the word itself: the future and "must" ("öldürülecek", "ölmeli"). */
const NOT_YET_SUFFIX = /ecek|acak|eceğ|acağ|meli|malı/iu;

/**
 * The words that tell a cast member killed in a line naming them (Kosovo 1389: "Murad I is assassinated"), with where
 * they stand in the text (0..1); undefined when the line does not name them or tells no death that has happened.
 */
export function toldKilled(text: string, ad: string): { word: string; at: number } | undefined {
  if (!mentions(text, nameWord(ad))) return undefined;
  const m = KILLED.exec(text);
  if (!m) return undefined;
  const whole = /^\p{L}+/u.exec(text.slice(m.index))?.[0] ?? m[0];
  if (NOT_YET.test(text.slice(0, m.index)) || NOT_YET_SUFFIX.test(whole)) return undefined;
  return { word: m[0], at: m.index / Math.max(1, text.length) };
}

/** The script's vehicles that float (MapBuilder's SHIPS). */
const SHIP_KINDS: ReadonlySet<string> = new Set(["gemi", "kadirga", "yelkenli", "denizalti"]);

/**
 * Planes flying at a ship that goes down strike it (the Taranto Short, 11 Nov 2026: the Swordfish flew to the battleships
 * and no torpedo was ever aimed — the planes had no "hedef"): a plane group whose route ends on a ship lost in the scene
 * ("kayip") gets that ship as its target. A target the writer gave stays. Logged as a fix.
 */
export function aimPlanesAtShips(episode: Episode): { episode: Episode; fixes: string[] } {
  const fixes: string[] = [];
  const sahneler = episode.sahneler.map((s) => {
    const h = s.harita;
    if (!h?.araclar?.length) return s;
    const near = Math.max(0.3, (h.genislik_km ?? 0) * 0.02);
    const lost = h.araclar.filter((a) => SHIP_KINDS.has(a.tur) && (a.kayip ?? 0) > 0);
    let changed = false;
    const araclar = h.araclar.map((a, i) => {
      const end = a.yol?.[a.yol.length - 1];
      const ship = a.tur === "ucak" && !a.hedef && end ? lost.find((o) => distanceKm(o.konum, end) <= near) : undefined;
      if (!ship) return a;
      changed = true;
      fixes.push(`${s.id}: araclar[${i}] uçakları battığı anlatılan gemiyi hedef alır`);
      return { ...a, hedef: [ship.konum[0], ship.konum[1]] as [number, number] };
    });
    return changed ? { ...s, harita: { ...h, araclar } } : s;
  });
  return fixes.length ? { episode: { ...episode, sahneler }, fixes } : { episode, fixes };
}

/**
 * Warships of a fleet battle fire at each other (owner, 27 Nov 2026: "gemi savaşlarını … daha kaliteli yap"; Guadalcanal's
 * night surface battle had seven ships sailing and sinking among each other and not one gun fired): in a gunpowder age a
 * ship group the writer gave no "hedef" fires at the nearest ship of another side on the same map, from the line both
 * are on it. A group that went down with "kayip" still fires first (it goes down on its own line). Planes, a target the
 * writer gave and ships with no enemy on the map are left alone. Logged as a fix.
 */
/** The widest map (km) and the longest range (km) at which warships are drawn firing at each other. */
const SHIP_DUEL_MAP_KM = 40;
const SHIP_GUN_RANGE_KM = 15;

export function aimShipsAtEnemy(episode: Episode): { episode: Episode; fixes: string[] } {
  const fixes: string[] = [];
  const year = typeof episode.donem === "string" ? periodEndYear(episode.donem) : undefined;
  if (year !== undefined && year < 1450) return { episode, fixes };
  const sahneler = episode.sahneler.map((s) => {
    const h = s.harita;
    // Only on a battle-sized map, and at a gun's range: on a wide map the fleets are a speck apart.
    if (!h?.araclar?.length || !h.genislik_km || h.genislik_km > SHIP_DUEL_MAP_KM) return s;
    let changed = false;
    const araclar = h.araclar.map((a, i) => {
      if (!SHIP_KINDS.has(a.tur) || a.tur === "denizalti" || a.hedef || a.yerler?.some((y) => y.hedef)) return a;
      const foes = h.araclar!.filter((o, oi) => oi !== i && SHIP_KINDS.has(o.tur) && o.renk.toLowerCase() !== a.renk.toLowerCase() && distanceKm(a.konum, o.konum) <= SHIP_GUN_RANGE_KM);
      const foe = foes.sort((x, y) => distanceKm(a.konum, x.konum) - distanceKm(a.konum, y.konum))[0];
      if (!foe) return a;
      changed = true;
      fixes.push(`${s.id}: araclar[${i}] (${a.tur}) en yakın düşman gemisine ateş eder`);
      return { ...a, hedef: [foe.konum[0], foe.konum[1]] as [number, number], ates_satir: Math.max(a.satir, foe.satir) };
    });
    return changed ? { ...s, harita: { ...h, araclar } } : s;
  });
  return fixes.length ? { episode: { ...episode, sahneler }, fixes } : { episode, fixes };
}

/** A narrator's word of a ship or plane group doing something: turning, dashing, forming up, attacking, firing. */
const GROUP_ACTS = /(?:^|[^\p{L}])(?:turn\p{L}*|veer\p{L}*|swing\p{L}*|wheel\p{L}*|dash\p{L}*|rac(?:e|es|ed|ing)|charg\p{L}*|advanc\p{L}*|sail\p{L}*|steam\p{L}*|head(?:s|ed|ing)?|mov(?:e|es|ed|ing)|split\p{L}*|attack\p{L}*|strik\p{L}*|struck|fires?|fired|firing|bomb\p{L}*|torpedo\p{L}*|retreat\p{L}*|withdr\p{L}+|circl\p{L}*|slip\p{L}*|fall(?:s|ing)? back|pull(?:s|ed|ing)? back|form(?:s|ed|ing)? (?:a |up|into)|line[sd]? up|sweep\p{L}*|dive[sd]?|diving|climb\p{L}*|break(?:s|ing)? (?:off|away))(?!\p{L})/iu;

/**
 * A named group told doing something on a line where the data has nothing for it (owner, 27 Nov 2026: "gemilerin sıralanması
 * anlatıldığı şekilde gitmesi ve hareket etmesi"): a vehicle group with an "ad" whose words a narrator line names together
 * with a word of turning, dashing, forming up, attacking or firing — after it appears — and that has no step, route, fire or
 * loss on that line is asked for its "yerler" step. One line per group, the first such line; a group with no "ad" is not
 * asked (nothing says which words name it).
 */
export function vehicleStepProblems(s: Episode["sahneler"][number]): string[] {
  const h = s.harita;
  if (!h?.araclar?.length) return [];
  const out: string[] = [];
  h.araclar.forEach((a, i) => {
    if (!a.ad) return;
    const names = new Set(a.ad.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4).map(wordStem));
    if (!names.size) return;
    const has = (l: number) => a.satir === l || (a.yol?.length && (a.yol_satir ?? a.satir) === l) || (a.hedef && (a.ates_satir ?? a.yol_satir ?? a.satir) === l) || a.kayip_satir === l || (a.yerler ?? []).some((y) => y.satir === l || y.ates_satir === l);
    const line = s.satirlar.findIndex((l, li) => l.karakter === "anlatici" && li >= a.satir && !has(li) && GROUP_ACTS.test(l.metin) && l.metin.split(/[^\p{L}\p{N}’']+/u).some((w) => names.has(wordStem(w))));
    if (line >= 0) out.push(`map scene "${s.id}": line ${line} tells "${a.ad}" on the move ("${s.satirlar[line]!.metin.slice(0, 70)}") but araclar[${i}] has nothing on that line: give it a "yerler" step {"satir": ${line}, "konum" or "yol": where it goes, "dizilis": "hat" (line abreast) | "kol" (column) | "kademe" | "v", "hedef": what it fires at} — VEHICLE STEPS`);
  });
  return out;
}

/** The words a narrator names a vehicle group by (ships are named on every naval line, so they are not looked for). */
const TOLD_VEHICLE: Partial<Record<string, RegExp>> = {
  ucak: /(?:^|[^\p{L}])(?:(?:bi)?planes?|aircraft|air\s?planes?|bombers?|fighters?|dive[- ]bombers?|torpedo[- ]bombers?|uçak\p{L}*)(?!\p{L})/iu,
  denizalti: /(?:^|[^\p{L}])(?:submarines?|subs?|u-boats?|denizaltı\p{L}*)(?!\p{L})/iu,
  tank: /(?:^|[^\p{L}])(?:tanks?|panzers?|tank\p{L}*)(?!\p{L})/iu,
  suvari: /(?:^|[^\p{L}])(?:cavalry|horsemen|riders|süvari\p{L}*)(?!\p{L})/iu,
  fil: /(?:^|[^\p{L}])(?:elephants?|fil(?:ler\p{L}*)?)(?!\p{L})/iu,
};
/** A loss told: a ship sunk, scuttled or finished off. */
const TOLD_LOSS = /(?:^|[^\p{L}])(?:sunk|sinks?|sank|scuttl\p{L}*|wreck\p{L}*|destroy\p{L}*|blown|finish(?:es|ed)?\s+(?:her\s+|it\s+|\p{L}+\s+)?off|capsiz\p{L}*|bat(?:ı|ar|tı|ır)\p{L}*)(?!\p{L})/iu;
const TOLD_DAWN = /(?:^|[^\p{L}])(?:dawn|daybreak|sunrise|first light|şafak\p{L}*|tan\s+yeri)(?!\p{L})/iu;

/**
 * What a narrator line tells happens on that line (Guadalcanal Short, 12 Nov 2026: "At dawn, U.S. planes from Henderson
 * Field and Enterprise finish off Hiei … Hiei is scuttled" stood 9 s over a lone ship; the writer flew the planes and
 * sank her only on Abe's joke after it, and the dawn map was drawn as night): a vehicle group that sets out on a later line
 * sets out with the nearest narrator line up to two before it that names it (planes, submarines, tanks, cavalry,
 * elephants — not ships, named on every naval line), its fire with it; a ship lost on the line the group was moved from
 * is lost on the new one when that line tells the loss; a night map whose date or first narrator line says dawn is a dawn
 * map. Only what the writer put on the later line is moved; logged as a fix.
 */
export function vehiclesOnToldLine(episode: Episode): { episode: Episode; fixes: string[] } {
  const fixes: string[] = [];
  const sahneler = episode.sahneler.map((s) => {
    const h = s.harita;
    if (!h) return s;
    let harita: SceneMap = h;
    const narrated = (l: number) => s.satirlar[l]?.karakter === "anlatici";
    const moved = new Map<number, number>();
    const araclar = (h.araclar ?? []).map((a, i) => {
      const words = TOLD_VEHICLE[a.tur];
      const line = a.yol?.length ? (a.yol_satir ?? a.satir) : undefined;
      if (!words || line === undefined || line <= 0) return a;
      let told: number | undefined;
      for (let l = line - 1; l >= Math.max(0, line - 2) && told === undefined; l--) if (narrated(l) && words.test(s.satirlar[l]!.metin)) told = l;
      if (told === undefined) return a;
      moved.set(line, told);
      fixes.push(`${s.id}: araclar[${i}] (${a.tur}) ${line}. satır yerine onu anlatan ${told}. satırda yola çıkar`);
      return {
        ...a,
        satir: Math.min(a.satir, told),
        yol_satir: told,
        // Fire the writer set on the moved line goes with it; a later one stays.
        ...(a.ates_satir === line ? { ates_satir: told } : {}),
      };
    });
    const sunk = araclar.map((a, i) => {
      const to = a.kayip_satir !== undefined ? moved.get(a.kayip_satir) : undefined;
      if (to === undefined || !SHIP_KINDS.has(a.tur) || !(a.kayip ?? 0) || !TOLD_LOSS.test(s.satirlar[to]?.metin ?? "")) return a;
      fixes.push(`${s.id}: araclar[${i}] (${a.tur}) kaybı onu anlatan ${to}. satıra alınır`);
      return { ...a, kayip_satir: to };
    });
    if (moved.size) harita = { ...harita, araclar: sunk };
    const firstNarration = s.satirlar.find((l) => l.karakter === "anlatici")?.metin ?? "";
    // The date stamp decides when there is one (Guadalcanal's "Night, 14–15 Nov 1942" told Kirishima sinking by dawn).
    const dated = h.tarih?.[0]?.metin;
    if (h.zaman === "gece" && (dated !== undefined ? TOLD_DAWN.test(dated) : TOLD_DAWN.test(firstNarration) && !/night|gece/i.test(firstNarration))) {
      harita = { ...harita, zaman: "safak" };
      fixes.push(`${s.id}: şafakta anlatılan harita gece yerine şafak`);
    }
    return harita === h ? s : { ...s, harita };
  });
  return fixes.length ? { episode: { ...episode, sahneler }, fixes } : { episode, fixes };
}

/** Folded for a name search: Turkish dotless and dotted i alike, marks dropped, lower case. */
const fold = (t: string) => t.replace(/ı/g, "i").replace(/İ/g, "I").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("en-US");

/** Whether nothing happens on a map's first line: no move, route, shot, loss, camera move, ring, arrow, battle or sweep. */
function stillFirstLine(h: SceneMap): boolean {
  const same = (k: NonNullable<SceneMap["kamera"]>[number]) => k.genislik_km === h.genislik_km && k.merkez[0] === h.merkez?.[0] && k.merkez[1] === h.merkez?.[1];
  return !(
    (h.kamera ?? []).some((k) => k.satir === 0 && !same(k)) ||
    (h.vurgular ?? []).some((v) => v.satir === 0) ||
    (h.oklar ?? []).some((o) => (o.satir ?? 0) === 0) ||
    (h.savaslar ?? []).some((w) => (w.satir ?? 0) === 0) ||
    (h.bolgeler ?? []).some((b) => b.yayilma?.satir === 0) ||
    (h.araclar ?? []).some((a) => (a.yol?.length && (a.yol_satir ?? a.satir) === 0) || (a.hedef && (a.ates_satir ?? a.yol_satir ?? a.satir) === 0) || a.kayip_satir === 0) ||
    (h.ordular ?? []).some((o) => o.yol?.length && (o.yol_satir ?? o.satir ?? 0) === 0) ||
    (h.rozetler ?? []).some((r) => r.yol?.length && (r.yol_satir ?? 0) === 0) ||
    (h.birlikler ?? []).some((u) => u.yerler.some((y, yi) => y.satir === 0 && (yi > 0 || (y.kayip ?? 0) > 0)))
  );
}

/**
 * The opening map moves from its first line (owner, 11 Nov 2026, the Taranto Short: the first map stood still while the
 * narrator set the scene — "The night of November 11, 1940. Taranto, Italy" — and the carrier sailed only on the third
 * line): on the story's first map, when nothing happens on line 0, the city that line names (else the map's first city)
 * gets its white ring ("vurgular") on that line, and the first route the map tells by its third line (a ship's, an
 * army's or a badge's) sets out with line 0. Logged as a fix.
 */
export function openOpeningMap(episode: Episode): { episode: Episode; fixes: string[] } {
  const si = episode.sahneler.findIndex((s) => s.harita?.merkez && s.harita.genislik_km);
  const s = episode.sahneler[si];
  const h = s?.harita;
  if (!s || !h || !s.satirlar.length || !stillFirstLine(h)) return { episode, fixes: [] };
  const fixes: string[] = [];
  const text = fold(s.satirlar[0]!.metin);
  const at = (ad: string) => text.search(new RegExp(`(^|[^\\p{L}])${fold(ad).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "u"));
  const named = (h.sehirler ?? []).map((c) => ({ c, at: at(c.ad) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at);
  const city = named[0]?.c ?? h.sehirler?.[0];
  let harita: SceneMap = h;
  if (city) {
    harita = { ...harita, vurgular: [...(h.vurgular ?? []), { satir: 0, konum: [city.konum[0], city.konum[1]] }] };
    fixes.push(`${s.id}: açılış haritası ilk satırda duruyordu; ${city.ad} halkayla vurgulanır`);
  }
  // The first route told by line 2 (a later one is told by its own line).
  const routes = [
    ...(h.araclar ?? []).map((a, i) => ({ kind: "araclar" as const, i, line: a.yol?.length ? (a.yol_satir ?? a.satir) : undefined })),
    ...(h.ordular ?? []).map((o, i) => ({ kind: "ordular" as const, i, line: o.yol?.length ? (o.yol_satir ?? o.satir ?? 0) : undefined })),
    ...(h.rozetler ?? []).map((r, i) => ({ kind: "rozetler" as const, i, line: r.yol?.length ? (r.yol_satir ?? 0) : undefined })),
  ].filter((r): r is typeof r & { line: number } => r.line !== undefined && r.line >= 1 && r.line <= 2);
  const first = routes.sort((a, b) => a.line - b.line)[0];
  if (first) {
    const list = [...(harita[first.kind] ?? [])] as { satir?: number; yol_satir?: number }[];
    list[first.i] = { ...list[first.i]!, satir: 0, yol_satir: 0 };
    harita = { ...harita, [first.kind]: list };
    fixes.push(`${s.id}: ${first.kind}[${first.i}] yolu ${first.line}. satır yerine ilk satırda başlar`);
  }
  if (!fixes.length) return { episode, fixes };
  const sahneler = [...episode.sahneler];
  sahneler[si] = { ...s, harita };
  return { episode: { ...episode, sahneler }, fixes };
}

/**
 * The director's pass over the maps (owner, 23 Oct 2026: "what you fixed by hand, our own brains must do"; the Kosovo
 * 1389 trial was directed by hand): on a close map a commander's badge appears with the line that first names him; on any
 * map a ruler a line tells killed or captured gets the red X on his badge from that line; on a close map a side a line
 * tells breaking ("collapses", "flees") routs on that line when its formation moves away from the enemy; and a side a
 * line tells charging gets an arrow from where it stood to where it goes, before the tokens move. Then the planes, tanks
 * or cavalry a narrator line names set out with that line (vehiclesOnToldLine), planes flying at a sunk ship strike it
 * (aimPlanesAtShips) and the opening map moves from its first line (openOpeningMap). Only what the
 * writer left out is filled in; every fix is logged.
 */
export function directBattleMaps(episode: Episode): { episode: Episode; fixes: string[] } {
  const carried = carryCloseArmies(episode);
  const battle = directBattleMapsOnly(carried.episode);
  battle.fixes.unshift(...carried.fixes);
  const settled = settleFallMarks(battle.episode);
  const told = vehiclesOnToldLine(settled.episode);
  const aimed = aimPlanesAtShips(told.episode);
  const fired = aimShipsAtEnemy(aimed.episode);
  const opened = openOpeningMap(fired.episode);
  return { episode: opened.episode, fixes: [...battle.fixes, ...settled.fixes, ...told.fixes, ...aimed.fixes, ...fired.fixes, ...opened.fixes] };
}

/** A unit's last place on its scene: its last step that has a formation (a move step without one keeps the one before). */
function lastFormation(u: NonNullable<SceneMap["birlikler"]>[number]): UnitFormation | undefined {
  const steps = [...u.yerler].sort((a, b) => b.satir - a.satir);
  for (const y of steps) if (formationAt(y)) {
    if ("cephe" in y) return { cephe: y.cephe };
    if ("kume" in y) return { kume: y.kume, ...(y.km !== undefined ? { km: y.km } : {}) };
    if ("kusatma" in y) return { kusatma: y.kusatma, ...(y.km !== undefined ? { km: y.km } : {}) };
  }
  return undefined;
}

/** A formation moved by (dLon, dLat). */
function shifted(f: UnitFormation, d: [number, number]): UnitFormation {
  const m = (p: readonly [number, number]): [number, number] => [p[0] + d[0], p[1] + d[1]];
  if ("cephe" in f) return { cephe: f.cephe.map(m) };
  if ("kume" in f) return { ...f, kume: m(f.kume) };
  return { ...f, kusatma: m(f.kusatma) };
}

/**
 * The battle goes on on the next close map (owner, 27 Nov 2026, after the Gaugamela Short: "ne anlattığını göstermesi
 * gerekiyor"): the scene after the close battle map told "Darius turns his chariot and flees. Without its king, the
 * Persian line falls apart" over an empty 10 km field — Darius' badge alone, no army, no rout. A close map scene with no
 * units of its own, right after a close map with units and over the same field (its centre within the earlier map's
 * width), takes those units where they stood at the end; a side a line tells breaking (ROUT, the side or its stem
 * named) falls back away from the enemy on that line (the battle pass then routs it), and the others follow half as
 * far. The scene's map widens to the earlier field so the armies are in the picture; a camera key narrower than half
 * of it is dropped (it would show grass between them). Logged as a fix.
 */
export function carryCloseArmies(episode: Episode): { episode: Episode; fixes: string[] } {
  const fixes: string[] = [];
  const sahneler = [...episode.sahneler];
  for (let i = 1; i < sahneler.length; i++) {
    const s = sahneler[i]!;
    const prev = sahneler[i - 1]!;
    const h = s.harita;
    const p = prev.harita;
    if (!h?.merkez || !h.genislik_km || h.genislik_km > CLOSE_MAP_MAX_KM || h.birlikler?.length) continue;
    if (!p?.merkez || !p.genislik_km || p.genislik_km > CLOSE_MAP_MAX_KM || (p.birlikler?.length ?? 0) < 2) continue;
    if (distanceKm([h.merkez[0], h.merkez[1]], [p.merkez[0], p.merkez[1]]) > p.genislik_km) continue;
    const units = p.birlikler!.flatMap((u) => {
      const f = lastFormation(u);
      return f ? [{ u, f }] : [];
    });
    if (units.length < 2) continue;
    const stem = (taraf: string) => (taraf.toLocaleLowerCase("en-US").split(/[^\p{L}]+/u).find((w) => w.length >= 4 && !/^(army|forces?|troops|coalition|league|the)$/.test(w)) ?? "").slice(0, 5);
    const centre = (list: typeof units) => {
      const pts = list.map((x) => formationAt(x.f)!);
      return [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length] as [number, number];
    };
    // The rout: the first line telling a side (named by its stem) breaking.
    const sides = [...new Set(units.map((x) => x.u.taraf))];
    const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur).map((c) => c.id));
    let rout: { line: number; side: string } | undefined;
    s.satirlar.forEach((l, li) => {
      if (rout || visible.has(l.karakter) || !ROUT.test(l.metin)) return;
      const text = l.metin.toLocaleLowerCase("en-US");
      const side = sides.find((t) => stem(t) && mentions(text, stem(t)));
      if (side) rout = { line: li, side };
    });
    const birlikler = units.map(({ u, f }) => {
      const yerler: NonNullable<SceneMap["birlikler"]>[number]["yerler"][number][] = [{ satir: 0, ...f }];
      if (rout) {
        const losers = units.filter((x) => x.u.taraf === rout!.side);
        const winners = units.filter((x) => x.u.taraf !== rout!.side);
        const [a, b] = [centre(losers), centre(winners)];
        const len = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
        // Away from the enemy by a quarter of the field (degrees of longitude are shorter: km per degree at this latitude).
        const kmLon = 111 * Math.cos((a[1] * Math.PI) / 180);
        const away: [number, number] = [((a[0] - b[0]) / len) * (p.genislik_km! * 0.25) / kmLon, ((a[1] - b[1]) / len) * (p.genislik_km! * 0.25) / 111];
        const loser = u.taraf === rout.side;
        yerler.push({ satir: rout.line, ...shifted(f, loser ? away : [away[0] / 2, away[1] / 2]), ...(loser ? { bozgun: true } : {}) });
      }
      // The earlier scene's line numbers (its steps, its highlighted lines) mean nothing here.
      const rest: Record<string, unknown> = { ...u };
      delete rest.yerler;
      delete rest.vurgu;
      return { ...(rest as Omit<typeof u, "yerler" | "vurgu">), yerler };
    });
    const kamera = (h.kamera ?? []).filter((k) => !k.genislik_km || k.genislik_km >= p.genislik_km! * 0.5);
    const harita: SceneMap = { ...h, merkez: [p.merkez[0], p.merkez[1]], genislik_km: p.genislik_km, birlikler, ...(h.kamera ? { kamera } : {}) };
    sahneler[i] = { ...s, harita };
    fixes.push(`${s.id}: yakın harita boştu — ${prev.id} sahnesinin ${birlikler.length} birliği son yerleriyle devralındı${rout ? `, ${rout.side} ${rout.line}. satırda bozguna uğrar` : ""}${kamera.length !== (h.kamera?.length ?? 0) ? `, ${(h.kamera?.length ?? 0) - kamera.length} dar kamera anahtarı kaldırıldı` : ""}`);
  }
  return fixes.length ? { episode: { ...episode, sahneler }, fixes } : { episode, fixes };
}

/** A line telling a wish or a plan, not a move: wants to, plans to, tries to, would, will (English and Turkish). */
const INTENT = /\b(?:wants? to|wanted to|plans? to|planned to|hopes? to|tries to|tried to|would|will|intends? to|orders? .{0,30} to|or (?:we|they|else)|threaten(?:s|ed)?|ultimatum)\b|istiyor|planlıyor|niyet|tehdit/iu;

/** A told move at sea, in the air or at a wall: fires, opens fire, sinks, torpedoes, bombs, shells, breaches. */
const FIRE_TOLD = /\b(?:fir(?:e|es|ed|ing)|open(?:s|ed)? fire|sink(?:s)?|sank|sunk|(?<!anti-)torpedo(?:es|ed)?|bomb(?:s|ed)?|shell(?:s|ed)?|breach(?:es|ed)?|blast(?:s|ed)?|pound(?:s|ed)?)\b|ateş aç|batır|battı|bombala|gedik|dövd/iu;

/**
 * The narrator's lines on a battle map that tell a move — a charge, a rout, a march into battle, a ship firing or
 * sinking, a plane's attack, a wall breached — on which nothing on that map moves (owner, 27 Nov 2026: "hepsinin
 * anlatılanla konumlandırılmaları, taktik becerileri anlatılanla senkronize olacak; aynı anda değil, anlatılana göre
 * hareket edip konumlanacak"). A map counts as a battle map when it carries units, vehicles, armies or walls; the camera
 * alone is no move, nor is the line its real picture covers; a close map counts even with nothing on it (the Gaugamela
 * Short's empty field). A line telling only an intent ("Paulus wants to break out") asks nothing. Pure: the episode alone.
 */
export function toldNotShown(episode: Episode): { sahne: string; satir: number; metin: string }[] {
  const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur).map((c) => c.id));
  return episode.sahneler.flatMap((s) => {
    const h = s.harita;
    const close = h?.genislik_km !== undefined && h.genislik_km <= CLOSE_MAP_MAX_KM;
    if (!h?.merkez || !(close || h.birlikler?.length || h.araclar?.length || h.ordular?.length || h.surlar?.length)) return [];
    const acts = new Set(mapActionLines({ ...h, kamera: undefined }));
    const pictured = new Set([s.ara_goruntu_satir, ...(s.gorseller ?? []).map((g) => g.satir)].filter((x): x is number => typeof x === "number"));
    return s.satirlar.flatMap((l, i) =>
      !visible.has(l.karakter) && !acts.has(i) && !pictured.has(i) && !INTENT.test(l.metin) && (ADVANCE.test(l.metin) || ROUT.test(l.metin) || FIRE_TOLD.test(l.metin)) ? [{ sahne: s.id, satir: i, metin: l.metin }] : [],
    );
  });
}

/** A wound told: wounded, injured, carried off (English and Turkish stems). */
const WOUNDED = /\b(?:wounded|injured|carried (?:off|away)|struck down)\b|yaralan/iu;

/**
 * A badge's red X on the line of the fall, not before (the Constantinople Short, 20 Nov 2026: the writer struck
 * Constantine XI's X on his first quip, three lines before his last words and his last stand, and Giustiniani's on the
 * line after the one telling him wounded — he was carried off the wall and died days later on Chios; the owner: "no
 * realism"): an X before the character's own last line in the scene moves to the line after it (or the scene's last
 * line), and the X of one the scene tells wounded but never killed or captured is taken off. Logged as a fix.
 */
export function settleFallMarks(episode: Episode): { episode: Episode; fixes: string[] } {
  const fixes: string[] = [];
  // Every name word counts ("Giovanni Giustiniani" is told as "Giustiniani").
  const cast = new Map(episode.oyuncu_kadrosu.map((c) => [c.id, c.ad.split(/[^\p{L}]+/u).filter((w) => w.length >= 3 && nameWord(w) === w)] as const));
  const sahneler = episode.sahneler.map((s) => {
    const h = s.harita;
    if (!h?.rozetler?.some((r) => r.x_satir !== undefined)) return s;
    const last = s.satirlar.length - 1;
    let changed = false;
    const rozetler = h.rozetler.map((r) => {
      if (r.x_satir === undefined) return r;
      const told = (re: RegExp) => s.satirlar.some((l) => l.karakter !== r.karakter && (cast.get(r.karakter) ?? []).some((w) => mentions(l.metin, w)) && re.test(l.metin));
      if (told(WOUNDED) && !told(FALL)) {
        changed = true;
        fixes.push(`${s.id}: ${r.karakter} yalnız yaralanıyor — rozetindeki X kaldırıldı`);
        const rest = { ...r };
        delete rest.x_satir;
        return rest;
      }
      const own = s.satirlar.reduce((a, l, i) => (l.karakter === r.karakter ? i : a), -1);
      const x = Math.min(last, own + 1);
      if (own < r.x_satir || x === r.x_satir) return r;
      changed = true;
      fixes.push(`${s.id}: ${r.karakter} ${own}. satırda hâlâ konuşuyor — X ${r.x_satir}. satırdan ${x}. satıra`);
      return { ...r, x_satir: x };
    });
    return changed ? { ...s, harita: { ...h, rozetler } } : s;
  });
  return fixes.length ? { episode: { ...episode, sahneler }, fixes } : { episode, fixes };
}

/** directBattleMaps' battle-map pass: badges with the line naming them, the fallen's X, routs, charge arrows. */
function directBattleMapsOnly(episode: Episode): { episode: Episode; fixes: string[] } {
  const fixes: string[] = [];
  const cast = new Map(episode.oyuncu_kadrosu.map((c) => [c.id, nameWord(c.ad)] as const));
  const sahneler = episode.sahneler.map((s) => {
    const h = s.harita;
    if (!h?.merkez || !h.genislik_km) return s;
    const close = h.genislik_km <= CLOSE_MAP_MAX_KM;
    const said = (id: string, i: number) => s.satirlar[i]!.karakter === id || mentions(s.satirlar[i]!.metin, cast.get(id));
    const rozetler = (h.rozetler ?? []).map((r) => {
      let out = r;
      // On the close map the commander shows up when the narrator first names him (not all at once at the start).
      if (close && !r.yol?.length && (r.satir ?? 0) === 0 && !said(r.karakter, 0)) {
        const first = s.satirlar.findIndex((_, i) => said(r.karakter, i));
        if (first > 0) {
          out = { ...out, satir: first };
          fixes.push(`${s.id}: ${r.karakter} rozeti ${first}. satırda (anıldığı yerde) belirir`);
        }
      }
      if (out.x_satir === undefined) {
        const fall = s.satirlar.findIndex((l, i) => i >= (out.satir ?? 0) && l.karakter !== r.karakter && mentions(l.metin, cast.get(r.karakter)) && FALL.test(l.metin));
        if (fall >= 0) {
          out = { ...out, x_satir: fall };
          fixes.push(`${s.id}: ${r.karakter} ${fall}. satırda düşer — rozetine X`);
        }
      }
      return out;
    });
    let birlikler = h.birlikler;
    const oklar = [...(h.oklar ?? [])];
    if (close && (h.birlikler?.length ?? 0) >= 2) {
      const sides = h.birlikler!;
      const stems = sides.map((u) => (u.taraf.toLocaleLowerCase("en-US").split(/[^\p{L}]+/u).find((w) => w.length >= 4 && !/^(army|forces?|troops|coalition|league|the)$/.test(w)) ?? "").slice(0, 5));
      // The sides a line names, the subject (named first: "the Serbian cavalry charges into the Ottoman lines") first.
      const named = (i: number) => {
        const text = s.satirlar[i]!.metin.toLocaleLowerCase("en-US");
        return stems.filter((st) => st && mentions(text, st)).sort((a, b) => text.search(new RegExp(`(^|[^\\p{L}])${a}`, "u")) - text.search(new RegExp(`(^|[^\\p{L}])${b}`, "u")));
      };
      const at = (u: (typeof sides)[number], line: number, strict = false) => [...u.yerler].filter((y) => (strict ? y.satir < line : y.satir <= line)).sort((a, b) => b.satir - a.satir)[0];
      const enemy = (ui: number, line: number) => {
        const pts = sides.flatMap((o) => (o.taraf === sides[ui]!.taraf ? [] : [at(o, line)].flatMap((y) => (y ? [formationAt(y)].filter((p): p is [number, number] => !!p) : []))));
        return pts.length ? ([pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length] as [number, number]) : undefined;
      };
      const step = Math.max(0.25, h.genislik_km * 0.02);
      birlikler = sides.map((u, ui) => {
        const yerler = u.yerler.map((y) => {
          if (y.bozgun !== undefined || !ROUT.test(s.satirlar[y.satir]?.metin ?? "")) return y;
          const n = named(y.satir);
          if (n.length && !n.includes(stems[ui]!)) return y;
          const before = at(u, y.satir, true);
          const e = enemy(ui, y.satir);
          const [p0, p1] = [before ? formationAt(before) : undefined, formationAt(y)];
          if (!p0 || !p1 || !e || distanceKm(p1, e) <= distanceKm(p0, e) + step) return y;
          fixes.push(`${s.id}: ${u.taraf} ${y.satir}. satırda bozguna uğrar (dağılarak kaçar)`);
          return { ...y, bozgun: true };
        });
        return { ...u, yerler };
      });
      // A unit's charge or sweep (Tactics) is drawn as it goes, in its colour: the tactics read on the map as the narrator
      // tells them (owner, 26 Oct 2026: "taktiği daha net gösteriyorlar"). Its name shows at the unit itself while it
      // moves (the arrow's own label was pushed far off by a crowded field: "VUK BRANKOVIC" stood away from his arrow).
      for (const u of birlikler)
        for (const y of u.yerler) {
          if ((y.hareket !== "hucum" && y.hareket !== "kusat") || !y.satir) continue;
          const before = at(u, y.satir, true);
          const [p0, p1] = [before ? formationAt(before) : undefined, formationAt(y)];
          if (!p0 || !p1 || distanceKm(p0, p1) < step) continue;
          const drawn = oklar.some((o) => o.satir === y.satir && o.renk === u.renk && distanceKm(o.noktalar[o.noktalar.length - 1]! as [number, number], p1) < Math.max(step, distanceKm(p0, p1) * 0.3));
          if (drawn) continue;
          const way: [number, number][] = y.uzerinden ? [p0, [y.uzerinden[0], y.uzerinden[1]], p1] : [p0, p1];
          // A little short at both ends (the tokens stay readable).
          const first = way[1]!;
          const last = way[way.length - 2]!;
          way[0] = [p0[0] + (first[0] - p0[0]) * 0.12, p0[1] + (first[1] - p0[1]) * 0.12];
          way[way.length - 1] = [p1[0] + (last[0] - p1[0]) * 0.12, p1[1] + (last[1] - p1[1]) * 0.12];
          oklar.push({ noktalar: way, renk: u.renk, satir: y.satir, ...(y.satir + 1 < s.satirlar.length ? { bitis_satir: y.satir + 1 } : {}) });
          fixes.push(`${s.id}: ${u.ad ?? u.taraf} ${y.satir}. satırda ${y.hareket === "kusat" ? "kanadı dolaşır" : "hücum eder"} — hareket oku`);
        }
      s.satirlar.forEach((l, li) => {
        if (!ADVANCE.test(l.metin) || oklar.some((o) => o.satir === li)) return;
        const n = named(li);
        sides.forEach((u, ui) => {
          // Only the subject charges; with no side named, a two-side battle's mover is found by its movement. A unit
          // moved by its tactics ("hareket") has its own arrow on its move's line.
          if (u.kanat || u.yerler.some((y) => y.hareket)) return;
          if (n.length ? n[0] !== stems[ui] : sides.length !== 2) return;
          const prev = at(u, li, true) ?? at(u, li);
          const next = [...u.yerler].filter((y) => y.satir >= li && y !== prev).sort((a, b) => a.satir - b.satir)[0];
          const e = enemy(ui, li);
          const [p0, p1] = [prev ? formationAt(prev) : undefined, next ? formationAt(next) : undefined];
          if (!p0 || !p1 || !e || distanceKm(p0, e) - distanceKm(p1, e) < step) return;
          // From where they stand toward where they go, a little short at both ends (the tokens stay readable).
          const from: [number, number] = [p0[0] + (p1[0] - p0[0]) * 0.1, p0[1] + (p1[1] - p0[1]) * 0.1];
          const to: [number, number] = [p0[0] + (p1[0] - p0[0]) * 0.9, p0[1] + (p1[1] - p0[1]) * 0.9];
          oklar.push({ noktalar: [from, to], renk: u.renk, satir: li, ...(li + 1 < s.satirlar.length ? { bitis_satir: Math.min(s.satirlar.length - 1, Math.max(li + 1, next!.satir + 1)) } : {}) });
          fixes.push(`${s.id}: ${u.taraf} ${li}. satırda hücum eder — hareket oku`);
        });
      });
    }
    const changed = rozetler.some((r, i) => r !== h.rozetler?.[i]) || birlikler !== h.birlikler || oklar.length !== (h.oklar?.length ?? 0);
    return changed ? { ...s, harita: { ...h, ...(h.rozetler ? { rozetler } : {}), ...(birlikler ? { birlikler } : {}), ...(oklar.length ? { oklar } : {}) } } : s;
  });
  return fixes.length ? { episode: { ...episode, sahneler }, fixes } : { episode, fixes };
}

// English words by word boundary; Turkish stems without one (\b does not see "ü" as a letter: "yürüdü").
const MOVES = /\b(?:sail(?:s|ed)?|march(?:es|ed)?|invad(?:e|es|ed)|invasion|cross(?:es|ed)|fleet|armada|campaign|conquer(?:s|ed)?|voyage|expedition)\b|sefer|donanma|işgal|fethet|yürüd|denizi geç/iu;
/** Lines telling a crowd fighting, charging, fleeing or storming (English and Turkish stems). */
const ACTION = /\b(?:charg(?:e|es|ed)|attack(?:s|ed)?|storm(?:s|ed)?|fl(?:ee|ees|ed)|r[ua]n away|rout(?:s|ed)?|fell|falls|stormed|besieg(?:e|ed)|assault(?:s|ed)?|advanc(?:e|es|ed)|retreat(?:s|ed)?|climb(?:s|ed)?|crossing|descen(?:t|ds?|ded)|trek(?:s|ked)?|wad(?:e|es|ed))\b|hücum|saldır|kaçt|kaçış|düştü|kuşat|ilerled|geri çekil|tırman|geçiş|iniş/iu;

/**
 * The owner's way of telling (21 Oct 2026): what moves between places is told on the living map. As repair problems:
 * a scene placed on a map without a "harita" (the Mongol test named its outro "Map of East Asia" and drew a set); a map
 * on which nothing happens; a story that sails, marches or invades between places without any map showing the route
 * (the Mongol fleet's crossing was told only on a beach).
 */
export function mapProblems(episode: unknown, ctx: MapRuleContext = {}): string[] {
  if (!episode || typeof episode !== "object" || !Array.isArray((episode as Episode).sahneler)) return [];
  const scenes = (episode as Episode).sahneler;
  const episodeText = scenes.flatMap((s) => [s.mekan ?? "", ...(Array.isArray(s.satirlar) ? s.satirlar.map((l) => l.metin) : [])]).join(" ");
  const out: string[] = [];
  const places = new Set<string>();
  for (const s of scenes) {
    const h = s.harita;
    if (!h?.merkez &&/\b(map|harita)\b/i.test(s.mekan ?? "")) out.push(`scene "${s.id}" is set on a map ("mekan": "${s.mekan}") but has no "harita": give it one (merkez, genislik_km, and what moves on it — MAP NARRATION)`);
    if (h?.merkez) {
      out.push(...vehicleStepProblems(s));
      if (!mapLives(h)) out.push(`map scene "${s.id}" shows nothing happening: march an army ("ordular" with "yol" and "yol_satir"), sweep a conquest ("yayilma"), draw a route (oklar, or a rozet with "yol"), move the tokens ("birlikler" with formations on later lines), a battle, a camera move or a border change, each on the line that tells it`);
      if (h.genislik_km !== undefined && h.genislik_km <= CLOSE_MAP_MAX_KM) {
        const place = siegePlaceKey(h);
        out.push(...closeMapProblems(s, !places.has(place), ctx, episodeText));
        if (isSiegeMap(h)) places.add(place);
      }
    }
  }
  // Every character scene lives in its drawn set (owner, 22 Oct 2026: "the viewer must live the moment"); a scene that
  // is only a one-word card over black needs none.
  const cardOnly = (s: Episode["sahneler"][number]) => (s.yazi_karti ?? []).some((c) => c.stil === "kelime") && s.satirlar.every((l) => l.karakter === "anlatici") && !(s.sahne_duzeni?.length);
  for (const s of scenes) if (!s.harita?.merkez && !s.ortam && !cardOnly(s)) out.push(`character scene "${s.id}" has no "ortam": give it its living set (zaman, manzara, uslup, hava, isik) — LIVING SETS / ORTAM`);
  // A crowd that stands still while its march, charge or flight is told (the Hannibal test, 22 Oct 2026: Saguntum fell
  // and the Alps were crossed by an army standing in rows).
  for (const s of scenes) {
    const crowd = s.kalabalik ?? [];
    if (!crowd.length || crowd.some((g) => g.hareket) || s.harita?.merkez) continue;
    const told = s.satirlar.findIndex((l) => MOVES.test(l.metin) || ACTION.test(l.metin));
    if (told >= 0) out.push(`scene "${s.id}": line ${told} tells the crowd moving or fighting ("${s.satirlar[told]!.metin.slice(0, 60)}") but "${crowd[0]!.ad}" stands still: give it "hareket" {"tur": "yuru" | "kos" | "hucum" | "kac", "satir": ${told}} — CROWDS`);
  }
  const routes = scenes.some((s) => (s.harita?.oklar?.length ?? 0) > 0 || (s.harita?.rozetler ?? []).some((r) => (r.yol?.length ?? 0) > 0) || (s.harita?.ordular ?? []).some((o) => (o.yol?.length ?? 0) > 0));
  const moving = scenes.flatMap((s) => s.satirlar).filter((l) => MOVES.test(l.metin)).length;
  if (!routes && moving >= 2 && (ctx.mode ?? "war") === "war") out.push(`the story moves between places (${moving} lines tell a voyage, march, crossing or invasion) but no map shows the route: tell each crossing or campaign on a map scene with its route drawn (oklar, or a rozet with "yol" + "yol_satir") — SCENE KIND BY SCALE`);
  out.push(...climaxProblems(scenes));
  out.push(...laterAtlasProblems(episode as Episode));
  if (Array.isArray((episode as Episode).oyuncu_kadrosu)) {
    out.push(...unplacedSpeakers(episode as Episode));
    // Told moves the map does not show (owner, 27 Nov 2026), at most three asks.
    for (const t of toldNotShown(episode as Episode).slice(0, 3))
      out.push(`scene "${t.sahne}" line ${t.satir} tells "${t.metin.slice(0, 70)}" but nothing on its map moves on that line: give the side, ship, plane or gun the line names its step, route, attack, fire or losses ON THAT LINE (one by one in the order told, never all at once) — TOLD BUT NOT SHOWN`);
  }
  return out;
}
