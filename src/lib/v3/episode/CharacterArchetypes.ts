import type { V3Gesture } from "../render/RenderPlanTypes";

/**
 * Character personality archetypes for stick-figure staging and writer prompts (Mizah brain proposal,
 * 20261208T100351-mizah-210: "Define character archetypes for specific traits — distinguishing between intellectual and
 * detective traits to define character behavior").
 *
 * Optional and backward-compatible: when a script omits `arketip` (or gives an unknown value), `archetypeOf` infers one
 * only from clear trait words in `konusma_tarzi` / `rol` and otherwise returns `undefined`, leaving existing staging and
 * silent reactions untouched. Pure: no file, no model.
 */
export const CHARACTER_ARCHETYPES = ["entelektuel", "dedektif", "komutan", "kurnaz", "fevri", "pratik"] as const;
export type CharacterArchetype = (typeof CHARACTER_ARCHETYPES)[number];

/** Writer-facing trait notes so distinct archetypes talk and react differently on screen. */
export const ARCHETYPE_NOTES: Readonly<Record<CharacterArchetype, string>> = {
  entelektuel: "scholar/strategist: analytical, calm, explains causes and numbers, pauses to think rather than shout",
  dedektif: "investigator/skeptic: probing, asks pointed questions, tests alibis and contradictions, arms crossed until convinced",
  komutan: "commander/ruler: crisp orders, impatient with excuses, decisive posture",
  kurnaz: "schemer/conman: polite surface, sly understatement, calculates an angle in every line",
  fevri: "hothead/zealot: bold, impulsive, leaps to action or outrage before counting the cost",
  pratik: "everyman/witness: plain-spoken, dry, reacts to grand plans with practical common sense",
};

/** Default speaking gesture (when the line gave no `jest`) and silent-scene reaction cycle per archetype. */
export const ARCHETYPE_GESTURES: Readonly<Record<CharacterArchetype, { readonly speak: V3Gesture; readonly silent: readonly V3Gesture[] }>> = {
  entelektuel: { speak: "dusun", silent: ["dusun", "isaret_et", "kollari_kavustur"] },
  dedektif: { speak: "isaret_et", silent: ["kollari_kavustur", "isaret_et", "dusun"] },
  komutan: { speak: "isaret_et", silent: ["elleri_belde", "isaret_et", "kollari_kavustur"] },
  kurnaz: { speak: "konus", silent: ["dusun", "omuz_silk", "kollari_kavustur"] },
  fevri: { speak: "yumruk_kaldir", silent: ["elleri_belde", "yumruk_kaldir", "el_salla"] },
  pratik: { speak: "omuz_silk", silent: ["omuz_silk", "kollari_kavustur", "yuz_avucla"] },
};

const ARCHETYPE_ALIASES: Readonly<Record<string, CharacterArchetype>> = {
  entelektuel: "entelektuel",
  intellectual: "entelektuel",
  scholar: "entelektuel",
  bilgin: "entelektuel",
  dedektif: "dedektif",
  detective: "dedektif",
  investigator: "dedektif",
  skeptic: "dedektif",
  komutan: "komutan",
  commander: "komutan",
  kurnaz: "kurnaz",
  schemer: "kurnaz",
  fevri: "fevri",
  hothead: "fevri",
  pratik: "pratik",
  everyman: "pratik",
};

const BOTH_CUES: readonly (readonly [CharacterArchetype, RegExp])[] = [
  ["dedektif", /\b(detectiv\w*|investigat\w*|inquisit\w*|skeptic\w*|sceptic\w*|inspector|prosecutor|interrogat\w*)\b|dedektif|müfettiş|sorgucu|şüpheci|kuşkucu/i],
  ["entelektuel", /\b(intellect\w*|scholar\w*|philosoph\w*|scientis\w*|mathematic\w*|astronom\w*|professor|theorist|bookish|erudite)\b|entelektüel|bilgin|filozof|âlim|bilim insanı/i],
  ["kurnaz", /\b(schem\w*|cunning|con\s*man|conman|swindl\w*|manipulat\w*|trickster)\b|kurnaz|entrikac\w*|dolandırıc\w*/i],
  ["fevri", /\b(hot-?head\w*|impulsiv\w*|reckless|hot-?blooded)\b|fevri|tezcanlı/i],
];

const VOICE_ONLY_CUES: readonly (readonly [CharacterArchetype, RegExp])[] = [
  ["komutan", /\b(imperious|commanding|authoritativ\w*|barking)\b|buyurgan|otoriter/i],
  ["pratik", /\b(world-weary|pragmatic|everyman)\b|bıkkın/i],
];

export function archetypeOf(c: { readonly arketip?: string; readonly konusma_tarzi?: string; readonly rol?: string }): CharacterArchetype | undefined {
  const raw = c.arketip?.trim().toLowerCase().replace(/ü/g, "u");
  if (raw && raw in ARCHETYPE_ALIASES) return ARCHETYPE_ALIASES[raw];
  const voice = c.konusma_tarzi ?? "";
  const combined = `${voice} ${c.rol ?? ""}`;
  for (const [arch, re] of BOTH_CUES) if (re.test(combined)) return arch;
  for (const [arch, re] of VOICE_ONLY_CUES) if (re.test(voice)) return arch;
  return undefined;
}
