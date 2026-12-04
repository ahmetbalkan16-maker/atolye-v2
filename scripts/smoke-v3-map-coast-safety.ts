import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Episode } from "../src/lib/v3/episode/EpisodeTypes";
import { inOutline } from "../src/lib/v3/maps/AdminUnits";
import { buildingsOnLand, withCoast, type MapData } from "../src/lib/v3/maps/MapBuilder";
import { cityLandFallback } from "../src/lib/v3/maps/MapGround";

const episode = JSON.parse(readFileSync("content/v3/ornekler/harita-fetih-1453-yakin.json", "utf8")) as Episode;
const map = episode.sahneler.find((scene) => scene.id === "y1-surlar")?.harita;
assert.ok(map, "the close Constantinople sample has a map");

// With no detailed OSM coast, the written old-city boundary still identifies land beneath Hagia Sophia.
const fallback = cityLandFallback(map, []);
assert.ok(fallback, "the explicit city outline provides a bounded fallback patch");
assert.equal(fallback.closeWater, false, "a city patch does not claim precise open water");
assert.equal(inOutline(28.9802, 41.0086, fallback.land), true, "Hagia Sophia sits inside Constantinople's land outline");
assert.equal(inOutline(29.2, 41.2, fallback.land), false, "the patch does not make distant water land");

const base: MapData = { land: [], lakes: [], rivers: [], countries: new Map() };
const patched = withCoast(base, fallback);
assert.equal(patched.closeWater, false, "synthetic fallback never makes ship/coast logic treat water as verified");
assert.equal(inOutline(28.9802, 41.0086, patched.land), true, "assert.equal(inOutline(28.9802, 41.0086, patched.land), true)");

const mapWithOffshore = {
  ...map,
  yapilar: [...(map.yapilar ?? []), { tur: "kule" as const, ad: "invalid offshore tower", konum: [29.2, 41.2] as [number, number] }],
};
const visible = buildingsOnLand(mapWithOffshore, ([lon, lat]) => inOutline(lon, lat, patched.land));
assert.ok(visible.some(({ building }) => building.ad === "Hagia Sophia"), "the real landmark remains visible on the fallback patch");
assert.ok(!visible.some(({ building }) => building.ad === "invalid offshore tower"), "off-land structures are omitted instead of being drawn at sea");

console.log("V3 close-map coast safety: 8 PASS (fallback city land, verified-water semantics, land-only structures)");
