import type { Episode, EpisodeScene, SceneInfoCard, SceneTitleCard } from "../episode/EpisodeTypes";
import type { EpisodeTimeline } from "../timeline/Timeline";
import { blockingLayoutFaults, type LayoutBoxRef, type LayoutFault } from "./LayoutCheck";

/**
 * The retouch round's answer to text printed over text (owner, 4 Dec 2026: "müdahale etmesi gerekirken müdahale etmeyen
 * ... beyinler artık halletsinler"). Until now the layout check only reported an `ustuste` fault and, since 4 Dec, the gate
 * refused to publish a video whose hook or lasting stretch had one — but no round repaired it, so the order sat blocked.
 * Here each overlap's two boxes (kind + name, as the render's LayoutProbe wrote them) are mapped back to the episode
 * elements that drew them, and the one that starts later is moved to a later line of its scene, or dropped when it only
 * repeats what the other box says (the tulip Short drew its question twice) or no later line is left:
 * - a title card (`yazi_karti`: kapak / baslik boxes) is matched by its text, `metin` + `alt_metin` (the probe's name is the
 *   box's text, cut to 48 characters; a `kelime` card is drawn in capitals);
 * - an info card (`bilgi_karti`: kart boxes) is the one whose lines run over the fault's moment (its title and rows are
 *   shifted as one: `satir`, `bitis_satir`, each node's and item's `satir`);
 * - a speech balloon, a name tag, the opening question, the map's lettering and the unit labels belong to the line or the
 *   map, not to a card: they are never moved, the other box gives way. An overlap with no box that data can move (both
 *   drawn by the renderer, or two boxes of one card) stays reported, as before.
 * Pure: no file, no model. Deterministic: the same faults and timeline give the same fixes.
 */
export const MAX_LAYOUT_FIXES = 6;
/** A title card is on screen about this long (Director: 2.8 s; a chapter card 3 s). */
const CARD_SHOWN_S = 3;
/** A card starting this far before the fault's end still overlaps it (the probe runs every half second). */
const START_SLACK_S = 0.05;

/** The data element a layout fix touches, named by what identifies it in its scene. */
export type LayoutElement =
  | { readonly oge: "yazi_karti"; readonly metin: string; readonly satir: number }
  | { readonly oge: "bilgi_karti"; readonly tur: SceneInfoCard["tur"]; readonly satir: number; readonly baslik?: string; readonly etiket?: string; readonly deger?: number };

/** One change the retouch round makes to the script so two texts never share a frame (Turkish `neden`, for the log and the debate). */
export interface LayoutFix {
  readonly sahne: string;
  readonly neden: string;
  readonly oge: LayoutElement;
  /** The element's new first line; absent: the element is dropped. */
  readonly yeniSatir?: number;
}

/** An overlap no fix could be made for, with why (it stays a reported fault). */
export interface LayoutOpen {
  readonly from: number;
  readonly to: number;
  readonly ayrinti: string;
  readonly neden: string;
}

export interface LayoutRepairPlan {
  readonly fixes: LayoutFix[];
  readonly acik: LayoutOpen[];
}

/** Text compared the way a box's name is: no case, no diacritics, no spaces or marks (`ı`/`İ` folded). */
export const foldText = (s: string): string =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i").replace(/İ/g, "I").toLocaleUpperCase("en-US").replace(/[^\p{L}\p{N}]+/gu, "");

/** Boxes that belong to a line or to the map and cannot be moved by changing a card. */
const FIXED_KINDS: ReadonlySet<LayoutBoxRef["tur"]> = new Set(["balon", "ad", "serit", "hud", "yazi", "etiket", "rozet"]);

/** What a box resolved to; `text` is what the box prints (the opening question: the episode's question), folded. */
type Ref =
  | { readonly kind: "fixed"; readonly text: string }
  | { readonly kind: "card"; readonly text: string; readonly index: number; readonly card: SceneTitleCard }
  | { readonly kind: "info"; readonly text: string; readonly index: number; readonly card: SceneInfoCard };

/** The last line an info card touches: its own span, or its rows' lines when they run further. */
export function infoExtent(c: SceneInfoCard): number {
  return Math.max(c.bitis_satir ?? c.satir, c.satir, ...(c.dugumler ?? []).map((d) => d.satir ?? c.satir), ...(c.maddeler ?? []).map((m) => m.satir ?? c.satir));
}

