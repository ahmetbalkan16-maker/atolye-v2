import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { kategoriListesi, kategoriYukle } from "../research/CategorySelector";
import { allPresent, findHint, wordsOf } from "../research/TopicWords";
import { resolveV3Paths } from "../V3Paths";

/**
 * The monetization gate (owner, 30 Nov 2026: "Para kazanmayı engelleyecek paylaşımlar yapılmayacak; ben söylersem bile
 * AYAS bunu açıkça bana bildirecek ve başka konu isteyecek"; plan docs/v3/13, "Para kazanma güvenliği"). Deterministic,
 * no model, no network: the topic's words are matched against content/v3/ad-risk.json.
 *
 * It must stay free of anything that starts a process: the live AYAS server imports it through ProductionOrders.
 */
export type AdRiskLevel = "safe" | "limited" | "forbidden";

export interface AdRiskResult {
  readonly level: AdRiskLevel;
  /** Why, in the owner's words (Turkish); empty for a safe topic. */
  readonly reason: string;
  /** The rule's id in ad-risk.json. */
  readonly rule?: string;
  /** The words that matched. */
  readonly matched?: readonly string[];
}

interface RiskRule {
  readonly id: string;
  readonly reason: string;
  readonly hints?: readonly string[];
  readonly together?: readonly (readonly string[])[];
}

interface RiskData {
  readonly forbidden: readonly RiskRule[];
  readonly limited: readonly RiskRule[];
}

/** How much of the research text counts (titles and the lead, not a whole article that mentions a battle's dead). */
const RESEARCH_CHARS = 1500;

function loadRiskData(contentRoot: string): RiskData {
  const file = path.join(contentRoot, "ad-risk.json");
  // A missing list is an open gate: refuse, never treat the topic as safe.
  if (!existsSync(file)) throw new Error(`V3_AD_RISK_DATA: ${file} yok; para kazanma kapısı kelime listesi olmadan çalışmaz`);
  const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<RiskData>;
  if (!Array.isArray(raw.forbidden) || !Array.isArray(raw.limited)) throw new Error(`V3_AD_RISK_DATA: ${file} geçersiz (forbidden ve limited dizi olmalı)`);
  for (const r of [...raw.forbidden, ...raw.limited]) {
    if (!r.id || !r.reason || (!r.hints?.length && !r.together?.length)) throw new Error(`V3_AD_RISK_DATA: ${file}: "${r.id ?? "?"}" kuralı eksik (id, reason ve hints ya da together)`);
  }
  return raw as RiskData;
}

function ruleMatch(words: readonly string[], rule: RiskRule): readonly string[] | undefined {
  const hit = (rule.hints ?? []).filter((h) => findHint(words, h).length > 0);
  if (hit.length) return hit;
  const group = (rule.together ?? []).find((g) => allPresent(words, g));
  return group ? [...group] : undefined;
}

function firstRule(words: readonly string[], rules: readonly RiskRule[]): { readonly rule: RiskRule; readonly matched: readonly string[] } | undefined {
  for (const rule of rules) {
    const matched = ruleMatch(words, rule);
    if (matched) return { rule, matched };
  }
  return undefined;
}

/**
 * The advertiser-friendliness of a topic: "forbidden" (no ads whatever the context - the order is refused), "limited"
 * (limited ads - made, but said aloud) or "safe". The topic's own words decide; `researchText` (the topic resolution's
 * article titles and lead) can only raise a safe topic to "limited", never refuse it: an article's extract mentions
 * many things the video will not be about.
 */
export function adRisk(topic: string, researchText?: string, contentRoot: string = resolveV3Paths().contentRoot): AdRiskResult {
  const data = loadRiskData(contentRoot);
  const words = wordsOf(topic);
  const banned = firstRule(words, data.forbidden);
  if (banned) return { level: "forbidden", reason: banned.rule.reason, rule: banned.rule.id, matched: banned.matched };
  const limited = firstRule(words, data.limited);
  if (limited) return { level: "limited", reason: limited.rule.reason, rule: limited.rule.id, matched: limited.matched };
  if (researchText?.trim()) {
    const research = wordsOf(researchText.slice(0, RESEARCH_CHARS));
    const found = firstRule(research, data.forbidden) ?? firstRule(research, data.limited);
    if (found) return { level: "limited", reason: `araştırma metninde geçti: ${found.rule.reason}`, rule: found.rule.id, matched: found.matched };
  }
  return { level: "safe", reason: "" };
}

function hashOf(text: string): number {
  let h = 0;
  for (const c of wordsOf(text).join(" ")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * Two safe topics to offer in place of a refused one, taken from the recipes' own example topics (one from each of
 * two different categories, the pair varying with the refused topic). Every one passes the gate itself.
 */
export function safeTopicSuggestions(topic: string, contentRoot: string = resolveV3Paths().contentRoot, count = 2): readonly string[] {
  const ids = kategoriListesi(contentRoot);
  const seed = hashOf(topic);
  const out: string[] = [];
  for (let i = 0; i < ids.length && out.length < count; i++) {
    const id = ids[(seed + i) % ids.length]!;
    const candidates = kategoriYukle(contentRoot, id).ornekKonular.filter((k) => k.length >= 6 && adRisk(k, undefined, contentRoot).level === "safe");
    const pick = candidates[(seed >>> 3) % Math.max(1, candidates.length)];
    if (pick && !out.includes(pick)) out.push(pick);
  }
  return out;
}

/** The intake gate's refusal: the order is not created, even for the owner (no override). */
export class AdRiskRefused extends Error {
  readonly code = "V3_ORDER_AD_RISK";
  readonly risk: AdRiskResult;
  readonly suggestions: readonly string[];
  /** The owner-facing text (AYAS's reply), without the machine code. */
  readonly ownerText: string;

  constructor(topic: string, risk: AdRiskResult, suggestions: readonly string[]) {
    const ownerText = `"${topic}" siparişini açmadım: ${risk.reason}. Para kazanmayı engelleyecek video yapmıyorum; sen istesen de açılmaz. Bunun yerine başka bir konu söyle${suggestions.length ? `, örneğin ${suggestions.map((o) => `"${o}"`).join(" ya da ")}` : ""}.`;
    super(`V3_ORDER_AD_RISK: ${ownerText}`);
    this.name = "AdRiskRefused";
    this.risk = risk;
    this.suggestions = suggestions;
    this.ownerText = ownerText;
  }
}

/** Throws AdRiskRefused for a "forbidden" topic; returns the verdict otherwise (the caller keeps a "limited" one on the order). */
export function adGate(topic: string, researchText?: string, contentRoot: string = resolveV3Paths().contentRoot): AdRiskResult {
  const risk = adRisk(topic, researchText, contentRoot);
  if (risk.level === "forbidden") throw new AdRiskRefused(topic, risk, safeTopicSuggestions(topic, contentRoot));
  return risk;
}
