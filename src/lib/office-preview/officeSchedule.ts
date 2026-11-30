/**
 * Where a worker should be: at its desk or asleep in its bed. Pure, so the scene and a smoke suite agree.
 *
 * Owner 2026-11-30: "çalışanlar için gece olunca gidip orada uyusunlar, iş yokken". So a worker sleeps only when it is
 * night in the office's day/night cycle AND it has no live work; a worker with work stays at its desk all night, and by
 * day an idle worker keeps its ambient walks (lounge, meeting) instead of sleeping.
 */
export const DAY_CYCLE_SECONDS = 240;

const smoothstep = (value: number, min: number, max: number): number => {
  const t = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
};

/** Sun height over the building: 1 at noon, 0 at 06:00 and 18:00, −1 at midnight (the day/night cycle's own curve). */
export function sunElevation(hour: number): number {
  return Math.sin(((hour - 6) / 24) * Math.PI * 2);
}

/** How much of the light is daylight, 0 (night) to 1 (day); lamps, sky and the sleepers all follow this one curve. */
export function dayAmount(hour: number): number {
  return smoothstep(sunElevation(hour), -0.12, 0.3);
}

/** The night phase of the cycle: less than half daylight (about 17:40 to 06:20). */
export function isNightPhase(hour: number): boolean {
  return dayAmount(hour) < 0.5;
}

/** The hour shown after `seconds` of watching, from a start hour; a held hour (`?saat=`) never moves. */
export function officeHourAt(startHour: number, held: boolean, seconds: number): number {
  return held ? startHour : (startHour + (seconds / DAY_CYCLE_SECONDS) * 24) % 24;
}

/** The hour from a `?saat=` value (0–24, wrapped) or, without one, the viewer's own clock. */
export function startHourFrom(saat: string | null, date: Date): { hour: number; held: boolean } {
  const held = Number.parseFloat(saat ?? "");
  if (Number.isFinite(held)) return { hour: ((held % 24) + 24) % 24, held: true };
  return { hour: date.getHours() + date.getMinutes() / 60, held: false };
}

export type WorkerPlace = "desk" | "bed";

/** Worker states that mean live work (the sample flow's and the live council feed's). Anything else is idle. */
export function isBusyStatus(status: string | undefined): boolean {
  return status === "calisiyor" || status === "denetliyor" || status === "yonetiyor";
}

/**
 * Each worker goes to bed and wakes at its own time so the crew does not move in one file: bedtime between 19:00 and
 * 21:30, wake-up between 04:50 and 06:15 (both inside the night phase). `slot` is the worker's place in the crew order.
 */
export function bedtimeHour(slot: number): number {
  return 19 + (((slot * 13) % 21) / 20) * 2.5;
}
export function wakeHour(slot: number): number {
  return 4.8 + (((slot * 11) % 21) / 20) * 1.4;
}

/** True while this worker's own night lasts: from its bedtime through midnight to its wake-up. */
export function isBedtime(hour: number, slot: number): boolean {
  return hour >= bedtimeHour(slot) || hour < wakeHour(slot);
}

export interface PlaceInput {
  /** Hour of day (0–24) in the office's day/night cycle. */
  readonly hour: number;
  /** The worker's live or sample status; `undefined` (no record) counts as idle. */
  readonly status: string | undefined;
  /** The worker's place in the crew order (staggers bedtime). */
  readonly slot: number;
}

/** Bed when it is the worker's night and it has no work; desk otherwise. */
export function whereShouldWorkerBe({ hour, status, slot }: PlaceInput): WorkerPlace {
  if (isBusyStatus(status)) return "desk";
  return isBedtime(hour, slot) ? "bed" : "desk";
}