/** Whether a box's name is (the start of) this title card's text. The probe cuts the name at 48 characters. */
function cardMatches(card: SceneTitleCard, box: LayoutBoxRef): boolean {
  const name = foldText(box.ad);
  const main = foldText(card.metin);
  const both = foldText(`${card.metin}${card.alt_metin ?? ""}`);
  if (name.length < 2 || main.length < 2) return false;
  return name === main || both.startsWith(name) || (name.length >= main.length && name.startsWith(main));
}

/** Every text an info card prints (title, label, value, rows), folded, for telling two cards of a scene apart. */
function infoTexts(c: SceneInfoCard): string[] {
  return [c.baslik, c.etiket, c.deger !== undefined ? String(c.deger) : undefined, ...(c.dugumler ?? []).map((d) => d.ad), ...(c.maddeler ?? []).map((m) => m.metin), ...(c.taraflar ?? []).flatMap((t) => [t.ad, t.sayi]), ...(c.points ?? []).map((p) => p.label)].filter((x): x is string => !!x).map(foldText);
}

interface Clock {
  sceneAt(t: number): number | undefined;
  lineAt(si: number, t: number): number | undefined;
  lineStart(si: number, li: number): number | undefined;
}

function clockOf(timeline: EpisodeTimeline | undefined): Clock {
  return {
    sceneAt: (t) => [...(timeline?.scenes ?? [])].filter((s) => s.start <= t + 0.001).pop()?.sceneIndex,
    lineAt: (si, t) => (timeline?.lines ?? []).filter((l) => l.sceneIndex === si && l.start <= t + 0.001).pop()?.lineIndex,
    lineStart: (si, li) => timeline?.lines.find((l) => l.sceneIndex === si && l.lineIndex === li)?.start,
  };
}

function resolve(box: LayoutBoxRef, scene: EpisodeScene, si: number, t: number, episode: Pick<Episode, "soru">, clock: Clock): Ref {
  if (box.tur === "baslik" && (box.ad === "soru" || box.ad === "acilis-soru")) return { kind: "fixed", text: foldText(episode.soru ?? "") };
  if (FIXED_KINDS.has(box.tur)) return { kind: "fixed", text: foldText(box.ad) };
  if (box.tur === "kapak" || box.tur === "baslik") {
    const cards = (scene.yazi_karti ?? []).map((card, index) => ({ card, index })).filter((x) => cardMatches(x.card, box));
    // Two cards with the same words: the one on screen at that moment.
    const live = cards.filter((x) => {
      const at = clock.lineStart(si, x.card.satir ?? 0);
      return at !== undefined && t >= at - START_SLACK_S && t <= at + CARD_SHOWN_S + START_SLACK_S;
    });
    const hit = live[0] ?? cards[0];
    return hit && (cards.length === 1 || live.length >= 1) ? { kind: "card", text: foldText(box.ad), index: hit.index, card: hit.card } : { kind: "fixed", text: foldText(box.ad) };
  }
  // "kart": the info card whose lines run over the moment (its own box names are its title, rows and numbers).
  const line = clock.lineAt(si, t);
  const infos = (scene.bilgi_kartlari ?? []).map((card, index) => ({ card, index })).filter((x) => line !== undefined && line >= x.card.satir && line <= infoExtent(x.card) + 1);
  const named = infos.filter((x) => infoTexts(x.card).some((s) => s.length >= 2 && (s === foldText(box.ad) || foldText(box.ad).startsWith(s) || s.startsWith(foldText(box.ad)))));
  const pick = infos.length === 1 ? infos[0] : named.length === 1 ? named[0] : undefined;
  return pick ? { kind: "info", text: foldText(box.ad), index: pick.index, card: pick.card } : { kind: "fixed", text: foldText(box.ad) };
}

const elementOf = (r: Extract<Ref, { kind: "card" | "info" }>): LayoutElement =>
  r.kind === "card"
    ? { oge: "yazi_karti", metin: r.card.metin, satir: r.card.satir ?? 0 }
    : { oge: "bilgi_karti", tur: r.card.tur, satir: r.card.satir, ...(r.card.baslik !== undefined ? { baslik: r.card.baslik } : {}), ...(r.card.etiket !== undefined ? { etiket: r.card.etiket } : {}), ...(r.card.deger !== undefined ? { deger: r.card.deger } : {}) };

const elementKey = (sahne: string, e: LayoutElement) => `${sahne}|${e.oge}|${e.satir}|${e.oge === "yazi_karti" ? e.metin : `${e.tur}|${e.baslik ?? ""}|${e.etiket ?? ""}|${e.deger ?? ""}`}`;

