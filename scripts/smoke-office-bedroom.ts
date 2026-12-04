import assert from "node:assert/strict";
import { PREVIEW_BRAINS, getPreviewBrain } from "../src/lib/office-preview/brains";
import {
  AYAS_ROOM, BEDROOM, BEDS, BED_LENGTH, BED_WIDTH, BUILDING_X0, BUILDING_X1, BUILDING_Z0, BUILDING_Z1, COLUMNS, CORRIDOR_Z,
  CREW_ORDER, EMPTY_CELLS, LOUNGE_ROOMS, LOUNGE_SEATS, MEETING_ROOMS, MEETING_SEATS, ROOMS_X0, ROOMS_X1, ROOM_D, ROOM_W, ROW_Z0,
  STAFF_CELLS, STAFF_MIDDLE_COLS, bedOf, bedSpot, cellKey, deskSpot, doorsOf, loungeSpot, meetingSpot, officeCell, pathLength,
  routeBetween, type Spot, type XZ,
} from "../src/lib/office-preview/officeLayout";
import {
  REST_FROM, bedtimeHour, dayAmount, isNightPhase, officeHourAt, startHourFrom, wakeHour, whereShouldWorkerBe,
} from "../src/lib/office-preview/officeSchedule";
import { OFFICE_ROOMS, OFFICE_ROSTER, getRoom, getRosterEntry, roomHref, roomMembers } from "../src/lib/office-preview/officeRoster";
import type { PreviewBrainId } from "../src/lib/office-preview/roleTypes";

let scenarios = 0;
const scenario = (name: string, run: () => void) => {
  try { run(); scenarios += 1; } catch (error) { console.error(`FAIL: ${name}`); throw error; }
};

const ALL_IDS = PREVIEW_BRAINS.map((brain) => brain.id) as PreviewBrainId[];

/** A place in every room of the office, so reachability can be proven between each pair. */
const ROOM_SPOTS: { name: string; spot: Spot }[] = [
  { name: "ayas", spot: deskSpot("ayas") },
  ...LOUNGE_SEATS.map((_, index) => ({ name: `lounge-seat-${index}`, spot: loungeSpot(index) })),
  ...MEETING_SEATS.map((_, index) => ({ name: `meeting-seat-${index}`, spot: meetingSpot(index) })),
  { name: "bedroom", spot: bedSpot(BEDS[0]!) },
  { name: "bedroom-far", spot: bedSpot(BEDS[BEDS.length - 1]!) },
  ...(Object.keys(STAFF_CELLS) as Exclude<PreviewBrainId, "ayas">[]).map((id) => ({ name: id, spot: deskSpot(id) })),
  ...CORRIDOR_Z.map((z, index) => ({ name: `corridor-${index}`, spot: { room: `corridor:${index}`, x: 3, z } as Spot })),
];

const nearlyEqual = (a: number, b: number) => Math.abs(a - b) < 1e-6;

scenario("grid is bigger than before (10 columns, 5 rows) and every staff room has the same size", () => {
  assert.equal(COLUMNS, 10, "assert.equal(COLUMNS, 10)");
  assert.equal(ROW_Z0.length, 5, "assert.equal(ROW_Z0.length, 5)");
  assert.ok(BUILDING_X1 - BUILDING_X0 > 44 && BUILDING_Z1 - BUILDING_Z0 > 16.4, "larger than the old 38.4 x 16.4 building");
  assert.ok(nearlyEqual(BUILDING_X0 + BUILDING_X1, (ROOMS_X0 - 1.6) + (ROOMS_X1 + 1.6)), "the building is the 10 rooms plus the two end corridors");
  for (const [id, cell] of Object.entries(STAFF_CELLS)) {
    const found = officeCell(cell.col, cell.row);
    assert.ok(nearlyEqual(found.x1 - found.x0, ROOM_W) && nearlyEqual(found.z1 - found.z0, ROOM_D), `${id} room is the equal size`);
  }
  assert.ok(AYAS_ROOM.x1 - AYAS_ROOM.x0 > ROOM_W * 3 && AYAS_ROOM.z1 - AYAS_ROOM.z0 > ROOM_D * 1.9, "AYAS's office is the big one");
  assert.ok(Math.abs((AYAS_ROOM.x0 + AYAS_ROOM.x1) / 2 - (BUILDING_X0 + BUILDING_X1) / 2) < 0.2, "AYAS's office stays central");
});

