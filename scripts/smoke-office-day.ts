import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LOUNGE_ROOMS, LOUNGE_SEATS, MEETING_ROOMS, MEETING_SEATS, loungeSpot, meetingSpot,
} from "../src/lib/office-preview/officeLayout";
import {
  EVENING_MEETING, MORNING_MEETING, REST_FROM, bedtimeHour, isBedtime, meetingAt, planCrewPlaces, wakeHour, whereShouldWorkerBe,
  type CrewMember, type PlaceAssignment,
} from "../src/lib/office-preview/officeSchedule";

let scenarios = 0;
const scenario = (name: string, run: () => void) => {
  try { run(); scenarios += 1; } catch (error) { console.error(`FAIL: ${name}`); throw error; }
};

const CREW = 22;
const slots = Array.from({ length: CREW }, (_, slot) => slot);
const idleCrew: CrewMember[] = slots.map((slot) => ({ slot, status: "bekliyor" }));
const placesAt = (hour: number, crew: readonly CrewMember[] = idleCrew) => planCrewPlaces(hour, crew);
const placeOf = (plan: Map<number, PlaceAssignment>, slot: number) => plan.get(slot)!;
const countOf = (plan: Map<number, PlaceAssignment>, place: string) => [...plan.values()].filter((entry) => entry.place === place).length;

scenario("the day's windows: morning meeting 09:00-09:45, evening meeting 17:30-19:00, rest from 19:00, bedtimes 21:30-23:00", () => {
  assert.deepEqual(MORNING_MEETING, { from: 9, to: 9.75 }, "assert.deepEqual(MORNING_MEETING)");
  assert.deepEqual(EVENING_MEETING, { from: 17.5, to: 19 }, "assert.deepEqual(EVENING_MEETING)");
  assert.equal(REST_FROM, 19, "assert.equal(REST_FROM, 19)");
  assert.equal(meetingAt(8.99), null, "just before the morning meeting");
  assert.equal(meetingAt(9), "morning", "assert.equal(meetingAt(9))");
  assert.equal(meetingAt(9.74), "morning", "assert.equal(meetingAt(9.74))");
  assert.equal(meetingAt(9.75), null, "the morning meeting is over");
  assert.equal(meetingAt(17.49), null, "just before the evening meeting");
  assert.equal(meetingAt(17.5), "evening", "assert.equal(meetingAt(17.5))");
  assert.equal(meetingAt(18.99), "evening", "assert.equal(meetingAt(18.99))");
  assert.equal(meetingAt(19), null, "the evening meeting is over");
  for (const slot of slots) {
    assert.ok(bedtimeHour(slot) >= 21.5 && bedtimeHour(slot) <= 23, `bedtime of ${slot}`);
    assert.ok(wakeHour(slot) >= 4.8 && wakeHour(slot) <= 6.2, `wake-up of ${slot}`);
  }
  assert.equal(new Set(slots.map((slot) => bedtimeHour(slot).toFixed(4))).size, CREW, "no two workers share a bedtime");
});

scenario("capacity: two meeting rooms of six chairs and two lounges of four sofa seats", () => {
  assert.equal(MEETING_ROOMS.length, 2, "assert.equal(MEETING_ROOMS.length, 2)");
  assert.equal(LOUNGE_ROOMS.length, 2, "assert.equal(LOUNGE_ROOMS.length, 2)");
  assert.equal(MEETING_SEATS.length, 12, "assert.equal(MEETING_SEATS.length, 12)");
  assert.equal(LOUNGE_SEATS.length, 8, "assert.equal(LOUNGE_SEATS.length, 8)");
  for (const [seats, rooms] of [[MEETING_SEATS, MEETING_ROOMS], [LOUNGE_SEATS, LOUNGE_ROOMS]] as const) {
    for (const seat of seats) {
      const room = rooms.find((item) => item.key === seat.room);
      assert.ok(room, `seat of room ${seat.room} has a room`);
      assert.ok(seat.x > room.x0 && seat.x < room.x1 && seat.z > room.z0 && seat.z < room.z1, `seat ${seat.x},${seat.z} is inside ${seat.room}`);
    }
    for (let a = 0; a < seats.length; a += 1) for (let b = a + 1; b < seats.length; b += 1) {
      assert.ok(Math.hypot(seats[a]!.x - seats[b]!.x, seats[a]!.z - seats[b]!.z) > 0.9, `seats ${a} and ${b} are not one place`);
    }
  }
  assert.equal(new Set(MEETING_SEATS.map((seat) => seat.room)).size, 2, "both meeting rooms have chairs");
  assert.equal(new Set(LOUNGE_SEATS.map((seat) => seat.room)).size, 2, "both lounges have seats");
  for (let index = 0; index < MEETING_SEATS.length; index += 1) assert.equal(meetingSpot(index).room, MEETING_SEATS[index]!.room, "a meeting spot is in its seat's room");
  for (let index = 0; index < LOUNGE_SEATS.length; index += 1) assert.equal(loungeSpot(index).room, LOUNGE_SEATS[index]!.room, "a lounge spot is in its seat's room");
});

