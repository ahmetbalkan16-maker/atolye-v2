/**
 * V3 smoke: the channel art (owner, 3 Dec 2026): the banner and icon compositions are registered with YouTube's sizes, the
 * layout keeps the title block and all six characters inside the 1546x423 safe area (the characters outside the title
 * column and each other's faces' reach), six categories give six different characters, the owner's lettering is on the art,
 * the code-drawn accessories carry nothing a pack loader would refuse and the king's sword stays sheathed. Offline.
 * Run: npx tsx scripts/smoke-v3-channel-art.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CHANNEL_CAST, codeAccessories, CODE_PACK, packCast } from "../remotion-v3/src/scene/channelArtCast";
import {
  BANNER_H,
  BANNER_W,
  bannerLayout,
  boxesOverlap,
  boxInside,
  CHANNEL_ART_COMPOSITIONS,
  CHANNEL_CATEGORIES,
  doodlePlan,
  ICON_SIZE,
  SAFE,
  SCHEDULE_LINE,
  TAGLINE_LINES,
  TITLE_COLUMN,
  TITLE_LINES,
} from "../remotion-v3/src/scene/channelArtLayout";
import { svgBody } from "../src/lib/v3/costumes/CostumePackLoader";

let scenarios = 0;
function scenario(name: string, fn: () => void) {
  try {
    fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
}

const root = readFileSync(path.join(process.cwd(), "remotion-v3", "src", "Root.tsx"), "utf8");

scenario("compositions are registered with the right sizes", () => {
  assert.equal(CHANNEL_ART_COMPOSITIONS.banner, "ChannelBanner", "assert.equal(CHANNEL_ART_COMPOSITIONS.banner, \"ChannelBanner\")");
  assert.equal(CHANNEL_ART_COMPOSITIONS.icon, "ChannelIcon", "assert.equal(CHANNEL_ART_COMPOSITIONS.icon, \"ChannelIcon\")");
  assert.equal(BANNER_W, 2560, "assert.equal(BANNER_W, 2560)");
  assert.equal(BANNER_H, 1440, "assert.equal(BANNER_H, 1440)");
  assert.equal(ICON_SIZE, 800, "assert.equal(ICON_SIZE, 800)");
  assert.match(root, /id=\{CHANNEL_ART_COMPOSITIONS\.banner\}[^>]*width=\{BANNER_W\} height=\{BANNER_H\}/);
  assert.match(root, /id=\{CHANNEL_ART_COMPOSITIONS\.icon\}[^>]*width=\{ICON_SIZE\} height=\{ICON_SIZE\}/);
  // The safe area is YouTube's: 1546x423 centred on the canvas.
  assert.deepEqual(SAFE, { x: (2560 - 1546) / 2, y: (1440 - 423) / 2 - 0.5, w: 1546, h: 423 }, "assert.deepEqual(SAFE, { x: (2560 - 1546) / 2, y: (1440 - 423) / 2 - 0.5, w: 1546, h: 423 })");
});

scenario("the title block and every character stand inside the safe area", () => {
  const layout = bannerLayout();
  assert.ok(boxInside(layout.title), "title");
  assert.ok(boxInside(layout.tagline), "tagline");
  assert.ok(boxInside(layout.schedule), "schedule line");
  assert.ok(boxInside(TITLE_COLUMN), "title column");
  for (const slot of layout.slots) assert.ok(boxInside(slot.box), `${slot.category} box ${JSON.stringify(slot.box)}`);
});

scenario("characters keep out of the lettering and the lettering does not overlap itself", () => {
  const layout = bannerLayout();
  for (const slot of layout.slots) {
    for (const [name, box] of [["title", layout.title], ["tagline", layout.tagline], ["schedule", layout.schedule]] as const) {
      assert.ok(!boxesOverlap(slot.box, box), `${slot.category} overlaps the ${name}`);
    }
  }
  assert.ok(!boxesOverlap(layout.title, layout.tagline), "assert.ok(!boxesOverlap(layout.title, layout.tagline))");
  assert.ok(!boxesOverlap(layout.tagline, layout.schedule), "assert.ok(!boxesOverlap(layout.tagline, layout.schedule))");
});

scenario("six categories give six distinct characters, three on each side facing the title", () => {
  const layout = bannerLayout();
  assert.equal(CHANNEL_CATEGORIES.length, 6, "assert.equal(CHANNEL_CATEGORIES.length, 6)");
  assert.equal(layout.slots.length, 6, "assert.equal(layout.slots.length, 6)");
  assert.equal(CHANNEL_CAST.length, 6, "assert.equal(CHANNEL_CAST.length, 6)");
  assert.deepEqual(layout.slots.map((s) => s.category), [...CHANNEL_CATEGORIES], "assert.deepEqual(layout.slots.map((s) => s.category), [...CHANNEL_CATEGORIES])");
  assert.deepEqual(CHANNEL_CAST.map((c) => c.category), [...CHANNEL_CATEGORIES], "assert.deepEqual(CHANNEL_CAST.map((c) => c.category), [...CHANNEL_CATEGORIES])");
  assert.equal(new Set(CHANNEL_CAST.map((c) => c.member.id)).size, 6, "assert.equal(new Set(CHANNEL_CAST.map((c) => c.member.id)).size, 6)");
  assert.equal(new Set(CHANNEL_CAST.map((c) => JSON.stringify(c.member.costume))).size, 6, "assert.equal(new Set(CHANNEL_CAST.map((c) => JSON.stringify(c.member.costume))).size, 6)");
  assert.deepEqual(layout.slots.map((s) => s.facing), ["right", "right", "right", "left", "left", "left"], "assert.deepEqual(layout.slots.map((s) => s.facing), [\"right\", \"right\", \"right\", \"left\", \"left\", \"left\"])");
  assert.ok(layout.slots.every((s) => s.scale === layout.slots[0]!.scale), "one scale for the whole cast");
  for (const c of CHANNEL_CAST) assert.equal(c.member.style, "kukla", "the videos' own puppet");
});

scenario("the owner's lettering is on the art", () => {
  assert.equal(SCHEDULE_LINE, "New Shorts every Tue · Thu · Sat", "assert.equal(SCHEDULE_LINE, \"New Shorts every Tue · Thu · Sat\")");
  assert.equal(TITLE_LINES.join(" "), "Crowns & Doodles", "assert.equal(TITLE_LINES.join(\" \"), \"Crowns & Doodles\")");
  assert.equal(TAGLINE_LINES.join(" "), "History, money, science & space — drawn by hand, told with a grin", "assert.equal(TAGLINE_LINES.join(\" \"), \"History, money, science & space — drawn by hand, told with a grin\")");
});

scenario("the code-drawn accessories are safe, complete and monetization-clean", () => {
  const accessories = codeAccessories();
  const ids = new Set(accessories.map((a) => a.id));
  for (const { member } of CHANNEL_CAST) {
    const c = member.costume;
    for (const ref of [c.head, c.handFront, c.handBack]) if (ref?.startsWith(`${CODE_PACK}/`)) assert.ok(ids.has(ref), `${member.id}: ${ref} is not drawn`);
  }
  for (const a of accessories) {
    // The pack loader's own refusal list (svgBody): nothing that reaches outside the document or runs.
    assert.doesNotThrow(() => svgBody(`<svg xmlns="http://www.w3.org/2000/svg">${a.markup}</svg>`, a.id), a.id);
    assert.ok(!/<text\b|<image\b/i.test(a.markup), `${a.id}: no lettering, logo or picture inside a prop`);
  }
  // The sword stays sheathed: the held item is a scabbard with a rounded tip, never a blade.
  const sword = accessories.find((a) => a.id === `${CODE_PACK}/scabbard`)!;
  assert.equal(sword.grip, true, "assert.equal(sword.grip, true)");
  assert.ok(!/ottoman-1453\/kilic|kilic/.test(JSON.stringify(CHANNEL_CAST)), "no drawn blade in the cast");
  // No NASA-style insignia: the astronaut wears no chest piece or patch.
  const astronaut = CHANNEL_CAST[5]!.member.costume;
  assert.equal(astronaut.chest, undefined, "assert.equal(astronaut.chest, undefined)");
  // The loader gets only pack accessories.
  for (const m of packCast()) for (const ref of [m.costume.head, m.costume.handFront]) assert.ok(!ref?.startsWith(`${CODE_PACK}/`), "assert.ok(!ref?.startsWith(`${CODE_PACK}/`))");
});

scenario("the background doodles come from our videos and are stable", () => {
  const plan = doodlePlan();
  const kinds = new Set(plan.map((d) => d.kind));
  for (const k of ["map", "crown", "chart", "rocket", "flask", "coin"] as const) assert.ok(kinds.has(k), `doodle ${k}`);
  assert.deepEqual(plan, doodlePlan(), "the same picture on every render");
  assert.ok(plan.some((d) => d.ground === "parchment") && plan.some((d) => d.ground === "night"), "assert.ok(plan.some((d) => d.ground === \"parchment\") && plan.some((d) => d.ground === \"night\"))");
});

console.log(`PASS (${scenarios} scenarios)`);
