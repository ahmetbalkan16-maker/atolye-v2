import assert from "node:assert/strict";
import { mapView, type MapWorld } from "../src/lib/v3/maps/MapBuilder";
import { reliefDetailPatches, RELIEF_DETAIL_MAX_KM } from "../src/lib/v3/maps/Relief";

const worldFor = (widths: readonly { center: readonly [number, number]; km: number }[]): MapWorld => {
  const view = mapView([0, 0], 30_000, 16_000, 9_000);
  return {
    view,
    bounds: { west: view.lon0 - view.spanLon / 2, east: view.lon0 + view.spanLon / 2, south: view.lat0 - view.spanLat / 2, north: view.lat0 + view.spanLat / 2 },
    keys: widths.map(({ center, km }) => ({ view: mapView(center, km, 1_920, 1_080) })),
  };
};

const duplicateWorld = worldFor([
  { center: [0, 0], km: 5_000 },
  { center: [30, 20], km: 900 },
  { center: [30.5, 20], km: 850 },
  { center: [-60, -10], km: 700 },
]);
const duplicateStops = reliefDetailPatches(duplicateWorld);
assert.equal(duplicateStops.length, 2, "near-identical camera stops share one elevation crop");
assert.ok(duplicateStops.every((patch) => patch.width > 0 && patch.height > 0), "assert.ok(duplicateStops.every((patch) => patch.width > 0 && patch.height > 0))");
assert.ok(duplicateStops.every((patch) => patch.x >= 0 && patch.y >= 0 && patch.x + patch.width <= duplicateWorld.view.width), "assert.ok(duplicateStops.every((patch) => patch.x >= 0 && patch.y >= 0 && patch.x + patch.width <= duplicateWorld.view.width))");

const bounded = reliefDetailPatches(worldFor([
  { center: [0, 0], km: 5_000 },
  { center: [30, 20], km: 1_600 },
  { center: [-60, -10], km: 1_100 },
  { center: [70, 30], km: 600 },
  { center: [-100, 30], km: 300 },
]));
assert.equal(bounded.length, 3, "terrain detail work is capped at three distinct camera stops");
assert.ok(bounded.every((patch) => {
  const view = patch.world.keys[0]!.view;
  return view.spanLon * 111.32 * Math.max(0.2, Math.cos((view.lat0 * Math.PI) / 180)) <= RELIEF_DETAIL_MAX_KM * 1.02;
}), "assert.ok(bounded.every((patch) => {\n  const view = patch.world.keys[0]!.view;\n  return view.spanLon * 111.32 * Math.max(0.2, Math.cos((view.lat0 * Math.PI) / 180)) <= RELIEF_DETAIL_MAX_KM * 1.02;\n}))");
assert.equal(reliefDetailPatches(worldFor([{ center: [0, 0], km: RELIEF_DETAIL_MAX_KM + 1 }])).length, 0, "wide views keep the lightweight overview relief");

console.log("V3 map relief: 7 PASS (close-stop selection, deduplication, patch bounds, three-patch cap, wide-view cutoff)");