scenario("every staff cell is unique, inside the building and not inside AYAS's office or a shared room", () => {
  const seen = new Set<string>();
  for (const [id, cell] of Object.entries(STAFF_CELLS)) {
    const key = cellKey(cell.col, cell.row);
    assert.ok(!seen.has(key), `${id} shares a room`);
    seen.add(key);
    assert.ok(cell.col >= 0 && cell.col < COLUMNS && cell.row >= 0 && cell.row <= 3, "assert.ok(cell.col >= 0 && cell.col < COLUMNS && cell.row >= 0 && cell.row <= 3)");
    const found = officeCell(cell.col, cell.row);
    assert.ok(found.x0 >= ROOMS_X0 && found.x1 <= ROOMS_X1, "assert.ok(found.x0 >= ROOMS_X0 && found.x1 <= ROOMS_X1)");
    const overlapsAyas = found.x1 > AYAS_ROOM.x0 + 1e-6 && found.x0 < AYAS_ROOM.x1 - 1e-6 && found.z1 > AYAS_ROOM.z0 + 1e-6 && found.z0 < AYAS_ROOM.z1 - 1e-6;
    assert.ok(!overlapsAyas, `${id} room overlaps AYAS's office`);
    if (cell.row === 1 || cell.row === 2) assert.ok((STAFF_MIDDLE_COLS as readonly number[]).includes(cell.col), `${id} sits in a lounge or a meeting room`);
  }
  assert.equal(seen.size, 21, "21 staff rooms plus AYAS's office = 22 workers");
  // The staff rooms, the three empty rooms and the middle band tile the grid: nothing is double-booked.
  for (const empty of EMPTY_CELLS) {
    assert.ok(!seen.has(cellKey(empty.col, empty.row)), "an empty room is not a staff room");
    assert.ok(empty.row === 0 || empty.row === 3, "an empty room is in a staff row");
  }
  assert.equal(EMPTY_CELLS.length, 3, "three BOŞ ODA");
  assert.equal(seen.size + EMPTY_CELLS.length, COLUMNS * 2 + STAFF_MIDDLE_COLS.length * 2, "rows 0 and 3 (all cells) plus the four middle staff rooms");
  const sharedCols = [...LOUNGE_ROOMS, ...MEETING_ROOMS].map((room) => Math.round((room.x0 - ROOMS_X0) / ROOM_W));
  assert.equal(new Set(sharedCols).size, 4, "two lounges and two meeting rooms in four different columns");
  for (const col of sharedCols) assert.ok(!(STAFF_MIDDLE_COLS as readonly number[]).includes(col), "shared rooms and middle staff rooms never share a column");
});

scenario("roster: every preview brain has a profile, a roster entry, a room and exactly one desk", () => {
  assert.equal(ALL_IDS.length, 22, "assert.equal(ALL_IDS.length, 22)");
  assert.equal(OFFICE_ROSTER.length, ALL_IDS.length, "assert.equal(OFFICE_ROSTER.length, ALL_IDS.length)");
  for (const id of ALL_IDS) {
    const entry = getRosterEntry(id);
    assert.equal(getPreviewBrain(id).id, id, "assert.equal(getPreviewBrain(id).id, id)");
    const room = getRoom(entry.roomSlug);
    assert.ok(room, `${id} room page`);
    assert.equal(room.opens?.href, entry.opens.href, "assert.equal(room.opens?.href, entry.opens.href)");
    assert.ok(roomMembers(entry.roomSlug).some((member) => member.id === id), "assert.ok(roomMembers(entry.roomSlug).some((member) => member.id === id))");
    assert.ok(id === "ayas" || id in STAFF_CELLS, `${id} has a cell`);
  }
  const slugs = OFFICE_ROOMS.map((room) => room.slug);
  assert.equal(new Set(slugs).size, slugs.length, "room slugs are unique");
  for (const slug of ["beceri", "depo", "yatakhane", "muhasebe", "nis", "bos", "toplanti", "dinlenme"] as const) assert.ok(getRoom(slug), `${slug} room`);
  assert.equal(roomHref("yatakhane"), "/studio/office-preview/oda/yatakhane", "assert.equal(roomHref(\"yatakhane\"), \"/studio/office-preview/oda/yatakhane\")");
});

