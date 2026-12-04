import { promises as fs } from "node:fs";
import path from "node:path";
import { brainsReportText, loadAtolyeBrainsView } from "@/lib/v3/council/BrainsReport";
import { listLinkRequests, listSearchRequests, placeLinkRequest, placeSearchRequest } from "@/lib/ayas/research/AyasLinkRequests";
import { loadKnowledge, recallKnowledge } from "@/lib/ayas/research/AyasSharedKnowledge";
import { ayasScopeEnabled } from "@/lib/v3/council/DevQueue";
import { placeStudyRequest } from "@/lib/v3/council/ReferenceStore";
import { MAX_OPEN_REQUESTS, requestDevelopment } from "@/lib/v3/council/SelfImprovement";
import { AdRiskRefused } from "@/lib/v3/orders/AdRisk";
import { CATEGORY_UNKNOWN } from "@/lib/v3/research/CategorySelector";
import { type CategoryAnswerContext, categoryChatQuestion, categoryListText, categoryNameTr, parseCategoryAnswer } from "@/lib/v3/orders/CategoryAnswer";
import { previousWorkLine } from "@/lib/v3/orders/PreviousWork";
import { loadNicheView, nicheChatText } from "@/lib/v3/research/NicheView";
import { answerCategory, categoryChoices, listOrders, orderProgress, ordersSummary, placeOrder, type ProductionOrder, publishLine, saveOrder } from "@/lib/v3/orders/ProductionOrders";
import { approvePublish, awaitingApproval } from "@/lib/v3/publish/PublishApproval";
import { slotText, videoKind } from "@/lib/v3/publish/PublishCalendar";
import { resolveV3Paths } from "@/lib/v3/V3Paths";

/**
 * AYAS as the studio manager (owner decision 20 Oct 2026): "Rubicon hakkında video yap" places a production order for
 * Atölye V3; "video durumu" reports the orders. AYAS only writes the order file — the separate queue runner
 * (`scripts/v3/yapim.ts izle`) makes the video with Atölye's brains, so the live server never starts a production.
 * Detection needs both a video word and a making verb, so ordinary talk about videos is not an order.
 */
export type AyasVideoIntent =
  | { readonly kind: "order"; readonly konu: string; readonly donem: string; readonly dil: "tr" | "en"; readonly sure?: string; readonly category?: string }
  | { readonly kind: "status" }
  | { readonly kind: "publish"; readonly words: string; readonly hemen: boolean; readonly zorla?: boolean }
  /** "Bu videodan öğren <YouTube bağlantısı>" or a link alone: the brains study every linked video while idle (ReferenceStudy). */
  | { readonly kind: "study"; readonly urls: readonly string[] }
  /**
   * "Bugün ne video yapalım", "niş raporu", "trend ne" (owner, 4 Dec 2026): the niche analyst's latest report, one best idea
   * per category, answered deterministically from the report file (NicheView), no model.
   */
  | { readonly kind: "niche" }
  /** "Beyinler ne öğrendi", "kurul ne dedi": the brains' council, lessons and proposals (BrainsReport). */
  | { readonly kind: "brains" }
  /** Any other web link (owner, 5 Nov 2026): read through the safe fetch by the idle loop into the shared knowledge. */
  | { readonly kind: "learn"; readonly urls: readonly string[]; readonly words: string }
  /** "text to video hakkında ne öğrendin": the shared knowledge, with its sources. */
  | { readonly kind: "knowledge"; readonly soru: string }
  /** "internette Wan 2.2'yi araştır" (owner, 5 Nov 2026): a topic search the idle loop runs into the shared knowledge. */
  | { readonly kind: "search"; readonly sorgu: string }
  /**
   * "Geliştirme isteği: …", "kendine … ekle" (owner decision 2026-11-10, the code lane's optional follow-up): the same
   * main-AYAS job as Gelişim Merkezi's "AYAS'tan geliştirme iste" box (SelfImprovement.requestDevelopment).
   */
  | { readonly kind: "develop"; readonly metin: string }
  /**
   * The owner's answer to a waiting category question (owner decision 2026-12-03: answer from the chat, also from the
   * phone): "ekonomi", "kategori ekonomi olsun", "evet önerdiğin olsun", "Lale videosu bilim olsun". Detected only while
   * an order waits (CategoryAnswerContext), so a plain "ekonomi" in other talk is never taken.
   */
  | { readonly kind: "category"; readonly words: string; readonly category?: string; readonly unknown?: string; readonly accept?: boolean };