scenario("morning meeting 09:30: the idle crew fills the 12 chairs in slot order, the rest stay at their desks", () => {
  const plan = placesAt(9.5);
  assert.equal(countOf(plan, "meeting"), MEETING_SEATS.length, "every chair is used");
  slots.forEach((slot) => {
    const entry = placeOf(plan, slot);
    if (slot < MEETING_SEATS.length) assert.deepEqual(entry, { place: "meeting", seat: slot }, `slot ${slot} sits on chair ${slot}`);
    else assert.deepEqual(entry, { place: "desk" }, `slot ${slot} has no chair and stays at its desk`);
  });
  assert.equal(whereShouldWorkerBe({ hour: 9.5, status: "bekliyor", slot: 3, crew: idleCrew }), "meeting", "assert.equal(slot 3 meeting)");
  assert.equal(whereShouldWorkerBe({ hour: 9.5, status: "bekliyor", slot: 15, crew: idleCrew }), "desk", "assert.equal(slot 15 desk)");
});

scenario("evening meeting 18:00 follows the same rule; at 19:00 sharp it is over", () => {
  const plan = placesAt(18);
  assert.equal(countOf(plan, "meeting"), 12, "assert.equal(meeting count, 12)");
  assert.equal(countOf(plan, "desk"), CREW - 12, "assert.equal(desk count)");
  assert.equal(countOf(plan, "lounge"), 0, "nobody rests before 19:00");
  assert.equal(countOf(placesAt(19), "meeting"), 0, "no meeting at 19:00");
});

scenario("rest 20:00: the lounge seat follows the slot (slots 0-7), everyone else stays at the desk; a sleeper leaving never moves anyone", () => {
  const plan = placesAt(20);
  assert.equal(countOf(plan, "lounge"), LOUNGE_SEATS.length, "every lounge seat is used");
  for (const slot of slots) {
    assert.deepEqual(placeOf(plan, slot), slot < LOUNGE_SEATS.length ? { place: "lounge", seat: slot } : { place: "desk" }, `slot ${slot} at 20:00`);
  }
  // At 22:15 the early sleepers are in bed and the lounge sitters who are still up keep their own seats.
  const late = placesAt(22.25);
  for (const slot of slots) {
    const entry = placeOf(late, slot);
    if (isBedtime(22.25, slot)) assert.equal(entry.place, "bed", `slot ${slot} asleep at 22:15`);
    else if (slot < LOUNGE_SEATS.length) assert.deepEqual(entry, { place: "lounge", seat: slot }, `slot ${slot} keeps its seat at 22:15`);
    else assert.equal(entry.place, "desk", `slot ${slot} still at its desk at 22:15`);
  }
  assert.ok(countOf(late, "bed") > 0 && countOf(late, "bed") < CREW, "at 22:15 some sleep and some do not");
});

scenario("bed: from 23:00 everyone idle sleeps until their own wake-up; at 07:00 all are at their desks", () => {
  assert.equal(countOf(placesAt(23.01), "bed"), CREW, "assert.equal(bed count at 23:01, 22)");
  assert.equal(countOf(placesAt(0.5), "bed"), CREW, "assert.equal(bed count at 00:30, 22)");
  assert.equal(countOf(placesAt(3), "bed"), CREW, "assert.equal(bed count at 03:00, 22)");
  const dawn = placesAt(5.5);
  assert.ok(countOf(dawn, "bed") > 0 && countOf(dawn, "bed") < CREW, "wake-ups are staggered: at 05:30 some are still asleep");
  assert.ok([...dawn.values()].every((entry) => entry.place === "bed" || entry.place === "desk"), "waking workers go to their desks");
  assert.equal(countOf(placesAt(7), "desk"), CREW, "assert.equal(desk count at 07:00, 22)");
  for (const hour of [11, 13.5, 16, 17.4]) assert.equal(countOf(placesAt(hour), "desk"), CREW, `everyone at the desk at ${hour}`);
});

