import type { AyasGoalDevelopmentView } from "@/lib/brain/autonomy/AyasGoalDevelopmentView";

/**
 * The goal/research view as a page sends it to the browser (owner, 4 Dec 2026: "yavaş açılan sayfa sorununu gidersene").
 * Every console page — the homepage too — serialized all external-research findings into its HTML and RSC payload: 507
 * findings, 1.18 MB, roughly 2.4 MB on the wire through the phone tunnel, while the panel shows only the newest
 * PAGE_RESEARCH_FINDINGS ("Bugün Neler Araştırıldı?" slices them). The page now sends those and the total count. Pure.
 */
export const PAGE_RESEARCH_FINDINGS = 20;

export type AyasGoalDevelopmentPageView = AyasGoalDevelopmentView & {
  /** How many findings the store holds when `research` was cut to the newest ones. */
  readonly researchTotal?: number;
};

/** The newest findings only (the loader sorts newest first), with the full count kept for the heading. */
export function goalDevelopmentForPage(view: AyasGoalDevelopmentView): AyasGoalDevelopmentPageView {
  if (view.research.length <= PAGE_RESEARCH_FINDINGS) return view;
  return { ...view, research: view.research.slice(0, PAGE_RESEARCH_FINDINGS), researchTotal: view.research.length };
}
