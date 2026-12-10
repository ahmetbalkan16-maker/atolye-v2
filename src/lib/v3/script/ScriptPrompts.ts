import type { PackCatalogEntry } from "../costumes/CostumePackLoader";
import {
  EFFECTS,
  EMOTIONS,
  EPISODE_TONES,
  GARMENTS,
  HAIR_STYLES,
  GESTURES,
  MOVES,
  PROP_KINDS,
  SCENE_MOODS,
  SFX_IDS,
  SFX_NOTES,
  TRANSITIONS,
  type EpisodeSource,
  type EpisodeTone,
} from "../episode/EpisodeTypes";
import { isShorts } from "../render/Format";
import { type SeriesBrief, seriesText } from "./Series";
import type { KategoriTarifi } from "../research/CategorySelector";
import { mapModeOf, type MapMode } from "../research/CategoryRecipe";
import { briefMapMode, categoryStyleRules, nonWarOpeningBlock, nonWarShortShares, openingTexts } from "./CategoryPrompts";
import { mapBlocksText, sceneKindText } from "./ScriptMapPrompts";
import { SHORT_SHARES_FROM_S } from "./MapRules";
import { HOOK_FOLLOW_MAX_WORDS } from "./HookFollow";
import { NO_MAP_BEFORE_S } from "./ShortOpening";
import { ORIGINS, SOCIAL_CLASSES } from "../costumes/DefaultLook";
import { ARCHETYPE_NOTES, CHARACTER_ARCHETYPES } from "../episode/CharacterArchetypes";

/**
 * Prompt templates for the V3 script writer and its fact-check pass. Allowed values are read from the episode
 * contract, so the prompt can never drift from what the validator accepts. Narration language is a setting:
 * Turkish first, American English as a second output of the same production.
 */
export type ScriptLanguage = "tr" | "en";

/**
 * Verified sources for a topic and the facts each supports (`content/v3/kaynaklar/<konu>.json`). With a bank the
 * writer may cite nothing else, which is what keeps it from inventing books.
 */
export interface SourceBank {
  readonly kaynaklar: readonly EpisodeSource[];
  readonly olgular: readonly { readonly metin: string; readonly kaynak: string }[];
  /**
   * A researched bank's facts with the source's own words that prove each (SourceResearch, ≤300 chars). Shown beside
   * the facts as evidence only; a hand-made bank has none.
   */
  readonly alintilar?: readonly { readonly metin: string; readonly kaynak: string; readonly alinti: string }[];
}

/** Characters of evidence quotes the writer and the fact checker see (a 45-fact Short's quotes ≈ 9,000). */
export const EVIDENCE_CHARS = { writer: 14_000, checker: 12_000 } as const;
/** Longest quote shown; a longer one is cut (what is shown is still the source's text, for `dayanak`). */
const EVIDENCE_QUOTE_CHARS = 240;

/**
 * The bank's facts as prompt lines, each with its evidence quote while `evidenceChars` lasts (then the fact alone).
 * `shown` tells whether any quote was given.
 */
