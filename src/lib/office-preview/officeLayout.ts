import type { PreviewBrainId } from "./roleTypes";

/**
 * The office's floor plan and its one walking router, with no drawing code, so the scene and a smoke suite read the same
 * numbers. Owner 2026-11-30: "ofisi büyüt, bir de yatak odası ekle; çalışanlar için gece olunca gidip orada uyusunlar,
 * iş yokken". The grid is now 8 columns × 5 rows: row 0 and row 3 are staff rooms, the middle band (rows 1 and 2) is the
 * lounge, one staff pair, AYAS's four-room-wide office, one staff pair and the meeting room, and row 4 is the bedroom
 * (yatakhane) on its own corridor. Every staff room is the same size; only AYAS's is bigger.
 */
export type XZ = readonly [number, number];
/** A door: its centre along the wall, the wall's z and the corridor line it opens onto. */
export type Door = { x: number; wallZ: number; corrZ: number; width: number };

export const COLUMNS = 8;
export const ROOM_W = 4.4;
export const ROOM_D = 3.24;
export const CORRIDOR_W = 1.5;
export const ROOMS_X0 = -10.4;
export const ROOMS_X1 = ROOMS_X0 + ROOM_W * COLUMNS;
export const INNER_X0 = -11.9;
export const INNER_X1 = ROOMS_X1 + CORRIDOR_W;
export const BUILDING_X0 = -12;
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

/** A two-row shared room in the middle band (the lounge, the meeting room) with a door on each corridor. */
export function sharedRoom(col: number) {
  const x0 = ROOMS_X0 + ROOM_W * col;
  const cx = x0 + ROOM_W / 2;
  const doors: readonly Door[] = [
    { x: cx + DOOR_DX, wallZ: ROW_Z0[1], corrZ: CORRIDOR_Z[0], width: DOOR_W },
    { x: cx + DOOR_DX, wallZ: ROW_Z0[2] + ROOM_D, corrZ: CORRIDOR_Z[1], width: DOOR_W },
  ];
  return { x0, x1: x0 + ROOM_W, cx, z0: ROW_Z0[1], z1: ROW_Z0[2] + ROOM_D, doors };
}
export const LOUNGE_ROOM = sharedRoom(0);
export const MEETING_ROOM = sharedRoom(COLUMNS - 1);

/** AYAS's office is four rooms wide and both middle rows deep, in the centre of the building. */
export const AYAS_FIRST_COL = 2;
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

export const MEETING_TABLE: XZ = [MEETING_ROOM.cx - 0.2, 0];
export const MEETING_SEATS = [-1.3, 0, 1.3].flatMap((dx) => [
  { x: MEETING_TABLE[0] + dx, z: 1.07, yaw: Math.PI },
  { x: MEETING_TABLE[0] + dx, z: -1.07, yaw: 0 },
]);
// The lounge sofa stands against the lounge's left wall facing +x; its two seats face the coffee table.
export const LOUNGE_SOFA: XZ = [LOUNGE_ROOM.x0 + 0.65, 0];
export const LOUNGE_SEATS = [
  { x: LOUNGE_SOFA[0] + 0.4, z: -0.9, yaw: Math.PI / 2 },
  { x: LOUNGE_SOFA[0] + 0.4, z: 0.9, yaw: Math.PI / 2 },
] as const;
/** Seats behind a table or a sofa are reached from the door on their own side, round the furniture. */
const sideApproach = (seat: { x: number; z: number }, aisleZ: number, aisleX: number) => (door: Door): readonly XZ[] | null =>
  (door.wallZ > 0) === (seat.z > 0) ? [[door.x, Math.sign(seat.z) * aisleZ], [aisleX, Math.sign(seat.z) * aisleZ]] : null;
export const meetingSpot = (index: number): Spot => {
  const seat = MEETING_SEATS[index]!;
  return { room: "meeting", ...seat, approach: sideApproach(seat, 1.85, seat.x) };
};
export const loungeSpot = (index: number): Spot => {
  const seat = LOUNGE_SEATS[index]!;
  return { room: "lounge", ...seat, approach: sideApproach(seat, 1.35, LOUNGE_SOFA[0] + 0.8) };
};

/**
 * The bedroom (yatakhane): one long room on its own corridor with two rows of beds lying along x (head to the left),
 * an aisle between the rows and two doors in the corridor wall. The doors stand where a bed slot of the near row is left
 * empty, so no bed ever blocks a door lane. 12 slots per row; the near row gives up the two door slots (10 beds) and the
 * far row gives up its last slot to a wardrobe (11 beds): 21 beds, one per worker.
 */
export const BED_LENGTH = 2.1;
export const BED_WIDTH = 0.92;
export const BEDROOM = (() => {
  const z0 = ROW_Z0[BEDROOM_ROW];
  const z1 = z0 + ROOM_D;
  const slots = 12;
  const first = ROOMS_X0 + 1.6;
  const last = ROOMS_X1 - 1.6;
  const pitch = (last - first) / (slots - 1);
  const slotX = (index: number) => first + pitch * index;
  const doorSlots = [3, 8] as const;
  const doors: readonly Door[] = doorSlots.map((slot) => ({ x: slotX(slot), wallZ: z0, corrZ: CORRIDOR_Z[2], width: 1.5 }));
  return {
    x0: ROOMS_X0, x1: ROOMS_X1, z0, z1, doors, doorSlots, slots, slotX, pitch,
    /** The aisle between the two bed rows: where a worker walks to the foot of its bed. */
    aisleZ: (z0 + z1) / 2,
    nearRowZ: z0 + 0.62,
    farRowZ: z1 - 0.62,
    wardrobeX: slotX(slots - 1),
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
    if (slot < BEDROOM.slots - 1) {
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
  radar: { col: 0, row: 0 }, arastirma: { col: 1, row: 0 }, ortam: { col: 2, row: 0 }, kurgu: { col: 3, row: 0 },
  mizah: { col: 4, row: 0 }, kostum: { col: 5, row: 0 }, kalite: { col: 6, row: 0 }, beceri: { col: 7, row: 0 },
  tarih: { col: 1, row: 1 }, analist: { col: 1, row: 2 }, yayinci: { col: 6, row: 1 }, muhasebe: { col: 6, row: 2 },
  ses: { col: 0, row: 3 }, denetci: { col: 1, row: 3 }, guvenlik: { col: 2, row: 3 }, gozcu: { col: 3, row: 3 },
  onarim: { col: 4, row: 3 }, gelistirici: { col: 5, row: 3 }, cirak: { col: 6, row: 3 }, depo: { col: 7, row: 3 },
};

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
  ["ayas", AYAS_DOORS], ["lounge", LOUNGE_ROOM.doors], ["meeting", MEETING_ROOM.doors], ["bedroom", BEDROOM.doors],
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
