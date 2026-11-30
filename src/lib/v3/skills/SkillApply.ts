import type { BrainId } from "../council/Council";
import { forgetSource, remember } from "../council/ExperienceMemory";
import type { SkillMeta } from "./SkillValidator";

/**
 * Puts an approved skill to work in the V3 brains and takes it out again (Beceri agent, owner-approved design 30 Nov
 * 2026). Process side only — it writes the brains' experience memory, so the live AYAS server must never import it
 * (SkillStore, which it may read, does not). Each rule becomes one lesson (`tur: "ders"`) of every brain the skill
 * names, filed under the source `beceri:<id>`: the brains already read lessons into their prompts, and `forgetSource`
 * is the whole rollback. The developer brain is not a memory brain: it gets a skill through the development jobs
 * (DevSkills, DevQueue.beceriSection).
 */
export const BRAIN_IDS: readonly BrainId[] = ["arastirma", "kurgu", "mizah", "kostum", "ortam", "ses", "kalite", "onarim", "sef"];

/** The memory source name of a skill's lessons. */
export const skillSource = (id: string): string => `beceri:${id}`;

const isBrain = (b: string): b is BrainId => (BRAIN_IDS as readonly string[]).includes(b);

/** The memory brains a skill's rules go to. */
export const memoryBrains = (meta: Pick<SkillMeta, "beyinler">): BrainId[] => [...new Set(meta.beyinler.filter(isBrain))];

/**
 * Writes the skill's rules into its brains' memory. Any earlier lessons of the same skill go first, so applying twice
 * never piles the same advice up. Returns how many lessons were written.
 */
export async function applySkill(workRoot: string, meta: Pick<SkillMeta, "id" | "konu" | "tetikler" | "beyinler" | "kurallar">): Promise<number> {
  await rollbackSkill(workRoot, meta);
  let n = 0;
  for (const beyin of memoryBrains(meta)) {
    for (const metin of meta.kurallar) {
      await remember(workRoot, { bolum: skillSource(meta.id), beyin, tur: "ders", konu: `${meta.konu} ${meta.tetikler.join(" ")}`, metin });
      n++;
    }
  }
  return n;
}

/** Takes every lesson of the skill out of every brain's memory (all brains, whatever the meta says now). Returns how many went. */
export async function rollbackSkill(workRoot: string, meta: Pick<SkillMeta, "id">): Promise<number> {
  let n = 0;
  for (const beyin of BRAIN_IDS) n += await forgetSource(workRoot, beyin, skillSource(meta.id));
  return n;
}