scenario("busy workers always stay at their desks, and a busy worker gives its chair to the next idle one", () => {
  for (const status of ["calisiyor", "denetliyor", "yonetiyor"]) {
    const crew = slots.map((slot) => ({ slot, status }));
    for (let hour = 0; hour < 24; hour += 0.25) {
      for (const entry of placesAt(hour, crew).values()) assert.deepEqual(entry, { place: "desk" }, `${status} worker at ${hour}`);
    }
  }
  const mixed: CrewMember[] = slots.map((slot) => ({ slot, status: slot < 4 ? "calisiyor" : "bekliyor" }));
  const plan = placesAt(9.5, mixed);
  for (const slot of [0, 1, 2, 3]) assert.deepEqual(placeOf(plan, slot), { place: "desk" }, `busy slot ${slot}`);
  slots.filter((slot) => slot >= 4).slice(0, 12).forEach((slot, rank) => assert.deepEqual(placeOf(plan, slot), { place: "meeting", seat: rank }, `slot ${slot} takes chair ${rank}`));
  // A worker with no status record counts as idle.
  assert.equal(whereShouldWorkerBe({ hour: 9.5, status: undefined, slot: 0 }), "meeting", "assert.equal(no record is idle)");
});

scenario("round the clock, with a changing mix of busy and idle workers: no seat is ever shared, none exceeds the room, busy is desk", () => {
  const statuses = ["bekliyor", "calisiyor", undefined, "bitti", "denetliyor", "bekliyor"];
  let checked = 0;
  for (let hour = 0; hour < 24; hour += 1 / 12) {
    for (let mix = 0; mix < 6; mix += 1) {
      const crew: CrewMember[] = slots.map((slot) => ({ slot, status: statuses[(slot * 7 + mix * 3) % statuses.length] }));
      const plan = planCrewPlaces(hour, crew);
      assert.equal(plan.size, CREW, "every worker has a place");
      const meetingSeats = new Set<number>();
      const loungeSeats = new Set<number>();
      for (const member of crew) {
        const entry = plan.get(member.slot)!;
        if (member.status === "calisiyor" || member.status === "denetliyor" || member.status === "yonetiyor") assert.equal(entry.place, "desk", `busy slot ${member.slot} at ${hour}`);
        if (entry.place === "meeting") {
          assert.ok(entry.seat !== undefined && entry.seat >= 0 && entry.seat < MEETING_SEATS.length, `meeting seat in range at ${hour}`);
          assert.ok(!meetingSeats.has(entry.seat), `meeting seat ${entry.seat} shared at ${hour}`);
          meetingSeats.add(entry.seat);
          assert.ok(meetingAt(hour) !== null, `a meeting outside a meeting window at ${hour}`);
        } else if (entry.place === "lounge") {
          assert.ok(entry.seat !== undefined && entry.seat >= 0 && entry.seat < LOUNGE_SEATS.length, `lounge seat in range at ${hour}`);
          assert.ok(!loungeSeats.has(entry.seat), `lounge seat ${entry.seat} shared at ${hour}`);
          loungeSeats.add(entry.seat);
          assert.ok(hour >= REST_FROM && !isBedtime(hour, member.slot), `rest outside 19:00 to bedtime at ${hour}`);
        } else assert.equal(entry.seat, undefined, "desk and bed have no seat");
        if (entry.place === "bed") assert.ok(isBedtime(hour, member.slot), `bed outside its night at ${hour}`);
      }
      assert.ok(meetingSeats.size <= MEETING_SEATS.length && loungeSeats.size <= LOUNGE_SEATS.length, "capacity");
      checked += 1;
    }
  }
  assert.ok(checked >= 1700, `checked ${checked} hour and crew combinations`);
});

scenario("the scene uses the one schedule: it plans the crew each frame and no longer decides bed or desk by itself", () => {
  const scene = readFileSync(new URL("../src/components/office-preview/AtolyeOffice3DScene.tsx", import.meta.url), "utf8");
  assert.ok(scene.includes("planCrewPlaces"), "the scene plans the crew with planCrewPlaces");
  assert.ok(!scene.includes("whereShouldWorkerBe"), "the scene has no second placement rule");
  assert.ok(scene.includes("startScheduledTrip") && scene.includes("seatAtOnce"), "the scene sends workers to their seats and seats them on load");
});

console.log(`PASS (${scenarios} scenarios)`);
