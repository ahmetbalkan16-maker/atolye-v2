import { LOUNGE_SEATS, MEETING_SEATS } from "./officeLayout";

/**
 * Where a worker should be: at its desk, in a meeting, resting in a lounge or asleep in its bed. Pure, so the scene and a
 * smoke suite agree.
 *
 * Owner 2026-11-30: "çalışanlar için gece olunca gidip orada uyusunlar, iş yokken". So a worker sleeps only when it is
 * night in the office's day/night cycle AND it has no live work; a worker with work stays at its desk all night.
 * Owner 2026-12-04: "oradaki yapay zekalar sadece uyumaya gitmesin: toplantı yapsın, dinlensin ve uyusun". So an idle
 * crew's day is: desks from waking, a morning meeting, desks (with the scene's short ambient walks), an evening meeting,
 * rest in the lounges until each one's own bedtime, then bed.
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

export type WorkerPlace = "desk" | "meeting" | "lounge" | "bed";

/** Worker states that mean live work (the sample flow's and the live council feed's). Anything else is idle. */
export function isBusyStatus(status: string | undefined): boolean {
  return status === "calisiyor" || status === "denetliyor" || status === "yonetiyor";
}

/** The idle crew's two meetings and the start of the evening rest (hours of the office clock). */
export const MORNING_MEETING = { from: 9, to: 9.75 } as const;
export const EVENING_MEETING = { from: 17.5, to: 19 } as const;
export const REST_FROM = 19;

/** Which meeting the clock is in: the morning one, the evening one, or none. */
export function meetingAt(hour: number): "morning" | "evening" | null {
  if (hour >= MORNING_MEETING.from && hour < MORNING_MEETING.to) return "morning";
  if (hour >= EVENING_MEETING.from && hour < EVENING_MEETING.to) return "evening";
  return null;
}

/**
 * Each worker goes to bed and wakes at its own time so the crew does not move in one file: bedtime between 21:30 and
 * 23:00 (after the evening rest), wake-up between 04:50 and 06:15 (both inside the night phase). `slot` is the worker's
 * place in the crew order; the bedtime step is coprime to 22 so a crew of up to 22 never shares one.
 */
export function bedtimeHour(slot: number): number {
  return 21.5 + (((slot * 13) % 22) / 21) * 1.5;
}
export function wakeHour(slot: number): number {
  return 4.8 + (((slot * 11) % 21) / 20) * 1.4;
}

/** True while this worker's own night lasts: from its bedtime through midnight to its wake-up. */
export function isBedtime(hour: number, slot: number): boolean {
  return hour >= bedtimeHour(slot) || hour < wakeHour(slot);
}

export interface CrewMember {
  /** The worker's place in the crew order. */
  readonly slot: number;
  /** The worker's live or sample status; `undefined` (no record) counts as idle. */
  readonly status: string | undefined;
}

export interface PlaceAssignment {
  readonly place: WorkerPlace;
  /** The meeting seat (index into `MEETING_SEATS`) or lounge seat (index into `LOUNGE_SEATS`) of a meeting/lounge place. */
  readonly seat?: number;
}

/**
 * The place of every worker at one hour, by slot. A busy worker (live work) is always at its desk. An idle one:
 * - sleeps from its bedtime to its wake-up;
 * - in a meeting window (09:00-09:45, 17:30-19:00) joins the meeting when a seat is left: the idle crew in slot order take
 *   the seats in order, the rest stay at their desks;
 * - from 19:00 to its bedtime rests in a lounge on the seat of its own slot (a slot beyond the lounge seats stays at its
 *   desk). The seat follows the slot, not the queue, so a sleeper leaving never moves the others;
 * - otherwise sits at its desk.
 * Seats are never shared: every seat index is given to at most one worker.
 */
export function planCrewPlaces(hour: number, crew: readonly CrewMember[]): Map<number, PlaceAssignment> {
  const plan = new Map<number, PlaceAssignment>();
  const meeting = meetingAt(hour);
  const idle: number[] = [];
  for (const member of crew) {
    if (plan.has(member.slot)) continue;
    if (isBusyStatus(member.status)) plan.set(member.slot, { place: "desk" });
    else if (isBedtime(hour, member.slot)) plan.set(member.slot, { place: "bed" });
    else { plan.set(member.slot, { place: "desk" }); idle.push(member.slot); }
  }
  if (meeting) {
    idle.sort((a, b) => a - b).slice(0, MEETING_SEATS.length).forEach((slot, rank) => plan.set(slot, { place: "meeting", seat: rank }));
  } else if (hour >= REST_FROM) {
    for (const slot of idle) if (slot >= 0 && slot < LOUNGE_SEATS.length) plan.set(slot, { place: "lounge", seat: slot });
  }
  return plan;
}

export interface PlaceInput {
  /** Hour of day (0–24) in the office's day/night cycle. */
  readonly hour: number;
  /** The worker's live or sample status; `undefined` (no record) counts as idle. */
  readonly status: string | undefined;
  /** The worker's place in the crew order (staggers bedtime and picks its seats). */
  readonly slot: number;
  /** The whole crew, so seats and the meeting's capacity are shared out between them; without it the worker is alone. */
  readonly crew?: readonly CrewMember[];
}

/** Where this one worker belongs at this hour (see `planCrewPlaces`). */
export function whereShouldWorkerBe({ hour, status, slot, crew }: PlaceInput): WorkerPlace {
  const members = crew && crew.some((member) => member.slot === slot) ? crew : [...(crew ?? []), { slot, status }];
  return planCrewPlaces(hour, members).get(slot)?.place ?? "desk";
}