export function bankFactLines(bank: SourceBank, evidenceChars: number): { text: string; shown: boolean } {
  const quotes = new Map((bank.alintilar ?? []).map((a) => [`${a.kaynak}\u0000${a.metin}`, a.alinti]));
  let left = evidenceChars;
  let shown = false;
  const text = bank.olgular
    .map((o) => {
      const line = `- [${o.kaynak}] ${o.metin}`;
      const q = quotes.get(`${o.kaynak}\u0000${o.metin}`)?.replace(/\s+/g, " ").replace(/"/g, "'").trim();
      if (!q) return line;
      const quote = q.length > EVIDENCE_QUOTE_CHARS ? `${q.slice(0, EVIDENCE_QUOTE_CHARS).replace(/\s+\S*$/, "")}…` : q;
      if (quote.length > left) return line;
      left -= quote.length;
      shown = true;
      return `${line}\n  evidence: "${quote}"`;
    })
    .join("\n");
  return { text, shown };
}

export interface ScriptBrief {
  readonly konu: string;
  readonly donem: string;
  readonly hedefSureSn: number;
  readonly ton: EpisodeTone;
  readonly dil: ScriptLanguage;
  readonly kaynakBankasi?: SourceBank;
  /** Voices the writer picks from for this language (`ses_id`), by what they sound like. */
  readonly sesler?: readonly { readonly id: string; readonly tarif: string }[];
  /**
   * The period atlas's dress for the episode's era (PeriodAtlas.periodDressBlock): each side's costume by rank, written
   * after the costume catalog (owner, 6 Nov 2026).
   */
  readonly donemKiyafetleri?: string;
  /** The script brain's lessons from earlier episodes and the chief's measures (experience memory). */
  readonly dersler?: readonly string[];
  /**
   * The history editor's (fact check's) own lessons and past research cases (BrainBriefing.factCheckBriefing; 13 Nov
   * 2026: the research brain's lessons were written but never read before the render).
   */
  readonly denetciDersleri?: readonly string[];
  /**
   * The topic category the owner chose (--kategori) or that KategoriSecici resolved from
   * content/v3/kategoriler/<id>.json. The production line never forks on category; it only
   * reads this recipe and branches on its fields. Missing means "tarih-savas" keeps today's
   * behavior (backward compatible).
   */
  readonly kategori?: string;
  /** Loaded category recipe. Its opening instructions are included in the writer prompt. */
  readonly kategoriTarifi?: KategoriTarifi;
  /**
   * The recipe a later chapter of a long episode keeps for its tone, cards and picture sources (LongForm.chapterBrief drops
   * `kategoriTarifi` there so the opening block is written once). Only non-war recipes add text from it.
   */
  readonly categoryContinuation?: KategoriTarifi;
  /**
   * The map mode the brief writes under (research/CategoryRecipe.mapModeOf): carried to a chapter, whose recipe is dropped.
   * Absent: the recipe's, or war when there is none (the studio's old behaviour).
   */
  readonly mapMode?: MapMode;
  /** Real historical borders available near the episode's year (HistoricalBorders): snapshot year → polity names. */
  readonly tarihiSinirlar?: readonly { readonly yil: number; readonly adlar: readonly string[] }[];
  /** The series this episode belongs to, with what its earlier episodes told (Series). */
  readonly dizi?: SeriesBrief;
  /**
   * A Short's beat map in seconds (owner, 5 Nov 2026, from the Caesar Short's numbers): one bullet built by
   * ChannelGoals.shortBeatRule from content/v3/kanal-hedefleri.json — the single source, never written here.
   */
  readonly kisaZamanHaritasi?: string;
  /**
   * The whole video's length when this brief is one chapter of a long episode (LongForm.chapterBrief). A two-minute
   * chapter is under the 3-minute Shorts line (Format.SHORTS_MAX_S since 11 Nov 2026), so by its own length every chapter
   * of a 20-minute video was written under the Shorts rules and fill; whether it is a Short goes by this (`isShortBrief`).
   */
  readonly butunSureSn?: number;
}

/** Whether a brief is a Short's: by the whole video's length, never a long episode's chapter (`butunSureSn`). */
export const isShortBrief = (brief: Pick<ScriptBrief, "hedefSureSn" | "butunSureSn">): boolean => isShorts(brief.butunSureSn ?? brief.hedefSureSn);

/**
 * Spoken words per second of finished video (pauses between lines and scenes included). Turkish is measured: the
 * second pilot had 135 words in 76.0 s (speech alone 1.93 words/s); English (Kokoro voices, 20 Oct 2026): 226 words in
 * 96.0 s (speech alone 2.53 words/s).
 */
export const WORDS_PER_SECOND: Readonly<Record<ScriptLanguage, number>> = { tr: 1.8, en: 2.35 };

/** What each body garment looks like, so the writer can dress any period with them. */
export const GARMENT_NOTES: Readonly<Record<(typeof GARMENTS)[number], string>> = {
  kaftan: "Ottoman/Persian long robe with belt",
  cubbe: "long scholar's or official's gown",
  bizans: "Byzantine imperial robe with jewelled band and cape — emperors only",
  zirh: "plate or scale armour over a short skirt",
  onluk: "worker's shirt with apron",
  yeniceri: "janissary long coat with sash",
  sade: "plain long shirt with a rope belt (peasants, monks)",
  tunik: "knee-length tunic with belt (ancient, medieval, early modern commoners and soldiers)",
  toga: "Roman toga draped over a tunic (senators, citizens)",
  ceket: "long tailored coat with lapels, waistcoat and cravat (1650–1900 gentlemen, officers off duty)",
  uniforma: "military uniform tunic with belt, buttons and epaulettes (1800–1960)",
  takim: "modern suit with shirt and tie (1900–today)",
  elbise: "long dress with sash (women of any era)",
};

/**
 * What each social class could wear in cloth, and what no class of an era could (Kostüm brain proposal, 7 Dec 2026: "ensure
 * stick-figure outfits reflect the wearer's status and the era's material limitations"). The garment's colours ("renkler")
 * are the only place cloth shows in a stick figure, so the rule is about colour: cheap dyes are dull, costly ones (purple,
 * deep red, indigo-blue, bright green) and silk, velvet and fur are rank. Read by the writer's cast rules.
 */
export const CLASS_FABRIC_NOTES: Readonly<Record<(typeof SOCIAL_CLASSES)[number], string>> = {
  halk: "undyed, faded or second-hand handed-down wool, linen, hemp or leather in dull weathered earth tones (grey, brown, oatmeal, faded blue, mismatched worn layers); no silk, velvet, fur or bright dye",
  esnaf: "good woven wool, linen or cotton in clear single colours (madder red, woad blue, green); a little trim, silk only as a scarf or sash",
  asil: "fine wool, silk, velvet and fur in costly dyes (purple, crimson, deep blue, gold thread), layered and richly trimmed",
};

/**
 * Limits of the era's materials, whatever the rank: no class could dye or weave what was not yet known. Names the cut-offs
 * a writer is most likely to cross.
 */
export const ERA_MATERIAL_LIMITS =
  "Before the 1850s there were no synthetic dyes: vivid purple, neon or pure bright colours belong to royalty and wealth only " +
  "(Tyrian purple was reserved by law in Rome and Byzantium), never to a commoner. Cotton cloth was rare in Europe before " +
  "the 1600s (linen and wool). No zips, rubber, nylon or mass-printed cloth before the 1900s.";

/**
 * Period sumptuary and clothing-law restrictions (Kostüm brain proposal, owner-approved 10 Dec 2026: "apply clothing laws
 * to character costumes"). Legal and courtly dress codes reserved crowns, imperial robes, aristocratic headdresses, fur
 * collars and royal purple strictly for entitled ranks.
 */
export const SUMPTUARY_LAW_NOTES =
  "Sumptuary and clothing laws: period legal dress restrictions apply — crowns, diadems, imperial robes ('bizans'), " +
  "Tyrian/royal purple, fur collars ('yaka': 'kurk'), court-only aristocratic headdresses (such as medieval escoffions or " +
  "the sultan's kavuk) and exclusive military corps dress ('yeniceri') belong strictly to the rank or office legally " +
  "permitted to wear them, never to 'halk' or 'esnaf' commoners.";

export const SHOES = ["kahve-cizme", "kahve-mest", "kirmizi-cizme", "kirmizi-mest", "sari-cizme", "sari-mest", "siyah-cizme"] as const;

/**
 * A Short's length is a ceiling, not a target (Format.lengthOk): its words aim at this share of it, so the spoken video
 * with its pauses and the length band's top stays under (the second Caesar Short: 155 words for 60 s ran 66 s). 0.92
 * since 13 Nov 2026 (owner: "neden 2:30 dakikanın altında kalıyor, en fazla 3 dakika olsun ama 2:30'un altına fazla
 * inmesin"): 0.85 with a band down to 65% let the Taranto and Guadalcanal Shorts through at ~254 words (107–112 s); now
 * 389 words for 180 s, ~165 s at the measured 2.26–2.52 words/s.
 */
export const SHORTS_FILL = 0.92;

export function wordBudget(brief: ScriptBrief): number {
  return Math.round(brief.hedefSureSn * (isShortBrief(brief) ? SHORTS_FILL : 1) * WORDS_PER_SECOND[brief.dil]);
}

function catalogText(catalog: readonly PackCatalogEntry[]): string {
  return catalog
    .map((c) => {
      const item = (id: string) => (c.notes?.[id] ? `${id} (${c.notes[id]})` : id);
      return `- paket ${c.pack} (${c.title}): ${Object.entries(c.items).map(([slot, ids]) => `${slot}=${(ids ?? []).map(item).join(", ")}`).join(" | ")}`;
    })
    .join("\n");
}

/**
 * A long video's retention beats beside rule 1 (owner, 19 Nov 2026: "content skills — bize yarıyorsa sisteme entegre
 * et"), paraphrased from github.com/sergebulaev/youtube-skills (MIT, f422cea3,
 * skills/yt-hook-scripter/references/retention-beats.md): a cold open, the title's promise made concrete without repeating
 * its wording, an open
 * question paid off later, a re-hook at every chapter break. A Short has its own opening rules (SHORTS_RULES).
 * EpisodeValidator.throatClearingOpening warns when the written first lines still open on a greeting.
 */
const RETENTION_BEATS: Readonly<Record<ScriptLanguage, string>> = {
  tr: `   Soğuk açılış: videonun ilk satırı izleyiciyi doğrudan olayın içine atar — selam, "hoş geldiniz", "bu videoda",
   "bugün sizlere" yok. İlk ~10 saniyede başlığın vaadini somut bir tehlike, çelişki ya da sonuçla kur; başlığı kelimesi
   kelimesine tekrarlama veya başka sözlerle yeniden sorma. Erkenden açık bir soru sor, cevabını ancak ilerde ver (ve
   mutlaka ver). İlk görüntü bu kancayı hareket, belirgin bir ayrıntı ya da açığa çıkan sonuçla karşılasın. Her bölüm geçişinde küçük bir yeniden kanca: bölüm sıradakine
   merak uyandıran bir ipucuyla biter ya da yeni bölüm beklenmedik bir dönüşle açılır.
   Açılışta ilk söz somut bir pay/tehlike/çelişki taşır; tarih, kronoloji ve arka plan kancadan önce gelmez. En geç 8. saniyede kategoriye uygun gerçek bir görsel hamle veya açığa çıkış, anlatılan satırla aynı anda görünür — yalnız kamera kayması hamle sayılmaz. Savaş kategorisi haritayla açılır; diğer kategoriler kendi kanıtı, resmi, deneyi, nesnesi veya sahnesiyle açılır ve savaş haritası görünümünü ödünç almaz.
`,
  en: `   Cold open: the video's very first line drops the viewer into the story — no greeting, no "welcome", no "in this
   video", no "today we". Within its first ~10 seconds, establish the title's promise through a concrete danger,
   contradiction or consequence; never repeat or paraphrase the title as the hook. Raise one open question early and
   answer it later (and do answer it). The first image meets the hook with movement, a clear detail or a revealed result.
   At every chapter break, a small
   re-hook: end the chapter on a tease of what comes next, or open the new one with a turn the viewer did not expect.
   The first spoken line carries a concrete stake, danger or contradiction; dates, chronology and background come after the hook. By 8 seconds, show a real category-matched action or reveal on the line that tells it — camera drift alone does not count. War is the map-first category; every other category opens on its own evidence, image, experiment, object or scene and does not borrow a battle-map opener.
`,
};

/**
 * Menacing and absurd at once (Mizah brain's proposal, 4 Dec 2026, from a writers' craft thread: a villain is both scary
 * and funny when his absurd beliefs meet the demented reality he makes). Written only for a "mizahi" brief — the same
 * gate as SatireCheck and the director council's humour rule — because a serious ("ciddi") Short once still joked.
 * The joke stays on the powerful man's vanity and never on his victims; facts stay exact.
 */
export const ANTAGONIST_HUMOUR_RULE =
  "A villain or tyrant may be menacing and absurd at once: play his grand, self-serious beliefs against the grim reality he causes, so the joke is always on his vanity or his logic — never on victims, suffering or death tolls — and every deed and quote stays historically exact, none invented for the laugh.";

/**
 * Humour follows the topic's tone (owner, 4 Dec 2026: humour must follow the topic, not be the same for every topic; a
 * serious "ciddi" Short about the Iran war still joked on 27 Nov because the comedy rule went to every brief). "mizahi"
 * keeps the studio's full comedy rule word for word; "epik" gets sparse, light humour with no quota; "ciddi" gets none.
 * Every other line of the writer prompt that pushes a joke reads its flavour from here, so one switch covers them all.
 */
const HUMOUR_RULE_EN: Readonly<Record<EpisodeTone, string>> = {
  mizahi: `Comedy in the spirit of the best animated history channels (write your own jokes, never borrow theirs): a deadpan
   narrator with dry asides ("Now that's embarrassing."), historical figures who talk like modern people (casual,
   petty, overconfident, bickering), absurd comparisons, understatement, running gags and callbacks — a punchline every
   10–15 seconds, and the facts still exact. Clever and respectful; no slurs, no profanity, no insults.`,
  epik: `Humour is sparse and light in this epic: at most an occasional dry aside or ironic understatement where it fits
   naturally — no joke quota, no running gags, no callbacks — and never over a dramatic moment, a death or a victim. The
   weight of the story leads; the facts stay exact. Clever and respectful; no slurs, no profanity, no insults.`,
  ciddi: `This is a serious documentary: NO jokes, gags, punchlines, sarcasm or comic asides anywhere in the script. The
   narrator is a restrained, respectful documentary voice. Characters may talk in plain, modern, everyday language, but
   never for laughs. The facts stay exact; no slurs, no profanity, no insults.`,
};
const HUMOUR_RULE_TR: Readonly<Record<EpisodeTone, string>> = {
  mizahi: "Her 20–40 saniyede bir espri ya da ters köşe. Mizah zekice ve saygılı; argo, küfür ve hakaret yok.",
  epik: "Bu destansı anlatımda mizah seyrek ve hafiftir: yerine oturuyorsa en fazla ara sıra kuru bir yan cümle ya da ironik bir hafife alma — espri kotası, tekrar eden şaka ve geri dönüş şakası yok; dramatik bir anın, bir ölümün ya da bir kurbanın üstüne asla gelmez. Hikâyenin ağırlığı öne çıkar. Argo, küfür ve hakaret yok.",
  ciddi: "Bu ciddi bir belgesel: senaryonun hiçbir yerinde espri, şaka, ters köşe, iğneleme ya da komik yan cümle YOK. Anlatıcı ölçülü, saygılı bir belgesel sesidir. Karakterler sade, günlük, modern bir dille konuşabilir ama asla güldürmek için değil. Argo, küfür ve hakaret yok.",
};
/** The closing invitation is warm and "witty" except in a serious script (the long rule 7 and the Short's last line). */
function inviteTone(b: ScriptBrief, lang: ScriptLanguage): string {
  if (b.ton === "ciddi") return lang === "tr" ? "sıcak ve içten" : "warm, sincere";
  return lang === "tr" ? "sıcak ve esprili" : "warm, witty";
}
/** The writer's identity line: "funny but accurate" only for a "mizahi" brief. */
function writerFlavour(b: ScriptBrief, lang: ScriptLanguage): string {
  if (lang === "tr") return b.ton === "mizahi" ? "mizahi ama tarihsel olarak doğru" : b.ton === "epik" ? "destansı ve tarihsel olarak doğru" : "ciddi ve tarihsel olarak doğru";
  return b.ton === "mizahi" ? "funny but historically accurate" : b.ton === "epik" ? "epic and historically accurate" : "serious and historically accurate";
}

/**
 * Sentence condensation (owner-approved development proposal of the Kurgu brain, 7 Dec 2026, from a writers' forum): a
 * script over its time budget loses lines, and with them facts; fusing the short fragments of one idea into one or two
 * sentences keeps the information and drops the seconds. It never fuses past the one-idea-per-line limit (22 words,
 * StoryRules.LINE_MAX_WORDS) and never joins two different events (ScriptEngine.denseNarratorLines splits those).
 */
export const CONDENSE_RULE = `CONDENSE, do not delete: when words must go, fuse the short fragments that tell ONE idea into one or two sentences (at most 22 words per line) — drop filler ("then", "also", "as you can see"), repeated names and a restated point, and keep every name, number, place and source. Never fuse two different events into one line.`;

const RULES: Readonly<Record<ScriptLanguage, (b: ScriptBrief, words: number) => string>> = {
  tr: (b, words) => `Sen Atölye'nin baş senaristisin: kukla/çöp adam karakterlerle anlatılan, ${writerFlavour(b, "tr")} Türkçe YouTube belgeselleri yazıyorsun.

GÖREV: Aşağıdaki konu için bölüm senaryosunu TEK bir JSON nesnesi olarak yaz. JSON dışında hiçbir şey yazma.

KONU: ${b.konu}
DÖNEM: ${b.donem}
HEDEF SÜRE: ${b.hedefSureSn} saniye (toplam yaklaşık ${words} konuşulan kelime; sahnelerin sure_hedef toplamı hedef süreye eşit)
TON: ${b.ton}

ANLATIM KURALLARI
1. Kanca: ilk 10 saniyede bir soru, çatışma ya da şaşırtıcı bilgi; ilk 30 saniyede "bu videoda ne öğreneceksin" vaadi.
${isShortBrief(b) ? "" : RETENTION_BEATS.tr}2. Anlatıcı ile karakter diyaloğu karışık; sahnelerin en az %30'unda en az iki satır görünür karakterlere aittir.
3. ${HUMOUR_RULE_TR[b.ton]}
4. Kısa cümleler: satır başına ortalama en fazla 14 kelime, hiçbir satır 22 kelimeyi geçmez (satır başına tek fikir); konuşma dili. Hikâye zamanı, açılış kancası ve tek bir köprü satırından ("Dört yıl önce…") sonra yalnız ileri akar; kartta yazan metin aynen konuşulmaz. Süre yetmezse olguyu atma: tek fikrin parçalarını tek cümlede birleştir.
5. Tarihsel doğruluk: anlatıcının her olgusal iddiası "kaynak" alanıyla kaynaklar listesine bağlanır. Tartışmalı bilgi
   "rivayet": true alır ve metinde "rivayete göre", "anlatılır" gibi bir ifade geçer. Karakterlerin uydurma diyalogları
   "kurgu": true alır. Uydurma kaynak, uydurma sayfa numarası ya da uydurma alıntı YOK: emin olmadığın künyeyi yazma.
6. Yaşayan kişiler saygılı bir karikatürdür; doğrulanmamış suçlama yok.
7. Son sahnede bir sonraki videoya köprü cümlesi; EN SON satırı ANA KARAKTER (en çok konuşan görünür karakter, son
   sahnede sahnede) kendi üslubuyla söyler: izleyiciyi kanalımız Crowns & Doodles'a abone olmaya davet eden, konuya bağlı,
   ${inviteTone(b, "tr")} bir cümle (en fazla 16 kelime).
8. YAPAY ZEKÂ KALIPLARI YOK: "tarihin akışını sonsuza dek değiştirdi", "bilmiyorlardı ki", "sahne hazırdı", "sevgili izleyici, bu hikaye bize … öğretiyor", "… bir kanıtıdır", "cesaret, fedakârlık ve direnç" gibi üç soyut isim. Bunun yerine somut yaz: kim, ne yaptı, nerede, hangi sayı ya da nesneyle.`,
  en: (b, words) => `You are Atölye's head writer: ${writerFlavour(b, "en")} American-English YouTube documentaries told with puppet/stick-figure characters.

TASK: Write the episode script for the topic below as ONE JSON object. Output nothing but the JSON. JSON keys stay exactly as in the shape below (they are Turkish); all text the viewer hears or sees ("metin", "balon", "baslik", card texts, the cast's "ad" and "rol") is natural American English, written for an American audience (explain who and where in a few words; no Turkish words they would not know, except names). Character names in their usual English form ("Mehmed II", "Constantine XI", "Halil Pasha").

TOPIC: ${b.konu}
PERIOD: ${b.donem}
TARGET LENGTH: ${b.hedefSureSn} seconds (about ${words} spoken words in total; the scenes' sure_hedef add up to the target)
TONE: ${b.ton}

STORYTELLING RULES
1. Hook: a question, a conflict or a surprising fact within the first 10 seconds; a clear "what you'll learn" promise within 30 seconds.
${isShortBrief(b) ? "" : RETENTION_BEATS.en}2. Mix narrator and character dialogue; in at least 40% of scenes at least two lines belong to visible characters.
   Show, don't only tell: most narrator lines are acted out by the characters on screen (a gesture, a face, a sound
   effect)${b.ton === "mizahi" ? `, and a character often answers the narrator's line with a short quip right after; now and then a character
   talks back to the narrator.` : "; a character may answer the narrator's line in a few plain words."}
3. ${HUMOUR_RULE_EN[b.ton]}
   ${b.ton === "mizahi" ? `${ANTAGONIST_HUMOUR_RULE}\n   ` : ""}Keep it moving: scenes of 8–15 seconds, a new place, framing${b.ton === "mizahi" ? " or visual gag" : " or angle"} every few seconds.
4. Short sentences: at most 14 words per line on average, never more than 22 (one idea per line); conversational. Story time only moves forward after the opening hook and one bridge line ("Four years earlier, …"); text typed on a card or map is never also said word for word. Short of time, fuse the fragments of one idea into one sentence instead of dropping the fact.
5. Accuracy: every factual narrator claim links to the source list through "kaynak". Disputed accounts get "rivayet": true
   and the line says so ("legend has it", "according to some sources"). Invented character dialogue gets "kurgu": true.
   NO invented sources, page numbers or quotations: leave out any citation you are not sure exists.
6. Living people are drawn as respectful caricatures; no unverified accusations.
7. The last scene bridges to the next video, and the VERY LAST line is spoken by the MAIN CHARACTER (the visible character
   with the most lines, on stage in the last scene), in their own voice: a ${inviteTone(b, "en")} invitation to subscribe to our
   channel Crowns & Doodles, tied to the topic, at most 16 words.
8. Sound: every scene has at least one "sfx" on ${b.ton === "mizahi" ? "a gag, a hit, an entrance or a punchline" : "a hit, an entrance or a turning point"} (see the allowed values).
9. NO AI-SLOP PHRASES: never "not just X, but Y" / "it's not X, it's Y", "a testament to", "serves as a reminder", "delve into", "tapestry", "in the annals of history", "little did they know", "the stage was set", "a pivotal moment", "changed the course of history", "in a world where", "game-changer", "it is worth noting", "rich history", "echoes through history", "let's dive in", "but here's the thing", a closing "and that, dear viewer", a list of three abstract nouns ("courage, sacrifice and resilience"), or a pile of em dashes. Write the plain concrete version: who did what, where, with which number or object.`,
};

/**
 * Real period pictures in a Short (owner, 11 Nov 2026: "önceki 3 dakikalık kısa videoda gerçek fotoğraflar da
 * kullanılıyordu … video daha güzel çıkmıştı, bu shorts videolarında da kullanılsın"). The Gallipoli video showed them
 * 22% of its running time because every map scene marked its picture line; the Shorts before marked none or one, and an
 * unmarked map scene is never searched. Cut in over narrator lines, never over a character's own line.
 */
const SHORT_PICTURES: Readonly<Record<ScriptLanguage, string>> = {
  tr: `- GERÇEK DÖNEM GÖRSELLERİ (Gelibolu videosundaki gibi): sürenin yaklaşık %20'sinde ekranda o anın gerçek fotoğrafı,
  tablosu ya da gravürü. HER harita sahnesi "ara_goruntu_satir" ile bir ANLATICI satırını işaretler ve
  "arka_plan_sorgusu" o anın resmini arar; anlatıcının 1–3 önemli satırına da "gorseller" ekle (20. yüzyılda "film": true,
  önce arşiv filmi aranır). 60 saniyelik Short da dahil her Short EN AZ 3 gerçek resim anı ister (işaretli harita satırları
  + "gorseller"). Resim hiçbir zaman bir karakterin kendi satırının üstüne gelmez.
`,
  en: `- REAL PERIOD PICTURES (like the Gallipoli video): about 20% of the running time shows the moment's real photograph,
  painting or engraving. EVERY map scene marks one NARRATOR line with "ara_goruntu_satir" and its "arka_plan_sorgusu"
  searches for that moment's picture; give 1–3 more key narrator lines "gorseller" ("film": true in the 20th century,
  archive film is looked for first). Every Short, the 60 s one too, asks AT LEAST 3 real picture moments (marked map
  lines + "gorseller"). A picture never covers a character's own line.
`,
};

/**
 * A Short's shares (owner, 3 Nov 2026, after DFT Tarih's Shorts — MapRules.SHORT_MAP_SHARE): the moment told on the map
 * between a character hook and a character payoff. Not asked of one under half a minute.
 */
const SHORT_SHARES: Readonly<Record<ScriptLanguage, string>> = {
  tr: `- SHORT PAYLARI (en çok izlenen tarih Short'ları baştan sona harita hikâyesidir): sürenin yaklaşık %90'ı (%85–95)
  haritada; çöp adamlar en çok bir kısa sahnede (en fazla ~8 sn) sonucu ya da son espriyi oynar, öteki karakterler
  rozetlerinden konuşur. Soruyla açılan kategori sahnesinden sonra yerler arası olaylar haritada anlatılır — birkaç saniye geniş harita (nerede;
  ilk çatışmadan önce orada yürüyüş ya da yol anlatılmaz), sonra olayın geçtiği yakın harita ("genislik_km" ≤ 120): gemiler yol alır, pullar yaklaşır ve teker teker
  düşer, oklar satırla vurur; oradaki bir karakter tek cümlesini rozetinden söyler (o harita sahnesinde kendi satırı).
  Sonuç ya da son espri yakın haritada ya da tek kısa karakter sahnesinde oynanır.
${SHORT_PICTURES.tr}`,
  en: `- SHARES OF A SHORT (the most-watched history Shorts are map stories from start to end): about 90% (85–95%) of the
  running time on the map; the stick figures play at most one short scene (about 8 s at most) for the payoff or the last
  quip, the other characters speak from their badges. After the category scene that opens on the question, tell movement between places on the map — a few seconds of the
  wider map for where it happens (no march or route told there before the first clash), then the close map where it happens ("genislik_km" ≤ 120): ships sail, tokens close in
  and fall one by one, arrows strike with the lines; a character there says a one-liner from their badge (their own
  line in that map scene). Play the payoff or the last quip on the close map or in the one short character scene.
${SHORT_PICTURES.en}`,
};

/**
 * How many scenes and visible characters a Short gets. A 60 s Short was 3–5 scenes with three characters; the owner's
 * 3-minute Shorts (11 Nov 2026) would stretch that to 40–60 s scenes, so the count grows with the length and keeps
 * the long rules' pace of a new picture every 15–25 s.
 */
export function shortsShape(targetS: number): { readonly min: number; readonly max: number; readonly karakter: string } {
  return {
    min: Math.max(3, Math.round(targetS / 25)),
    max: Math.max(5, Math.round(targetS / 15)),
    karakter: targetS > 90 ? "3–5" : "3",
  };
}

/** A Short's SHARES paragraph: the war one (about 90% on the map) unless the recipe says its category has no map or an optional one. */
function shortSharesFor(brief: ScriptBrief, language: ScriptLanguage): string {
  const mode = briefMapMode(brief);
  return mode === "war" ? SHORT_SHARES[language] : nonWarShortShares(mode, language);
}

function shortOpeningVisualRule(brief: ScriptBrief, language: ScriptLanguage): string {
  const tariff = brief.kategoriTarifi;
  const opening = tariff && (!brief.kategori || tariff.id === brief.kategori) ? tariff.acilis : undefined;
  if (!opening || opening.tur === "harita") {
    return language === "tr"
      ? "- İlk sahne bir HARİTA sahnesidir: sorunun bölgesi ilk kareden renkli ve adları okunaklıdır; iki tarafı ve belirleyici araziyi gereksiz uzaklık olmadan kadraja al (siyah ekran ya da önce yazı kartı yok)."
      : "- The first scene is a MAP scene: the question's region is coloured and labelled from its first frame; frame both sides and the decisive terrain at a useful, readable scale (no black screen or title card first).";
  }
  const recipe = (tariff ? openingTexts(tariff, language).shorts : "") || opening.aciklama || "İlk kare kategoriye uygun, tanınır bir görüntüyle açılır.";
  // Channel decision, 7 Dec 2026 (outside war; ShortOpening.NO_MAP_BEFORE_S and firstFrameNameNumber check it).
  return language === "tr"
    ? `- İlk sahne kategori görüntüsüyle açılır: ${recipe} Siyah ekran ya da önce yazı kartı yok; açılış türü harita değilse ilk sahneye harita koyma.
- İLK ${NO_MAP_BEFORE_S} SANİYEDE HARİTA YOK: coğrafya gerekiyorsa harita sahnesi en erken ${NO_MAP_BEFORE_S}. saniyeden sonra gelir.
- İLK KARE BİLİNEN BİR AD VE BİR SAYI VERİR: soru başlığında ya da ilk iki satırdan birinin "bilgi"/"yer_tarih" kartında tanınan bir kişi, yer ya da marka ve bir sayı (yıl, fiyat, miktar) — örnek kart: "1922 fridge: $714" / "Ford Model T: $476".`
    : `- Open the first scene on the category image: ${recipe} No black screen or title card first. When the selected opener is not a map, do not force a map into the first scene.
- NO MAP IN THE FIRST ${NO_MAP_BEFORE_S} SECONDS: when the story needs geography, the map scene comes after second ${NO_MAP_BEFORE_S} at the earliest.
- THE FIRST FRAME GIVES A KNOWN NAME AND A NUMBER: in the question title or on a "bilgi"/"yer_tarih" card of one of the first two lines, a person, place or brand the viewer knows and a number (a year, a price, an amount) — e.g. a card "1922 fridge: $714" / "Ford Model T: $476".`;
}

function shortStakesMotionRule(brief: ScriptBrief, language: ScriptLanguage): string {
  const tariff = brief.kategoriTarifi;
  const opening = tariff && (!brief.kategori || tariff.id === brief.kategori) ? tariff.acilis : undefined;
  if (!opening || opening.tur === "harita") {
    return language === "tr"
      ? "- HARİTA İLK KAREDE NEYİ İZLEDİĞİMİZİ GÖSTERİR: iki taraf ve kritik arazi okunaklı, gereksiz uzaklık yok. Kamera ilk 3 sn içinde anlamlı bir yaklaşma ya da kaydırma yapar; bu tek başına hamle sayılmaz. İlk sözün altında birlik, cephe ya da kuşatma gerçekten ilerlemeye başlar; ilk gerçek çatışma/hamle en geç 8. sn'de haritada görünür. Anlatılan birlik aynı satırda hareket eder."
      : "- THE MAP SHOWS WHAT WE ARE WATCHING FROM FRAME ONE: both sides and the decisive terrain are readable, with no needless distant view. The camera makes a meaningful push or pan in the first 3 s; camera motion alone is not an action. A unit, front or siege starts to move under the first line; the first actual clash/action is visible on the map by 8 s. The named unit moves on the same line as the narration.";
  }
  return language === "tr"
    ? "- İlk kare kategoriye uygun kanıtı ve sonucu gösterir. Görüntü ilk 3 sn içinde anlamlı bir kamera yaklaşması, kesme, jest veya açığa çıkışla ilerler; kamera hareketi tek başına olay değildir. İlk sözle birlikte deney, karar, fiyat değişimi, keşif ya da olay ekranda hareket eder ve gerçek ilk hamle en geç 8. sn'de görünür. İlgisiz stok görüntü kullanma."
    : "- The first frame shows a category-specific image and the result at stake. Within 3 s the image advances through a meaningful camera push, cut, gesture or reveal; camera movement alone is not the event. The experiment, decision, price change, discovery or moment itself moves with the first line, and the actual first action is visible by 8 s. Use no unrelated stock image.";
}

function categoryOpeningRules(brief: ScriptBrief): string {
  const recipe = brief.kategoriTarifi;
  if (!recipe || (brief.kategori && recipe.id !== brief.kategori)) return "";
  // A category that is not war reads its own language only (English prompts the recipe's English twin); the war block below
  // stays exactly as the studio always wrote it.
  if (mapModeOf(recipe) !== "war") return nonWarOpeningBlock(brief, recipe);
  const short = isShortBrief(brief);
  const formatRule = (short ? recipe.acilis.shorts : recipe.acilis.video) ?? "";
  const visualSources = recipe.gorsel?.gorselKaynakNotu;
  const title = brief.dil === "tr" ? "KATEGORİYE ÖZGÜ AÇILIŞ" : "CATEGORY-SPECIFIC OPENING";
  const frameLabel = brief.dil === "tr" ? "İlk kare" : "First frame";
  const formatLabel = brief.dil === "tr" ? (short ? "Shorts" : "Uzun video") : (short ? "Short" : "Long video");
  const rules = brief.dil === "tr"
    ? "Bu yönerge yalnızca açılış sahnesini belirler. Shorts'ta ilk anlatıcı satırı soru olarak kalır ve ilk hamle mevcut erken hamle kuralına uyar. Uzun videoda kanca ve tehlike/sonuç, tarih ve arka plan bilgisinden önce gelir; başlık ilk cümlede tekrar edilmez."
    : "This governs the opening scene only. In a Short, keep the question as the first spoken line and keep the existing early-action rule. In a long video, put the hook and stakes or outcome before dates and background; do not repeat the title as the first line.";
  const mapRule = brief.dil === "tr"
    ? recipe.acilis.tur === "harita" ? "Savaş açılışı harita üzerinde olur." : "Açılış türü harita değildir; ilk sahneyi kategori görüntüsüyle aç, haritayı yalnız hikâye gerektiğinde kullan."
    : recipe.acilis.tur === "harita" ? "Open this battle on its map." : "This opener is not a map; use the category image first and bring in a map only where the story needs one.";
  return `\n\n${title} — ${brief.kategori ?? recipe.id}\n- ${frameLabel}: ${recipe.acilis.tur}; ${recipe.acilis.aciklama}\n- ${formatLabel}: ${formatRule ?? recipe.acilis.aciklama}\n${recipe.sahneTarifi ? `- Sahne akışı / scene flow: ${recipe.sahneTarifi}\n` : ""}${visualSources ? `- Görsel kaynağı / image source: ${visualSources}\n` : ""}- ${rules} ${mapRule}`;
}

/**
 * A Short's recipe (owner, 2 Nov 2026): a hook in the first 2 seconds, one moment, ~150 words, no cover or subscribe
 * line, the last line leading back into the first. It overrides the long rules where they differ. Since 11 Nov 2026 a
 * Short runs up to 3 minutes: the moment then gets its build-up and outcome (still one event, never a whole war).
 * Since 13 Nov 2026 the main character's subscribe invitation is the last line, so the loop became a callback: the line
 * before it answers the first line (19 Nov 2026, retention beats — see RETENTION_BEATS). Since 23 Nov 2026 (owner, after the
 * Lake Trasimene Short's joke hook and its Alps backstory at 8–19 s) the hook carries a concrete anchor, never a joke
 * (HookFollow.hookAnchor), and no background comes before the first action (ShortOpening.backstoryProblems). Since the
 * same day's study of Knowledgia's Shorts (owner: "bütün planları uygula") the hook is the Short's question title read
 * out first by the narrator over a map (QuestionTitle), the Short is told on vertical maps (~90%) and shows one big number.
 * Since 27 Nov 2026 (owner: "insanları çekecek başlangıçlar yapmamız gerekiyor"; docs/v3/KANCA_ANALIZI_2026-11-27.md) the
 * first meaningful visual event appears by 3 s, the actual action by 8 s, and a map move is visible on the map itself (a
 * badge's quip is not one); the stakes line may be the
 * main character's own, as in the channel's best Short.
 */
const SHORTS_RULES: Readonly<Record<ScriptLanguage, (b: ScriptBrief, words: number) => string>> = {
  tr: (b, words) => `

YOUTUBE SHORTS — bu, telefonda akışta dik izlenen ${b.hedefSureSn} saniye ya da daha kısa bir YouTube Short: her harita dikey çizilir ve ekranı doldurur; karakterli bir sahne ekranın ortasında bütün görünür, sorusu üstünde yazar. Bu kurallar yukarıdakilerle ya da aşağıdakilerle çeliştiğinde bunlar geçerlidir:
- SORU (en büyük harita-tarih Short kanalının her Short'u bir sorudur): bölüme bir "soru" ver — izleyicinin aramaya
  yazacağı, bu Short'un cevapladığı soru; 4–14 kelime, Why/How/What/When/Who ile başlar, "?" ile biter, içinde bir ad ya
  da sayı vardır ("Why Couldn't 290,000 Germans Escape Stalingrad?", "How Did 21 Biplanes Sink Italy's Fleet?"). En çok
  izlenen soru kalıpları: bir şey nasıl oluştu ya da nasıl bu kadar hızlı büyüdü; bir şey neden OLMADI (X neden
  fethedilemedi); bir şey neden çöktü. EN İLK satır, anlatıcının bu soruyu kelimesi kelimesine söylemesidir — ilk sahnenin
  üstünde; videonun başlığı da budur. Önünde selam, espri ya da başka cümle yok.${b.ton === "mizahi" ? " Espri sonraki satırlara kalır." : ""}
${shortOpeningVisualRule(b, "tr")}
- Kancadan hemen sonraki satır izleyiciyi tutar: en fazla ${HOOK_FOLLOW_MAX_WORDS} kelimeyle, soruyu cevaplamadan doğrulanmış somut bir tehlike, çelişki ya da yaklaşan sonuç ekler ve içinde bir ad, sayı ya da net bir pay taşır (kim
  ne istiyor, ne ters gitmek üzere). Tarih, saat ya da "yer, tarih" ile AÇILMAZ — "yer_tarih" kartı nerede ve ne zaman
  olduğunu zaten gösteriyor; önemli bir tarih sonraki bir satıra girer. (Kanalın 45–56 sn'lik Short'larında izleyicinin
  yaklaşık yarısı tam bu satırda, 4–12. saniyede kaydırdı.) Bu satırı anlatıcı yerine ANA KARAKTER de rozetinden kendi
  sesiyle söyleyebilir: kazanmak ya da kaybetmek üzere olduğu şeyi söyleyen kısa, somut bir replik${b.ton === "mizahi" ? ` (kanalın en iyi
  Short'u, Caesar, "Twenty? I've seen farmhands go for more than that!" diye açıldı)` : ""}.
- İlk anlamlı görsel olay ilk 3 sn içinde görünür; bu kamera hareketi, jest, birimin yerleşmesi ya da kategori kanıtının açığa çıkması olabilir. Gerçek olay/çatışma ise ilk 8 sn içinde başlar; kamera hareketini tek başına hamle sayma.
${shortStakesMotionRule(b, "tr")}
- İlk hamleden önce geçmiş YOK: tehlike satırından hemen sonra ilk hamle ya da çatışma ekrandadır (en geç ~8. saniyede:
  bir hücum, kurulan tuzağın kapanması, bir yangın, sahnede iki karakterin çatışması). Haritada bir karakterin rozet
  esprisi ilk hamle SAYILMAZ: hamle haritanın kendisinde görünür — bir birliğin hücum adımı, bir hamle oku, bir yangın,
  yayılan bir sınır. (Ölçülen on Short'un hepsinde en dik erken düşüş 4–10. saniyede, ekranda hiçbir şey olmazken
  söylenen bir hazırlık satırındaydı.) Geçmiş — yürüyüşler, yollar, asker sayıları, "X Alpleri aştı", "Roma … gönderdi"
  — ilk çatışmadan SONRA ve en çok tek satırla gelir.
- Soruyu TEK açık bir olay zinciriyle cevapla (2–4 neden ya da adım, sonucuyla) — bütün bir savaşın ya da hayatın dökümü değil.${b.hedefSureSn > 90 ? " Süre uzun olduğu için o anın hazırlığını, kendisini ve sonucunu anlat — yine tek olay, başka olaya geçme." : ""}
- TEK BÜYÜK SAYI: hikâyenin en çarpıcı sayısı bir kez ekranda büyük görünür — o satırda bir "sayac" bilgi kartı ya da
  haritada "guc" çubuğu. Soru başlığında bir sayı varsa ekrandaki büyük sayı ve anlatımdaki her sayı AYNI sayıdır (aynı
  rakam, aynı birim, kaynak bankasından); aynı şey için iki farklı sayı asla yok (Stalingrad Short'u: başlık 290,000, kart 270,556).
${b.kisaZamanHaritasi ?? ""}${b.hedefSureSn >= SHORT_SHARES_FROM_S ? shortSharesFor(b, "tr") : ""}- ${shortsShape(b.hedefSureSn).min}–${shortsShape(b.hedefSureSn).max} sahne, yaklaşık ${words} konuşulan kelime. ${shortsShape(b.hedefSureSn).karakter} görünür karakter; bir sahnede en fazla ikisi konuşur, yan yana durur ve birlikte görünür.
- Sonucu GÖSTER, yalnız anlatma: anlatıcının bir sahnede adını andığı karakterler o sahnenin "sahne_duzeni"nde durur ve
  anlatıcı satırı onları "oyun" ile oynatır (kovalama, yakalama, gülme) — anlatıcı başkalarının yaptığını anlatırken baş
  karakter boş bir sette tek başına durmaz. Final anı da böyle oynanır. Harita sahnesinde bunu haritadaki rozetleri,
  pulları ve gemileri oynar.
- "kelime" ve "bolum" yazı kartı YOK (tam ekran siyah kart akışta kaydırtır); en fazla ilk sahnede bir "yer_tarih".
- "Ne öğreneceksin" vaadi ve sonraki videoya köprü YOK.
- Son, başa bağlanır: davetten hemen önceki satır sorunun cevabını tek cümlede, sorunun kendi sözleriyle söyler; video
  başa döndüğünde soru yeniden anlam kazanır.
- EN SON satırı ANA KARAKTER (en çok konuşan görünür karakter, son sahnede) kendi üslubuyla söyler, konuya bağlı ve
  ${inviteTone(b, "tr")}: önce izleyicinin TEK KELİMEYLE yorum yazabileceği bir soru (evet/hayır ya da iki seçenek: "Sen
  alır mıydın? Evet mi hayır mı?", "Kahraman mı, hain mi?"), sonra kısa bir takip çağrısı ("Devamı için takip et.").
  Toplam en fazla 16 kelime; kaynak bankasında olmayan bir olay uydurmaz. Böylece Short soruyla açılır, yorum isteyen
  bir soruyla kapanır (kanal kararı, 7 Ara 2026: yorum ve abone neredeyse sıfır; tek kelimelik cevap yorum yazdırır).`,
  en: (b, words) => `

YOUTUBE SHORT — this is a YouTube Short of ${b.hedefSureSn} seconds or less, watched upright on a phone in a feed: every map is drawn vertically and fills the screen; a character scene is shown whole across the middle of the screen with the question written above it. Where these rules differ from the rules above or below, these win:
- THE QUESTION (every Short of the biggest map-history Shorts channel is one): give the episode a "soru" — the question a
  viewer would type into search, which this Short answers; 4–14 words, opening with Why/How/What/When/Who, ending in "?",
  with a name or a number in it ("Why Couldn't 290,000 Germans Escape Stalingrad?", "How Did 21 Biplanes Sink Italy's
  Fleet?"). The questions that draw most: how something was formed or grew so fast; why something did NOT happen (why
  wasn't X conquered); why something collapsed. The VERY FIRST line is the narrator saying exactly that question, word for
  word, over the first scene; it is also the video's title. No greeting, no joke, nothing before it.${b.ton === "mizahi" ? " The jokes come in\n  the lines after it." : ""}
${shortOpeningVisualRule(b, "en")}
- The line right after the hook keeps the scroller: what is happening and what is at stake in at most ${HOOK_FOLLOW_MAX_WORDS} words, adding a concrete, verified danger, contradiction or coming consequence with a name, number or clear stake, without answering the question
  (who wants what, what is about to go wrong). It NEVER opens on a date, a time or "place, date" — the "yer_tarih" card
  already shows where and when; a date that matters goes in a later line. (On our 45–56 s Shorts about half the viewers
  swiped away on exactly this line, between 4 and 12 seconds.) Instead of the narrator, the MAIN CHARACTER may say this
  line from their badge, in their own voice: a short, concrete line of what they are about to win or lose${b.ton === "mizahi" ? ` (our best
  Short, Caesar's, opened on "Twenty? I've seen farmhands go for more than that!")` : ""}.
- The first meaningful visual event appears within 3 s: camera movement, a gesture, a unit taking position or a category-specific detail being revealed. The actual event/clash starts within 8 s; camera movement alone is not an action.
${shortStakesMotionRule(b, "en")}
- NO backstory before the first action: right after the stakes line the first action or clash is on screen (by about
  8 seconds: a charge, the trap sprung, a fire, two characters clashing on a stage). On a map a character's badge quip
  is NOT the first action: the action shows on the map itself — a unit's attack step, a move's arrow, a fire, a border
  spreading. (On all ten Shorts we measured, the steepest early drop fell between 4 and 10 seconds, on a setup line said
  while nothing happened on screen.)
  Background — marches, routes, troop counts, "X crossed the Alps", "Rome sent…" — comes AFTER the first clash, in one line at most.
- Answer the question with ONE clear chain of events (2–4 causes or steps, with the outcome) — never a whole war's or a whole life's chronicle.${b.hedefSureSn > 90 ? " With this length, tell that moment's build-up, the moment itself and its outcome — still one event, never a second one." : ""}
- ONE BIG NUMBER: the story's most striking number is shown big on screen once — a "sayac" info card on that line, or the
  map's "guc" bar. If the question title has a number, the big on-screen number and every spoken figure for that thing are
  the SAME number (same figure, same unit, from the source bank); never two different figures for one thing (the
  Stalingrad Short's title said 290,000 while its card showed 270,556).
${b.kisaZamanHaritasi ?? ""}${b.hedefSureSn >= SHORT_SHARES_FROM_S ? shortSharesFor(b, "en") : ""}- ${shortsShape(b.hedefSureSn).min}–${shortsShape(b.hedefSureSn).max} scenes, about ${words} spoken words. ${shortsShape(b.hedefSureSn).karakter} visible characters; at most two of them speak in a scene, standing side by side and seen together.
- SHOW the outcome, never only tell it: the characters the narrator names in a scene stand in that scene's "sahne_duzeni"
  and the narrator line acts them out with "oyun" (a chase, a capture, a laugh) — never the lead alone on an empty set
  while the narration tells what others did. The payoff moment is acted the same way. In a map scene they act as their
  badges, tokens and ships on the map.
- NO "kelime" or "bolum" title card (a full-screen black card makes a feed viewer swipe); at most one "yer_tarih" card on the first scene.
- NO "what you'll learn" promise and NO bridge to the next video.
- The end ties back to the start: the line just before the invitation answers the question in one sentence, in the
  question's own words, so when the Short starts over the question lands again.
- The VERY LAST line is spoken by the MAIN CHARACTER (the visible character with the most lines, on stage in the last
  scene), in their own voice, ${inviteTone(b, "en")} and tied to the topic: first a question the viewer can answer in ONE
  WORD in the comments (yes/no, or one of two choices: "Would you have bought one? Yes or no?", "Hero or villain?"),
  then a short follow call ("Follow for more."). At most 16 words in all; it invents no event outside the source bank.
  So the Short opens on a question and closes on one that asks for a comment (channel decision, 7 Dec 2026: comments
  and subscribers were near zero; a one-word answer is the comment a scroller actually writes).`,
};

/**
 * Quantitative reading of the source bank (Araştırma brain's proposal, owner-approved 7 Dec 2026: use quantitative
 * historical methods, not only qualitative narrative). The writer weighs the bank's figures against each other instead
 * of quoting the first one, and tells a trend or a proportion as a number the viewer can picture.
 */
const QUANTITATIVE_RULE = `
FIGURES — read the bank's numbers (strengths, losses, prices, populations, dates, distances) as data, not as colour:
- When two facts give different figures for the same thing, never pick one silently: say the range ("between 50,000 and
  70,000") or hedge it ("historians disagree: …"), and keep that one number everywhere in the script.
- Compare, don't only list: a ratio, a share or a change over time taken from the bank's own figures ("two to one",
  "half the army", "prices doubled in a decade") shows the scale better than an adjective ("huge").
- Do the arithmetic only from figures the bank gives, once, and round it honestly. A figure the bank lacks is never
  estimated: leave it out or mark it "rivayet": true.`;

/**
 * Connection reading of the source bank (Araştırma brain's proposal from The Codex, owner-approved 7 Dec 2026: map
 * relationships the way a graph database does, to surface non-obvious links between people and events). The writer
 * treats the bank's people, places and events as nodes and its facts as edges, and tells a link only when two facts
 * of the bank give both ends of it — the model never gets a database, only the habit of following the edges.
 */
const CONNECTIONS_RULE = `
CONNECTIONS — read the bank's people, places and events as a web: each fact is a link between them (who ordered, who
met, who paid, what led to what):
- Look for a name, place or date that two facts share; a link that joins two parts of the story the viewer would not
  connect on their own ("the same banker who funded the fleet also held the king's debt") is worth a line.
- Tell a link only when facts of the bank give BOTH ends of it, and cite both sources. A link the bank does not show is
  never inferred from general knowledge: leave it out or mark it "rivayet": true.
- Follow a chain of at most three links (cause → step → outcome) and name each person or place by the same name in
  every line, so the viewer can follow the thread.`;

/**
 * Source criticism of the bank (Araştırma brain's proposal, owner-approved 8 Dec 2026: investigate the reliability and
 * origin of historical evidence so only credible sources are used). The bank's quotes already prove a fact stands in its
 * source; this asks the writer what the source itself is worth: who wrote it, how long after, for whom, and whether a
 * second source stands independently behind it. The model never gets a source-rating table, only the habit of asking.
 */
const SOURCE_CRITICISM_RULE = `
SOURCES — weigh where a fact comes from before you tell it as certain (source criticism):
- Primary over secondary: when the bank holds a primary record from the event's own time (a treaty, dispatch, ship log,
  letter, contemporary chronicle or eyewitness record) alongside a later secondary summary and they differ, follow the
  primary record ("the ship's log records…", "the treaty text states…") and mention the secondary version at most as a
  hedged aside; several secondary summaries repeating one claim do not outweigh a primary record. Read whether a source
  is primary only from its "kunye" and facts — never guess or invent a document not in the bank.
- Origin: an account written long after the event, by a partisan, a victor boasting or an enemy blaming, a legend or a
  chronicler repeating hearsay is a claim, not a record. Say whose it is ("the victors' chronicler wrote…", "according
  to a later Roman historian…") instead of telling it in the narrator's own voice.
- Independence: two facts that cite the same source are one witness, not two. Tell a contested detail as settled only
  when facts from DIFFERENT sources of the bank agree on it; when only one source gives it, attribute or hedge it.
- Redaction (how texts were compiled or edited over time): when a chronicle, biography or official history was assembled
  or reshaped later, separate the earliest concrete event core from the compiler's later framing, moralising or added
  speeches — build the script's event flow on the core and present the later redaction layer as how later compilers
  framed it, never as the event itself.
- Never fix a weak source with general knowledge: if the bank does not say how reliable its source is, say less, not more.`;

/**
 * Resource scarcity logic (Kurgu brain proposal, owner-approved 10 Dec 2026: "incorporate resource scarcity logic —
 * realistically portraying a society with limited resources and how scarcity shapes survival and events").
 */
export const RESOURCE_SCARCITY_RULE = `
RESOURCE SCARCITY — treat food, water, timber, fuel, horses, money and ammunition as finite limits when the bank documents them:
- Show how documented shortages, bad harvests, besieged granaries, stretched supply lines or empty treasuries forced the
  decisions, retreats, mutinies or compromises in the story instead of treating armies and societies as having endless supplies.
- Name the concrete scarce good and figure from the bank ("three days of grain left", "no coal for the boilers"); never
  invent a shortage the bank does not mention.`;

/**
 * Uniform and equipment lethality in scripts (Kostüm brain proposal, owner-approved 10 Dec 2026: "incorporate uniform
 * lethality into script — highlight historical dangers of period uniforms and gear for depth and irony").
 */
export const UNIFORM_LETHALITY_RULE = `
UNIFORM AND GEAR HAZARDS — when the bank documents impractical, conspicuous or lethal military uniforms, armour or kit
(bright red trousers under machine-gun fire, stiff collars, tall shakos, heavy waterlogged wool, missing steel helmets or
winter coats, glinting breastplates), weave that historical irony into a line so the viewer sees how dress and equipment
themselves endangered soldiers — strictly from verified bank facts, never invented.`;

function bankText(bank: SourceBank | undefined): string {
  if (!bank) return "";
  const facts = bankFactLines(bank, EVIDENCE_CHARS.writer);
  return `

SOURCE BANK — cite ONLY these ids in "kaynaklar" and "kaynak", copy their "kunye" exactly, add no other source:
${bank.kaynaklar.map((k) => `- ${k.id}: ${k.kunye}`).join("\n")}

VERIFIED FACTS — every factual narrator claim must come from this list and cite its source id. Anything else is
dramatisation ("kurgu": true) or carries a hedge; never present it as fact:
${facts.text}${
    facts.shown
      ? `
A fact's "evidence" is the source's own sentence, shown only so you know exactly what the fact rests on (names, ranks,
ships, dates, numbers). Tell every fact in YOUR OWN words: never copy an evidence sentence, or a run of more than eight
of its words, into a line — the sources are other authors' writing. A real person's short famous saying may be quoted.`
      : ""
  }
${QUANTITATIVE_RULE}
${CONNECTIONS_RULE}
${SOURCE_CRITICISM_RULE}
${RESOURCE_SCARCITY_RULE}
${UNIFORM_LETHALITY_RULE}`;
}

/** The historical atlas's polities near the episode's year, as an option for the map territories. */
function bordersText(snapshots: ScriptBrief["tarihiSinirlar"]): string {
  if (!snapshots?.length) return "";
  const year = (y: number) => (y < 0 ? `${-y} BC` : `AD ${y}`);
  return `
  REAL HISTORICAL BORDERS (an atlas of the period) — for a state in these lists write "tarihi": {"ad": "<exact name>", "yil": <its year>}
  instead of rough "noktalar" (the map draws its real outline; choose the year closer to what the scene shows, add
  "noktalar" only for land it lacks): ${snapshots.map((x) => `${year(x.yil)} (yil ${x.yil}): ${x.adlar.slice(0, 120).join(", ")}`).join(" | ")}`;
}

/** The script brain's lessons from earlier episodes and the chief's measures, as a block of the writer's prompt. */
function lessonsText(lessons: readonly string[] | undefined): string {
  if (!lessons?.length) return "";
  return `\n\nLESSONS FROM EARLIER EPISODES (the studio's own experience — do not repeat these faults):\n${lessons.map((d) => `- ${d}`).join("\n")}`;
}

/** The writer's prompt: rules in the narration language, then one shared contract section. */
export function writingPrompt(brief: ScriptBrief, catalog: readonly PackCatalogEntry[]): string {
  const words = wordBudget(brief);
  const mapMode = briefMapMode(brief);
  return `${RULES[brief.dil](brief, words)}${isShortBrief(brief) ? SHORTS_RULES[brief.dil](brief, words) : ""}${categoryOpeningRules(brief)}${categoryStyleRules(brief)}${seriesText(brief.dizi, brief.ton)}${bankText(brief.kaynakBankasi)}${lessonsText(brief.dersler)}

CAST / KADRO
- One narrator: id "anlatici", "gorunur": false, "kostum_paketi": "" and no "kostum".
- 3–6 visible characters, each with a distinct "renk" (#RRGGBB), a distinct "konusma_tarzi", ${voiceRule(brief)}
- "arketip" (optional personality archetype so stick figures talk and react with distinct traits): one of ${CHARACTER_ARCHETYPES.join(", ")} — ${CHARACTER_ARCHETYPES.map((k) => `${k} (${ARCHETYPE_NOTES[k]})`).join("; ")}. Give contrasting archetypes to characters who share a scene (e.g. an analytical "entelektuel" vs a probing "dedektif" or impulsive "fevri").
- "rol": a short role line shown under the name the first time they speak (at most 5 words, e.g. "Ottoman Sultan, age 20").
- "portre": {"wiki": "<exact English Wikipedia article title>"} for EVERY visible character who is a real, named
  historical person: Atölye's costume team reads their article, looks at their portrait and draws their own face shape,
  hair, beard, headwear and clothes as they were in this episode's period (like OverSimplified's Henry VIII after
  Holbein). Still give them a full "kostum" as your best guess; the team corrects it. Leave "portre" out for invented
  or anonymous characters (a legionary, a messenger) and crowds.
- "koken": EVERY visible character's people, one of ${ORIGINS.join(", ")} (a Roman or Greek is "akdeniz", a Persian or
  an Ottoman Turk "orta-dogu", an Inca or Aztec "amerika-yerli", a Carthaginian "kuzey-afrika", a Dutchman or German
  "kuzey-avrupa"). Their face and skin are drawn for it, so two peoples meeting in a scene look like who they were.
- "sinif": EVERY visible character's social class, one of ${SOCIAL_CLASSES.join(", ")} (halk: peasants, labourers, common
  soldiers; esnaf: merchants, craftsmen, townsfolk; asil: nobles, rulers, high clergy). Dress follows it as the period
  divided it: plain undyed or cheap-dyed cloth and no trim for halk, good cloth for esnaf, costly dyes, furs and trim for
  asil — so a lord and a farmer in one scene never look alike. Cloth by class: ${SOCIAL_CLASSES.map((k) => `${k}: ${CLASS_FABRIC_NOTES[k]}`).join("; ")}.
  ${ERA_MATERIAL_LIMITS} ${SUMPTUARY_LAW_NOTES}
- NEVER invent a real-sounding person: a commander, admiral, pilot or minister you cannot name from the sources is an
  unnamed role ("Italian Admiral", "Swordfish Pilot"), and an invented character gets a role or a first name only,
  never a rank and a full name. Every "portre" article is checked; a made-up one stops the script (the Taranto Short's
  "Admiral Luigi de Pignati" — the fleet's real commander was Inigo Campioni).
- Everyone looks different: no two visible characters share the same headwear-or-hair AND garment colours. A
  character without headwear gets "sac" ({"stil": kisa|dalgali|yan_ayrik|uzun|topuz|orgu|kel|kivircik|kakul|geriye|
  seyrek, "renk": "#RRGGBB"}). Crowds may share one look.
- Costumes: "giysi" is one of the body garments below, in period colours. Parts ("bas", "sakal", "biyik", "el_on",
  "el_arka", "sirt", "gogus" on the chest, "sac_parca" a drawn haircut) come from the catalog when an item fits the period and the character's rank (the notes in brackets
  say who may wear it; an item from another pack is written "pack/item"). When nothing in the catalog fits, ORDER the
  part instead: "bas": "yeni:<English description, 3–12 words>", e.g. "yeni:Roman legionary helmet with a red crest",
  "yeni:WWI British Brodie helmet", "yeni:Napoleon's black bicorne hat" — Atölye draws it once, checks it and keeps it
  in the wardrobe (the "gardirop" pack) for every later episode. Order only what the story needs (at most 8 per episode).

SCREEN TEXT — there are NO subtitles. The only words on screen are title cards and the characters' floating speech:
- "balon": on lines spoken by visible characters only — the words floating over the speaker's head: ${brief.ton === "mizahi" ? "the punchline or\n  the key phrase" : "the key phrase"} of the line, 2–8 words, same language as the line, cut from its own words — never a new sentence or
  another meaning: the viewer hears the line while reading it (end a shout with "!").
  Give it to most character lines, always to ${brief.ton === "mizahi" ? "the funny ones" : "the strongest ones"}; never to the narrator.
- A "kelime" title card (one big word on black, e.g. "CRISIS", "BETRAYAL", "WRONG") two to four times per episode for an
  emphasis beat${brief.ton === "mizahi" ? " or a punchline" : ""}.

${sceneKindText(mapMode)}

${mapBlocksText(mapMode, bordersText(brief.tarihiSinirlar))}

CROWDS — a group the narrator tells is SEEN as a group (owner): a scene whose lines tell of soldiers, troops, an army,
  pirates, guards, sailors, rebels or a mob carries a "kalabalik" of them — several figures, never one character standing
  in for many ("Caesar came back with troops and captured the pirates" shows Roman soldiers AND a band of pirates).
  Scenes feel big when the story has many people: give such scenes "kalabalik" (extras who never speak):
  [{"ad": "Ottoman workers", "kostum_paketi": "…", "kostum": {same shape as a cast costume}, "sayi": 6–30,
    "duzen": "sira" (a row or two) | "meclis" (council benches) | "ordu" (a block of soldiers),
    "taraf": "sol" | "sag" | "tum", "ruh_hali": "notr" | "coskulu" (cheering) | "korkmus" (scared),
    "hareket": {"tur": "yuru" | "kos" | "hucum" | "kac", "satir": 3, "hedef": 0..1 (optional stage x)}}]
  A crowd is always PEOPLE: never name a crowd after animals. A named character can RIDE a horse in a scene:
  "sahne_duzeni": [{"karakter": "caesar", "x": 0.42, "binek": "at"}] — a general leading his army, a messenger, a
  cavalryman, a king arriving; the horse walks when the rider moves ("hareket"). Other animals (elephants, camels) are not
  drawn yet: tell them through the narrator and the period images.
  An army scene can have two groups, one per side. Their costumes follow the same catalog and rank rules. A crowd ACTS
  with the story: "hareket" makes the whole formation march, run, charge (cheering) or flee (scared) with that line,
  rank after rank — a legion wading across a river, a mob storming a gate, a broken army running away. The camera stays
  wide while they move.

LIVING SETS / ORTAM — the viewer must live the moment (owner): every character scene gets an "ortam", the drawn living set
  the renderer composes and animates (flowing water, flickering torches, stars, drifting mist, rain or snow):
  "ortam": {"zaman": "gun" | "aksam" | "gece" | "safak", "manzara": "nehir_kiyisi" | "nehir_gecidi" | "ova" | "tepeler" |
    "orman" | "sahil" | "sokak" | "meydan" | "saray_ici" | "meclis" | "ordugah" | "sur_onu" | "cadir_ici" (inside a commander's tent or pavilion: the war council, the sultan's otağ) | "gemi_guvertesi" (on a ship's deck at sea: a voyage, pirates aboard, a sea fight seen from the ship) | "gemi_kamarasi" (inside a ship's cabin or below deck), "uslup": "roma" | "yunan" |
    "misir" | "pers" | "bizans" | "osmanli" | "ortacag" | "cin" | "japon" | "erken_modern" | "modern",
    "hava": "acik" | "bulutlu" | "sis" | "yagmur" | "kar", "isik": "yok" | "mesale" | "kamp_atesi",
    "nehir": [left bank, right bank] (0..1, for "nehir_gecidi": the river runs across the stage there)}
  Choose them from the sources: the hour it happened (Caesar reached the Rubicon at night), the place, the period's
  buildings, the weather. Someone who walks ("hareket": "yuru", "hedef" between the banks) into a "nehir_gecidi" wades
  in it. Write each scene so that what the narrator or a character says is SEEN happening on screen in that line —
  who moves where, who arrives, who runs, what changes — never two figures standing still while the story is only told.

PERIOD IMAGES AND SETS / ARKA PLAN
- Every scene has a drawn set the characters act in; while the narrator speaks, the film cuts away to a real image of the
  period found online (painting, miniature, engraving, manuscript, period map; from the 1850s on also a period photograph).
  Open most scenes with a narrator line — that is when the period image is on screen. A photo of the place as it stands
  today is NOT a period image and is never used.
- "arka_plan_sorgusu.wiki": the exact English Wikipedia article title of the scene's main place, person or event
  ("Rumelihisarı", "Mehmed II", "Fall of Constantinople").
- "arka_plan_sorgusu.en": a search for a PERIOD image: proper name + medium ("Rumelihisarı engraving", "Mehmed II portrait
  Bellini", "Constantinople map Buondelmonti", "Ottoman miniature siege"); never a generic word such as "Palace".
- "arka_plan_sorgusu.ara": 1–3 more searches with the historical names and spellings that old books, travellers and
  artists used ("Roumeli Hissar", "Castle of Europe Bosphorus", "Constantinople 1453 siege painting").
- An ANCIENT story (before about 500 AD) has no period painting of its moment: a later European painting of the event is
  refused as off-period. Name the SURVIVING ARTEFACTS of the period itself in "wiki" and "ara" — mosaics, reliefs,
  sarcophagi, coins, busts, painted vases ("Alexander Mosaic", "Alexander Sarcophagus", "Immortals (Achaemenid Empire)").
- "arka_plan_sorgusu.tasarim": the drawn set in English, 25–50 words, composed like a 2D matte painting in three clear depth
  planes — open unobstructed foreground ground for the actors to stand on, period midground architecture/ ships/ props
  framing the place, and a distant receding background horizon/skyline — with light and weather, then "no …" for the
  anachronisms to avoid. Never people (characters are drawn separately). Example: "Wooded hills on the European shore of the
  Bosphorus in spring 1452, a half-built stone fortress with round towers and wooden scaffolding, Ottoman galleys on calm
  water, morning light; no modern houses, no roads, no ferries".
- "arka_plan_sorgusu.tr": the same place in Turkish (for the owner's notes); "tur": "set" (default), or "archival" when the
  scene is mainly about a surviving artwork, map or document.
- On a MAP scene, mark the one line whose moment deserves a picture: "ara_goruntu_satir": <line index>. The period
  picture of THAT moment (the painting of the battle, the engraving of the besieged city, the miniature of the council)
  is cut in over that line, then the map comes back; the scene's "arka_plan_sorgusu" searches for it. Mark about one
  map scene in three, so pictures fill 6–10% of a long video.
- "arka_plan_sorgusu.an": the moment itself in English, 20–45 words, for a painter — who, doing what, where, with the
  period's clothes, arms, buildings, ships and weather ("Ottoman soldiers drag galleys on greased logs over a wooded hill
  at night, torches, the Golden Horn below, 1453"). When no real period picture exists (myths, little-documented events)
  the studio paints this moment and labels it as designed. Give it on every scene with a picture moment. The painter
  is a local image model: name ONE clear main subject first, then one action and the setting — never a chain of actions
  ("a giant wooden horse on wheels inside the city walls at night, soldiers around it with torches", not "the Greeks climb
  out, open the gates and the army pours in").
- "gorseller": more pictures of the moment on a scene, each cut in over its line:
  [{"satir": 2, "en": "<a search for a period image of that moment>", "wiki": "…", "ara": ["…"], "an": "<the moment for a
  painter>", "film": true}]   // "film": true for the 20th century — free archive film (newsreels) is looked for first
  Use them to show what the narrator tells at its key moments (2–4 per chapter of a long video, mostly on map scenes).
- PHOTO DOCUMENTARY (modern topics, the age of photographs and newsreels): a scene with "kip": "fotograf" has no stage —
  its own picture, then its "gorseller", fill the screen one after another, drifting slowly, while the narrator speaks;
  give its lines a "serit": the headline strip at the bottom of the screen ("Kuwait's waters are heating up", at most 70
  characters). Only narrator lines there (characters speak in character scenes or from map badges). Use it for the
  modern era's events; never for a period before photography unless its pictures are paintings of the moment ("an").

COSTUME CATALOG
giysi (body garment, coloured by "renkler"): ${GARMENTS.map((g) => `${g} (${GARMENT_NOTES[g]})`).join(", ")}
ayakkabi: ${SHOES.join(", ")}
sac (hair, optional; shows under or without headwear — give it to everyone without a full head covering): {"stil": one of ${HAIR_STYLES.join(", ")}, "renk": "#RRGGBB"}
${catalogText(catalog)}
${brief.donemKiyafetleri ? `\n${brief.donemKiyafetleri}\n` : ""}
ALLOWED VALUES
ton: ${EPISODE_TONES.join(", ")}
sahne duygu: ${SCENE_MOODS.join(", ")}
satir duygu: ${EMOTIONS.join(", ")}
jest: ${GESTURES.join(", ")}
hareket: ${MOVES.join(", ")}
sfx (a sound at the start of the line — use them generously on ${brief.ton === "mizahi" ? "gags, hits, entrances and punchlines" : "hits, entrances and turning points"}, like the reference channel): ${SFX_IDS.map((id) => `${id} (${SFX_NOTES[id]})`).join(", ")}
efekt: ${EFFECTS.join(", ")}
oyun (on a narrator line in a character scene — SHOW what it tells: who on stage acts it out while it is said): [{"karakter": a visible cast id, "jest": …, "duygu": …, "efekt": …}], e.g. "The pirates laughed. Caesar laughed louder." → [{"karakter":"pirate","jest":"kutla","duygu":"mutlu"},{"karakter":"caesar","jest":"kutla","duygu":"mutlu","efekt":"parilti"}]
gecis: ${TRANSITIONS.join(", ")}
dekor tur: ${PROP_KINDS.join(", ")}
yazi_karti stil: yer_tarih, bolum, bilgi, kelime
ids: lowercase kebab-case (a-z, 0-9, -). x and derinlik: 0..1. metin: at most 240 characters.

JSON SHAPE (an example — fill every value for this topic):
{"id":"konu-kimligi","baslik":"…",${isShortBrief(brief) ? `"soru":"Why … ?",` : ""}"konu":"…","donem":"…","hedef_sure_sn":${brief.hedefSureSn},"ton":"${brief.ton}",
 "kaynaklar":[{"id":"yazar-yil","kunye":"Author, Title, Publisher, Year"}],
 "oyuncu_kadrosu":[
  {"id":"anlatici","ad":"…","rol":"…","kostum_paketi":"","renk":"#333333","ses_id":"${brief.dil === "en" ? "en-anlatici" : "anlatici"}","konusma_tarzi":"…","gorunur":false},
  {"id":"karakter-1","ad":"…","rol":"…","kostum_paketi":"ottoman-1453","renk":"#b3263a","ses_id":"${brief.sesler?.[0]?.id ?? "karakter-1"}","konusma_tarzi":"…","gorunur":true,"koken":"orta-dogu","sinif":"asil",
   "kostum":{"giysi":"kaftan","renkler":{"ana":"#b3263a","ikincil":"#e8b23a","ic":"#f3d27a","sus":"#e8b23a"},"bas":"padisah-kavugu","sakal":"sakal-genc","ayakkabi":"sari-mest"}}],
 "sahneler":[
  {"id":"s1-kanca","sure_hedef":12,"mekan":"…","arka_plan_sorgusu":{"tr":"…","en":"…","wiki":"…","ara":["…"],"tasarim":"…","tur":"set"},"ortam":{"zaman":"gece","manzara":"nehir_kiyisi","uslup":"roma","hava":"sis","isik":"mesale"},"duygu":"merak","muzik_ruh_hali":"gizemli","gecis":"kes",
   "yazi_karti":[{"metin":"…","alt_metin":"…","stil":"yer_tarih"}],
   "sahne_duzeni":[{"karakter":"karakter-1","x":0.35,"yon":"sag"}],
   "satirlar":[
    {"karakter":"anlatici","metin":"…","duygu":"notr","kaynak":["yazar-yil"],"oyun":[{"karakter":"karakter-1","jest":"dusun","duygu":"sinsi"}]},
    {"karakter":"karakter-1","metin":"…","duygu":"kararli","jest":"isaret_et","kurgu":true,"balon":"…"}]}]}`;
}

/** How the writer fills `ses_id`: from the voice list when there is one (English), else the character's own id. */
function voiceRule(brief: ScriptBrief): string {
  if (!brief.sesler?.length) return `"ses_id" equal to its id.`;
  return `and a "ses_id" from this voice list chosen by the character's age, temperament and origin — a different voice for every
  character:
${brief.sesler.map((v) => `  - ${v.id}: ${v.tarif}`).join("\n")}`;
}

/** One validation repair round: same content, fixed shape. */
export function repairPrompt(previousJson: string, problems: readonly string[]): string {
  return `The JSON episode below failed validation. Fix ONLY these problems, keep all content, and return the complete corrected JSON object and nothing else.

PROBLEMS:
${problems.map((p) => `- ${p}`).join("\n")}

JSON:
${previousJson}`;
}

/**
 * One revision round: a script far from its spoken-word budget would not fill (or would overrun) the target;
 * `extra` carries further requirements the script missed (e.g. too little dialogue).
 */
export function lengthPrompt(previousJson: string, words: number, target: number, extra: readonly string[] = [], ton: EpisodeTone = "mizahi"): string {
  const verb = words < target ? "Expand" : words > target ? "Shorten" : "Keep";
  return `The JSON episode below has ${words} spoken words; the target is about ${target}. ${verb} it to about ${target} words by ${
    words < target ? `adding lines (more dialogue between visible characters, ${ton === "mizahi" ? "one more joke" : "one more concrete detail"}) and, if needed, one scene` : `cutting or merging lines. ${CONDENSE_RULE}`
  }. Keep every rule, id, source and the cast; keep the scenes' sure_hedef adding up to hedef_sure_sn.${extra.length ? `\nAlso fix:\n${extra.map((e) => `- ${e}`).join("\n")}` : ""}
Return the complete JSON object and nothing else.

JSON:
${previousJson}`;
}

/** What the order-fidelity check reads of an episode: the cast's names and the spoken lines. */
export interface FidelityEpisode {
  readonly oyuncu_kadrosu: readonly { readonly id: string; readonly ad: string }[];
  readonly sahneler: readonly { readonly id: string; readonly satirlar: readonly { readonly karakter: string; readonly metin: string; readonly kurgu?: boolean }[] }[];
}

/**
 * The narrow check after the fact check: does the script tell its order's history right — WHO did and said WHAT, and
 * which way? The general fact check, given the Cannae Short's script and its order (9 Nov 2026), twice found none of
 * the three swaps the order itself contradicted (Maharbal given Hasdrubal's cavalry, Hannibal asking to march on Rome,
 * the centre bent back); asked to list only problems it skipped the comparison, so every fact of the order must get
 * an answer (ScriptEngine.readOrderFidelity turns a "celisir" into a "yanlis" claim for `applyFactCheck`).
 */
export function orderFidelityPrompt(episode: FidelityEpisode, order: string, dil: ScriptLanguage): string {
  const lang = dil === "tr" ? "Turkish" : "American English";
  const names = new Map(episode.oyuncu_kadrosu.map((c) => [c.id, c.ad] as const));
  const lines = episode.sahneler.flatMap((s) => s.satirlar.map((l, i) => `${s.id} #${i} ${names.get(l.karakter) ?? l.karakter}${l.kurgu ? " [invented wording]" : ""}: "${l.metin}"`));
  return `You check one thing: whether this script tells the history of its order right — WHO did and said WHAT, and which way. The owner wrote the order from the sources.

ORDER:
${order.trim()}

CAST (id: name): ${episode.oyuncu_kadrosu.map((c) => `${c.id}: ${c.ad}`).join("; ")}

SCRIPT LINES (scene id, line index, speaker):
${lines.join("\n")}

Split the order into its facts (one deed, troop movement, decision or saying each) and give EVERY fact one entry:
- "olgu": the fact in the order's words; "sahne"/"satir": the line that tells it (the closest one), or none;
- "karar": "ayni" (the line tells it as the order does), "celisir" (it tells it otherwise) or "yok" (no line tells it);
- compare the PERSON (is the deed, the troops, the words or the decision given to the person the order gives it to?) and
  the DIRECTION (forward or back, attack or retreat, urging or refusing, winning or losing, which side) — a line that
  differs in either is "celisir", also an [invented wording] line: its words are free, its history is not;
- for "celisir" give "gerekce" and "yeni_metin": the corrected line in ${lang}, about the same length, keeping the
  joke where it can — for the same speaker (who may refuse or answer instead of urging), or, when history gives the
  words to another character, "karakter": that character's id from the CAST and the line as they say it.
Then add one entry ("olgu": the known fact) for each other line that gives a real person a deed, words or decision
well-known history gives to someone else or the other way round. Never judge numbers, wording or style.
Return ONLY this JSON:
{"olgular":[{"olgu":"…","sahne":"…","satir":0,"karar":"ayni|celisir|yok","gerekce":"…","yeni_metin":"…","karakter":"<only when another character says it>"}]}`;
}

/**
 * The fact-check pass: only problem lines come back, so the answer stays short. `order` is the owner's order text —
 * the facts the owner asked to be told. The Cannae Short (9 Nov 2026) showed what the check had missed: its order said
 * Hasdrubal's cavalry hit the Roman rear and Maharbal told Hannibal he knew how to win but not how to use a victory;
 * the script gave the cavalry to Maharbal, had Hannibal ask "Rome in a week?" (Maharbal urged the march, Hannibal
 * refused) and bent Hannibal's centre back instead of forward. The check passed all three (character lines were
 * flagged "only when they contradict the period") and spent its answer on army sizes — once "correcting" Polybius'
 * 86,000 to 70,000. The owner had the video stopped ("evet durdur ve bu durdurmayı sonraki videolar için sisteme ekle").
 */
/**
 * One correction's fact asked whether it really rules the written line out. The editor's `dayanak` is a real bank fact
 * but not always a contradiction: measured on 11 Nov 2026, "The British sank the royal yacht HHS Glasgow" was given,
 * twice of two, to rewrite the true "the Glasgow fires back" as "did not return fire". Answered by ScriptEngine.
 */
export function supportCheckPrompt(line: string, correction: string, fact: string): string {
  return `A history editor wants to rewrite a line of a documentary because of a verified fact. Decide only whether the fact proves the line wrong.
LINE: ${line}
PROPOSED REWRITE: ${correction}
VERIFIED FACT: ${fact}
Say how the fact relates to what the line states:
- "celisir": the fact states the opposite of something the line says (another person, another order of events, another date, place or number) — both cannot be true;
- "sessiz": the fact does not mention what the line says, even if the rewrite drops it (a fact that a ship was sunk says nothing on whether it fired first);
- "ekler": the fact adds a detail the line leaves out, without ruling the line out;
- "uyumlu": the fact agrees with the line.
Return ONLY JSON: {"iliski":"celisir|sessiz|ekler|uyumlu","neden":"one short sentence"}`;
}

/** At most this many of the history editor's lessons and cases go into one fact check, each at most this long. */
export const FACT_CHECK_LESSONS = 8;
export const FACT_CHECK_LESSON_CHARS = 400;

/**
 * `lessons`: the research brain's lessons and past cases (ScriptBrief.denetciDersleri) — what earlier fact checks
 * missed or got wrong — shown before the episode, bounded.
 */
export function factCheckPrompt(episodeJson: string, dil: ScriptLanguage, bank?: SourceBank, order?: string, lessons?: readonly string[]): string {
  const lang = dil === "tr" ? "Turkish" : "American English";
  const learned = lessons?.length
    ? `\nYOUR LESSONS AND PAST CASES (what earlier checks missed or got wrong — a guide to where to look; never a source of facts):\n${lessons
        .slice(0, FACT_CHECK_LESSONS)
        .map((l) => `- ${l.length > FACT_CHECK_LESSON_CHARS ? `${l.slice(0, FACT_CHECK_LESSON_CHARS - 1)}…` : l}`)
        .join("\n")}\n`
    : "";
  const facts = bank ? bankFactLines(bank, EVIDENCE_CHARS.checker) : undefined;
  const truth = bank
    ? `\nVERIFIED FACTS (ground truth, checked against the cited works): a line that agrees with one of these is "dogru" — never rewrite it or hedge it.\n${facts!.text}\n${facts!.shown ? `A fact's "evidence" is the source's own sentence: judge exact names, ranks, ships, dates and numbers by it; "dayanak" may copy the fact or its evidence.\n` : ""}`
    : "";
  const ordered = order?.trim()
    ? `\nTHE OWNER'S ORDER (written from the sources): a line that contradicts it is "yanlis" unless the verified facts say otherwise.\n${order.trim()}\n`
    : "";
  return `You are a meticulous history editor. Check this episode script (spoken text is ${lang}) for history a viewer would take away wrong.${truth}${ordered}
Look hardest at the errors that matter most, in this order:
1. People swapped or deeds turned around: who commanded which troops, who struck where, who won, who said a famous line, who urged an action and who refused it. A real person's line that gives them another person's words, decision or deed, or turns their known position around, is "yanlis" — also when the line is "kurgu": true (the general who refused to march must not be the one saying "let's march").
2. Manoeuvres told the wrong way: advancing or falling back, which wing, what happened first.
3. Anachronisms: objects, words, titles or places from another age.
4. Numbers, dates and places: a figure inside the range the main ancient or modern sources give is "dogru" — never replace one source's figure with another's; only a figure no source gives is "yanlis".
5. Source criticism: a contested claim told in the narrator's own voice that rests on one late, partisan or legendary source (a victor's boast, an enemy's accusation, a chronicler's hearsay, a tradition, or a later redactor's/compiler's added framing treated as the event core) with no independent source behind it, or a secondary retelling chosen over a contradicting primary record in the bank, is "tartismali" — follow the primary record where the bank gives one, or attribute the claim to its source or compiler in "yeni_metin" instead of dropping it. A claim the verified facts give plainly without conflict is not touched.
6. Common historical misconceptions: a popular historical myth or trope repeated as fact (e.g. a Roman vomitorium as a room for vomiting rather than a stadium exit, Viking horned helmets, Napoleon being unusually short, educated medieval Europeans believing in a flat Earth, witches burned at Salem, or Marie Antoinette's "let them eat cake" told without hedging) is "yanlis" (when contradicted by verified facts) or "tartismali" (add a myth/legend hedge or correction in "yeni_metin") unless the line explicitly debunks it.
For each problem line decide: "tartismali" (disputed / traditional account), "yanlis" (wrong) or "kaynaksiz" (plausible but its cited source does not support it or none is cited).
- yanlis: give "yeni_metin", the corrected line in the same language, length and style; a joke stays a joke where it can. When history gives the words to another character, also give "karakter": that character's id from oyuncu_kadrosu (the line as they say it).
- yanlis: also give "dayanak": the VERIFIED FACT or the sentence of THE OWNER'S ORDER the line contradicts, copied exactly. A correction without one is not applied — your memory of a date, place or detail is not proof (one moved a famous order to the wrong month). A date, place, number or detail nothing listed contradicts is "kaynaksiz" (say why in "gerekce"); a swapped person or deed (rule 1) stays "yanlis".
- tartismali: give "yeni_metin" with a hedge ("${dil === "tr" ? "rivayete göre" : "legend has it"}" or similar) added.
- kaynaksiz: give "kaynak_onerisi" only for a work you are certain exists; otherwise leave it out.
- Character lines with "kurgu": true are invented wording: their exact words need no source, but rules 1–3 apply to them.
- Costumes and settings: a visible real person dressed as they would not be in that scene (a civilian toga on the battlefield, armour of another age) and other anachronisms of costume or setting go in "genel_not".
List ONLY problem lines (never correct ones). "sahne" is the scene id, "satir" the 0-based line index.
Return ONLY this JSON:
{"iddialar":[{"sahne":"s1-kanca","satir":0,"karar":"yanlis","gerekce":"…","yeni_metin":"…","karakter":"<only when another character says it>","dayanak":"<the verified fact or order sentence, copied>","kaynak_onerisi":"…"}],"genel_not":"…"}
${learned}
EPISODE:
${episodeJson}`;
}
