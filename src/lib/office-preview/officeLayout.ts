import type { PreviewBrainId } from "./roleTypes";

/**
 * The office's floor plan and its one walking router, with no drawing code, so the scene and a smoke suite read the same
 * numbers. Owner 2026-11-30: "ofisi büyüt, bir de yatak odası ekle; çalışanlar için gece olunca gidip orada uyusunlar,
 * iş yokken". Owner 2026-12-04: "niş yapay zekaya odasını ayarla, yatağını ayarla, bizim ofise yerleştir; yani ofisi biraz
 * daha büyüt … toplantı yapsın, dinlensin ve uyusun". The grid is now 10 columns × 5 rows (one column added at each end so
 * AYAS's office stays in the middle): row 0 and row 3 are staff rooms (the Niche Analyst's room and three empty rooms are
 * the new cells), the middle band (rows 1 and 2) is two lounges, one staff pair, AYAS's four-room-wide office, one staff pair
 * and two meeting rooms, and row 4 is the bedroom (yatakhane) on its own corridor. Every staff room is the same size; only
 * AYAS's is bigger.
 */
export type XZ = readonly [number, number];
/** A door: its centre along the wall, the wall's z and the corridor line it opens onto. */
export type Door = { x: number; wallZ: number; corrZ: number; width: number };

export const COLUMNS = 10;
export const ROOM_W = 4.4;
export const ROOM_D = 3.24;
export const CORRIDOR_W = 1.5;
export const ROOMS_X0 = -14.8;
export const ROOMS_X1 = ROOMS_X0 + ROOM_W * COLUMNS;
export const INNER_X0 = ROOMS_X0 - CORRIDOR_W;
export const INNER_X1 = ROOMS_X1 + CORRIDOR_W;
export const BUILDING_X0 = INNER_X0 - 0.1;
export const BUILDING_X1 = INNER_X1 + 0.1;
export const BUILDING_CX = (BUILDING_X0 + BUILDING_X1) / 2;
/** Row 4 is the bedroom band; rows 1 and 2 are the double-height middle band. */
export const ROW_Z0 = [-7.98, -3.24, 0, 4.74, 9.48] as const;
export const BEDROOM_ROW = 4;
export const CORRIDOR_Z = [-3.99, 3.99, 8.73] as const;
export const BUILDING_Z0 = -8.1;
export const BUILDING_Z1 = ROW_Z0[BEDROOM_ROW] + ROOM_D + 0.08;
export const BUILDING_CZ = (BUILDING_Z0 + BUILDING_Z1) / 2;
export const END_CORRIDOR_X = [(INNER_X0 + ROOMS_X0) / 2, (ROOMS_X1 + INNER_X1) / 2] as const;
export const DOOR_DX = 1.3;
export const DOOR_W = 1.1;

export type OfficeCell = {
  col: number; row: number; cx: number; x0: number; x1: number; z0: number; z1: number; door: Door;
  deskX: number; deskZ: number; seatZ: number; cabinet: XZ; inspect: XZ;
};

/** Which of the three corridors a staff row opens onto (rows 0–1 the back one, rows 2–3 the middle one). */
export const corridorOfRow = (row: number): 0 | 1 | 2 => (row < 2 ? 0 : row < 4 ? 1 : 2);

/**
 * One of the equal staff rooms. Rows 0 and 2 open forward onto their corridor, rows 1 and 3 backward. The worker sits on
 * the desk's +z side facing it; the lane from the chair to the door (x = door) never crosses the desk or the cabinet.
 */
export function officeCell(col: number, row: number): OfficeCell {
  const x0 = ROOMS_X0 + ROOM_W * col;
  const cx = x0 + ROOM_W / 2;
  const z0 = ROW_Z0[row]!;
  const z1 = z0 + ROOM_D;
  const opensForward = row === 0 || row === 2;
  const door: Door = { x: cx + DOOR_DX, wallZ: opensForward ? z1 : z0, corrZ: CORRIDOR_Z[corridorOfRow(row)], width: DOOR_W };
  const deskZ = opensForward ? z0 + 1.0 : z0 + 1.6;
  const cabinetX = opensForward ? cx + 1.6 : cx - 1.6;
  return {
    col, row, cx, x0, x1: x0 + ROOM_W, z0, z1, door, deskX: cx - 0.55, deskZ, seatZ: deskZ + 0.75,
    cabinet: [cabinetX, z0 + 0.35], inspect: [cabinetX, z0 + 0.96],
  };
}
export const cellKey = (col: number, row: number) => `cell:${col}:${row}`;

