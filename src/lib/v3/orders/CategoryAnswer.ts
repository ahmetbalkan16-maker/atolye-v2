import { editDistance } from "../research/CategorySelector";
import { foldTurkish } from "../research/TopicWords";
import type { ProductionOrder } from "./ProductionOrders";

/**
 * The chat side of the category question (owner decision 2026-12-03: "AYAS sohbetinden cevaplayabileyim", from the
 * phone, where the CLI is out of reach): the pure parts — the Turkish names, the question text and the reading of the
 * owner's answer. Nothing here touches a file; AyasVideoOrder applies the answer with `answerCategory`.
 */

/** The owner's words for the recipe ids; a recipe added later without an entry here is shown by its id. */
export const CATEGORY_NAMES_TR: Readonly<Record<string, string>> = {
  "tarih-savas": "Tarih: savaş",
  "tarih-olay": "Tarih: olay (kişi, soygun, keşif)",
  ekonomi: "Ekonomi",
  siyaset: "Siyaset",
  bilim: "Bilim",
  uzay: "Uzay",
  icatlar: "İcatlar",
};

export function categoryNameTr(id: string): string {
  return CATEGORY_NAMES_TR[id] ?? id;
}

/** "ekonomi (Ekonomi), tarih-savas (Tarih: savaş), …" */
export function categoryListText(ids: readonly string[]): string {
  return ids.map((id) => `${id} (${categoryNameTr(id)})`).join(", ");
}

const withName = (id: string) => `${id} (${categoryNameTr(id)})`;

/**
 * A waiting order's question in the owner's words, with how to answer it in the chat. The suggestion and runner-up are
 * shown only when they name a recipe in `ids`.
 */
export function categoryChatQuestion(order: ProductionOrder, ids: readonly string[], several = false): string {
  const q = order.categoryQuestion;
  const head = `"${order.konu}" (${order.sure.replace(/dk$/, " dk").replace(/sn$/, " sn")}) kategori cevabı bekliyor.`;
  if (!q) return `${head} Kategori sorusu kayıtlı değil; yine de bir kategori söyleyebilirsin: ${categoryListText(ids)}.`;
  const suggested = q.suggested && ids.includes(q.suggested) ? q.suggested : undefined;
  const runnerUp = q.runnerUp && ids.includes(q.runnerUp) ? q.runnerUp : undefined;
  const suggestion = suggested ? `Önerim: ${withName(suggested)}${runnerUp ? `, ikinci aday: ${withName(runnerUp)}` : ""}.` : "Hiçbir kategoriye uymadı, öneri yok.";
  const example = suggested ?? ids[0] ?? "ekonomi";
  const topicWord = order.konu.split(/\s+/)[0] ?? order.konu;
  return `${head} Neden: ${q.reason.slice(0, 220)} ${suggestion} Kategoriler: ${categoryListText(ids)}. Cevap için kategori adını yaz (ör. "${example}")${suggested ? ` ya da önerimi kabul etmek için "evet önerdiğin olsun" de` : ""}${several ? `; birden çok sipariş beklediği için konuyu da söyle (ör. "${topicWord} ${example} olsun")` : ""}.`;
}

/** What the chat knows when it reads a message: the recipe ids and whether AYAS's last turn asked about a category. */
export interface CategoryAnswerContext {
  readonly ids: readonly string[];
  readonly askedJustNow: boolean;
}

/** The reading of the owner's answer. `words` are the folded topic words that name the order ("lale"). */
export interface CategoryAnswer {
  readonly words: string;
  /** A recipe id the owner named. */
  readonly category?: string;
  /** Something the owner offered as a category that is no recipe (said back with the list). */
  readonly unknown?: string;
  /** "evet önerdiğin olsun": take the order's own suggestion. */
  readonly accept?: boolean;
}

const MAX_ANSWER_CHARS = 160;
const MAX_TOPIC_WORDS = 6;
// Words that make the sentence another request (an order, a question), never a category answer.
const NOT_ANSWER = new Set(["hakkinda", "ilgili", "konulu", "uzerine", "anlatan", "yap", "hazirla", "uret", "olustur", "yukle", "yayinla"]);
const FILLER = new Set(["olsun", "olabilir", "kalsin", "olsa", "olarak", "ver", "sec", "secelim", "lutfen", "ayas", "icin", "su", "bu", "o", "bence", "ise", "da", "de"]);
const YES = new Set(["evet", "tamam", "olur", "aynen", "onayliyorum", "kabul", "peki"]);
const VIDEO_WORD = /^(?:video|siparis|belgesel|short|shorts?)\w*$/;
const SUGGESTION_WORD = /^(?:onerdigin\w*|onerin\w*|oneri\w*|dedigin\w*)$/;

interface Alias {
  readonly id: string;
  readonly phrase: string;
}

