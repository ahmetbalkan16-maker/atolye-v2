/**
 * Units of the `scale` info card (plan 13, uzay and bilim: "the Moon against the Earth", "a cell against a grain of sand").
 * A scale card draws its items in proportion, so every item must reduce to one number in one base unit. Lengths from
 * nanometres to light years convert to metres; any other unit is accepted only when every item of the card uses that same
 * unit string (kilograms, years, ...), otherwise the proportions would be a lie.
 */

/** Length units a scale card knows, as metres per unit (lower-case keys; "µm"/"um" and "AU"/"au" are folded by `unitKey`). */
export const LENGTH_UNIT_METRES: Readonly<Record<string, number>> = {
  nm: 1e-9,
  um: 1e-6,
  mm: 1e-3,
  cm: 1e-2,
  m: 1,
  km: 1e3,
  au: 1.495978707e11,
  ly: 9.4607304725808e15,
};

/** The lookup key of a unit as written ("µm", "AU", "light-years" ...): lower-case, micro sign folded, a few spelled-out names. */
export function unitKey(unit: string): string {
  const k = unit.trim().toLowerCase().replace(/[µμ]/g, "u");
  const names: Readonly<Record<string, string>> = { "light-year": "ly", "light-years": "ly", "light year": "ly", "light years": "ly", "astronomical unit": "au", "astronomical units": "au", micron: "um", microns: "um", meter: "m", meters: "m", metre: "m", metres: "m", kilometer: "km", kilometers: "km", kilometre: "km", kilometres: "km", millimeter: "mm", millimeters: "mm", nanometer: "nm", nanometers: "nm", centimeter: "cm", centimeters: "cm" };
  return names[k] ?? k;
}

/** An item's size in metres when its unit is a known length unit; undefined otherwise. */
export function lengthInMetres(size: number, unit: string): number | undefined {
  const per = LENGTH_UNIT_METRES[unitKey(unit)];
  return per === undefined ? undefined : size * per;
}

/** Above this ratio of the largest to the smallest item a scale card draws on a log scale (plan 13: "log scale when ratio > 50"). */
export const SCALE_LOG_RATIO = 50;

/**
 * The comparable base numbers of a scale card's items, or why they cannot be compared. All known lengths → metres; else all
 * items must share one unit string and the base is the size itself.
 */
export function scaleBases(items: readonly { readonly size: number; readonly unit: string }[]): { readonly bases: readonly number[] } | { readonly problem: string } {
  const lengths = items.map((i) => lengthInMetres(i.size, i.unit));
  if (lengths.every((l): l is number => l !== undefined)) return { bases: lengths };
  const first = unitKey(items[0]?.unit ?? "");
  if (items.every((i) => unitKey(i.unit) === first)) return { bases: items.map((i) => i.size) };
  return { problem: "ölçek kartının maddeleri ya bilinen uzunluk birimlerinde (nm, µm, mm, cm, m, km, AU, ly) ya da hep aynı birimde olmalı" };
}

/** Whether a scale card's items span enough to need the log scale. */
export function scaleUsesLog(bases: readonly number[]): boolean {
  return Math.max(...bases) / Math.min(...bases) > SCALE_LOG_RATIO;
}
