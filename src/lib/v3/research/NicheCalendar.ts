import { HISTORY_CATEGORIES, slotText, upcomingShortSlots } from "../publish/PublishCalendar";
import type { NicheIdea, NicheReport } from "./NicheTypes";

/**
 * The niche analyst's ideas laid on the publishing calendar (owner, 7 Dec 2026: "niş beyni bizim takvime uysun, o günler
 * bize konu önersin, yapacağımız takvime göre"): the next Short slots — Tuesday and Saturday history, Thursday a general
 * topic (two history and one general a week) — each with one Short idea from the report. Long videos are paused, so only
 * Short ideas are placed. Pure: the report and the clock in, the plan out (the AYAS console and chat read it).
 */

/** What a slot asks for: history (Tue, Sat) or a general topic (Thu). */
export type NicheSlotKind = "tarih" | "genel";

export interface NicheSlotPick {
  /** The slot's ISO time (15:00 New York). */
  readonly at: string;
  /** The slot in the owner's words ("8 Aralık Salı 23:00"). */
  readonly when: string;
  readonly kind: NicheSlotKind;
  /** The idea's category and the idea; absent when the report has no Short idea of that kind left. */
  readonly categoryId?: string;
  readonly idea?: NicheIdea;
}

/** How many slots ahead the plan looks: one week of Shorts. */
export const NICHE_PLAN_SLOTS = 3;

/**
 * One Short idea per upcoming free slot (`taken`: the slots approved or scheduled videos already hold). A history slot takes an idea of a history category, a Thursday one of any other
 * category; categories are tried in the order of their most watched video (views per hour), a topic is never placed
 * twice, and two slots of a kind take different categories while another still has an idea.
 */
export function nicheCalendarPicks(report: Pick<NicheReport, "categories">, now: Date, count = NICHE_PLAN_SLOTS, taken: readonly string[] = []): NicheSlotPick[] {
  const ranked = [...report.categories].sort((a, b) => (b.top[0]?.viewsPerHour ?? 0) - (a.top[0]?.viewsPerHour ?? 0));
  const usedTopics = new Set<string>();
  const usedCategories = new Set<string>();
  return upcomingShortSlots(now, count, taken).map((slot) => {
    const kind: NicheSlotKind = slot.historyOnly ? "tarih" : "genel";
    const pool = ranked.filter((c) => HISTORY_CATEGORIES.has(c.categoryId) === (kind === "tarih"));
    const open = (fresh: boolean) =>
      pool.flatMap((c) => (fresh && usedCategories.has(c.categoryId) ? [] : c.ideas.filter((i) => i.format === "short" && !usedTopics.has(i.topic)).map((idea) => ({ categoryId: c.categoryId, idea }))));
    const pick = open(true)[0] ?? open(false)[0];
    if (pick) {
      usedTopics.add(pick.idea.topic);
      usedCategories.add(pick.categoryId);
    }
    return { at: slot.at, when: slotText(slot.at), kind, ...(pick ? { categoryId: pick.categoryId, idea: pick.idea } : {}) };
  });
}
