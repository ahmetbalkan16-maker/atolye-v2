/**
 * V3 smoke: what YouTube says about an uploaded video (owner, 30 Nov 2026: "YouTube her zaman kontrol edilecek"):
 * upload/privacy state, licence, made-for-kids, age rating, region limits and rejection reasons read through the Data
 * API against a fake client (no network), kept in a sidecar, flagged on the order and in AYAS's inbox, and read again
 * while YouTube processes the video. Run: npx tsx scripts/smoke-v3-youtube-status.ts
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { listOrders, type ProductionOrder } from "../src/lib/v3/orders/ProductionOrders";
import { type Fetcher, YOUTUBE_SCOPES } from "../src/lib/v3/publish/YoutubeAuth";
import { checkUploadedVideo, parseVideoStatus, readStatusHistory, readVideoStatus, recheckPublishedStatuses, RESTRICTION_PREFIX, statusRecheckDue, type StatusHistory } from "../src/lib/v3/publish/YoutubeVideoStatus";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  scenarios++;
  console.log(`  ✓ ${name}`);
}

const ID = "vid123456AB";
const NOW = new Date("2026-12-01T12:00:00Z");
const item = (status: Record<string, unknown>, contentDetails: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ items: [{ id: ID, status, contentDetails, ...extra }] });
const CLEAN = item({ uploadStatus: "processed", privacyStatus: "private", license: "youtube", embeddable: true, madeForKids: false, selfDeclaredMadeForKids: false, containsSyntheticMedia: false, publishAt: "2026-12-03T20:00:00Z" }, { licensedContent: false, contentRating: {} });

function fakeApi(answer: () => unknown, o: { status?: number } = {}) {
  const calls: { url: string; auth: string | null }[] = [];
  const fetcher: Fetcher = async (input, init) => {
    const url = String(input);
    if (url === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "at", expires_in: 3599 });
    if (url.startsWith("https://www.googleapis.com/youtube/v3/videos?")) {
      calls.push({ url, auth: new Headers(init?.headers).get("authorization") });
      return o.status ? Response.json({ error: {} }, { status: o.status }) : Response.json(answer());
    }
    throw new Error(`unexpected ${url}`);
  };
  return { fetcher, calls };
}

function world(order: Partial<ProductionOrder> = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "v3-ytstatus-"));
  mkdirSync(path.join(root, "_kutuphane", "siparisler"), { recursive: true });
  const o: ProductionOrder = { id: "o1", konu: "Kosova", donem: "1389", sure: "60sn", dil: "en", ton: "mizahi", kaynak: "ayas", olusturuldu: "2026-12-01T10:00:00Z", durum: "teslim", video: "x.mp4", yayin: { durum: "planlandi", onay: "2026-12-01T11:00:00Z", videoId: ID, url: `https://youtu.be/${ID}`, yayinZamani: "2026-12-03T20:00:00Z" }, ...order };
  const file = path.join(root, "_kutuphane", "siparisler", `${o.id}.json`);
  writeFileSync(file, JSON.stringify(o));
  return { root, file, order: o };
}

async function main(): Promise<void> {
  await scenario("a clean processed video reads clean; the API's silence about ads is recorded, not guessed", () => {
    const r = parseVideoStatus(CLEAN, ID, NOW, { privacy: "private" })!;
    assert.deepEqual(r.restrictions, []);
    assert.equal(r.uploadStatus, "processed");
    assert.equal(r.madeForKids, false);
    assert.equal(r.license, "youtube");
    assert.deepEqual(r.contentRating, {});
    assert.equal(r.monetization.exposedByApi, false);
    assert.match(r.monetization.note, /Studio/);
  });

  await scenario("everything restrictive is flagged: rejection, made for kids, licence, age rating, regions, embedding, an unexpected privacy", () => {
    const bad = parseVideoStatus(item({ uploadStatus: "rejected", rejectionReason: "copyright", privacyStatus: "unlisted", license: "creativeCommon", embeddable: false, madeForKids: true }, { contentRating: { ytRating: "ytAgeRestricted" }, regionRestriction: { blocked: ["DE", "FR"] } }), ID, NOW, { privacy: "private" })!;
    const all = bad.restrictions.join(" | ");
    for (const part of [/rejected.*copyright/, /çocuklara özel/, /creativeCommon/, /yaş sınırı.*ytAgeRestricted/, /2 ülkede engelli \(DE, FR\)/, /gömülmesi kapalı/, /gizlilik "unlisted"/]) assert.match(all, part);
    const only = parseVideoStatus(item({ uploadStatus: "processed", privacyStatus: "private", license: "youtube" }, { regionRestriction: { allowed: ["US"] } }), ID, NOW)!;
    assert.match(only.restrictions.join(), /yalnız 1 ülkede/);
    const exposed = parseVideoStatus(item({ uploadStatus: "processed" }, {}, { monetizationDetails: { access: { allowed: false } } }), ID, NOW)!;
    assert.equal(exposed.monetization.exposedByApi, true);
    assert.match(exposed.restrictions.join(), /gelir ayarı/);
    assert.equal(parseVideoStatus({ items: [] }, ID, NOW), undefined, "not in the answer");
    assert.equal(parseVideoStatus({ items: [{ id: "other", status: {} }] }, ID, NOW), undefined);
  });

  await scenario("readVideoStatus asks videos.list for status and contentDetails with the bearer token, and fails loudly on a refusal", async () => {
    const api = fakeApi(() => CLEAN);
    const r = await readVideoStatus(api.fetcher, "tok", ID, NOW);
    assert.equal(r?.videoId, ID);
    assert.equal(api.calls.length, 1);
    assert.match(api.calls[0]!.url, /part=status%2CcontentDetails&id=vid123456AB/);
    assert.equal(api.calls[0]!.auth, "Bearer tok");
    await assert.rejects(readVideoStatus(fakeApi(() => CLEAN, { status: 403 }).fetcher, "tok", ID, NOW), /YOUTUBE_VIDEO_STATUS: .*403/);
  });

  await scenario("checkUploadedVideo keeps the reading, flags a restriction on the order and in AYAS's inbox once, and clears it when YouTube lifts it", async () => {
    const w = world();
    w.order.yayin!.uyari = "kapak yüklenemedi";
    let answer: unknown = item({ uploadStatus: "processed", privacyStatus: "private", license: "youtube", madeForKids: true });
    const api = fakeApi(() => answer);
    const a = await checkUploadedVideo({ workRoot: w.root, orderFile: w.file, order: w.order, fetcher: api.fetcher, token: "tok", now: NOW });
    assert.match(a!.restrictions.join(), /çocuklara özel/);
    const saved = (await listOrders(w.root))[0]!.order;
    assert.ok(saved.yayin!.uyari!.startsWith("kapak yüklenemedi | " + RESTRICTION_PREFIX), "the other warning stays, the restriction is added");
    const inbox = path.join(w.root, "_kutuphane", "ayas-gelen-kutusu.jsonl");
    assert.equal(readFileSync(inbox, "utf8").trim().split("\n").length, 1);
    await checkUploadedVideo({ workRoot: w.root, orderFile: w.file, order: w.order, fetcher: api.fetcher, token: "tok", now: new Date(NOW.getTime() + 6 * 3_600_000) });
    assert.equal(readFileSync(inbox, "utf8").trim().split("\n").length, 1, "the same restriction is told once");
    assert.equal((await readStatusHistory(w.root, ID))!.readings.length, 2, "both readings are kept");
    answer = CLEAN;
    await checkUploadedVideo({ workRoot: w.root, orderFile: w.file, order: w.order, fetcher: api.fetcher, token: "tok", now: new Date(NOW.getTime() + 12 * 3_600_000) });
    assert.equal((await listOrders(w.root))[0]!.order.yayin!.uyari, "kapak yüklenemedi", "a lifted restriction leaves the other warning only");
    const noId = world({ yayin: { durum: "onaylandi", onay: "x" } });
    await assert.rejects(checkUploadedVideo({ workRoot: noId.root, orderFile: noId.file, order: noId.order, fetcher: api.fetcher, token: "tok" }), /no videoId/);
  });

  await scenario("a video missing from the answer leaves no reading and no false warning", async () => {
    const w = world();
    const r = await checkUploadedVideo({ workRoot: w.root, orderFile: w.file, order: w.order, fetcher: fakeApi(() => ({ items: [] })).fetcher, token: "tok", now: NOW });
    assert.equal(r, undefined);
    assert.equal(await readStatusHistory(w.root, ID), undefined);
    assert.equal((await listOrders(w.root))[0]!.order.yayin!.uyari, undefined);
  });

  await scenario("re-reading is due while YouTube processes (every 6 h) and once a day after, then stops", () => {
    const reading = (hoursAgo: number, uploadStatus: string) => ({ videoId: ID, checkedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(), uploadStatus, contentRating: {}, monetization: { exposedByApi: false, note: "" }, restrictions: [] });
    const h = (...readings: ReturnType<typeof reading>[]): StatusHistory => ({ videoId: ID, orderId: "o1", readings });
    assert.equal(statusRecheckDue(undefined, NOW), true, "never read");
    assert.equal(statusRecheckDue(h(reading(2, "uploaded")), NOW), false);
    assert.equal(statusRecheckDue(h(reading(7, "uploaded")), NOW), true);
    assert.equal(statusRecheckDue(h(reading(7, "processed")), NOW), false, "processed: next reading a day later");
    assert.equal(statusRecheckDue(h(reading(25, "processed")), NOW), true);
    assert.equal(statusRecheckDue(h(reading(60, "processed"), reading(25, "processed")), NOW), false, "two settled readings are enough");
  });

  await scenario("recheckPublishedStatuses reads the due videos through the owner's token and reports a restriction", async () => {
    const w = world();
    const dir = mkdtempSync(path.join(os.tmpdir(), "v3-ytstatus-sec-"));
    writeFileSync(path.join(dir, "client.json"), JSON.stringify({ installed: { client_id: "cid.apps.googleusercontent.com", client_secret: "sec" } }));
    writeFileSync(path.join(dir, "token.json"), JSON.stringify({ refreshToken: "rt", channelId: "UC1", channelTitle: "T", scope: YOUTUBE_SCOPES.join(" "), baglandi: "2026-11-30T00:00:00.000Z" }));
    const api = fakeApi(() => item({ uploadStatus: "processed", privacyStatus: "private", license: "youtube", madeForKids: false }, { contentRating: { ytRating: "ytAgeRestricted" } }));
    const lines = await recheckPublishedStatuses(w.root, { fetcher: api.fetcher, settings: { dir }, now: NOW });
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /o1: processed\/private — KISIT: yaş sınırı/);
    assert.equal(api.calls.length, 1);
    assert.deepEqual(await recheckPublishedStatuses(w.root, { fetcher: api.fetcher, settings: { dir }, now: new Date(NOW.getTime() + 3_600_000) }), [], "not due an hour later");
    assert.equal(api.calls.length, 1);
    const none = world({ yayin: { durum: "onaylandi", onay: "x" } });
    assert.deepEqual(await recheckPublishedStatuses(none.root, { fetcher: api.fetcher, settings: { dir }, now: NOW }), [], "an order not on the channel is never read");
    assert.deepEqual(await recheckPublishedStatuses(w.root, { fetcher: api.fetcher, settings: { dir: path.join(dir, "no-token") }, now: new Date(NOW.getTime() + 30 * 3_600_000) }), [], "no token: silent no-op");
    assert.ok(existsSync(path.join(w.root, "_kutuphane", "kanal", "youtube-status", `${ID}.json`)));
  });

  const producer = readFileSync(path.join(process.cwd(), "src", "lib", "v3", "publish", "PublishOrder.ts"), "utf8");
  await scenario("the upload pass reads the status after a successful upload and the watcher re-reads on its loop", () => {
    assert.match(producer, /checkUploadedVideo\(\{ workRoot, orderFile: file, order, fetcher: deps\.fetcher/);
    assert.match(readFileSync(path.join(process.cwd(), "scripts", "v3", "yapim.ts"), "utf8"), /recheckPublishedStatuses\(paths\.workRoot/);
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
