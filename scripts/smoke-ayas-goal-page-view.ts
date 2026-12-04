/**
 * AYAS smoke: a console page sends only the research findings the panel shows (GoalDevelopmentPageView). Owner, 4 Dec
 * 2026: "yavaş açılan sayfa sorununu gidersene" — 507 findings (1.18 MB) went to the phone with every page. Pure.
 * Run: npx tsx scripts/smoke-ayas-goal-page-view.ts
 */
import assert from "node:assert/strict";
import type { AyasGoalDevelopmentView } from "../src/lib/brain/autonomy/AyasGoalDevelopmentView";
import { goalDevelopmentForPage, PAGE_RESEARCH_FINDINGS } from "../src/lib/brain/ui/GoalDevelopmentPageView";

let scenarios = 0;
function scenario(name: string, fn: () => void) { fn(); scenarios++; console.log(`PASS: ${name}`); }
const view = (n: number) => ({ connected: true, goals: [], research: Array.from({ length: n }, (_, i) => ({ findingId: `f${i}` })) }) as unknown as AyasGoalDevelopmentView;

scenario("507 findings: the newest PAGE_RESEARCH_FINDINGS go to the page, with the full count for the heading", () => {
  const v = goalDevelopmentForPage(view(507));
  assert.equal(v.research.length, PAGE_RESEARCH_FINDINGS, "assert.equal(v.research.length, PAGE_RESEARCH_FINDINGS)");
  assert.equal(v.research[0]!.findingId, "f0", "the loader's newest-first order is kept");
  assert.equal(v.researchTotal, 507, "assert.equal(v.researchTotal, 507)");
  assert.equal(v.connected, true, "assert.equal(v.connected, true)");
});
scenario("a short list goes as it is, with no count of its own", () => {
  const base = view(5);
  assert.equal(goalDevelopmentForPage(base), base, "assert.equal(goalDevelopmentForPage(base), base)");
  assert.equal(goalDevelopmentForPage(view(PAGE_RESEARCH_FINDINGS)).researchTotal, undefined, "assert.equal(goalDevelopmentForPage(view(PAGE_RESEARCH_FINDINGS)).researchTotal, undefined)");
});
scenario("a disconnected view stays disconnected", () => {
  const v = goalDevelopmentForPage({ connected: false, goals: [], research: [], error: "x" });
  assert.equal(v.connected, false, "assert.equal(v.connected, false)");
});
console.log(`AYAS goal page view smoke: PASS (${scenarios} scenarios)`);
