import { detectAyasReportIntent, type AyasReportIntent } from "@/lib/brain/selfheal/BrainReportCenter";
import { detectAyasResearchStatusIntent, type AyasResearchStatusIntent } from "@/lib/brain/autonomy/AyasResearchStatusIntent";
import { isAyasDevelopmentStatusQuery } from "./model/AyasComplexityRouter";
import { detectAyasLiveInfoIntent, type AyasLiveInfoIntent, type AyasLiveInfoTurn } from "./liveinfo/AyasLiveInfoIntent";
import type { CategoryAnswerContext } from "@/lib/v3/orders/CategoryAnswer";
import { categoryAnswerContext, detectAyasVideoIntent, developmentRequestOf, type AyasVideoIntent } from "./AyasVideoOrder";

const GUIDED_REPAIR_TOKENS = new Set([
  "hata",
  "bug",
  "exception",
  "çalışmıyor",
  "çöktü",
  "düzelt",
]);

function isWithinOneEdit(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1) return false;
  let leftIndex = 0;
  let rightIndex = 0;
  let edits = 0;
  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      leftIndex += 1;
      rightIndex += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (left.length > right.length) leftIndex += 1;
    else if (right.length > left.length) rightIndex += 1;
    else {
      leftIndex += 1;
      rightIndex += 1;
    }
  }
  return edits + Number(leftIndex < left.length || rightIndex < right.length) <= 1;
}

/**
 * Token-aware guided-repair signal. Unicode letter/number runs are extracted
 * first, so Turkish casing is preserved correctly and ASCII `\b` semantics
 * cannot mistake the `bug` prefix in `Bugün` for the standalone word `bug`.
 */
export function isAyasGuidedRepairQuery(text: string): boolean {
  const tokens = String(text ?? "")
    .normalize("NFC")
    .toLocaleLowerCase("tr")
    .match(/[\p{L}\p{N}_]+/gu) ?? [];
  return tokens.some((token) =>
    GUIDED_REPAIR_TOKENS.has(token) ||
    (token.length >= 8 && [...GUIDED_REPAIR_TOKENS].some((known) => known.length >= 8 && isWithinOneEdit(token, known))),
  );
}

export type AyasPreReasoningIntent =
  | { readonly kind: "development-status" }
  | { readonly kind: "report-center"; readonly reportIntent: Exclude<AyasReportIntent, null> }
  | { readonly kind: "research-status"; readonly researchIntent: Exclude<AyasResearchStatusIntent, null> }
  | { readonly kind: "guided-repair" }
  | { readonly kind: "live-info"; readonly liveInfo: AyasLiveInfoIntent }
  | { readonly kind: "video"; readonly video: AyasVideoIntent }
  | { readonly kind: "reasoning" };

/**
 * Resolves only the route-level intents that can otherwise intercept one
 * another before the normal AYAS reasoning/tool pipeline. Specificity wins:
 * AYAS self-development status, then explicit Report Center requests, then
 * external research status (answered as in the askAyas Server Action), then a
 * repair symptom, then a weather or news question (answered from fixed public
 * sources). The normal reasoning path handles everything else. `history` (the
 * conversation's earlier turns, optional) is read only for a short weather
 * follow-up such as "Peki yarın?".
 */
export function resolveAyasPreReasoningIntent(text: string, history: readonly AyasLiveInfoTurn[] = [], categoryContext?: CategoryAnswerContext): AyasPreReasoningIntent {
  // An explicit development request ("Geliştirme isteği: …", owner decision 2026-11-10) goes first: its own words often
  // carry "kendini", "öneri", "onay" or "hata", which the status, report and repair intents below would take.
  const request = developmentRequestOf(text);
  if (request !== undefined) return { kind: "video", video: { kind: "develop", metin: request } };
  // The owner's short answer to a waiting category question ("ekonomi", "evet önerdiğin olsun") also goes before the
  // status and report intents: "onay", "öneri" and "kategori" are their words too. Only read while an order waits.
  const categoryAnswer = categoryContext ? detectAyasVideoIntent(text, categoryContext) : null;
  if (categoryAnswer?.kind === "category") return { kind: "video", video: categoryAnswer };
  if (isAyasDevelopmentStatusQuery(text)) return { kind: "development-status" };
  // Atölye's brains ("kurul raporu ver") and a video to study name their own subject, so they go before the self-healing
  // report center's general "rapor ver"; every other video intent keeps its place below.
  const studio = detectAyasVideoIntent(text);
  if (studio?.kind === "brains" || studio?.kind === "study" || studio?.kind === "learn" || studio?.kind === "knowledge" || studio?.kind === "search" || studio?.kind === "niche") return { kind: "video", video: studio };
  const reportIntent = detectAyasReportIntent(text);
  if (reportIntent) return { kind: "report-center", reportIntent };
  const researchIntent = detectAyasResearchStatusIntent(text);
  if (researchIntent) return { kind: "research-status", researchIntent };
  // "X hakkında video yap" / "video durumu": a production order for Atölye V3 (needs a video word and a making verb).
  const video = detectAyasVideoIntent(text);
  if (video) return { kind: "video", video };
  if (isAyasGuidedRepairQuery(text)) return { kind: "guided-repair" };
  const liveInfo = detectAyasLiveInfoIntent(text, history);
  if (liveInfo) return { kind: "live-info", liveInfo };
  return { kind: "reasoning" };
}

/**
 * The same resolution with the waiting category question looked up first (the chat routes call this one): while an
 * order waits for its category, a short answer in the chat is taken as the answer; otherwise nothing changes.
 * A lookup failure is logged and the chat goes on without the category reading (a chat turn must not fail on it).
 */
export async function resolveAyasPreReasoningIntentWithOrders(text: string, history: readonly AyasLiveInfoTurn[] = [], workRoot?: string, contentRoot?: string): Promise<AyasPreReasoningIntent> {
  let context: CategoryAnswerContext | undefined;
  try {
    context = await categoryAnswerContext(text, history, workRoot, contentRoot);
  } catch (e) {
    console.error(`AYAS category question lookup failed: ${(e as Error).message}`);
  }
  return resolveAyasPreReasoningIntent(text, history, context);
}