scenario("new workers: Beceri and Depo are valid, live (built 30 Nov) and each has its own room", () => {
  for (const id of ["beceri", "depo"] as const) {
    const brain = getPreviewBrain(id);
    assert.equal(brain.liveStatus, "mevcut", "assert.equal(brain.liveStatus, \"mevcut\")");
    assert.ok(brain.mission.length > 20 && brain.allowed.length >= 2 && brain.forbidden.length >= 2 && brain.qualityChecks.length >= 2, "assert.ok(brain.mission.length > 20 && brain.allowed.length >= 2 && brain.forbidden.length >= 2 && brain.qualityChecks.length >= 2)");
    assert.ok(brain.profileFile.endsWith(`brains/${id}.ts`), "assert.ok(brain.profileFile.endsWith(`brains/${id}.ts`))");
    const entry = getRosterEntry(id);
    assert.equal(entry.roomSlug, id, "assert.equal(entry.roomSlug, id)");
    assert.deepEqual(roomMembers(id).map((member) => member.id), [id], "the room is the worker's alone");
    assert.ok(entry.auditor.questions.length >= 2 && entry.opens.href.startsWith("/brain"), "assert.ok(entry.auditor.questions.length >= 2 && entry.opens.href.startsWith(\"/brain\"))");
  }
  assert.equal(getPreviewBrain("muhasebe").liveStatus, "planlanan", "assert.equal(getPreviewBrain(\"muhasebe\").liveStatus, \"planlanan\")");
  assert.equal(getRoom("muhasebe")?.slug, "muhasebe", "the planned accountant has a room");
  assert.ok(STAFF_CELLS.muhasebe && STAFF_CELLS.beceri && STAFF_CELLS.depo, "assert.ok(STAFF_CELLS.muhasebe && STAFF_CELLS.beceri && STAFF_CELLS.depo)");
});

scenario("new worker: the Niche Analyst has a profile, a roster entry, its own room and reports to AYAS without ordering anything", () => {
  const brain = getPreviewBrain("nis");
  assert.equal(brain.name, "Niş Analisti", "assert.equal(brain.name)");
  assert.ok(brain.profileFile.endsWith("brains/nis.ts") && brain.forbidden.some((line) => line.includes("sipariş")), "it may not order a video itself");
  const entry = getRosterEntry("nis");
  assert.equal(entry.reportsTo, "ayas", "assert.equal(entry.reportsTo)");
  assert.equal(entry.roomSlug, "nis", "assert.equal(entry.roomSlug)");
  assert.deepEqual(roomMembers("nis").map((member) => member.id), ["nis"], "the room is its alone");
  assert.equal(entry.opens.href, "/brain?panel=production", "assert.equal(entry.opens.href)");
  assert.equal(roomMembers("bos").length, 0, "the empty room has no worker");
  assert.ok(getRoom("bos")?.emptyNote, "the empty room explains itself");
  const cell = STAFF_CELLS.nis;
  assert.ok(cell && cell.row === 0 && cell.col === 0, "its room is a new cell at the left end of the back row");
});

scenario("every room is reachable from every other room by the one router (door to door, axis-aligned)", () => {
  let pairs = 0;
  for (const from of ROOM_SPOTS) for (const to of ROOM_SPOTS) {
    if (from.name === to.name) continue;
    const start: XZ = [from.spot.x, from.spot.z];
    const path = routeBetween(from.spot, to.spot, start);
    pairs += 1;
    assert.deepEqual(path[0], start, `${from.name} -> ${to.name} starts where the worker stands`);
    assert.deepEqual(path[path.length - 1], [to.spot.x, to.spot.z], `${from.name} -> ${to.name} ends at the place`);
    for (let i = 1; i < path.length; i += 1) {
      const [ax, az] = path[i - 1]!;
      const [bx, bz] = path[i]!;
      // Only the last settle-into-a-seat step (under a metre) may cut a corner inside the room; every other step runs along a lane.
      assert.ok(nearlyEqual(ax, bx) || nearlyEqual(az, bz) || Math.hypot(ax - bx, az - bz) < 1, `${from.name} -> ${to.name} has a diagonal step (${ax},${az}) -> (${bx},${bz}): it walked through a wall`);
    }
    for (const [x, z] of path) {
      assert.ok(x > BUILDING_X0 && x < BUILDING_X1 && z > BUILDING_Z0 && z < BUILDING_Z1, `${from.name} -> ${to.name} leaves the building`);
    }
    if (!to.spot.room.startsWith("corridor:") && from.spot.room !== to.spot.room) {
      const entersByDoor = doorsOf(to.spot).some((door) => path.some(([x, z]) => nearlyEqual(x, door.x) && nearlyEqual(z, door.wallZ)));
      assert.ok(entersByDoor, `${from.name} -> ${to.name} does not pass a door of the destination`);
    }
    assert.ok(pathLength(path) < 140, `${from.name} -> ${to.name} is absurdly long`);
  }
  assert.ok(pairs > 400, `checked ${pairs} routes`);
});

