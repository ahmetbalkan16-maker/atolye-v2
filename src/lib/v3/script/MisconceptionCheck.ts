import type { Episode } from "../episode/EpisodeTypes";
import type { SourceBank } from "./ScriptPrompts";
import { splitDirections } from "../tts/StageDirections";

/**
 * Common historical misconceptions check (Araştırma brain proposal, owner-approved 10 Dec 2026: "check scripts against
 * well-known historical tropes like the Roman vomitorium so scripts never accidentally repeat popular myths as fact").
 *
 * Pure, deterministic check run during the script repair loop (like SlopCheck and SatireCheck). A line only trips when
 * it repeats a well-known myth affirmatively:
 * - lines that explicitly debunk, negate or label the trope as a myth/legend ("was NOT a room for vomiting",
 *   "contrary to the myth", "sanılanın aksine", "efsane") pass cleanly;
 * - a character's or narrator's line marked `"rivayet": true` when citing a famous disputed quote (such as Marie
 *   Antoinette's "let them eat cake") passes cleanly;
 * - if the verified `SourceBank` itself contains a quote backing the exact wording, the bank wins.
 */

export const MISCONCEPTION_MAX_ASKS = 3;

const fold = (text: string) =>
  text
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'");

/** Words that show the line is debunking, negating or framing a trope as a myth rather than asserting it as fact. */
const DEBUNK_RE =
  /\b(?:not|never|no|none|neither|myth\w*|misconception\w*|legend\w*|false\w*|fictional|apocryphal|contrary to|despite popular|popular belief|invented later|19th[- ]century invention|victorian invention|wrongly|mistakenly|rumou?r\w*|wasn't|weren't|didn't|did not|never said|never wore|not short|average height|exit passage\w*|stadium exit\w*)\b|\b(?:degil\w*|hicbir zaman|asla|mit|miti|efsane\w*|yanilgi\w*|sanilanin aksine|yaygin inanisin aksine|uydurma\w*|yanlis bilin\w*|soylemedi|giymedi|yakilmadi|asilerek)\b/;

interface MisconceptionRule {
  readonly id: string;
  readonly label: string;
  readonly correction: string;
  readonly re: RegExp;
  /** True when `"rivayet": true` on the line is an acceptable hedge (e.g. famous attributed quotes). */
  readonly allowRivayet?: boolean;
}

const RULES: readonly MisconceptionRule[] = [
  {
    id: "roman-vomitorium",
    label: "Roman vomitorium myth",
    correction: "a Roman vomitorium was an amphitheatre/stadium exit passage for crowds, never a feast room for vomiting",
    re: /\bvomitori(?:um|a)\b[^.!?;]{0,80}\b(?:vomit\w*|throw\w* up|purg\w*|binge\w*|feast\w*|banquet\w*|eat\w*|kus\w*|ziyafet\w*|yemek\w*)\b|\b(?:vomit\w*|purg\w*|kus\w*)\b[^.!?;]{0,60}\bvomitori(?:um|a)\b/,
  },
  {
    id: "viking-horned-helmets",
    label: "Viking horned-helmet myth",
    correction: "historical Vikings did not wear horned helmets in battle (a 19th-century opera costume trope)",
    re: /\bviking\w*\b[^.!?;]{0,70}\b(?:horned helmet\w*|helmets? with horns|boynuzlu migfer\w*)\b|\b(?:horned helmet\w*|boynuzlu migfer\w*)\b[^.!?;]{0,70}\bviking\w*\b/,
  },
  {
    id: "napoleon-short",
    label: "Napoleon short-stature myth",
    correction: "Napoleon was about 5 ft 6–7 in (1.68–1.70 m), average or slightly above average for a Frenchman of his era; '5 ft 2 in' came from pre-metric French inches",
    re: /\bnapol(?:e|y)on\b[^.!?;]{0,65}\b(?:very short|unusually short|tiny man|little man|short stature|midget|dwarf|5\s*(?:foot|feet|ft|')\s*2\b|kisa boylu|cok kisa|cuce|ufak tefek)\b/,
  },
  {
    id: "marie-antoinette-cake",
    label: 'Marie Antoinette "let them eat cake" myth',
    correction: 'there is no reliable record that Marie Antoinette ever said "let them eat cake" (Rousseau wrote the phrase years before her reign); omit it, debunk it, or mark it "rivayet": true with an explicit hedge',
    re: /\bmarie[- ]antoinette\b[^.!?;]{0,80}\b(?:let them eat cake|eat brioche|pasta yesinler)\b|\b(?:let them eat cake|ekmek bulamiyorlarsa pasta yesinler)\b[^.!?;]{0,80}\bmarie[- ]antoinette\b/,
    allowRivayet: true,
  },
  {
    id: "medieval-flat-earth",
    label: "Medieval flat-Earth consensus myth",
    correction: "educated medieval Europeans, scholars and the Church knew the Earth was spherical (inherited from Greek astronomy)",
    re: /\b(?:medieval|middle ages|orta\s*cag\w*)\b[^.!?;]{0,80}\b(?:earth was flat|flat earth|believed in a flat earth|dunya(?:nin)? duz oldugu\w*|dunyayi duz san\w*)\b|\b(?:columbus|kolomb)\b[^.!?;]{0,70}\b(?:prove(?:d)? the earth was round|dunya(?:nin)? yuvarlak oldugunu kanitla\w*)\b/,
  },
  {
    id: "salem-burned-witches",
    label: "Salem witch-burning myth",
    correction: "no one was burned at the stake in the 1692 Salem witch trials (nineteen victims were hanged and Giles Corey was pressed with stones)",
    re: /\bsalem\b[^.!?;]{0,80}\b(?:burn(?:ed|t|ing) (?:witches |them |people |at the stake)|burned at the stake|stake\b[^.!?;]{0,25}\bburn\w*|kazikta yak\w*|diri diri yak\w*|cadilari yak\w*)\b/,
  },
  {
    id: "medieval-iron-maiden",
    label: "Medieval iron-maiden torture myth",
    correction: "the iron maiden was pieced together for 18th/19th-century exhibitions, not used as an authentic medieval torture device",
    re: /\b(?:medieval|middle ages|inquisition|orta\s*cag\w*|engizisyon)\b[^.!?;]{0,80}\b(?:iron maiden\w*|demir bakire)\b|\b(?:iron maiden\w*|demir bakire)\b[^.!?;]{0,80}\b(?:medieval torture|orta\s*cag iskence\w*)\b/,
  },
  {
    id: "einstein-failed-math",
    label: "Einstein failing school math myth",
    correction: "young Albert Einstein excelled at mathematics in school and mastered calculus early",
    re: /\beinstein\b[^.!?;]{0,65}\b(?:fail(?:ed|ing) (?:his )?(?:school )?math\w*|flunk(?:ed|ing) math\w*|bad at math\w*|matematikten kal\w*|matematik dersinden basarisiz)\b/,
  },
  {
    id: "great-wall-from-moon",
    label: "Great Wall visible from the Moon myth",
    correction: "the Great Wall of China is not visible to the naked eye from the Moon (and barely, if at all, from low Earth orbit without aid)",
    re: /\b(?:great wall(?: of china)?|cin seddi)\b[^.!?;]{0,80}\b(?:visible from the moon|seen from the moon|naked eye from (?:the moon|outer space|space)|ay'?dan (?:ciplak gozle )?gorul\w*|uzaydan ciplak gozle gorul\w*)\b/,
  },
];

export interface MisconceptionHit {
  readonly sahne: string;
  readonly satir: number;
  readonly id: string;
  readonly label: string;
  readonly correction: string;
  readonly phrase: string;
}

function bankBacksRule(bank: SourceBank | undefined, rule: MisconceptionRule): boolean {
  if (!bank) return false;
  const corpus = [...bank.olgular.map((o) => o.metin), ...(bank.alintilar ?? []).map((a) => a.alinti)].map(fold);
  return corpus.some((line) => rule.re.test(line) && !DEBUNK_RE.test(line));
}

/**
 * Every popular historical misconception repeated affirmatively in the episode's spoken lines (narrator and characters,
 * stage directions dropped). Lines that negate/debunk the myth pass cleanly.
 */
export function misconceptionHits(episode: unknown, bank?: SourceBank): MisconceptionHit[] {
  if (!episode || typeof episode !== "object" || !Array.isArray((episode as Episode).sahneler)) return [];
  const out: MisconceptionHit[] = [];
  for (const s of (episode as Episode).sahneler) {
    const id = s?.id ?? "?";
    const lines = Array.isArray(s?.satirlar) ? s.satirlar : [];
    lines.forEach((l, i) => {
      if (typeof l?.metin !== "string") return;
      const speech = splitDirections(l.metin).speech;
      if (!speech) return;
      const text = fold(speech);
      if (DEBUNK_RE.test(text)) return;
      for (const rule of RULES) {
        if (rule.allowRivayet && l.rivayet === true) continue;
        const m = rule.re.exec(text);
        if (!m) continue;
        if (bankBacksRule(bank, rule)) continue;
        out.push({
          sahne: id,
          satir: i,
          id: rule.id,
          label: rule.label,
          correction: rule.correction,
          phrase: m[0].trim(),
        });
      }
    });
  }
  return out;
}

/**
 * Repair asks sent back to the script writer when a draft repeats a common historical misconception as fact
 * (at most `MISCONCEPTION_MAX_ASKS`, one per distinct trope first).
 */
export function misconceptionProblems(episode: unknown, bank?: SourceBank): string[] {
  const hits = misconceptionHits(episode, bank);
  const picked: MisconceptionHit[] = [];
  const seen = new Set<string>();
  for (const h of hits) {
    if (picked.length >= MISCONCEPTION_MAX_ASKS) break;
    if (seen.has(h.id)) continue;
    seen.add(h.id);
    picked.push(h);
  }
  for (const h of hits) {
    if (picked.length >= MISCONCEPTION_MAX_ASKS) break;
    if (!picked.includes(h)) picked.push(h);
  }
  return picked.map(
    (h) =>
      `scene "${h.sahne}" line ${h.satir + 1} repeats a popular historical misconception ("${h.phrase}" — ${h.label}): ${h.correction}. Replace it with a verified fact from the source bank or explicitly debunk the myth — COMMON MISCONCEPTION`,
  );
}