/** A two-row shared room in the middle band (a lounge, a meeting room) with a door on each corridor. */
export function sharedRoom(col: number) {
  const x0 = ROOMS_X0 + ROOM_W * col;
  const cx = x0 + ROOM_W / 2;
  const doors: readonly Door[] = [
    { x: cx + DOOR_DX, wallZ: ROW_Z0[1], corrZ: CORRIDOR_Z[0], width: DOOR_W },
    { x: cx + DOOR_DX, wallZ: ROW_Z0[2] + ROOM_D, corrZ: CORRIDOR_Z[1], width: DOOR_W },
  ];
  return { x0, x1: x0 + ROOM_W, cx, z0: ROW_Z0[1], z1: ROW_Z0[2] + ROOM_D, doors };
}
/**
 * The shared rooms of the middle band. The rest area is two lounges at the left end and the meeting area two meeting rooms at
 * the right end; the one nearer the middle is listed (and filled) first.
 */
export const LOUNGE_COLS = [1, 0] as const;
export const MEETING_COLS = [COLUMNS - 2, COLUMNS - 1] as const;
/** The two columns of the middle band that hold staff rooms, between the lounges, AYAS's office and the meeting rooms. */
export const STAFF_MIDDLE_COLS = [LOUNGE_COLS[0] + 1, MEETING_COLS[0] - 1] as const;
export type SharedRoom = ReturnType<typeof sharedRoom> & { key: string };
export const LOUNGE_ROOMS: readonly SharedRoom[] = LOUNGE_COLS.map((col, index) => ({ key: index === 0 ? "lounge" : `lounge${index + 1}`, ...sharedRoom(col) }));
export const MEETING_ROOMS: readonly SharedRoom[] = MEETING_COLS.map((col, index) => ({ key: index === 0 ? "meeting" : `meeting${index + 1}`, ...sharedRoom(col) }));
export const LOUNGE_ROOM = LOUNGE_ROOMS[0]!;
export const MEETING_ROOM = MEETING_ROOMS[0]!;

/** AYAS's office is four rooms wide and both middle rows deep, in the centre of the building. */
export const AYAS_FIRST_COL = (COLUMNS - 4) / 2;
export const AYAS_COLS = 4;
export const AYAS_ROOM = {
  x0: ROOMS_X0 + ROOM_W * AYAS_FIRST_COL, x1: ROOMS_X0 + ROOM_W * (AYAS_FIRST_COL + AYAS_COLS), z0: ROW_Z0[1], z1: ROW_Z0[2] + ROOM_D,
};
export const AYAS_CX = (AYAS_ROOM.x0 + AYAS_ROOM.x1) / 2;
/** AYAS's office: a wide double door onto the middle corridor and a side door onto the back one. */
export const AYAS_DOORS: readonly Door[] = [
  { x: AYAS_CX, wallZ: AYAS_ROOM.z1, corrZ: CORRIDOR_Z[1], width: 2.0 },
  { x: AYAS_CX + 3, wallZ: AYAS_ROOM.z0, corrZ: CORRIDOR_Z[0], width: DOOR_W },
];
// AYAS sits behind his desk facing the room (and the camera), not with his back to it like the staff.
export const AYAS_SEAT: XZ = [AYAS_CX, AYAS_ROOM.z0 + 0.89];
export const AYAS_DESK_Z = AYAS_SEAT[1] + 0.75;
export const AYAS_SIDE_X = AYAS_CX + 1.6;

/**
 * A place a worker can walk to: in a room (`room` key) or on a corridor (`corridor:<0|1|2>`). `approach` lists the
 * in-room steps from a door's lane to the place (null: that door does not lead there); `via` the steps from the
 * worker's own seat when the place is in its own room.
 */
export type Spot = {
  room: string; x: number; z: number; yaw?: number;
  approach?: (door: Door) => readonly XZ[] | null;
  via?: readonly XZ[];
};

export const ayasApproach = (door: Door): readonly XZ[] => door.wallZ > 0
  ? [[door.x, 0.6], [AYAS_SIDE_X, 0.6], [AYAS_SIDE_X, AYAS_SEAT[1]]]
  : [[door.x, AYAS_SEAT[1]]];
