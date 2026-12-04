/**
 * The shapes of the niche analyst's daily report (owner, 4 Dec 2026: "Niş yapay zekâ istiyorum: güncel günlük rapor
 * verecek; üstüne tıklayınca şu anda en çok hangi videolar izleniyor, biz nasıl video yapalım, hangi konuda yapalım").
 *
 * Types only, no import at all: the live AYAS server reads the report through `NicheReportStore`, which must not pull
 * in anything that starts a process, so the shapes live apart from the analyst (`NicheAnalyst`, which re-exports them).
 */

/** One YouTube video seen in a category search; every number comes from the API, nothing is estimated. */
export interface NicheVideo {
  readonly id: string;
  readonly title: string;
  readonly channel: string;
  /** ISO time the video went public. */
  readonly publishedAt: string;
  readonly views: number;
  readonly likes?: number;
  readonly comments?: number;
  readonly durationS: number;
  /** At most `SHORT_MAX_S` seconds long. */
  readonly isShort: boolean;
  /** Views divided by the hours since publication (at least one hour), the ranking the report is sorted by. */
  readonly viewsPerHour: number;
}

/** Measured facts of one category's top videos (counts and medians of the data, never a guess). */
export interface NichePatterns {
  /** How many videos the facts were counted on. */
  readonly sample: number;
  readonly shorts: number;
  readonly longs: number;
  /** Titles starting with Why / How / What, in total and per word. */
  readonly questionTitles: number;
  readonly questionWords: { readonly why: number; readonly how: number; readonly what: number };
  /** Median length in seconds of the Shorts and of the long videos; absent when there are none. */
  readonly medianShortDurationS?: number;
  readonly medianLongDurationS?: number;
  readonly medianViewsPerHour: number;
  /** Titles carrying a number (a year, a count). */
  readonly numberTitles: number;
  /** Numbers that stand in at least two titles, most common first. */
  readonly commonNumbers: readonly { readonly value: string; readonly count: number }[];
  /** Words (4+ letters, no stop words) that stand in at least two titles, most common first. */
  readonly commonWords: readonly { readonly word: string; readonly count: number }[];
}

export type NicheFormat = "short" | "long";

/** One topic the studio could make, written by the local model and checked by `parseNicheIdeas`. */
export interface NicheIdea {
  readonly topic: string;
  readonly why: string;
  readonly format: NicheFormat;
  readonly titleExample: string;
  /** Set only for a topic the monetization gate marks "limited" (limited ads: made, but said aloud). */
  readonly risk?: "limited";
  /** The gate's reason (Turkish) for a "limited" idea. */
  readonly riskReason?: string;
}

export interface NicheCategory {
  /** A recipe id (tarih-savas, tarih-olay, ekonomi, siyaset, bilim, uzay). */
  readonly categoryId: string;
  /** At most ten, most views per hour first. */
  readonly top: readonly NicheVideo[];
  readonly patterns: NichePatterns;
  /** At most four; empty when the card was warm, the model failed or nothing passed the checks (see `notes`). */
  readonly ideas: readonly NicheIdea[];
}

/** The daily report. `skipped` is a Turkish sentence naming why there is no data; `notes` are Turkish lines about what was left out. */
export interface NicheReport {
  /** The local day the report is for (YYYY-MM-DD, the machine's clock). */
  readonly date: string;
  readonly generatedAt: string;
  readonly categories: readonly NicheCategory[];
  /** What the channel analyst found about the owner's own videos, when its report exists. */
  readonly ownChannel?: readonly string[];
  readonly skipped?: string;
  readonly notes?: readonly string[];
  /** YouTube Data API quota units this report cost (search.list 100, videos.list 1). */
  readonly quotaUnits?: number;
}