scenario("bedroom: 22 beds, one per worker (the Niche Analyst included), inside the room, not overlapping and not blocking a door", () => {
  assert.equal(BEDS.length, 22, "assert.equal(BEDS.length, 22)");
  assert.equal(CREW_ORDER.length, 22, "assert.equal(CREW_ORDER.length, 22)");
  assert.equal(new Set(CREW_ORDER).size, 22, "assert.equal(new Set(CREW_ORDER).size, 22)");
  assert.ok(CREW_ORDER.includes("nis") && bedOf("nis"), "nis has a bed");
  const owned = new Set<number>();
  for (const id of ALL_IDS) {
    const bed = bedOf(id);
    assert.ok(!owned.has(bed.index), `${id} shares a bed`);
    owned.add(bed.index);
  }
  assert.equal(owned.size, 22, "assert.equal(owned.size, 22)");
  const half = (value: number) => value / 2;
  for (const bed of BEDS) {
    assert.ok(bed.x - half(BED_LENGTH) > BEDROOM.x0 && bed.x + half(BED_LENGTH) < BEDROOM.x1, `bed ${bed.index} inside the room (x)`);
    assert.ok(bed.z - half(BED_WIDTH) > BEDROOM.z0 && bed.z + half(BED_WIDTH) < BEDROOM.z1, `bed ${bed.index} inside the room (z)`);
    for (const door of BEDROOM.doors) {
      const blocksLane = bed.row === "near" && Math.abs(bed.x - door.x) < half(BED_LENGTH) + half(door.width);
      assert.ok(!blocksLane, `bed ${bed.index} blocks a door`);
    }
    assert.ok(bed.standZ > BEDROOM.z0 + BED_WIDTH && bed.standZ < BEDROOM.z1 - BED_WIDTH, "the sleeper stands in the aisle");
  }
  for (const a of BEDS) for (const b of BEDS) {
    if (a.index >= b.index) continue;
    const overlap = Math.abs(a.x - b.x) < BED_LENGTH && Math.abs(a.z - b.z) < BED_WIDTH;
    assert.ok(!overlap, `beds ${a.index} and ${b.index} overlap`);
  }
  assert.ok(BEDROOM.doors.every((door) => door.corrZ === CORRIDOR_Z[2] && door.wallZ === BEDROOM.z0), "assert.ok(BEDROOM.doors.every((door) => door.corrZ === CORRIDOR_Z[2] && door.wallZ === BEDROOM.z0))");
});

scenario("every worker walks desk -> bed -> desk through the router, and the bed is reached through a bedroom door", () => {
  for (const id of ALL_IDS) {
    const desk = deskSpot(id);
    const bed = bedSpot(bedOf(id));
    const there = routeBetween(desk, bed, [desk.x, desk.z]);
    assert.deepEqual(there[there.length - 1], [bed.x, bed.z], `${id} reaches its bed`);
    assert.ok(BEDROOM.doors.some((door) => there.some(([x, z]) => nearlyEqual(x, door.x) && nearlyEqual(z, door.wallZ))), `${id} enters through a bedroom door`);
    const back = routeBetween(bed, desk, [bed.x, bed.z]);
    assert.deepEqual(back[back.length - 1], [desk.x, desk.z], `${id} walks back to its desk`);
    assert.ok(pathLength(there) > 3 && pathLength(there) < 120, "assert.ok(pathLength(there) > 3 && pathLength(there) < 120)");
  }
});

scenario("day cycle: night phase is about 17:40-06:20 and the sleepers' windows lie inside it", () => {
  for (const hour of [0, 2, 4, 5, 6, 18, 19, 21, 23]) assert.ok(isNightPhase(hour), `${hour}:00 is night`);
  for (const hour of [8, 10, 12, 13, 15, 16]) assert.ok(!isNightPhase(hour), `${hour}:00 is day`);
  assert.ok(dayAmount(13) > 0.99 && dayAmount(0) < 0.01, "assert.ok(dayAmount(13) > 0.99 && dayAmount(0) < 0.01)");
  for (let slot = 0; slot < 22; slot += 1) {
    assert.ok(isNightPhase(bedtimeHour(slot)) && bedtimeHour(slot) >= 21.5 && bedtimeHour(slot) <= 23, `bedtime of ${slot}`);
    assert.ok(bedtimeHour(slot) > REST_FROM, "bedtime comes after the evening rest begins");
    assert.ok(isNightPhase(wakeHour(slot)) && wakeHour(slot) >= 4.8 && wakeHour(slot) <= 6.2, `wake-up of ${slot}`);
  }
  assert.equal(new Set(Array.from({ length: 22 }, (_, slot) => bedtimeHour(slot).toFixed(4))).size, 22, "all 22 bedtimes are different");
});