/** AYAS's own short walk: round the desk to look over the office. */
export const AYAS_OWN_SPOT: Spot = { room: "ayas", x: AYAS_CX + 2.2, z: -1.0, yaw: 0, via: [[AYAS_SIDE_X, AYAS_SEAT[1]], [AYAS_SIDE_X, -1.0]] };
/** Where the staff who report to AYAS stand in front of his desk. */
export const REPORT_SPOTS: readonly Spot[] = [-0.75, 0, 0.75].map((dx) => ({ room: "ayas", x: AYAS_CX + dx, z: dx === 0 ? -0.3 : -0.45, yaw: Math.PI }));

/** A meeting room's table: the six chairs stand on its two long sides. */
export const meetingTableOf = (room: SharedRoom): XZ => [room.cx - 0.2, 0];
export const MEETING_TABLE: XZ = meetingTableOf(MEETING_ROOM);
export type Seat = { room: string; x: number; z: number; yaw: number };
export const MEETING_SEATS: readonly Seat[] = MEETING_ROOMS.flatMap((room) => [-1.3, 0, 1.3].flatMap((dx) => [
  { room: room.key, x: meetingTableOf(room)[0] + dx, z: 1.07, yaw: Math.PI },
  { room: room.key, x: meetingTableOf(room)[0] + dx, z: -1.07, yaw: 0 },
]));
/**
 * Each lounge has two sofas, one against each side wall facing the other across a rug, two seats on each: the left sofa's
 * seats face +x, the right sofa's face −x. The seat is the cushion, a little in front of the sofa's centre line.
 */
export const loungeSofasOf = (room: SharedRoom): readonly { x: number; yaw: number }[] => [
  { x: room.x0 + 0.65, yaw: Math.PI / 2 }, { x: room.x1 - 0.65, yaw: -Math.PI / 2 },
];
export const LOUNGE_SOFA: XZ = [LOUNGE_ROOM.x0 + 0.65, 0];
export const LOUNGE_SEATS: readonly Seat[] = LOUNGE_ROOMS.flatMap((room) => loungeSofasOf(room).flatMap((sofa) =>
  [-0.9, 0.9].map((z) => ({ room: room.key, x: sofa.x + Math.sign(sofa.yaw) * 0.4, z, yaw: sofa.yaw }))));
const SEAT_ROOM = new Map<string, SharedRoom>([...LOUNGE_ROOMS, ...MEETING_ROOMS].map((room) => [room.key, room]));
/** Seats behind a table are reached from the door on their own side, round the furniture. */
const sideApproach = (seat: { x: number; z: number }, aisleZ: number, aisleX: number) => (door: Door): readonly XZ[] | null =>
  (door.wallZ > 0) === (seat.z > 0) ? [[door.x, Math.sign(seat.z) * aisleZ], [aisleX, Math.sign(seat.z) * aisleZ]] : null;
/**
 * A sofa seat is reached from the door on its own side along an aisle between the sofas' ends and the wall (clear of the
 * coffee counter), then down the middle of the room between the two sofas and sideways onto the cushion.
 */
const LOUNGE_AISLE_Z = 2.07;
const loungeApproach = (seat: Seat, room: SharedRoom) => (door: Door): readonly XZ[] | null =>
  (door.wallZ > 0) === (seat.z > 0)
    ? [[door.x, Math.sign(seat.z) * LOUNGE_AISLE_Z], [room.cx, Math.sign(seat.z) * LOUNGE_AISLE_Z], [room.cx, seat.z]]
    : null;
export const meetingSpot = (index: number): Spot => {
  const seat = MEETING_SEATS[index]!;
  return { ...seat, approach: sideApproach(seat, 1.85, seat.x) };
};
export const loungeSpot = (index: number): Spot => {
  const seat = LOUNGE_SEATS[index]!;
  return { ...seat, approach: loungeApproach(seat, SEAT_ROOM.get(seat.room)!) };
};

/**
 * The bedroom (yatakhane): one long room on its own corridor with two rows of beds lying along x (head to the left),
 * an aisle between the rows and two doors in the corridor wall. The doors stand where a bed slot of the near row is left
 * empty, so no bed ever blocks a door lane. 13 slots per row; the near row gives up the two door slots and the far row its
 * two end slots to wardrobes (11 beds each row): 22 beds, one per worker.
 */