/** Where a title card can go: the first later line that starts after the overlap and holds no other title card. */
function cardTarget(scene: EpisodeScene, si: number, card: SceneTitleCard, after: number, clock: Clock): number | undefined {
  const from = card.satir ?? 0;
  for (let k = from + 1; k < scene.satirlar.length; k++) {
    if ((scene.yazi_karti ?? []).some((c) => c !== card && (c.satir ?? 0) === k)) continue;
    const at = clock.lineStart(si, k);
    if (at === undefined || at >= after - START_SLACK_S) return k;
  }
  return undefined;
}

/** Where an info card can go: a shift by whole lines that starts it after the overlap, stays in the scene and meets no other info card. */
function infoTarget(scene: EpisodeScene, si: number, card: SceneInfoCard, after: number, clock: Clock): number | undefined {
  const span = infoExtent(card) - card.satir;
  for (let k = card.satir + 1; k + span < scene.satirlar.length; k++) {
    if ((scene.bilgi_kartlari ?? []).some((c) => c !== card && k <= infoExtent(c) && c.satir <= k + span)) continue;
    const at = clock.lineStart(si, k);
    if (at === undefined || at >= after - START_SLACK_S) return k;
  }
  return undefined;
}

/**
 * The fixes for the overlap faults of a render, blocking ones (hook, lasting) first. `timeline` places each card on the
 * clock; without it the overlap is searched on the lines alone (the next line). At most `maxFixes` per round; an element
 * is fixed once; an overlap no fix fits comes back in `acik`.
 */
export function planLayoutFixes(episode: Episode, faults: readonly LayoutFault[], timeline: EpisodeTimeline | undefined, opts: { readonly maxFixes?: number } = {}): LayoutRepairPlan {
  const clock = clockOf(timeline);
  const blocking = new Set(blockingLayoutFaults(faults));
  const ordered = faults.filter((x) => x.tur === "ustuste" && x.kutular).sort((a, b) => Number(blocking.has(b)) - Number(blocking.has(a)) || b.to - b.from - (a.to - a.from) || a.from - b.from);
  const fixes: LayoutFix[] = [];
  const acik: LayoutOpen[] = [];
  const done = new Set<string>();
  const open = (x: LayoutFault, neden: string) => void acik.push({ from: x.from, to: x.to, ayrinti: x.ayrinti, neden });
  for (const x of ordered) {
    const si = clock.sceneAt(x.from + START_SLACK_S);
    const scene = si !== undefined ? episode.sahneler[si] : undefined;
    if (si === undefined || !scene) {
      open(x, "an bir sahneye bağlanamadı (açılış kapağı ya da zaman çizelgesi yok)");
      continue;
    }
    const [ra, rb] = x.kutular!.map((b) => resolve(b, scene, si, x.from + START_SLACK_S, episode, clock)) as [Ref, Ref];
    if (ra.kind !== "fixed" && rb.kind !== "fixed" && ra.kind === rb.kind && ra.index === rb.index) {
      open(x, "iki kutu aynı kartın kendi yazıları (kartın çizimi düzeltilmeli, veri değil)");
      continue;
    }
    const movable = [ra, rb].filter((r): r is Extract<Ref, { kind: "card" | "info" }> => r.kind !== "fixed" && !done.has(elementKey(scene.id, elementOf(r))));
    if (!movable.length) {
      open(x, [ra, rb].some((r) => r.kind !== "fixed") ? "kutulardan biri bu turda zaten düzeltildi" : "iki kutu da veri öğesine bağlanamadı (balon, ad etiketi, harita yazısı ya da açılış sorusu)");
      continue;
    }
    const names = x.kutular!.map((b) => `"${b.ad.slice(0, 30)}"`).join(" ile ");
    const when = `${x.from.toFixed(1)}–${x.to.toFixed(1)}. sn`;
    // The same words twice: the card is redundant, not misplaced (the tulip Short's question drawn twice).
    const other = (r: Ref) => (r === ra ? rb : ra);
    const repeated = movable.find((r) => r.kind === "card" && other(r).text.length >= 2 && [foldText(r.card.metin), foldText(`${r.card.metin}${r.card.alt_metin ?? ""}`)].includes(other(r).text));
    if (repeated) {
      const e = elementOf(repeated);
      fixes.push({ sahne: scene.id, oge: e, neden: `${names} üst üsteydi (${when}); kart aynı yazıyı bir kez daha basıyordu, kaldırıldı` });
      done.add(elementKey(scene.id, e));
    } else {
      // The later one gives way; on a tie a title card first (it is cheaper to move than an info card's rows).
      const starts = (r: (typeof movable)[number]) => clock.lineStart(si, r.kind === "card" ? (r.card.satir ?? 0) : r.card.satir) ?? (r.kind === "card" ? (r.card.satir ?? 0) : r.card.satir);
      const order = [...movable].sort((a, b) => starts(b) - starts(a) || Number(b.kind === "card") - Number(a.kind === "card"));
      let moved = false;
      for (const r of order) {
        const to = r.kind === "card" ? cardTarget(scene, si, r.card, x.to, clock) : infoTarget(scene, si, r.card, x.to, clock);
        if (to === undefined) continue;
        const e = elementOf(r);
        fixes.push({ sahne: scene.id, oge: e, yeniSatir: to, neden: `${names} üst üsteydi (${when}); ${r.kind === "card" ? "kart" : "bilgi kartı"} ${e.satir + 1}. satırdan ${to + 1}. satıra alındı` });
        done.add(elementKey(scene.id, e));
        moved = true;
        break;
      }
      if (!moved) {
        // No later line is free: a title card goes (the words stay in the narration); an info card is never dropped.
        const card = order.find((r) => r.kind === "card");
        if (card) {
          const e = elementOf(card);
          fixes.push({ sahne: scene.id, oge: e, neden: `${names} üst üsteydi (${when}); sahnede kartı alacak sonraki satır yok, kart kaldırıldı` });
          done.add(elementKey(scene.id, e));
        } else {
          open(x, "bilgi kartını kaydıracak boş satır yok");
          continue;
        }
      }
    }
    if (fixes.length >= (opts.maxFixes ?? MAX_LAYOUT_FIXES)) break;
  }
  return { fixes, acik };
}