scenario("placement: night + idle -> bed; work stays at the desk; a lone idle worker at 09:30 or 20:00 is in a meeting or a lounge", () => {
  for (let slot = 0; slot < 22; slot += 1) {
    for (const hour of [23.5, 0.5, 3]) {
      assert.equal(whereShouldWorkerBe({ hour, status: "bekliyor", slot }), "bed", `slot ${slot} idle at ${hour}`);
      assert.equal(whereShouldWorkerBe({ hour, status: undefined, slot }), "bed", `slot ${slot} no record at ${hour}`);
      assert.equal(whereShouldWorkerBe({ hour, status: "bitti", slot }), "bed", `slot ${slot} finished at ${hour}`);
      for (const busy of ["calisiyor", "denetliyor", "yonetiyor"]) assert.equal(whereShouldWorkerBe({ hour, status: busy, slot }), "desk", `slot ${slot} ${busy} at night`);
    }
    for (const hour of [7, 8.5, 11, 13, 16, 17.25]) {
      for (const status of ["bekliyor", "calisiyor", undefined]) assert.equal(whereShouldWorkerBe({ hour, status, slot }), "desk", `slot ${slot} ${String(status)} at ${hour}`);
    }
    assert.equal(whereShouldWorkerBe({ hour: 9.3, status: "bekliyor", slot }), "meeting", `slot ${slot} alone in the morning meeting`);
    assert.equal(whereShouldWorkerBe({ hour: 18, status: "bekliyor", slot }), "meeting", `slot ${slot} alone in the evening meeting`);
    assert.equal(whereShouldWorkerBe({ hour: 9.3, status: "calisiyor", slot }), "desk", `slot ${slot} busy in the meeting window`);
  }
});

scenario("placement: a worker is called back when work arrives, rests before bed and wakes in the morning", () => {
  const slot = 5;
  assert.equal(whereShouldWorkerBe({ hour: bedtimeHour(slot) + 0.01, status: "bekliyor", slot }), "bed", "bed at its bedtime");
  assert.equal(whereShouldWorkerBe({ hour: 23.5, status: "calisiyor", slot }), "desk", "work arrives at night");
  assert.equal(whereShouldWorkerBe({ hour: wakeHour(slot) - 0.01, status: "bekliyor", slot }), "bed", "still asleep before the wake-up");
  assert.equal(whereShouldWorkerBe({ hour: wakeHour(slot) + 0.01, status: "bekliyor", slot }), "desk", "morning");
  assert.equal(whereShouldWorkerBe({ hour: bedtimeHour(slot) - 0.01, status: "bekliyor", slot }), "lounge", "resting just before its bedtime");
  assert.equal(whereShouldWorkerBe({ hour: 20, status: "calisiyor", slot }), "desk", "work in the evening rest keeps it at the desk");
});

scenario("clock: a held hour never moves, a running one wraps after the 240 s day", () => {
  assert.deepEqual(startHourFrom("23", new Date(2026, 10, 30, 9, 30)), { hour: 23, held: true }, "assert.deepEqual(startHourFrom(\"23\", new Date(2026, 10, 30, 9, 30)), { hour: 23, held: true })");
  assert.deepEqual(startHourFrom("-1", new Date(2026, 10, 30, 9, 30)), { hour: 23, held: true }, "assert.deepEqual(startHourFrom(\"-1\", new Date(2026, 10, 30, 9, 30)), { hour: 23, held: true })");
  assert.deepEqual(startHourFrom(null, new Date(2026, 10, 30, 9, 30)), { hour: 9.5, held: false }, "assert.deepEqual(startHourFrom(null, new Date(2026, 10, 30, 9, 30)), { hour: 9.5, held: false })");
  assert.equal(officeHourAt(23, true, 500), 23, "assert.equal(officeHourAt(23, true, 500), 23)");
  assert.ok(nearlyEqual(officeHourAt(23, false, 10), 0), "23:00 + 10 s is one hour later, 00:00");
  assert.ok(nearlyEqual(officeHourAt(6, false, 120), 18), "half a day is 120 s");
});

console.log(`PASS (${scenarios} scenarios)`);
