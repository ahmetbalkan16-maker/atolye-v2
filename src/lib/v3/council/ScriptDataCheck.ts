import { COINCIDENT_X } from "../director/Director";
import type { Episode, EpisodeScene } from "../episode/EpisodeTypes";
import { splitDirections } from "../tts/StageDirections";
import type { CouncilLog } from "./Council";
import type { ShowFix } from "./ShowTold";

/**
 * Small deterministic checks on the script's own data (owner, 4 Dec 2026, "görmesi gerekirken görmeyen beyinler"): faults
 * the tulip Short showed that no brain measured, because the vision model only looks at a frame and the render checks only
 * at boxes. Each is pure (no file, no model) and reads the episode JSON; `reviewScriptData` turns them into council
 * findings, and the card that contradicts its line also comes back as a fix the retouch round applies (ShowTold.ShowFix).
 */

const TRADE = /\b(bids?|bidders?|buy(?:s|ers?|ing)?|bought|sold|sell(?:s|ing|ers?)?|sales?|purchas\w*|offers?|takers?)\b/i;
const NOBODY = /\b(no one|nobody|none|nothing|not (?:a|one) single|not one|zero|no (?:buyers?|bids?|bidders?|sales?|takers?|offers?))\b/i;

const speechOf = (text: string) => splitDirections(text).speech;
const sentences = (s: string) => s.split(/(?<=[.!?])\s+/).filter(Boolean);

export interface CardContradiction {
  readonly sahne: string;
  readonly kart: { readonly tur: "sayac"; readonly satir: number; readonly etiket?: string; readonly deger?: number };
  /** The sentence of the narration that says "no one", "nobody", "none"… */
  readonly cumle: string;
}

/**
 * A counter card whose number is above zero while a sentence of its scene's narration says nobody did what the card counts
 * (the tulip Short, 4 Dec 2026: "Bids for tulips, Haarlem, Feb 1637: 1" under "Still, no one bought."). The card's label
 * and the sentence must both name a trade (bid, buy, sold, offer…); other counters are left alone (precision over reach).
 */
export function cardContradictions(episode: Pick<Episode, "sahneler">): CardContradiction[] {
  const out: CardContradiction[] = [];
  for (const sc of episode.sahneler) {
    const said = sc.satirlar.flatMap((l) => sentences(speechOf(l.metin)));
    for (const c of sc.bilgi_kartlari ?? []) {
      if (c.tur !== "sayac" || !c.etiket || (c.deger ?? 0) < 1) continue;
      // A label that itself says "none" ("No bids") agrees with the sentence.
      if (NOBODY.test(c.etiket)) continue;
      const hit = TRADE.test(c.etiket) ? said.find((s) => NOBODY.test(s) && TRADE.test(s)) : undefined;
      if (hit) out.push({ sahne: sc.id, kart: { tur: "sayac", satir: c.satir, etiket: c.etiket, deger: c.deger }, cumle: hit });
    }
  }
  return out;
}

/** Two standing characters whose blocking is on the same spot: the Director moves one at render time, but the script is wrong. */
export function coincidentBlocking(episode: Pick<Episode, "sahneler">): { readonly sahne: string; readonly karakterler: [string, string] }[] {
  const out: { sahne: string; karakterler: [string, string] }[] = [];
  for (const sc of episode.sahneler) {
    const stand = (sc.sahne_duzeni ?? []).filter((b) => !b.oturuyor && !b.binek);
    for (let i = 0; i < stand.length; i++) {
      for (let j = i + 1; j < stand.length; j++) {
        const [a, b] = [stand[i]!, stand[j]!];
        if (Math.abs(a.x - b.x) < COINCIDENT_X && Math.abs((a.derinlik ?? 0.08) - (b.derinlik ?? 0.08)) < 0.05) out.push({ sahne: sc.id, karakterler: [a.karakter, b.karakter] });
      }
    }
  }
  return out;
}

/** Whether `name` stands in `text` as a whole word (compared lower-cased on letters only, so no pattern needs escaping). */
const isName = (text: string, name: string) => name.length >= 3 && (text.toLowerCase().match(/\p{L}+/gu) ?? ([] as string[])).includes(name.toLowerCase());

/**
 * The closing scene's description names a character who never speaks there while another one says the closing line (the
 * tulip Short's garden: "Maria in her garden" but the line went to someone else). Looks at the last scene only — an earlier
 * scene may name a silent bystander on purpose.
 */
export function closingSpeakerMismatch(episode: Pick<Episode, "sahneler" | "oyuncu_kadrosu">): { readonly sahne: string; readonly adli: string; readonly konusan: string } | undefined {
  const sc: EpisodeScene | undefined = episode.sahneler[episode.sahneler.length - 1];
  if (!sc || !sc.satirlar.length) return undefined;
  const visible = episode.oyuncu_kadrosu.filter((c) => c.gorunur);
  const named = visible.filter((c) => isName(sc.mekan, c.ad.split(/\s+/)[0] ?? c.ad) || isName(sc.mekan, c.id));
  const speakers = new Set(sc.satirlar.map((l) => l.karakter));
  const silent = named.filter((c) => !speakers.has(c.id));
  const lastSpeaker = visible.find((c) => c.id === sc.satirlar[sc.satirlar.length - 1]!.karakter);
  if (named.length !== 1 || !silent.length || !lastSpeaker || named.some((c) => c.id === lastSpeaker.id)) return undefined;
  return { sahne: sc.id, adli: silent[0]!.ad, konusan: lastSpeaker.ad };
}

/**
 * The checks as council findings, and the fixes the retouch round can make by itself: a contradicting counter card is taken
 * off the scene (the validator wants a counter above zero, so "0" cannot be written; a wrong number is worse than none).
 */
export function reviewScriptData(episode: Pick<Episode, "sahneler" | "oyuncu_kadrosu">, council: CouncilLog): { readonly contradictions: CardContradiction[]; readonly fixes: ShowFix[] } {
  const contradictions = cardContradictions(episode);
  for (const x of contradictions) council.find({ beyin: "kurgu", onem: "eksik", baslik: "kart anlatımla çelişiyor", ayrinti: `"${x.kart.etiket}" sayacı ${x.kart.deger} gösteriyor ama anlatım: "${x.cumle.slice(0, 100)}"`, oneri: "sayaç kartı rötuşta kaldırılır; sayı anlatımla uyuşmalı", tur: "veri", yer: `${x.sahne}#${x.kart.satir}` });
  for (const x of coincidentBlocking(episode)) council.find({ beyin: "kalite", onem: "bilgi", baslik: "iki karakter aynı yerde duruyor", ayrinti: `${x.sahne}: ${x.karakterler.join(" ve ")} sahne düzeninde aynı x'te; Director birini kaydırır ama senaryo verisi yanlış`, oneri: "sahne_duzeni'nde farklı x ver", tur: "veri", yer: x.sahne });
  const closing = closingSpeakerMismatch(episode);
  if (closing) council.find({ beyin: "kurgu", onem: "uyari", baslik: "kapanış satırı sahnede adı geçen karakterin değil", ayrinti: `${closing.sahne}: sahne tarifi ${closing.adli} diyor, kapanışı ${closing.konusan} söylüyor`, oneri: "kapanış satırını sahnede adı geçen karaktere ver ya da tarifi düzelt", tur: "veri", yer: closing.sahne });
  return { contradictions, fixes: contradictions.map((x): ShowFix => ({ sahne: x.sahne, satir: x.kart.satir, neden: `sayaç anlatımla çelişiyordu ("${x.cumle.slice(0, 40)}")`, silKart: x.kart })) };
}