/** The earliest step the fixes need: only the render draws them again. */
export const layoutFixStep = (fixes: readonly LayoutFix[]): "render" | undefined => (fixes.length ? "render" : undefined);

/** The script with the fixes put in; each is applied once (an element no longer where the fix found it is left alone). */
export function applyLayoutFixes(episode: Episode, fixes: readonly LayoutFix[]): Episode {
  return {
    ...episode,
    sahneler: episode.sahneler.map((sc) => {
      const mine = fixes.filter((x) => x.sahne === sc.id);
      if (!mine.length) return sc;
      let cards = [...(sc.yazi_karti ?? [])];
      let infos = [...(sc.bilgi_kartlari ?? [])];
      const last = sc.satirlar.length - 1;
      for (const x of mine) {
        const e = x.oge;
        if (e.oge === "yazi_karti") {
          const at = cards.findIndex((c) => c.metin === e.metin && (c.satir ?? 0) === e.satir);
          if (at < 0) continue;
          if (x.yeniSatir === undefined) cards = cards.filter((_, i) => i !== at);
          else if (x.yeniSatir >= 0 && x.yeniSatir <= last) cards = cards.map((c, i) => (i === at ? { ...c, satir: x.yeniSatir! } : c));
        } else {
          const at = infos.findIndex((c) => c.tur === e.tur && c.satir === e.satir && c.baslik === e.baslik && c.etiket === e.etiket && c.deger === e.deger);
          if (at < 0 || x.yeniSatir === undefined) continue;
          const d = x.yeniSatir - e.satir;
          const c = infos[at]!;
          if (infoExtent(c) + d > last || c.satir + d < 0) continue;
          const shift = <T extends { readonly satir?: number }>(list: readonly T[] | undefined) => list?.map((it) => (it.satir !== undefined ? { ...it, satir: it.satir + d } : it));
          infos = infos.map((card, i) =>
            i === at ? { ...card, satir: card.satir + d, ...(card.bitis_satir !== undefined ? { bitis_satir: card.bitis_satir + d } : {}), ...(card.dugumler ? { dugumler: shift(card.dugumler)! } : {}), ...(card.maddeler ? { maddeler: shift(card.maddeler)! } : {}) } : card,
          );
        }
      }
      return { ...sc, ...(sc.yazi_karti ? { yazi_karti: cards } : {}), ...(sc.bilgi_kartlari ? { bilgi_kartlari: infos } : {}) };
    }),
  };
}

/** One fix in a line (Turkish, for the log and the retouch debate). */
export function layoutFixLine(x: LayoutFix): string {
  const what = x.oge.oge === "yazi_karti" ? `"${x.oge.metin}" kartı` : `${x.oge.tur} bilgi kartı`;
  return `${x.sahne}: ${what} ${x.yeniSatir === undefined ? "kaldırıldı" : `${x.oge.satir + 1}. → ${x.yeniSatir + 1}. satır`} (${x.neden})`;
}