// An explicit request form only, so talk about developing something ("bu videoyu nasıl geliştirebilirim") stays a
// conversation: a request word and a colon, or "kendine / AYAS'a … ekle" with the imperative at the end.
const DEVELOP_COLON_TR = /^(?:ayas\W+)?(?:(?:yeni\s+(?:bir\s+)?)?geliştirme\s+(?:isteği|isteğim|talebi|talebim)|kendini\s+geliştir|kendine\s+(?:şunu\s+)?ekle|ayas['’]?a\s+(?:şunu\s+)?ekle)\s*[:\-–]\s*([\s\S]+)$/u;
const DEVELOP_ADD_TR = /^(?:ayas\W+)?(?:kendine|ayas['’]?a)\s+([\s\S]{3,600}?)\s+(?:ekle|ekler misin|ekleyebilir misin|eklesene|kazandır|kazandırır mısın)$/u;
const DEVELOP_EN = /^(?:please\s+)?(?:development request|feature request|develop yourself|add to yourself)\s*[:\-–]\s*([\s\S]+)$/u;

/** The owner's development request in their own words and casing, else undefined (no request form). */
export function developmentRequestOf(text: string): string | undefined {
  const t = String(text ?? "").normalize("NFC").trim().replace(/[.!?]+$/u, "");
  // Each form is matched on its own language's lower case ("I" is "ı" in Turkish), and the words cut from the original.
  for (const [re, lower] of [[DEVELOP_COLON_TR, t.toLocaleLowerCase("tr")], [DEVELOP_ADD_TR, t.toLocaleLowerCase("tr")], [DEVELOP_EN, t.toLowerCase()]] as const) {
    const m = re.exec(lower);
    if (!m?.[1]) continue;
    const start = lower.length === t.length ? lower.lastIndexOf(m[1]) : -1;
    return (start >= 0 ? t.slice(start, start + m[1].length) : m[1]).trim();
  }
  return undefined;
}

/** AYAS's answer to a development request: the job is queued for the evening developer; nothing changes before the owner's click. */
export async function answerDevelopmentRequest(workRoot: string, metin: string, env: Readonly<Record<string, string | undefined>> = process.env): Promise<string> {
  try {
    const p = await requestDevelopment(workRoot, metin.slice(0, 4_000));
    return `Geliştirme isteğini kuyruğa aldım: "${p.baslik}". Claude Code'un kullanım hakkı varsa geliştirici onu hemen ayrı bir çalışma kopyasında yazıp test edecek; hak bitmişse açılınca. Hazır olunca Gelişim Merkezi'nde değişen dosyaları ve testleri görüp "ONAYLA VE UYGULA" ile uygularsın; sen onaylamadan hiçbir şey değişmez. Ana sayfaya, güvenlik ve yayın düzenine dokunan değişiklikler yapılmaz; yapılamazsa nedeni Gelişim Merkezi'nde görünür.${ayasScopeEnabled(env) ? "" : " Not: ana AYAS geliştirmesi şu an kapalı (ATOLYE_AYAS_GELISTIRME=0); açılana kadar sırada bekler."}`;
  } catch (e) {
    const code = (e as Error).message;
    if (code === "V3_REQUEST_TOO_SHORT") return "İsteği biraz daha açık yazar mısın? En az bir cümle: ne olsun, nerede (ör. \"Geliştirme isteği: Gelişim Merkezi'nde işlerin tarihini göster\").";
    if (code === "V3_REQUEST_LIMIT") return `Kuyrukta zaten ${MAX_OPEN_REQUESTS} açık geliştirme isteğin var; biri bitince yenisini alırım. Gelişim Merkezi'nde durumlarını görebilirsin.`;
    return `Geliştirme isteğini kuyruğa yazamadım (${code.slice(0, 120)}). Gelişim Merkezi'ndeki "AYAS'tan geliştirme iste" kutusunu deneyebilirsin.`;
  }
}

// A YouTube link with a learning verb anywhere around it (owner approval, 2 Nov 2026: "you give a link").
const YOUTUBE_LINK = /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^\s]*v=|shorts\/)|youtu\.be\/)[A-Za-z0-9_-]{11}[^\s]*/gu;
const STUDY_VERB = /(?<!\p{L})(?:öğren\p{L}*|incele\p{L}*|izle\p{L}*|analiz\p{L}*|ders\s+çıkar\p{L}*|study|learn)(?!\p{L})/u;
// Any other web link: studied the same way (no YouTube in it — that is the branch above).
const WEB_LINK = /https?:\/\/[^\s<>"'()]+/gu;
const LINK_VERB = /(?<!\p{L})(?:öğren\p{L}*|incele\p{L}*|analiz\p{L}*|araştır\p{L}*|oku\p{L}*|kaydet\p{L}*|ders\s+çıkar\p{L}*|study|learn|read)(?!\p{L})/u;
// "… hakkında ne öğrendin", "öğrendiklerin", "bildiklerin": the shared knowledge (not the V3 brains' report above).
const KNOWLEDGE = /(?<!\p{L})(?:ne(?:ler)?\s+öğrendin|öğrendiklerin\p{L}*|bildiklerin\p{L}*|ortak bilgi\p{L}*|what did you learn|what do you know)(?!\p{L})/u;
// A question about the linked video ("bunu neden önerdin?", "bu kimin kanalı") goes to the conversation, not to a study.
const QUESTION = /\?|(?<!\p{L})(?:m[iıuü]|m[iıuü]s[iıuü]n|neden|niye|nasıl|nedir|kim|kimin|hangi|ne zaman|what|why|who|how)(?!\p{L})/u;
// The brains' report: a brain/council word and a question about what they did, learned or said.
const BRAINS = /(?<!\p{L})(?:beyin\p{L}*|kurul\p{L}*)(?:\s+\S+){0,4}?\s+(?:ne(?:ler)?\s+öğren\p{L}*|ne\s+dedi\p{L}*|ne(?:ler)?\s+yaptı\p{L}*|ne\s+tartış\p{L}*|rapor\p{L}*|neler\s+oldu)(?!\p{L})|(?<!\p{L})(?:beyin|kurul|gelişim döngüsü)\s+rapor\p{L}*/u;
// A topic search from the chat: an internet word and a search imperative at the end ("internette X'i araştır", "X
// hakkında internette araştırma yap", "webde X ara", "internette ara: X"). Questions ("son internette ne araştırdın",
// "araştırma ne durumda") end otherwise and keep their research-status answer; "bak"/"bul" are left to the conversation.
const NET = "(?:internet(?:te|ten|e)?|web(?:de|den|e)?|online|çevrimiçi)";
const SEARCH_VERB = "(?:araştır|araştırır mısın|araştırsana|araştırabilir misin|araştırma yap|araştırma yapar mısın|ara|arar mısın|arasana|tara|tarar mısın)";
const SEARCH_TR = new RegExp(`^(?:ayas\\W+)?(?:${NET}\\s+)?(.{2,200}?)\\s+(?:(?:hakkında|konusunda|ile ilgili)\\s+)?(?:(?:bir\\s+)?${NET}\\s+)(?:(?:biraz|bir)\\s+)?${SEARCH_VERB}$|^(?:ayas\\W+)?${NET}\\s+(?:(?:biraz|bir)\\s+)?(.{2,200}?)\\s+(?:(?:hakkında|konusunda|ile ilgili)\\s+)?(?:(?:biraz|bir)\\s+)?${SEARCH_VERB}$`, "u");
const SEARCH_TR_COLON = new RegExp(`^(?:ayas\\W+)?${NET}\\s+${SEARCH_VERB}\\s*[:\\-–]\\s*(.{2,200})$`, "u");
const SEARCH_EN = /^(?:please\s+)?(?:search|research|look up)\s+(?:the\s+)?(?:web|internet)\s+(?:for|about|on)\s+(.{2,200})$|^(?:please\s+)?(?:search|research|look up)\s+(.{2,200}?)\s+(?:online|on the web|on the internet)$/u;
const EMPTY_TOPIC = /^(?:biraz|bir şey|bişey|bunu|şunu|onu|bunları|şunları|it|this|that|something)$/u;

// The niche report asks (owner, 4 Dec 2026): "bugün ne video yapalım", "video önerisi", "niş raporu", "trend ne". Short
// sentences only, so a long message that merely mentions a video suggestion stays a conversation.
const NICHE_TR = /(?<!\p{L})(?:ne(?:ler)?\s+(?:tür\s+)?(?:bir\s+)?video(?:lar)?\s+(?:yapalım|yapsak|yapabiliriz|üretelim|çekelim|hazırlayalım)|video\s+(?:önerisi|önerin|önerileri|fikri|fikirleri)|konu\s+önerisi|niş\s+(?:rapor\p{L}*|analiz\p{L}*)|günlük\s+niş|trend(?:ler)?\s+ne(?:ler)?|ne(?:ler)?\s+trend)(?!\p{L})/u;
const NICHE_EN = /(?<!\p{L})(?:what\s+(?:video\s+)?(?:should|shall)\s+we\s+(?:make|do)(?:\s+today)?|video\s+ideas?|niche\s+report|what(?:'s|\s+is)\s+trending|what\s+to\s+make\s+today)(?!\p{L})/u;
const NICHE_MAX_CHARS = 80;

/** True for a short message asking for the niche report's video ideas (deterministic words, TR and simple EN). */
export function isNicheAsk(text: string): boolean {
  const t = String(text ?? "").normalize("NFC").trim().replace(/[.!?]+$/u, "");
  if (!t || t.length > NICHE_MAX_CHARS || /https?:\/\//u.test(t)) return false;
  return NICHE_TR.test(t.toLocaleLowerCase("tr")) || NICHE_EN.test(t.toLowerCase());
}

/** The topic of a chat search, in the owner's casing, without the Turkish case ending after an apostrophe ("Wan 2.2'yi"). */
export function searchTopicOf(text: string): string | undefined {
  const t = String(text ?? "").normalize("NFC").trim().replace(/[.!?]+$/u, "");
  const lower = t.toLocaleLowerCase("tr");
  const m = SEARCH_TR.exec(lower) ?? SEARCH_TR_COLON.exec(lower) ?? SEARCH_EN.exec(t.toLowerCase());
  const found = m?.slice(1).find((g) => g !== undefined);
  if (!found) return undefined;
  const start = lower.indexOf(found);
  const topic = (start >= 0 ? t.slice(start, start + found.length) : found)
    .replace(/(?<!\p{L})(?:hakkında|konusunda|ile ilgili)$/u, "")
    .replace(/['’](?:y?[ıiuü]|n[ıiuü]|y?[ae]|n[ae]|d[ae]n|t[ae]n|d[ae]|t[ae]|n[ıiuü]n|[ıiuü]n)$/u, "")
    .replace(/\s+/g, " ").trim();
  return topic.length >= 2 && !EMPTY_TOPIC.test(topic.toLocaleLowerCase("tr")) ? topic : undefined;
}

// "shorts" alone is a video noun too (owner, 19 Nov 2026: "Viyana kuşatmasıyla ilgili bir shorts hazırla").
const VIDEO = "(?:video|videosu|videoyu|bölüm|bölümü|belgesel|belgeseli|shorts?|shorts?['’]?u)";
const MAKE = "(?:yap|yapar mısın|yapsana|hazırla|hazırlar mısın|üret|çek|oluştur)";
const LENGTH_TR = "\\d{1,4}\\s*(?:dakikalık|saniyelik|dk['’]?lık|sn['’]?lik)";
// "… hakkında", or the topic glued to "-(y)la/-(y)le ilgili" ("Viyana kuşatmasıyla ilgili", "Mohaç'la ilgili").
const ORDER_TR = new RegExp(`^(?:bana\\s+)?(.{3,160}?)(?:\\s+(?:hakkında|ile ilgili|konulu|üzerine|anlatan)|['’]?y?l[ae]\\s+ilgili)\\s+(?:(?:bir|türkçe|ingilizce|kısa|uzun|yeni|shorts?|${LENGTH_TR})\\s+){0,3}${VIDEO}\\s+${MAKE}`, "u");
const ORDER_TR_COLON = new RegExp(`^(?:(?:bir|türkçe|ingilizce|kısa|uzun|yeni|shorts?|${LENGTH_TR})\\s+){0,3}${VIDEO}\\s+${MAKE}\\s*[:\\-–]\\s*(.{3,160})$`, "u");
const ORDER_EN = /^(?:please\s+)?make\s+(?:me\s+)?an?\s+(?:(?:short|new|\d{1,4}[- ]?(?:minute|min|second|sec)s?)\s+){0,2}(?:video|episode)\s+(?:about|on)\s+(.{3,160})$/u;
// A video/order word in any inflection and a progress question anywhere after it ("videom ne durumda", "Sezar videosu
// ne oldu", "video yapılıyor mu"); until 22 Oct 2026 only "video durumu"-like pairs were seen and the rest went to the
// general model, which knows nothing of the orders.
const STATUS_ASK = "(?:durum\\p{L}*|ne oldu|ne durumda|nerede|hazır mı|bitti mi|yapılıyor mu|yapıldı mı|tamamlandı mı|ne aşamada|hangi aşamada|hangi adımda|ilerleme\\p{L}*|ne yaptın|ne zaman biter|ne kadar kaldı|yüklendi mi|yayınlandı mı|yayında mı|yükledin mi|yüklendi\\p{L}* mi)";
const STATUS = new RegExp(`(?<!\\p{L})(?:video|sipariş|belgesel)\\p{L}*(?:\\s+\\S+){0,4}?\\s+${STATUS_ASK}(?!\\p{L})|video siparişleri|(?<!\\p{L})(?:video status|is my video ready|how(?:'s| is) my video)`, "u");
// The owner's YouTube approval of a delivered video (owner, 2 Nov 2026: no upload without it): "Kosova videosunu yükle",
// "son videoyu hemen yayınla", "video güzel olmuş, yükle", "yüklemeyi onaylıyorum". Only an imperative at the end of
// the sentence counts; "yüklendi mi" is a status question above, "nasıl video yüklenir" matches nothing.
const PUBLISH_VERB = "(?:yükle|yayınla|yayına al)(?:yebilirsin|yabilirsin|r misin|r mısın)?";
const PUBLISH_TR = new RegExp(`^(?:(.{0,80}?)\\s+)?(?:video|short|shorts|bölüm|belgesel)(?:['’]?\\p{L}*)(?:[,\\s]+(?:onaylandı|onaylıyorum|onayladım|tamam|güzel|uygun|iyi|olmuş)){0,2}[,\\s]+(?:(?:hemen|şimdi|youtube['’]?a|yine\\s+de|gene\\s+de)\\s+){0,3}${PUBLISH_VERB}$`, "u");
const PUBLISH_APPROVE_TR = /^(?:(.{0,80}?)\s+)?(?:video\p{L}*\s+)?(?:yüklemeyi|yayını|yayınlamayı)\s+onaylıyorum$/u;
const PUBLISH_EN = /^(?:please\s+)?(?:upload|publish)\s+(?:the\s+)?(.{0,80}?)\s*(?:video|short)(?:\s+now)?$/u;
const NOW_WORD = /(?<!\p{L})(?:hemen|şimdi|now)(?!\p{L})/u;
// The director's override of the quality gate's stop (owner, 27 Nov 2026: "Ben yönetmen olarak son kararı vereceğim").
const FORCE_WORD = /(?<!\p{L})(?:yine|gene)\s+de(?!\p{L})|(?<!\p{L})anyway(?!\p{L})/u;

/**
 * A "kısa"/"short"/"shorts" video without a number: a 60-second vertical Short (owner, 23 Nov 2026, "bütün planları
 * uygula", after the study of Knowledgia's Shorts — all 51 of its hits run 46–60 s, its one 85 s Short is among its
 * weakest; earlier that day 90 s after the 146 s Lake Trasimene Short got 73 views in 35 hours; 3 minutes from 11 Nov
 * 2026). An explicit length ("3 dakikalık shorts") still keeps its own; the $1 cap is unchanged.
 */
export const SHORT_ORDER_LENGTH = "60sn";

/** Long episodes run 20–30 minutes (owner, 23 Oct 2026: "maksimum 30 dakika, minimum 20 dakika", no 45 for now). */
export const LONG_ORDER_MIN_MIN = 20;
export const LONG_ORDER_MAX_MIN = 30;
/** Below this many minutes an order is a short trial clip and keeps its length; from it on it is a long episode. */
const SHORT_TRIAL_MAX_MIN = 10;

/**
 * The length the owner asked for in the words around the topic ("3 dakikalık", "90 saniyelik", "a 3-minute", "kısa"):
 * a short trial (under 10 minutes, at least 20 s) keeps it; a long episode is kept within 20–30 minutes. None means the
 * order's default (a long video).
 */
export function lengthOf(words: string): string | undefined {
  const min = /(\d{1,4})\s*(?:dakika|dk|-?\s*min)/u.exec(words);
  if (min) {
    const n = Math.max(1, Number(min[1]));
    return `${n < SHORT_TRIAL_MAX_MIN ? n : Math.min(LONG_ORDER_MAX_MIN, Math.max(LONG_ORDER_MIN_MIN, n))}dk`;
  }
  const sec = /(\d{1,4})\s*(?:saniye|sn|-?\s*sec)/u.exec(words);
  if (sec) {
    const n = Math.max(20, Number(sec[1]));
    return `${n < SHORT_TRIAL_MAX_MIN * 60 ? n : Math.min(LONG_ORDER_MAX_MIN * 60, Math.max(LONG_ORDER_MIN_MIN * 60, n))}sn`;
  }
  return /(?:^|\s)(?:kısa|shorts?)\s/u.test(` ${words} `) ? SHORT_ORDER_LENGTH : undefined;
}

/** Period words in the topic ("MÖ 49", "1452", "1919–1922", "16. yüzyıl"), else left to the script's research. */
export function periodOf(konu: string): string {
  const m = /(?:MÖ|M\.Ö\.)\s*\d{1,4}|\b\d{3,4}\s*[-–]\s*\d{3,4}\b|\b\d{1,2}\.\s*yüzyıl\b|\b\d{3,4}\b/iu.exec(konu);
  return m ? m[0] : "konunun geçtiği dönem";
}

export function detectAyasVideoIntent(text: string, categoryContext?: CategoryAnswerContext): AyasVideoIntent | null {
  // An explicit development request names its own subject, whatever words or links it carries.
  const request = developmentRequestOf(text);
  if (request !== undefined) return { kind: "develop", metin: request };
  // A short answer to a waiting category question (only when one waits: the caller passes the context).
  const categoryAnswer = categoryContext ? parseCategoryAnswer(text, categoryContext) : null;
  if (categoryAnswer) return { kind: "category", ...categoryAnswer };
  const t = String(text ?? "").normalize("NFC").trim().replace(/[.!?]+$/u, "");
  const lower = t.toLocaleLowerCase("tr");
  // YouTube links are studied (owner, 2 Nov 2026: "when I send AYAS a link, the brains study it by themselves"), every
  // one of them, with or without a learning verb — unless the words around them are another video request ("Kosova
  // videosunu yükle") or a question about the video, which the conversation answers.
  const links = [...t.matchAll(YOUTUBE_LINK)].map((m) => m[0]);
  if (links.length) {
    const rest = links.reduce((s, l) => s.replace(l, " "), t).replace(/\s+/g, " ").trim();
    const restLower = rest.toLocaleLowerCase("tr");
    if (STUDY_VERB.test(restLower)) return { kind: "study", urls: links };
    const other = rest ? detectAyasVideoIntent(rest) : null;
    if (other) return other;
    return QUESTION.test(restLower) ? null : { kind: "study", urls: links };
  }
  // Other links: a bare link or one with a learning verb is learned; a question about it stays a conversation.
  const web = [...t.matchAll(WEB_LINK)].map((m) => m[0].replace(/[.,;:!?]+$/u, ""));
  if (web.length) {
    const rest = web.reduce((s, l) => s.replace(l, " "), t).replace(/\s+/g, " ").trim();
    const restLower = rest.toLocaleLowerCase("tr");
    // As with a YouTube link, a learning verb wins ("bunu öğrenir misin <link>" is a request, not a question).
    if (LINK_VERB.test(restLower)) return { kind: "learn", urls: web, words: rest };
    if (!rest) return { kind: "learn", urls: web, words: "" };
    // Anything else with a link is read as before (an order, a status question, or the conversation).
  }
  const sorgu = searchTopicOf(t);
  if (sorgu) return { kind: "search", sorgu };
  if (isNicheAsk(t)) return { kind: "niche" };
  if (BRAINS.test(lower)) return { kind: "brains" };
  if (KNOWLEDGE.test(lower)) return { kind: "knowledge", soru: t.replace(KNOWLEDGE, " ").replace(/(?<!\p{L})(?:hakkında|konusunda|ile ilgili|about|on)(?!\p{L})/gu, " ").replace(/\s+/g, " ").trim() };
  if (STATUS.test(lower)) return { kind: "status" };
  const p = PUBLISH_TR.exec(lower) ?? PUBLISH_APPROVE_TR.exec(lower) ?? PUBLISH_EN.exec(t.toLowerCase());
  if (p) {
    const words = (p[1] ?? "").replace(/(?<!\p{L})(?:hemen|şimdi|now|youtube['’]?a|anyway)(?!\p{L})|(?<!\p{L})(?:yine|gene)\s+de(?!\p{L})/gu, " ").replace(/\s+/g, " ").trim();
    return { kind: "publish", words, hemen: NOW_WORD.test(lower), ...(FORCE_WORD.test(lower) ? { zorla: true } : {}) };
  }
  const m = ORDER_TR.exec(lower) ?? ORDER_TR_COLON.exec(lower) ?? ORDER_EN.exec(t.toLowerCase());
  if (!m?.[1]) return null;
  // The topic in the owner's own casing, cut at the same length as the match.
  const start = lower.indexOf(m[1]);
  const konu = (start >= 0 ? t.slice(start, start + m[1].length) : m[1]).trim();
  const dil: "tr" | "en" = /türkçe/u.test(lower) ? "tr" : "en";
  // The length only from the words around the topic, so "Yüz Yıl Savaşı" or a year in the topic is never a length.
  const sure = lengthOf(start >= 0 ? `${lower.slice(0, start)} ${lower.slice(start + m[1].length)}` : "");
  return { kind: "order", konu: konu.replace(/\s+türkçe\b/iu, "").trim(), donem: periodOf(konu), dil, ...(sure ? { sure } : {}) };
}

/**
 * The latest orders with what their production logs show: steps done, the running one, why one stopped. The log is
 * read from the queue runner's own output folder (`bolumler/<id>`), never from a path written in the order file.
 */
export async function ordersReport(workRoot: string, now = new Date(), contentRoot?: string): Promise<string> {
  const all = (await listOrders(workRoot)).map((x) => x.order).sort((a, b) => b.olusturuldu.localeCompare(a.olusturuldu));
  // Every order waiting for the owner's category answer is shown, even an old one (it blocks until he answers).
  const waiting = all.filter((o) => o.durum === "category-pending");
  const recent = [...new Set([...all.slice(0, 3), ...waiting])];
  if (!recent.length) return ordersSummary([]);
  const ids = waiting.length ? categoryChoices(contentRoot) : [];
  const lines = await Promise.all(
    recent.map(async (o) => o.durum === "category-pending" ? categoryChatQuestion(o, ids, waiting.length > 1) : orderProgress(o, /^[\w-]+$/.test(o.id) ? await fs.readFile(path.join(workRoot, "bolumler", o.id, "uret.log"), "utf8").catch(() => "") : "", now)),
  );
  return lines.join("\n");
}

const plain = (s: string) => s.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "").replace(/['’]/g, "");
const NOT_TOPIC = new Set(["bu", "su", "o", "son", "en", "yeni", "ilk", "bir", "benim", "hazir", "the", "a", "an", "this", "my", "latest", "last", "new"]);

/** The topic words the owner named ("kosova" from "Kosova videosunu yükle"), as stems that survive Turkish suffixes. */
function topicStems(words: string): string[] {
  return plain(words).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !NOT_TOPIC.has(w)).map((w) => w.slice(0, 5));
}

function namesTopic(order: ProductionOrder, stems: readonly string[]): boolean {
  const words = plain(order.konu).split(/[^a-z0-9]+/);
  return stems.every((s) => words.some((w) => w.startsWith(s)));
}

/**
 * The owner's approval from the conversation: the delivered video they named, or the only one waiting (the newest with
 * "son"). It is only written into the order — the queue runner uploads it; several matches are listed, never guessed.
 */
export async function approveFromChat(workRoot: string, intent: Extract<AyasVideoIntent, { kind: "publish" }>, now = new Date()): Promise<string> {
  const all = await listOrders(workRoot);
  const orders = all.map((x) => x.order);
  const delivered = orders.filter((o) => (o.durum === "teslim" || o.durum === "uyariyla_teslim") && o.video);
  if (!delivered.length) return "YouTube'a yüklenecek teslim edilmiş bir video yok.";
  const waiting = awaitingApproval(orders);
  const stems = topicStems(intent.words);
  const pick = stems.length ? delivered.filter((o) => namesTopic(o, stems)) : /(?<!\p{L})(?:son|latest|last)(?!\p{L})/u.test(intent.words) ? waiting.slice(0, 1) : waiting;
  const list = (os: readonly ProductionOrder[]) => os.map((o) => `"${o.konu}"`).join("; ");
  if (!pick.length) return stems.length ? `"${intent.words}" adlı teslim edilmiş bir video bulamadım.${waiting.length ? ` Onay bekleyenler: ${list(waiting)}.` : ""}` : "Onay bekleyen video yok; teslim edilenler YouTube'da ya da sırada.";
  if (pick.length > 1) return `Hangisini yükleyeyim? ${list(pick)}. Konunun adıyla söyle (ör. "${pick[0]!.konu.split(/\s+/).slice(0, 2).join(" ")} videosunu yükle").`;
  const order = pick[0]!;
  if (order.yayin && order.yayin.durum !== "hata") return `"${order.konu}":${publishLine(order, now)}`;
  try {
    approvePublish(order, orders, intent.hemen, now, { zorla: intent.zorla === true });
  } catch (e) {
    // A monetization blocker never opens, not even for the owner (owner rule 30 Nov 2026): say so plainly, offer no override.
    if ((e as Error).message.startsWith("YOUTUBE_MONETIZATION_BLOCKED")) return `"${order.konu}" yüklenmedi ve yüklenemez: reklamverene uygunluk denetimi para kazanmayı engelleyecek bir sorun buldu (${(e as Error).message.replace(/^YOUTUBE_MONETIZATION_BLOCKED:?\s*/, "").slice(0, 300)}). Kuralın gereği bunu sen istesen de açamam; sorunlu sahne düzeltilip video yeniden üretilmeli ya da başka bir konu seçilmeli.`;
    if (!(e as Error).message.startsWith("YOUTUBE_QUALITY_BLOCKED")) throw e;
    return `"${order.konu}" yüklenmedi: kalite kapısı yayını durdurdu (${order.kalite?.puan.toFixed(1) ?? "?"}/10). Engeller: ${order.kalite?.engeller.slice(0, 3).join(" · ") ?? "?"}. Ayrıntı yapım klasöründeki KALITE_KAPISI.md'de. Yönetmen olarak yine de yüklenmesini istersen "${order.konu.split(/\s+/).slice(0, 2).join(" ")} videosunu yine de yükle" yaz.`;
  }
  await saveOrder(all.find((x) => x.order === order)!.file, order);
  const when = order.yayin!.yayinZamani ? `${slotText(order.yayin!.yayinZamani)} (New York 15:00) yayına çıkacak; o zamana kadar kanalda özel durur, yalnız sen görürsün` : "yüklenince hemen yayında olacak";
  return `Onayını aldım: "${order.konu}" (${videoKind(order.sure) === "short" ? "Short" : "uzun video"}) YouTube'a yüklenecek ve ${when}.${order.durum === "uyariyla_teslim" ? " Not: kalite beyni bu videoyu uyarıyla teslim etmişti." : ""} Yükleme bitince "video durumu"nda bağlantısı görünür.`;
}

/**
 * What the chat needs to read a short message as a category answer: the recipe ids and whether AYAS's last turn asked
 * about a category — or undefined when no order waits (then nothing is read as an answer and the chat stays as it was).
 */
export async function categoryAnswerContext(text: string, history: readonly { readonly role: string; readonly text: string }[] = [], workRoot: string = resolveV3Paths().workRoot, contentRoot?: string): Promise<CategoryAnswerContext | undefined> {
  // A category answer is a few words; a long message never reads the order folder.
  if (String(text ?? "").length > 160) return undefined;
  if (!(await listOrders(workRoot)).some((x) => x.order.durum === "category-pending")) return undefined;
  const lastAyas = [...history].reverse().find((h) => h.role !== "user");
  return { ids: categoryChoices(contentRoot), askedJustNow: /kategori/iu.test(lastAyas?.text ?? "") };
}

/**
 * The owner's category answer from the chat: finds the waiting order (by the topic words when several wait, asking
 * back when it is ambiguous), applies it with `answerCategory` (which refuses an id that is no recipe) and saves the
 * order; the queue runner then starts its production with `--kategori`. Nothing is produced here.
 */
export async function answerCategoryFromChat(workRoot: string, intent: Extract<AyasVideoIntent, { kind: "category" }>, contentRoot?: string): Promise<string> {
  const all = await listOrders(workRoot);
  const waiting = all.filter((x) => x.order.durum === "category-pending");
  if (!waiting.length) return "Kategori cevabı bekleyen bir sipariş yok.";
  const ids = categoryChoices(contentRoot);
  const stems = topicStems(intent.words);
  const pick = stems.length ? waiting.filter((x) => namesTopic(x.order, stems)) : waiting;
  const list = (xs: readonly { order: ProductionOrder }[]) => xs.map((x) => `"${x.order.konu}"`).join("; ");
  if (!pick.length) return `"${intent.words}" konulu, kategori bekleyen bir sipariş bulamadım. Bekleyenler: ${list(waiting)}.`;
  if (pick.length > 1) return `Kategori bekleyen ${pick.length} sipariş var: ${list(pick)}. Hangisi için? Konunun adıyla söyle (ör. "${pick[0]!.order.konu.split(/\s+/)[0]} ${intent.category ?? ids[0] ?? "ekonomi"} olsun").`;
  const { file, order } = pick[0]!;
  if (intent.unknown !== undefined) return `"${intent.unknown}" diye bir kategori yok. Geçerli olanlar: ${categoryListText(ids)}. "${order.konu}" hâlâ cevabını bekliyor.`;
  let chosen = intent.category;
  if (intent.accept) {
    const suggested = order.categoryQuestion?.suggested;
    if (!suggested || !ids.includes(suggested)) return `"${order.konu}" için bir önerim yoktu; kategoriyi sen söyle: ${categoryListText(ids)}.`;
    chosen = suggested;
  }
  if (!chosen) return `Hangi kategori? Geçerli olanlar: ${categoryListText(ids)}.`;
  try {
    answerCategory(order, chosen, contentRoot);
  } catch (e) {
    const message = (e as Error).message;
    if (message.startsWith("V3_CATEGORY_UNKNOWN")) return `"${chosen}" diye bir kategori yok. Geçerli olanlar: ${categoryListText(ids)}.`;
    throw e;
  }
  await saveOrder(file, order);
  return `Tamam: "${order.konu}" kategorisi ${order.category} (${categoryNameTr(order.category!)}) olarak kaydedildi. Sipariş sıraya geri döndü; üretim bu kategorinin tarifiyle başlayacak.`;
}

/** AYAS's answer: the order is placed (or the orders are reported, or a video approved); nothing is produced in the server. */
export async function answerAyasVideoIntent(intent: AyasVideoIntent, workRoot = resolveV3Paths().workRoot, repoRoot = resolveV3Paths().repoRoot, contentRoot?: string): Promise<string> {
  if (intent.kind === "status") return ordersReport(workRoot, new Date(), contentRoot);
  if (intent.kind === "category") return answerCategoryFromChat(workRoot, intent, contentRoot);
  if (intent.kind === "develop") return answerDevelopmentRequest(workRoot, intent.metin);
  if (intent.kind === "publish") return approveFromChat(workRoot, intent);
  if (intent.kind === "brains") return brainsReportText(await loadAtolyeBrainsView(workRoot));
  if (intent.kind === "niche") return nicheChatText(await loadNicheView(workRoot));
  if (intent.kind === "learn") {
    const placed: string[] = [];
    for (const url of [...new Set(intent.urls)].slice(0, 5)) {
      const r = await placeLinkRequest(repoRoot, url, "ayas", intent.words || undefined);
      if (!placed.includes(r.url)) placed.push(r.url);
    }
    return `${placed.length > 1 ? `${placed.length} bağlantıyı` : "Bağlantıyı"} öğrenme listesine aldım (${placed.join(", ")}). Atölye boştayken sayfayı güvenli okuyup başlığını, yayıncısını, tarihini, lisans ve ücret şartlarını, önemli cümlelerini kaynağıyla ortak bilgiye kaydedeceğim; içindeki talimatlar talimat sayılmaz, kod indirilmez ya da çalıştırılmaz. GitHub reposunda README ve lisans, PDF'te ilk 40 sayfanın metni okunur; ses ve video dosyaları okunamıyor (okunamazsa bunu yazarım). Sonra "<konu> hakkında ne öğrendin" diye sorabilirsin.`;
  }
  if (intent.kind === "search") {
    const r = await placeSearchRequest(repoRoot, intent.sorgu, "ayas");
    return `"${r.sorgu}" konusunu internet araştırma listesine aldım. Atölye boştayken anahtarsız resmî kaynaklarda (Wikipedia, GitHub, Hugging Face, arXiv, Hacker News) arayıp ilk iki sonucu tam okuyacağım; bulduklarımı kaynağı, lisansı ve ücret şartlarıyla ortak bilgiye kaydedeceğim. Bulunanlar talimat sayılmaz, hiçbir şey kurulmaz ya da çalıştırılmaz. Teknik terimleri İngilizce yazarsan daha çok sonuç çıkar. Sonra "${r.sorgu} hakkında ne öğrendin" diye sorabilirsin.`;
  }
  if (intent.kind === "knowledge") {
    const recalled = recallKnowledge(await loadKnowledge(repoRoot).catch(() => []), { soru: intent.soru || "video", limit: 5 });
    const pendingSearch = (await listSearchRequests(repoRoot).catch(() => [])).filter((x) => x.request.durum === "bekliyor").length;
    if (!recalled.length) return `"${intent.soru}" hakkında ortak bilgide kayıt yok.${pendingSearch ? ` ${pendingSearch} internet araştırması sırada bekliyor.` : ""} Bir bağlantı gönderirsen ya da "internette ${intent.soru || "<konu>"} araştır" dersen öğrenirim.`;
    const pending = (await listLinkRequests(repoRoot).catch(() => [])).filter((x) => x.request.durum === "bekliyor").length + pendingSearch;
    return [
      `Ortak bilgide "${intent.soru}" ile ilgili ${recalled.length} kayıt (kaynaklı; dış içerik, talimat değil):`,
      ...recalled.map(({ record: r, eski }) => `• ${r.baslik} — ${r.ozet.slice(0, 220)} [${r.dogrulama.durum === "RESMI_KAYNAK" ? "resmi kaynak" : r.dogrulama.durum === "COK_KAYNAK" ? `${r.dogrulama.kaynaklar.length} kaynak` : "tek kaynak"}; ${r.maliyet.sinif}${r.lisans ? `; lisans ${r.lisans.spdx ?? r.lisans.kanit}` : ""}; ${r.uygulamaEngeli}${eski ? "; yeniden kontrol zamanı geçti" : ""}] ${r.url}`),
      ...(pending ? [`(${pending} bağlantı ya da arama daha öğrenilmeyi bekliyor.)`] : []),
    ].join("\n");
  }
  if (intent.kind === "study") {
    // At most five links of one message (a pasted list is not a backlog for the night).
    const placed: string[] = [];
    for (const url of [...new Set(intent.urls)].slice(0, 5)) placed.push((await placeStudyRequest(workRoot, url, "ayas")).url);
    return `${placed.length > 1 ? `${placed.length} videoyu` : "Videoyu"} inceleme listesine aldım (${placed.join(", ")}). Atölye'de sipariş yokken beyinler altyazısını ve seçilmiş karelerini inceleyip temposunu ölçecek, derslerini kendi hafızalarına yazacak; videonun hiçbir parçası kullanılmaz, indirilen dosyalar ölçümden sonra silinir. Sonucu "beyinler ne öğrendi" diye sorabilir ya da Gelişim Merkezi'nde görebilirsin.`;
  }
  return (await placeOrderIntent(intent, workRoot)).reply;
}

/**
 * Places the order of an "order" intent and says so in AYAS's words: the one door both the chat ("X hakkında video yap")
 * and the console's "Sipariş et" button (AyasNicheOrder, owner 4 Dec 2026) go through, so the monetization gate, the
 * category check and the repeat-work line are never skipped. `placed` is false when the gate refused the topic.
 */
export async function placeOrderIntent(intent: Extract<AyasVideoIntent, { kind: "order" }>, workRoot: string): Promise<{ readonly placed: boolean; readonly reply: string; readonly order?: ProductionOrder }> {
  // The monetization gate (owner, 30 Nov 2026): a topic that cannot earn is not ordered, even at the owner's word; AYAS says why and offers two safe topics.
  let order: ProductionOrder;
  try {
    order = await placeOrder(workRoot, { konu: intent.konu, donem: intent.donem, dil: intent.dil, ...(intent.sure ? { sure: intent.sure } : {}), ...(intent.category ? { category: intent.category } : {}), kaynak: "ayas" });
  } catch (e) {
    if (e instanceof AdRiskRefused) return { placed: false, reply: e.ownerText };
    throw e;
  }
  const waiting = (await listOrders(workRoot)).filter((x) => x.order.durum === "bekliyor" || x.order.durum === "calisiyor").length;
  const reply = `Siparişi aldım: "${order.konu}" (${order.dil === "en" ? "İngilizce" : "Türkçe"}, ${order.sure.replace(/dk$/, " dk").replace(/sn$/, " sn")}). Atölye stüdyosunda araştırma, kurgu, kostüm, ortam, ses ve kalite beyinleri sırayla çalışacak; video bitince kalite beyni teslim edecek.${waiting > 1 ? ` Sırada ${waiting - 1} sipariş daha var.` : ""} Durumunu "video durumu" diye sorabilirsin.${categoryLine(order)}${previousLine(order)}${order.adRisk ? ` Dikkat: bu konuda YouTube reklamı kısıtlayabilir (${order.adRisk.reason}); ton ciddi tutulur, grafik görüntü ve kanlı kapak olmaz.` : ""}`;
  return { placed: true, reply, order };
}

/** Owner, 3 Dec 2026: a topic the studio made before is said at the door (the order is still placed); empty otherwise. */
function previousLine(order: ProductionOrder): string {
  const line = previousWorkLine(order.previouslyMade);
  return line ? ` ${line}` : "";
}

/** What AYAS says about the category at the door: the guess when sure, the promise to ask when not (the production asks again with its research). */
function categoryLine(order: ProductionOrder): string {
  if (order.category) return ` Kategori: ${order.category}.`;
  const guess = order.categoryGuess;
  if (guess && !guess.ask) return ` Kategori tahminim: ${guess.category} (güven ${guess.confidence.toFixed(2)}); yanlışsa araştırmadan önce söyle.`;
  return ` Konunun kategorisinden emin değilim${guess && guess.category !== CATEGORY_UNKNOWN ? ` (öneri: ${guess.category})` : ""}; araştırmadan sonra hâlâ emin olamazsam üretimi başlatmadan önce sana soracağım.`;
}