/** The ways an owner names a recipe: its id (with or without the hyphen), its Turkish name, and a unique tail word ("savaş"). */
function aliasesOf(ids: readonly string[]): readonly Alias[] {
  const out: Alias[] = [];
  const tails = new Map<string, string[]>();
  for (const id of ids) {
    const segments = id.split("-");
    if (segments.length > 1) for (const s of segments.slice(1)) tails.set(s, [...(tails.get(s) ?? []), id]);
    out.push({ id, phrase: foldTurkish(id.replace(/-/g, " ")) });
    const name = foldTurkish(categoryNameTr(id)).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
    if (name && name !== foldTurkish(id)) out.push({ id, phrase: name.split(" ").slice(0, 2).join(" ") });
  }
  for (const [tail, owners] of tails) if (owners.length === 1 && tail.length >= 4) out.push({ id: owners[0]!, phrase: tail });
  return out;
}

function tokenIs(token: string, alias: string): boolean {
  // "ekonomiye", "bilime", "uzaya", "siyasete": the alias plus a short Turkish case ending.
  return token === alias || (alias.length >= 4 && token.startsWith(alias) && token.length <= alias.length + 4);
}

function matchAt(tokens: readonly string[], i: number, aliases: readonly Alias[]): { readonly id: string; readonly len: number } | undefined {
  for (const a of aliases) {
    const parts = a.phrase.split(" ");
    if (parts.length === 2 && tokens[i] === parts[0] && tokens[i + 1] !== undefined && tokenIs(tokens[i + 1]!, parts[1]!)) return { id: a.id, len: 2 };
  }
  for (const a of aliases) if (!a.phrase.includes(" ") && tokenIs(tokens[i]!, a.phrase)) return { id: a.id, len: 1 };
  return undefined;
}

/**
 * Reads a short chat message as the answer to a waiting category question, or null when it is anything else (a
 * question, an order, long talk). It is called only while an order waits (the caller passes the context), so a plain
 * "ekonomi" elsewhere stays a conversation. Never invents an id: `category` is always one of `ctx.ids`; a word that is
 * no recipe comes back as `unknown` only after the word "kategori" or as a near-miss typo of a recipe id.
 */
export function parseCategoryAnswer(text: string, ctx: CategoryAnswerContext): CategoryAnswer | null {
  const raw = String(text ?? "").normalize("NFC").trim();
  if (!raw || raw.length > MAX_ANSWER_CHARS || raw.includes("?") || /https?:\/\//u.test(raw)) return null;
  const tokens = foldTurkish(raw).split(/[^a-z0-9]+/).filter(Boolean);
  if (!tokens.length || tokens.some((t) => NOT_ANSWER.has(t))) return null;
  const isKategori = (t: string) => t.startsWith("kategori");
  const isNoise = (t: string) => FILLER.has(t) || YES.has(t) || isKategori(t) || SUGGESTION_WORD.test(t) || VIDEO_WORD.test(t);
  const hasKategori = tokens.some(isKategori);
  const hasOlsun = tokens.some((t) => t === "olsun" || t === "olabilir" || t === "kalsin" || t === "olsa");
  const aliases = aliasesOf(ctx.ids);

  let at = -1;
  let found: { readonly id: string; readonly len: number } | undefined;
  for (let i = 0; i < tokens.length && !found; i++) {
    if (isNoise(tokens[i]!)) continue;
    found = matchAt(tokens, i, aliases);
    if (found) at = i;
  }
  const topic = (ts: readonly string[]) => ts.filter((t) => !isNoise(t));

  if (found) {
    const before = topic(tokens.slice(0, at));
    // Anything after the category that is not a filler makes it a longer sentence ("ekonomi dersi"), not an answer.
    if (topic(tokens.slice(at + found.len)).length) return null;
    if (before.length > MAX_TOPIC_WORDS || (before.length && !hasKategori && !hasOlsun)) return null;
    return { words: before.join(" "), category: found.id };
  }

  const suggestionWord = tokens.some((t) => SUGGESTION_WORD.test(t));
  const yes = tokens.some((t) => YES.has(t));
  const rest = topic(tokens);
  // "evet önerdiğin olsun"; a bare "evet" only right after AYAS asked, or it could answer anything.
  if (suggestionWord && (yes || hasOlsun || hasKategori || rest.length === 0)) return rest.length > MAX_TOPIC_WORDS ? null : { words: rest.join(" "), accept: true };
  if (yes && ctx.askedJustNow && rest.length <= MAX_TOPIC_WORDS && tokens.length <= 5) return { words: rest.join(" "), accept: true };

  if (hasKategori) {
    // "kategori ekonmi olsun" / "ekonmi kategorisi": the word next to "kategori" is what the owner offered.
    const k = tokens.findIndex(isKategori);
    const after = topic(tokens.slice(k + 1));
    const before = topic(tokens.slice(0, k));
    const offered = after[0] ?? before.at(-1);
    if (!offered) return null;
    const words = (after.length ? before : before.slice(0, -1)).slice(0, MAX_TOPIC_WORDS).join(" ");
    return { words, unknown: offered };
  }
  // A single typo of a recipe id ("ekonmi") is a refused answer, not chat.
  if (rest.length === 1 && rest[0]!.length >= 4 && ctx.ids.some((id) => !id.includes("-") && editDistance(id, rest[0]!) <= 2)) return { words: "", unknown: rest[0]! };
  return null;
}