export const BED_LENGTH = 2.1;
export const BED_WIDTH = 0.92;
export const BEDROOM = (() => {
  const z0 = ROW_Z0[BEDROOM_ROW];
  const z1 = z0 + ROOM_D;
  const slots = 13;
  const first = ROOMS_X0 + 1.6;
  const last = ROOMS_X1 - 1.6;
  const pitch = (last - first) / (slots - 1);
  const slotX = (index: number) => first + pitch * index;
  const doorSlots = [4, 9] as const;
  const wardrobeSlots = [0, slots - 1] as const;
  const doors: readonly Door[] = doorSlots.map((slot) => ({ x: slotX(slot), wallZ: z0, corrZ: CORRIDOR_Z[2], width: 1.5 }));
  return {
    x0: ROOMS_X0, x1: ROOMS_X1, z0, z1, doors, doorSlots, slots, slotX, pitch,
    /** The aisle between the two bed rows: where a worker walks to the foot of its bed. */
    aisleZ: (z0 + z1) / 2,
    nearRowZ: z0 + 0.62,
    farRowZ: z1 - 0.62,
    wardrobeSlots, wardrobeXs: wardrobeSlots.map(slotX),
  };
})();

export type Bed = {
  index: number;
  /** The bed's centre and its row ("near" the corridor wall or "far" from it). */
  x: number; z: number; row: "near" | "far";
  /** Where the sleeper stands beside the bed before lying down (on the aisle, level with the bed). */
  standX: number; standZ: number;
};
export const BEDS: readonly Bed[] = (() => {
  const beds: Omit<Bed, "index">[] = [];
  for (let slot = 0; slot < BEDROOM.slots; slot += 1) {
    if (!(BEDROOM.doorSlots as readonly number[]).includes(slot)) {
      beds.push({ x: BEDROOM.slotX(slot), z: BEDROOM.nearRowZ, row: "near", standX: BEDROOM.slotX(slot), standZ: BEDROOM.aisleZ });
    }
    if (!(BEDROOM.wardrobeSlots as readonly number[]).includes(slot)) {
      beds.push({ x: BEDROOM.slotX(slot), z: BEDROOM.farRowZ, row: "far", standX: BEDROOM.slotX(slot), standZ: BEDROOM.aisleZ });
    }
  }
  // Left to right, so the workers of the left rooms sleep at the left and the walk home stays short.
  return beds.sort((a, b) => a.x - b.x || a.z - b.z).map((bed, index) => ({ ...bed, index }));
})();

/** The bed's lane: from a bedroom door along the aisle to the foot of the bed. */
export function bedSpot(bed: Bed): Spot {
  return { room: "bedroom", x: bed.standX, z: bed.standZ, approach: (door) => [[door.x, BEDROOM.aisleZ]] };
}

/** Where every staff worker's room is (column, row). AYAS has no cell: his office is the 2×4 room in the centre. */
export const STAFF_CELLS: Readonly<Record<Exclude<PreviewBrainId, "ayas">, { col: number; row: number }>> = {
  nis: { col: 0, row: 0 },
  radar: { col: 1, row: 0 }, arastirma: { col: 2, row: 0 }, ortam: { col: 3, row: 0 }, kurgu: { col: 4, row: 0 },
  mizah: { col: 5, row: 0 }, kostum: { col: 6, row: 0 }, kalite: { col: 7, row: 0 }, beceri: { col: 8, row: 0 },
  tarih: { col: STAFF_MIDDLE_COLS[0], row: 1 }, analist: { col: STAFF_MIDDLE_COLS[0], row: 2 },
  yayinci: { col: STAFF_MIDDLE_COLS[1], row: 1 }, muhasebe: { col: STAFF_MIDDLE_COLS[1], row: 2 },
  ses: { col: 1, row: 3 }, denetci: { col: 2, row: 3 }, guvenlik: { col: 3, row: 3 }, gozcu: { col: 4, row: 3 },
  onarim: { col: 5, row: 3 }, gelistirici: { col: 6, row: 3 }, cirak: { col: 7, row: 3 }, depo: { col: 8, row: 3 },
};

/** Staff-row rooms nobody works in yet, kept for future crew (drawn as a plain "BOŞ ODA"). */
export const EMPTY_CELLS: readonly { col: number; row: number }[] = [
  { col: COLUMNS - 1, row: 0 }, { col: 0, row: 3 }, { col: COLUMNS - 1, row: 3 },
];

