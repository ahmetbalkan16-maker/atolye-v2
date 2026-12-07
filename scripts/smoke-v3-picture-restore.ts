/**
 * V3 smoke: restoring faded period pictures on download (narrow grey range → tonal stretch, yellowed paper → half-cast
 * removal). Pure plan scenarios, sharp round trips on generated pictures, and a source check of the Commons hook.
 * Run: npx tsx scripts/smoke-v3-picture-restore.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { MAX_GAIN, planRestore, restorePicture } from "../src/lib/v3/backgrounds/PictureRestore";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
}

/** Deterministic noise, so a failed comparison can be reproduced. */
function noise(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

/** A 200×150 JPEG whose grey follows `valueAt` (plus a little grain, as any scan has). */
async function generatedJpeg(valueAt: (x: number, y: number) => number, seed: number): Promise<Buffer> {
  const width = 200;
  const height = 150;
  const rnd = noise(seed);
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = Math.max(0, Math.min(255, Math.round(valueAt(x, y) + (rnd() - 0.5) * 8)));
      const i = (y * width + x) * 3;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
}

/** The 0.5th..99.5th grey percentile spread of a picture, measured independently of the module under test. */
async function toneSpread(buf: Buffer): Promise<number> {
  const { data, info } = await sharp(buf).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  const grey = new Float64Array(n);
  for (let i = 0; i < n; i++) grey[i] = 0.2126 * data[i * 3]! + 0.7152 * data[i * 3 + 1]! + 0.0722 * data[i * 3 + 2]!;
  const sorted = grey.slice().sort();
  const at = (p: number) => sorted[Math.round((sorted.length - 1) * p)]!;
  return at(0.995) - at(0.005);
}

async function main() {
  await scenario("A: a picture with a wide tonal range is left alone", () => {
    assert.equal(planRestore({ lo: 5, hi: 250, mean: 120, paperRgb: [240, 238, 230] }), undefined);
    assert.equal(planRestore({ lo: 40, hi: 210, mean: 125, paperRgb: [200, 195, 185] }), undefined, "spread exactly 170: already usable");
    assert.equal(planRestore({ lo: Number.NaN, hi: 200, mean: 120, paperRgb: [230, 225, 210] }), undefined, "a broken measurement plans nothing");
  });

  await scenario("B: a faint sketch is stretched to the gain cap, anchored at its bright paper, and its yellow cast is halved", () => {
    const plan = planRestore({ lo: 185, hi: 237, mean: 220, paperRgb: [236, 232, 220] });
    assert.ok(plan);
    assert.equal(plan.gain, MAX_GAIN, "a 52-step range needs more than 1.5: the cap holds");
    assert.equal(plan.offset, 245 - MAX_GAIN * 237, "light paper keeps its white: hi lands on 245");
    assert.ok(Math.abs(plan.gain * plan.hi + plan.offset - 245) < 1e-9);
    assert.deepEqual(plan.paper, [236, 232, 220]);
    const [r, g, b] = plan.castGains!;
    assert.ok(r! < 1 && b! > 1 && g! < 1, "a yellowed paper: red and green pulled down, blue up");
    assert.ok(plan.castGains!.every((x) => x >= 0.85 && x <= 1.15));
    assert.ok([plan.lo, plan.hi, plan.gain, plan.offset, ...plan.castGains!].every(Number.isFinite), "never NaN or Infinity");
  });

  await scenario("C: a dark painting is stretched from its blacks and keeps the painter's warm light", () => {
    const plan = planRestore({ lo: 22, hi: 148, mean: 70, paperRgb: [150, 120, 80] });
    assert.ok(plan);
    assert.equal(plan.gain, MAX_GAIN);
    assert.equal(plan.offset, 10 - MAX_GAIN * 22, "a dark picture keeps its blacks: lo lands on 10");
    assert.ok(Math.abs(plan.gain * plan.lo + plan.offset - 10) < 1e-9);
    assert.equal(plan.castGains, undefined, "the paper is not bright (grey 117): no cast correction");
    assert.equal(plan.paper, undefined);
  });

  await scenario("D: an uncapped stretch maps lo to 10 and hi to 245", () => {
    const plan = planRestore({ lo: 60, hi: 220, mean: 140, paperRgb: [120, 110, 100] });
    assert.ok(plan);
    assert.ok(plan.gain < MAX_GAIN, "a 160-step range fits under the cap");
    assert.ok(Math.abs(plan.gain * plan.lo + plan.offset - 10) < 0.5);
    assert.ok(Math.abs(plan.gain * plan.hi + plan.offset - 245) < 0.5);
  });

  await scenario("E: a light-grey low-contrast JPEG comes back with a wider tonal range", async () => {
    const input = await generatedJpeg((x) => 208 + (14 * x) / 199, 7);
    const before = await toneSpread(input);
    assert.ok(before < 170, `the fixture is faded (spread ${before})`);
    const { buf, plan } = await restorePicture(input);
    assert.ok(plan, "a faded picture gets a plan");
    assert.notEqual(buf, input);
    assert.ok((await sharp(buf).metadata()).format === "jpeg", "JPEG in, JPEG out");
    const after = await toneSpread(buf);
    assert.ok(after > before, `restored spread ${after} is wider than ${before}`);
  });

  await scenario("F: a wide-range picture is returned as the very same Buffer", async () => {
    const input = await generatedJpeg((x) => 8 + (240 * x) / 199, 11);
    assert.ok((await toneSpread(input)) >= 170, "the fixture is already fine");
    const { buf, plan } = await restorePicture(input);
    assert.ok(buf === input, "the original object, untouched");
    assert.equal(plan, undefined);
  });

  await scenario("G: garbage bytes are returned as they came, without a throw", async () => {
    const garbage = Buffer.from("this is not an image at all");
    const { buf, plan } = await restorePicture(garbage);
    assert.ok(buf === garbage);
    assert.equal(plan, undefined);
  });

  await scenario("H: downloadCommons restores stills only, keeps the original hash, and says a change was made", () => {
    const source = readFileSync(path.join(__dirname, "..", "src", "lib", "v3", "backgrounds", "CommonsProvider.ts"), "utf8");
    const fn = /export async function downloadCommons\([\s\S]*?\n}\n/.exec(source)?.[0];
    assert.ok(fn, "downloadCommons is found in CommonsProvider.ts");
    assert.match(fn, /restorePicture\(buf\)/, "the downloaded bytes go through the restorer");
    assert.match(fn, /STILL_FILE\.test\(outFile\)/, "only a still output is rewritten");
    assert.match(fn, /createHash\("sha256"\)\.update\(buf\)/, "the credit keeps the hash of the original download");
    assert.match(fn, /tones restored \(levels\/paper tint\)/, "a restored still says in its credit that it was changed");
    const declared = /^const STILL_FILE = \/(.+)\/i;$/m.exec(source)?.[1];
    assert.equal(declared, "\\.(jpe?g|png)$");
    const still = new RegExp(declared, "i");
    assert.ok(["a.JPG", "a.jpeg", "a.Png"].every((f) => still.test(f)), "jpeg and png stills are restored, whatever their case");
    assert.ok(!["a.webm", "a.mp4", "a.ogv", "a.gif", "a.svg", "a.tif", "a.tiff"].some((f) => still.test(f)), "video, animation and scientific files are left alone");
  });

  console.log(`V3 picture restore smoke: PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