/** The whole crew in bed order: left to right across the building, AYAS between the two middle columns. */
export const CREW_ORDER: readonly PreviewBrainId[] = (() => {
  const entries: { id: PreviewBrainId; x: number; z: number }[] = [{ id: "ayas", x: AYAS_CX, z: AYAS_SEAT[1] }];
  for (const [id, cell] of Object.entries(STAFF_CELLS) as [Exclude<PreviewBrainId, "ayas">, { col: number; row: number }][]) {
    const found = officeCell(cell.col, cell.row);
    entries.push({ id, x: found.cx, z: found.z0 });
  }
  return entries.sort((a, b) => a.x - b.x || a.z - b.z).map((entry) => entry.id);
})();

/** The bed of a worker: the n-th of the crew (left to right) sleeps in the n-th bed (left to right). */
export function bedOf(id: PreviewBrainId): Bed {
  const index = CREW_ORDER.indexOf(id);
  const bed = BEDS[index];
  if (index < 0 || !bed) throw new Error(`office has no bed for ${id}`);
  return bed;
}

/** The seat of a worker's own desk as a place to walk to / from. */
export function deskSpot(id: PreviewBrainId): Spot {
  if (id === "ayas") return { room: "ayas", x: AYAS_SEAT[0], z: AYAS_SEAT[1], approach: ayasApproach };
  const cell = STAFF_CELLS[id];
  const found = officeCell(cell.col, cell.row);
  return { room: cellKey(cell.col, cell.row), x: found.deskX, z: found.seatZ };
}

export const ROOM_DOORS = new Map<string, readonly Door[]>([
  ["ayas", AYAS_DOORS], ["bedroom", BEDROOM.doors],
  ...[...LOUNGE_ROOMS, ...MEETING_ROOMS].map((room): [string, readonly Door[]] => [room.key, room.doors]),
]);
for (let col = 0; col < COLUMNS; col += 1) for (const row of [0, 1, 2, 3]) ROOM_DOORS.set(cellKey(col, row), [officeCell(col, row).door]);

export function doorsOf(spot: Spot): readonly Door[] {
  if (spot.room.startsWith("corridor:")) {
    const z = CORRIDOR_Z[Number(spot.room.slice("corridor:".length))]!;
    return [{ x: spot.x, wallZ: z, corrZ: z, width: 0 }];
  }
  return ROOM_DOORS.get(spot.room) ?? [];
}

function cleanXZ(points: readonly XZ[]): XZ[] {
  return points.filter((point, index) => index === 0 || Math.hypot(point[0] - points[index - 1]![0], point[1] - points[index - 1]![1]) > 0.14);
}

export function pathLength(points: readonly XZ[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i += 1) length += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  return length;
}

/**
 * The walking route between two places: out of the room along its door lane, along the corridor (round one end of the
 * building when the two doors open onto different corridors) and in through the other room's door. Of every pair of
 * usable doors the shortest route wins. Within one room the worker walks its own lane (or the place's `via`). Every
 * walk in the office goes through this one function; the layout is changed in the tables above, never by hand-written paths.
 */
export function routeBetween(from: Spot, to: Spot, start: XZ): XZ[] {
  const goal: XZ = [to.x, to.z];
  if (from.room === to.room) {
    const lane = doorsOf(to)[0]?.x ?? to.x;
    const steps: readonly XZ[] = to.via ?? [[lane, from.z], [lane, to.z]];
    return cleanXZ([start, ...steps, goal]);
  }
  const approach = (spot: Spot, door: Door): readonly XZ[] | null => spot.approach ? spot.approach(door) : [[door.x, spot.z]];
  let best: XZ[] | null = null;
  let bestLength = Infinity;
  for (const exit of doorsOf(from)) {
    const out = approach(from, exit);
    if (!out) continue;
    for (const entry of doorsOf(to)) {
      const inward = approach(to, entry);
      if (!inward) continue;
      const steps: XZ[] = [...[...out].reverse(), [exit.x, exit.wallZ], [exit.x, exit.corrZ]];
      if (exit.corrZ !== entry.corrZ) {
        const cost = (x: number) => Math.abs(exit.x - x) + Math.abs(entry.x - x);
        const end = END_CORRIDOR_X.reduce((pick, x) => (cost(x) < cost(pick) ? x : pick));
        steps.push([end, exit.corrZ], [end, entry.corrZ]);
      }
      steps.push([entry.x, entry.corrZ], [entry.x, entry.wallZ], ...inward);
      const points = cleanXZ([start, ...steps, goal]);
      const length = pathLength(points);
      if (length < bestLength) { best = points; bestLength = length; }
    }
  }
  return best ?? [start, goal];
}
