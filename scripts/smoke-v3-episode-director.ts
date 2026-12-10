/**
 * V3 smoke: Turkish speech text, episode validator, costume SVG filter, timeline and director.
 * Pure (no FFmpeg/GPU/network). Run: npx tsx scripts/smoke-v3-episode-director.ts
 */
import assert from "node:assert/strict";
import path from "node:path";
import { promises as fs } from "node:fs";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import { episodeRunningGags, episodeSummary, loadSeries, recordEpisode, runningGagTimeline, seriesBrief, seriesLabel, seriesText } from "../src/lib/v3/script/Series";
import { productionCommand } from "../src/lib/v3/orders/ProductionOrders";
import { topicPrompt } from "../src/lib/v3/research/SourceResearch";
import { applyParts, foreignFacePart, rowCells, STILL_ROW_MAX } from "../src/lib/v3/costumes/PartDesigner";
import { LEAD_MIN_HEIGHT, laterPhotograph, namesPerson, portraitFaceProblem, portraitQueries, traditionalPortrait } from "../src/lib/v3/faces/PortraitFaces";
import { previewUrls } from "../src/lib/v3/backgrounds/CommonsProvider";
import { cpuThrottled, healthLine, healthVerdict, waitForPcHealth } from "../src/lib/v3/util/PcHealth";
import { crowdCast, toRenderCast } from "../src/lib/v3/costumes/CastMapper";
import { CostumePackError, costumesRoot, loadAccessories, svgBody } from "../src/lib/v3/costumes/CostumePackLoader";
import { autoSlots, autoTransition, keepScreenSides, placeScene, BODY_HALF, beats, buildRenderPlan, toldWordAt, episodeLead, faithfulBubble, HOOK_S, infoCardsOf, openingHook, opensOnNarrator, sideStem, toldActs, toldChases, VERTICAL_MAX_ZOOM, VERTICAL_SPACING, withNamedHighlights, photoSequence, pictureShares, withPictures, rallyingCry, captionPages, cleanFrame, fillTempo, insertWindows, longestEmptyStretch, mapShotCamera, MAX_INSERT_S, normalizeCamera, noOpeningFlash, noShortShots, mapGlides, MAP_GLIDE_S, closeInsertTail, holdPictures, shortShots, placeCrowd, stageEmptyScenes, DESIGNED_CAPTIONS, isMapPicture, MAP_CAMERA_MOVE_S, MAP_SEEN_S, MAP_VIEW_HOLD_S, mapPictureFrom, realPictureCount } from "../src/lib/v3/director/Director";
import { blankOpening, cameraChangeFrames, LIP_SYNC_LEAD_FRAMES, MAP_PULSE_S, MAP_PULSE_ZOOM, mapPulse, OPENING_CHANGE_S, OPENING_TEMPO_S, openingBeats, openingTempoGaps, pictureChangeFrames, visemeFrame } from "../src/lib/v3/director/Director";
import { archetypeOf } from "../src/lib/v3/episode/CharacterArchetypes";
import { detectBeatGrid, MOOD_BPM, sceneBeatGrid, snapFrameToBeat } from "../src/lib/v3/mix/BeatSync";
import { AIRBRUSH_BORDER_PX, airbrushBorderStd, territoryBorderOpacity } from "../remotion-v3/src/scene/mapEffects";
import { MAP_STAGE_TALL, mapStageFor, outputFrame } from "../src/lib/v3/render/Format";
import type { Episode, EpisodeScene, MapUnits, SceneMap } from "../src/lib/v3/episode/EpisodeTypes";
import { TRANSITION_S, transitionFrames, type V3GeoMap, type V3Insert, type V3Transition, vehicleMoveFrames, vehiclePoints } from "../src/lib/v3/render/RenderPlanTypes";
import { isShorts, lengthOk, lengthTopS, SHORTS_SIZE, STAGE_SIZE } from "../src/lib/v3/render/Format";
import { momentDesign, momentText } from "../src/lib/v3/backgrounds/BackgroundDesigner";
import { designedCaption, maxDesignedPictures } from "../src/lib/v3/backgrounds/MomentPictures";
import { validateEpisode } from "../src/lib/v3/episode/EpisodeValidator";
import { worldDiveFloorKm, MAX_WORLD_DIVE, backgroundStates, buildGeoMap, type Polygon, TOLD_WORDS, clipRing, deepFront, separateFronts, spaceBadges, pullAshore, badgesBesideArmies, faceEnemy, formationPoints, lineKm, routScatter, shipLook, strengthValue, declutterMap, labelLines, labelPoint, mapStageX, mapView, mapWorld, placeStateLabels, project, shiftFor, STATE_COLOURS, cutRoute, overlandStretches, throughBreach, windingRoad, withCoast } from "../src/lib/v3/maps/MapBuilder";
import { badgeBox, cameraStops, nameBox } from "../src/lib/v3/maps/CloseLabels";
import { landTest, shipStarts, siegeAfterShots, withShipsAfloat } from "../src/lib/v3/maps/MapBuilder";
import { badgeRoom, chapterOf, CLOSE_MAP_TILT_DEG, closeMapTilt, closeUnitStyle, mapActionLines, mapLooksUsed, mapTilt, mapViews, MEDIUM_TILT_DEG, MEDIUM_TILT_MAX_KM, TILT_BADGE_TALL, TILT_WORLD_SPAN, tiltDegFor, withBothViews } from "../src/lib/v3/maps/MapBuilder";
import { TILT_GLIDE_S, TILT_WORLD_PAST, tiltAt, tiltProject, tiltSeen, tiltShare } from "../remotion-v3/src/scene/tilt";
import { actionFrames, behindFigure, besideAction, clearAtEveryStop, frameLineAction, framesAction, lineAction, loneMisses, loneWindowCentre, shortWindow, standingAt } from "../src/lib/v3/maps/UnitFraming";
import { mapFramingFaults, mapViewMix } from "../src/lib/v3/council/MapFramingCheck";
import { shortsUiCover } from "../src/lib/v3/council/LayoutCheck";
import { castleRing, castleStyleFor, fitWall, joinPieces, kmBetween, roundness, stripCentreline } from "../src/lib/v3/maps/CastleShapes";
import { closeBox, closeSiteLookup, type LibraryBox, libraryBoxFor, placeWall, prepareCloseMaps, snapMapToRealWall, siteFromNominatim, siteFromOverpass, standingIn, tagYear } from "../src/lib/v3/maps/CloseSite";
import { fillSiegeMap, shipLacks, siegeMapLacks } from "../src/lib/v3/maps/SiegeMap";
import { ambushMapLacks, isAmbushMap, toldFog } from "../src/lib/v3/maps/AmbushMap";
import { landOf } from "../src/lib/v3/maps/LandUnits";
import { directBattleMaps, keepOpeningOnMap, mapProblems, markMapPictures, toldNotShown, settleFallMarks, shareProblems, toldKilled } from "../src/lib/v3/script/MapRules";
import { mapSpeakers, sideStems } from "../src/lib/v3/maps/MapSpeakers";
import { closeTiles, reliefSize, slopeAngleShade } from "../src/lib/v3/maps/Relief";
import { assembleLand, chainWays, joinRings, riversFromOverpass, closeCoastFor, closeRiversFor, coastBox, coastBoxes, coastFile, coveringCoastBox, inland, keepCoastBox, riverBoxes, riverFile, simplifyLine } from "../src/lib/v3/maps/CloseCoast";
import { applyAtlasErrata, ATLAS_ERRATA, atlasYear, clipToConvex, isPolity, nearestSnapshots, snapshotFile, withAtlasYears } from "../src/lib/v3/maps/HistoricalBorders";
import { CLOSE_MIN_ZOOM_KM, MIN_ZOOM_KM, withRouteZoom, zoomOnShortRoutes } from "../src/lib/v3/maps/RouteZoom";
import { ADMIN_QUANT_DEG, assignUnits, coastEdges, dissolve, inStateLand, unitsIn } from "../src/lib/v3/maps/AdminUnits";
import { separateTokens } from "../remotion-v3/src/scene/unitLayout";
import { chartLayout } from "../remotion-v3/src/scene/chartLayout";
import { wrappedLines } from "../remotion-v3/src/scene/textWrap";
import { beatAim, beatAt, MAP_BEAT_ID, mapBeats, pairAim, windowAims, windowArrival, windowCentre, windowDeparture, withMapBeats } from "../remotion-v3/src/scene/verticalWindow";
import { exitFrames, FLASH_PEAK, insertOpacity, transitionLook, transitionProgress } from "../remotion-v3/src/scene/transitions";
import { CAMERA_MOVE_S, cameraAt as mapCameraAt } from "../remotion-v3/src/scene/mapCamera";
import { drift } from "../remotion-v3/src/character/rig";
import { badgeEdgeFit, badgeEdgeFits, badgeExtent, barTop, dotLegend, hudBoxes, labelSpot, legendScaleText, stampBox } from "../remotion-v3/src/scene/hudLayout";
import { checkEpisodePlaces, checkMapPlaces, decidePlace, distanceKm, placeToleranceKm } from "../src/lib/v3/maps/PlaceCheck";
import type { AIProvider } from "../src/lib/ai/providers/AIProvider";
import { CouncilLog } from "../src/lib/v3/council/Council";
import { normalizeDraft, shipboardSet } from "../src/lib/v3/script/DraftNormalizer";
import { wordBudget, writingPrompt } from "../src/lib/v3/script/ScriptPrompts";
import { LABEL_CHAR_W } from "../src/lib/v3/maps/LabelText";
import { narrateMoves, NEXT_MOVE_S, unitWords, wordStem } from "../src/lib/v3/maps/NarratedMoves";
import { portraitRetry } from "../src/lib/v3/faces/LikenessDesigner";
import { V3Budget } from "../src/lib/v3/script/V3Budget";
import { chiefOnPart, colourName, enforceSumptuaryLaws, historianOnPart, lessonBlock, qualifyParts, reviewCostumes, sumptuaryViolations } from "../src/lib/v3/wardrobe/WardrobeBrain";
import { buildTimeline, DEFAULT_TIMELINE, edgeSilence, fitTimeline, hasReactionAct, type LineAudio, MIN_PAUSE_SHARE } from "../src/lib/v3/timeline/Timeline";
import { normalizeForSpeech, numberToTurkish, ordinalTurkish } from "../src/lib/v3/tts/TurkishText";
import { closeWaterFor } from "../src/lib/v3/maps/MapGround";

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

const castBase = {
  kostum_paketi: "ottoman-1453",
  renk: "#b3263a",
  konusma_tarzi: "test",
  gorunur: true,
  kostum: { giysi: "kaftan" as const, renkler: { ana: "#b3263a", ikincil: "#e8b23a", ic: "#f3d27a", sus: "#e8b23a" }, bas: "padisah-kavugu", ayakkabi: "sari-mest" },
};

/** A unit's formation on a line (MapUnits.yerler). */
type MapUnitsYer = MapUnits["yerler"][number];

function sampleEpisode(): Episode {
  return {
    id: "test-bolum",
    baslik: "Test",
    konu: "Test konusu",
    donem: "1452",
    hedef_sure_sn: 60,
    ton: "mizahi",
    kaynaklar: [{ id: "tdv-rumeli", kunye: "TDV İslâm Ansiklopedisi, Rumeli Hisarı", url: "https://islamansiklopedisi.org.tr/rumeli-hisari" }],
    oyuncu_kadrosu: [
      { id: "anlatici", ad: "Anlatıcı", rol: "anlatıcı", kostum_paketi: "", renk: "#1d1b26", ses_id: "anlatici", konusma_tarzi: "samimi", gorunur: false },
      { ...castBase, id: "mehmed", ad: "II. Mehmed", rol: "padişah", ses_id: "mehmed" },
      { ...castBase, id: "halil", ad: "Halil Paşa", rol: "sadrazam", ses_id: "halil", kostum: { ...castBase.kostum, giysi: "cubbe", bas: "vezir-sarigi", sakal: "sakal-beyaz" } },
    ],
    sahneler: [
      {
        id: "acilis",
        sure_hedef: 10,
        mekan: "Edirne Sarayı",
        arka_plan_sorgusu: { tr: "saray", en: "palace" },
        duygu: "merak",
        muzik_ruh_hali: "merak",
        satirlar: [
          { karakter: "anlatici", metin: "Yıl 1452. Genç bir padişah büyük bir karar veriyor.", duygu: "notr", kaynak: ["tdv-rumeli"] },
          { karakter: "mehmed", metin: "Konstantiniyye'yi alacağım!", duygu: "kararli", jest: "isaret_et", hedef: "halil" },
          { karakter: "halil", metin: "Sultanım, o surlar bin yıldır aşılamadı!", duygu: "saskin", efekt: "unlem" },
          { karakter: "mehmed", metin: "Ben de kimse değilim, Halil Paşa.", duygu: "sinsi", kurgu: true },
        ],
      },
    ],
  };
}

function fakeAudio(duration: number): LineAudio {
  return { file: "x.wav", duration, visemes: [{ t: 0, v: "B" }, { t: 0.2, v: "D" }, { t: duration - 0.1, v: "X" }], words: [], lipSync: "rms" };
}

const formationLat = (step: object) => { const y = step as { kume?: readonly [number, number]; cephe?: readonly (readonly [number, number])[] }; return y.kume ? y.kume[1] : y.cephe!.reduce((a, p) => a + p[1], 0) / y.cephe!.length; };

async function main() {
  await scenario("A numbers", () => {
    assert.equal(numberToTurkish(1453), "bin dört yüz elli üç");
    assert.equal(numberToTurkish(1000), "bin");
    assert.equal(numberToTurkish(2023), "iki bin yirmi üç");
    assert.equal(numberToTurkish(0), "sıfır");
    assert.equal(numberToTurkish(100), "yüz");
    assert.equal(numberToTurkish(1100), "bin yüz");
    assert.equal(numberToTurkish(700), "yedi yüz");
    assert.equal(ordinalTurkish(11), "on birinci");
    assert.equal(ordinalTurkish(2), "ikinci");
  });

  await scenario("B speech text", () => {
    assert.equal(normalizeForSpeech("II. Mehmed 1453'te kuşattı."), "İkinci Mehmed bin dört yüz elli üç'te kuşattı.");
    assert.equal(normalizeForSpeech("XI. Konstantinos geldi."), "On birinci Konstantinos geldi.");
    assert.equal(normalizeForSpeech("15. yüzyıl"), "on beşinci yüzyıl");
    assert.equal(normalizeForSpeech("Giustiniani geldi.", { kelimeler: { Giustiniani: "Custiniyani" } }), "Custiniyani geldi.");
    // Whole words only: a lexicon key inside a longer word is left alone.
    assert.equal(normalizeForSpeech("Urbanlar", { kelimeler: { Urban: "Orban" } }), "Urbanlar");
  });

  await scenario("C validator accepts the sample", () => {
    const v = validateEpisode(sampleEpisode());
    assert.equal(v.ok, true, JSON.stringify(v.errors));
    assert.equal(v.metrics.lineCount, 4);
    assert.equal(v.metrics.dialogueSceneRatio, 1);
    assert.equal(v.metrics.narratorClaimsWithoutSource, 0);
  });

  await scenario("D validator refusals and warnings", () => {
    const bad = structuredClone(sampleEpisode()) as unknown as { sahneler: { satirlar: Record<string, unknown>[] }[] };
    bad.sahneler[0]!.satirlar.push({ karakter: "yok", metin: "Merhaba", duygu: "notr" });
    bad.sahneler[0]!.satirlar.push({ karakter: "halil", metin: "Ulan bu ne!", duygu: "kizgin" });
    bad.sahneler[0]!.satirlar.push({ karakter: "anlatici", metin: "Kuşatma tam 53 gün sürdü.", duygu: "notr" });
    bad.sahneler[0]!.satirlar.push({ karakter: "anlatici", metin: "Paşa rüşvet aldı.", duygu: "notr", rivayet: true, kaynak: ["tdv-rumeli"] });
    const v = validateEpisode(bad);
    assert.equal(v.ok, false);
    const codes = v.errors.map((e) => e.code);
    assert.ok(codes.includes("SATIR_KARAKTER"));
    assert.ok(codes.includes("USLUP_ARGO"));
    const warnings = v.warnings.map((w) => w.code);
    assert.ok(warnings.includes("KAYNAK_YOK"));
    assert.ok(warnings.includes("RIVAYET_IFADESI"));
    assert.equal(validateEpisode(null).ok, false);
  });

  await scenario("E costume SVG filter", () => {
    assert.equal(svgBody('<svg viewBox="0 0 1 1"><path d="M0 0" style="fill:#fff"/></svg>', "t"), '<path d="M0 0" style="fill:#fff"/>');
    for (const evil of ['<svg><script>alert(1)</script></svg>', '<svg><image href="x.png"/></svg>', '<svg><path style="fill:url(#a)"/></svg>', '<svg><path onload="x()"/></svg>', "<g/>"]) {
      assert.throws(() => svgBody(evil, "t"), CostumePackError);
    }
  });

  await scenario("F costume packs load for the Fatih cast", async () => {
    const ep = sampleEpisode();
    const cast = toRenderCast(ep.oyuncu_kadrosu, "kukla");
    assert.deepEqual(cast.map((c) => c.id), ["mehmed", "halil"]);
    const acc = await loadAccessories(costumesRoot(path.resolve(__dirname, "..")), cast);
    assert.deepEqual(acc.map((a) => a.id).sort(), ["ottoman-1453/padisah-kavugu", "ottoman-1453/sakal-beyaz", "ottoman-1453/vezir-sarigi"]);
    await assert.rejects(loadAccessories(costumesRoot(path.resolve(__dirname, "..")), [{ ...cast[0]!, costume: { ...cast[0]!.costume, head: "fes" } }]), CostumePackError);
    // A sword is gripped (the fist never opens around it); a map is not.
    const held = await loadAccessories(costumesRoot(path.resolve(__dirname, "..")), [{ ...cast[0]!, costume: { ...cast[0]!.costume, handBack: "kilic", handFront: "harita" } }]);
    assert.equal(held.find((a) => a.id === "ottoman-1453/kilic")?.grip, true);
    assert.equal(held.find((a) => a.id === "ottoman-1453/harita")?.grip, undefined);
  });

  await scenario("G timeline gaps", () => {
    const ep = sampleEpisode();
    const tl = buildTimeline(ep, [[fakeAudio(2), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
    assert.equal(tl.lines.length, 4);
    assert.ok(Math.abs(tl.lines[0]!.start - 0.3) < 1e-9);
    assert.ok(Math.abs(tl.lines[1]!.start - (0.3 + 2 + 0.28)) < 1e-9, "reply gap");
    assert.ok(Math.abs(tl.duration - (tl.lines[3]!.end + 0.45)) < 1e-9);
  });

  await scenario("H director plan", () => {
    const ep = sampleEpisode();
    const tl = buildTimeline(ep, [[fakeAudio(2.4), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
    const cast = toRenderCast(ep.oyuncu_kadrosu, "kukla");
    const plan = buildRenderPlan({ episode: ep, timeline: tl, cast, accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], fps: 30, width: 1920, height: 1080, showCaptions: true });
    assert.equal(plan.durationInFrames, Math.round(tl.duration * 30));
    assert.equal(plan.shots.length, 1);
    const shot = plan.shots[0]!;
    assert.equal(shot.dramatized, true);
    assert.equal(shot.performers.length, 2);
    for (let i = 1; i < shot.camera.length; i++) assert.ok(shot.camera[i]!.frame > shot.camera[i - 1]!.frame, "camera keys strictly increasing");
    const mehmed = shot.performers.find((p) => p.castId === "mehmed")!;
    assert.ok(mehmed.gestures.some((g) => g.gesture === "isaret_et" && g.toward !== undefined));
    assert.equal(mehmed.speaking.length, 2);
    const halil = shot.performers.find((p) => p.castId === "halil")!;
    assert.ok(halil.effects.some((e) => e.effect === "unlem"));
    assert.ok(shot.shakes.length >= 1, "punchline shake");
    assert.ok(plan.captions.length >= 4);
    for (const page of plan.captions) assert.ok(page.words.length <= 9);
    // The layout probe rides on every episode render (LayoutCheck): every half second, into a folder of its own.
    assert.deepEqual(plan.layoutProbe, { every: 15, dir: `yerlesim-${ep.id.replace(/[^0-9a-zA-Z_-]+/g, "-")}` });
    assert.equal(plan.stage, undefined, "a normal video's frame is its stage");
    // A Short (owner, 2 Nov 2026): the same shots on the 16:9 stage, a 1080×1920 frame, no subscribe card.
    assert.deepEqual([isShorts(60), isShorts(180), isShorts(181)], [true, true, false]);
    const short = buildRenderPlan({ episode: ep, timeline: tl, cast, accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], fps: 30, ...STAGE_SIZE, output: SHORTS_SIZE, endCard: false, showCaptions: false });
    assert.deepEqual([short.width, short.height, short.stage], [1080, 1920, { width: 1920, height: 1080 }]);
    // ...laid out for its window (owner review, 3 Nov 2026): the cast side by side, no camera closer than a pair fits.
    const xs = short.shots[0]!.performers.map((p) => p.x).sort((a, b) => a - b);
    assert.ok(Math.abs(xs[1]! - xs[0]! - VERTICAL_SPACING) < 1e-9 && Math.abs((xs[0]! + xs[1]!) / 2 - 0.5) < 1e-9, JSON.stringify(xs));
    assert.ok(short.shots.every((s) => s.camera.every((k) => k.zoom <= VERTICAL_MAX_ZOOM + 1e-9)) && plan.shots[0]!.camera.some((k) => k.zoom > VERTICAL_MAX_ZOOM));
    assert.ok(!short.shots.some((s) => s.titleCards.some((c) => c.style === "abone")), "no subscribe card");
  });

  await scenario("I helpers", () => {
    assert.deepEqual(autoSlots(1), [0.5]);
    assert.deepEqual(autoSlots(2).map((x) => Math.round(x * 100)), [27, 73]);
    const keys = normalizeCamera([{ frame: 10, zoom: 1, cx: 0.5, cy: 0.5 }, { frame: 5, zoom: 1, cx: 0.5, cy: 0.5 }, { frame: 10, zoom: 2, cx: 0.5, cy: 0.5 }]);
    assert.deepEqual(keys.map((k) => [k.frame, k.zoom]), [[5, 1], [10, 2]]);
    // A stage scene opened wide for 9 frames, then cut to its speaker (Baghdad Short, 13 Nov 2026): it opens on the speaker.
    const opening = [{ frame: 0, zoom: 1, cx: 0.5, cy: 0.5, ease: "smooth" as const }, { frame: 8, zoom: 1, cx: 0.5, cy: 0.5, ease: "smooth" as const }, { frame: 9, zoom: 1.62, cx: 0.32, cy: 0.58, ease: "cut" as const }, { frame: 64, zoom: 1.18, cx: 0.5, cy: 0.57, ease: "cut" as const }];
    assert.deepEqual(noOpeningFlash(opening, 30).map((k) => [k.frame, k.zoom, k.ease]), [[0, 1.62, "smooth"], [64, 1.18, "cut"]]);
    const held = [{ frame: 0, zoom: 1, cx: 0.5, cy: 0.5 }, { frame: 60, zoom: 1.6, cx: 0.3, cy: 0.5, ease: "cut" as const }];
    assert.deepEqual(noOpeningFlash(held, 30), held, "a wide opening held 2 s stays");
    // No shot under OPENING_HOLD_S mid-scene either (Baghdad Short, 13 Nov 2026): a one-second reply's cut is dropped with
    // its keys, the shot before holds on; a kept cut (a march's wide shot) stays; a short last shot goes too.
    const k = (frame: number, zoom: number, ease: "smooth" | "cut" = "smooth") => ({ frame, zoom, cx: 0.5, cy: 0.5, ease });
    const reply = [k(0, 1), k(59, 1), k(60, 1.62, "cut"), k(80, 1.7), k(89, 1.7), k(90, 1.42, "cut"), k(120, 1.5), k(149, 1.5), k(150, 1.26, "cut"), k(300, 1.32)];
    assert.deepEqual(noShortShots(reply, 400, 30).map((x) => x.frame), [0, 59, 90, 120, 149, 150, 300]);
    assert.deepEqual(noShortShots(reply, 400, 30, new Set([60])), reply, "a kept cut stays");
    assert.deepEqual(noShortShots([...reply, k(380, 1.1, "cut")], 400, 30).map((x) => x.frame), [0, 59, 90, 120, 149, 150, 300], "a last shot of 20 frames is dropped");
    assert.deepEqual(noShortShots([k(0, 1), k(9, 1.62, "cut"), k(30, 1.42, "cut"), k(200, 1.5)], 400, 30).map((x) => [x.frame, x.zoom, x.ease]), [[0, 1.42, "smooth"], [200, 1.5, "smooth"]], "two opening cuts within 1.5 s: the second opens");
    // A cut within 1.5 s of a cutaway's edge is hidden under the picture (Stalingrad 19-minute, s5-payoff: the picture
    // ended at 360, the old view showed for one frame, then the cut at 361 — 0.03 s). The cut moves to the edge.
    const afterInsert = [k(0, 1), k(100, 1.2), k(201, 1.62, "cut"), k(400, 1.5)];
    assert.deepEqual(noShortShots(afterInsert, 500, 30, new Set(), [{ start: 100, end: 200 }]).map((x) => [x.frame, x.zoom, x.ease]), [[0, 1, "smooth"], [100, 1.2, "smooth"], [200, 1.62, "cut"], [400, 1.5, "smooth"]], "a cut one frame after the picture moves under it");
    assert.deepEqual(noShortShots([k(0, 1), k(99, 1.62, "cut"), k(400, 1.5)], 500, 30, new Set(), [{ start: 100, end: 300 }]).map((x) => x.frame), [0, 100, 400], "a cut one frame before the picture moves under it");
    assert.deepEqual(noShortShots(afterInsert, 500, 30, new Set([201]), [{ start: 100, end: 200 }]).map((x) => x.frame), [0, 100, 201, 400], "a kept cut stays");
    const s5 = { fps: 30, shots: [{ id: "s5-payoff", start: 0, duration: 500, camera: noShortShots([k(0, 1), k(100, 1.2), k(361, 1.42, "cut"), k(500, 1.5)], 500, 30, new Set(), [{ start: 100, end: 360 }]), inserts: [{ start: 100, end: 360 }] }] } as never;
    assert.deepEqual(shortShots(s5), [], "the picture's edge and the cut are one change");
    // A map shot never cuts (a lone character's speaker cuts jumped the map 7–10% at 0.3 s and at each switch): the
    // opening cut opens, a later cut glides in MAP_GLIDE_S from where the camera was.
    const onMap = mapGlides([k(0, 1), k(8, 1), k(9, 1.42, "cut"), k(99, 1.5), k(149, 1.5), k(150, 1.18, "cut"), k(250, 1.2)], 30);
    assert.deepEqual(onMap.map((x) => [x.frame, x.zoom, x.ease]), [[0, 1.42, "smooth"], [99, 1.5, "smooth"], [150, 1.18, "smooth"], [250, 1.2, "smooth"]]);
    assert.ok(onMap[2]!.frame - onMap[1]!.frame >= MAP_GLIDE_S * 30);
    // A scene's last cutaway ending under 1.5 s before the scene does runs to its end, unless a line starts in between.
    const tail = [{ src: "bg/a.jpg", start: 100, end: 380, kenBurns: { fromZoom: 1, toZoom: 1.1, fromX: 0, toX: 0 } }];
    assert.equal(closeInsertTail(tail, 400, 30, [10, 100])[0]!.end, 400);
    assert.equal(closeInsertTail(tail, 400, 30, [10, 100, 385])[0]!.end, 380, "a line in the gap is seen");
    assert.equal(closeInsertTail(tail, 450, 30, [])[0]!.end, 380, "a gap of 2.3 s is a shot");
    // Every cutaway holds 1.5 s (the tulip Short's s5-sonra: a 1.20 s picture at 51.9 s): a shorter one grows over the
    // set, meets the next picture when the set between would flash, and with no room gives its place to the next one.
    const pic = (start: number, end: number) => ({ src: "bg/a.jpg", start, end, kenBurns: { fromZoom: 1, toZoom: 1.1, fromX: 0, toX: 0 } });
    assert.deepEqual(holdPictures([pic(100, 136)], 400, 30).map((w) => [w.start, w.end]), [[100, 145]], "1.2 s grows to 1.5 s");
    assert.deepEqual(holdPictures([pic(100, 136), pic(155, 300)], 400, 30).map((w) => [w.start, w.end]), [[100, 155], [155, 300]], "10 frames of set would flash: the two meet");
    assert.deepEqual(holdPictures([pic(100, 136), pic(136, 300)], 400, 30).map((w) => [w.start, w.end]), [[100, 300]], "no room: the next picture starts in its place");
    assert.deepEqual(holdPictures([pic(380, 395)], 400, 30), [], "no room before the scene's end: dropped");
    const s5Short = { fps: 30, shots: [{ id: "s5-sonra", start: 0, duration: 400, camera: [k(0, 1)], inserts: holdPictures([pic(100, 136)], 400, 30) }] } as never;
    assert.deepEqual(shortShots(s5Short), [], "no short shot left");
    // The plan check: every stretch between two picture changes (cuts not under a cutaway, cutaways in and out, the shot's
    // ends) under 1.5 s, on the video's clock.
    const plain = { fps: 30, shots: [{ id: "s1", start: 90, duration: 300, camera: [k(0, 1), k(100, 1.6, "cut"), k(130, 1.2, "cut"), k(250, 1.4, "cut")], inserts: [{ start: 200, end: 290 }] }] } as never;
    assert.deepEqual(shortShots(plain).map((x) => [x.at, x.lengthS, x.what]), [[6.3, 1, "kamera kesmesi → kamera kesmesi"], [12.7, 0.33, "ara görüntü çıkışı → sahne sonu"]]);
    // An info card waits for its map to be seen (the Baghdad Short: a card on a map's first line covered it 0.3 s in);
    // on a stage, a card on the opening line opens with the scene.
    const cardScene = { bilgi_kartlari: [{ tur: "sayac" as const, satir: 0, deger: 40000, etiket: "defenders" }] };
    const opening2 = [{ lineIndex: 0, start: 9, end: 120 }];
    assert.deepEqual([infoCardsOf(cardScene, opening2, 30, 600)[0]!.start, infoCardsOf(cardScene, opening2, 30, 600, 90)[0]!.start], [0, 90]);
    // In a whole plan: Halil's 0.8 s reply no longer cuts to him and back (it played on Mehmed's close-up, then the
    // two-shot); the plan check finds nothing.
    const ep = sampleEpisode();
    const replyPlan = buildRenderPlan({ episode: ep, timeline: buildTimeline(ep, [[fakeAudio(2.4), fakeAudio(2), fakeAudio(0.8), fakeAudio(2)]]), cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], fps: 30, width: 1920, height: 1080, showCaptions: false });
    assert.deepEqual(shortShots(replyPlan), [], JSON.stringify(replyPlan.shots[0]!.camera.filter((x) => x.ease === "cut")));
    // A lone character over a map: the stage's speaker cuts become glides, nothing on the map jumps.
    const narrate = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    const lone: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "m1", mekan: "Map: the Balkans", harita: { merkez: [22, 43], genislik_km: 1600 }, sahne_duzeni: [{ karakter: "mehmed", x: 0.8 }], satirlar: [{ karakter: "mehmed", metin: "Belgrade is next.", duygu: "kararli" }, narrate("The army marches north."), { karakter: "mehmed", metin: "Faster!", duygu: "kizgin" }, narrate("The siege begins.")] };
    const square = [[[[15, 38], [30, 38], [30, 48], [15, 48], [15, 38]]]];
    const mapPlan = buildRenderPlan({ episode: { ...ep, sahneler: [lone] }, timeline: buildTimeline({ ...ep, sahneler: [lone] }, [[fakeAudio(2), fakeAudio(3), fakeAudio(2), fakeAudio(3)]]), cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }], mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never, fps: 30, width: 1920, height: 1080, showCaptions: false });
    const mapShot = mapPlan.shots[0]!;
    assert.ok(mapShot.geoMap && mapShot.performers.length === 1, `one character on the map: ${mapShot.performers.length}`);
    assert.ok(mapShot.camera.every((x) => x.ease !== "cut") && mapShot.camera.slice(1).every((x, i) => x.ease !== "smooth" || Math.abs(x.zoom - mapShot.camera[i]!.zoom) / Math.max(1, x.frame - mapShot.camera[i]!.frame) < 0.004), JSON.stringify(mapShot.camera));
    // A Short ends by its ordered length: its pauses tighten as far as needed, never below MIN_PAUSE_SHARE.
    const long = [[fakeAudio(14), fakeAudio(14), fakeAudio(14), fakeAudio(14)]];
    const loose = buildTimeline(ep, long);
    assert.ok(Math.abs(loose.duration - 57.59) < 1e-6);
    assert.ok(Math.abs(fitTimeline(ep, long, DEFAULT_TIMELINE, 57).duration - 57) < 1e-6, "tightened to the ceiling");
    assert.ok(Math.abs(fitTimeline(ep, long, DEFAULT_TIMELINE, 56.2).duration - (56 + 1.59 * MIN_PAUSE_SHARE)) < 1e-6, "never tighter than the floor");
    assert.deepEqual(fitTimeline(ep, long, DEFAULT_TIMELINE, 60), loose, "in time: unchanged");
    // Comic timing (Mizah brain, 4 Dec 2026): a punchline gets a heard pause of punchlineBeatS, measured on the words.
    {
      const said = (duration: number, lead: number, tail: number): LineAudio => ({ ...fakeAudio(duration), words: [{ text: "so", start: lead, end: lead + 0.3 }, { text: "what", start: duration - tail - 0.3, end: duration - tail }] });
      const joke = { ...ep, sahneler: [{ ...ep.sahneler[0]!, duygu: "komik" as const, satirlar: ep.sahneler[0]!.satirlar.slice(0, 2).map((l, i) => (i === 1 ? { ...l, balon: "Oops." } : { ...l, balon: undefined })) }] };
      const gapOf = (tl: ReturnType<typeof buildTimeline>) => tl.lines[1]!.start - tl.lines[0]!.end;
      const usual = joke.sahneler[0]!.satirlar[0]!.karakter === joke.sahneler[0]!.satirlar[1]!.karakter ? DEFAULT_TIMELINE.sameSpeakerGap : DEFAULT_TIMELINE.replyGap;
      assert.ok(Math.abs(gapOf(buildTimeline(joke, [[said(2, 0.05, 0.05), said(1.5, 0.05, 0.1)]])) - (0.55 - 0.1)) < 1e-9, "tight takes: the gap opens to the beat");
      assert.ok(Math.abs(gapOf(buildTimeline(joke, [[said(2, 0.05, 0.4), said(1.5, 0.3, 0.1)]])) - usual) < 1e-9, "takes already breathing: the usual gap");
      assert.ok(Math.abs(gapOf(buildTimeline(joke, [[said(2, 0.05, 0.05), said(1.5, 0.05, 0.1)]], { ...DEFAULT_TIMELINE, punchlineBeatS: 0 })) - usual) < 1e-9, "beat off: unchanged");
      const plainScene = { ...joke, sahneler: [{ ...joke.sahneler[0]!, duygu: "gerilim" as const }] };
      assert.ok(Math.abs(gapOf(buildTimeline(plainScene, [[said(2, 0.05, 0.05), said(1.5, 0.05, 0.1)]])) - usual) < 1e-9, "not a comic scene: unchanged");
      assert.deepEqual(edgeSilence(fakeAudio(2)), { lead: 0, tail: 0 }, "no word timings: nothing measured");
    }
    // A long video is fitted under the top of its ±10% band too (14 Nov 2026): a Short under its ordered length.
    assert.deepEqual([lengthTopS(180), lengthTopS(1200)], [180, 1320]);
    assert.ok(lengthOk(lengthTopS(1200) - 0.5, 1200) && !lengthOk(lengthTopS(1200) + 0.5, 1200) && lengthOk(lengthTopS(180) - 0.5, 180));
    const pages = captionPages({ file: "", duration: 4, visemes: [], words: [], lipSync: "rms", sceneIndex: 0, lineIndex: 0, speaker: "x", start: 1, end: 5 }, 30, ["surlar"], "Bir iki üç dört beş altı yedi sekiz dokuz on surlar");
    assert.equal(pages.length, 2);
    assert.ok(pages[1]!.words.some((w) => w.emphasis));
  });

  await scenario("J tempo: a long uneventful stretch gets gentle camera pushes so no gap passes 5 s; busy shots stay untouched", () => {
    const cam = fillTempo([{ frame: 0, zoom: 1, cx: 0.5, cy: 0.5 }], [0], 600, 30);
    const frames = beats([...cam.map((k) => k.frame), 600], 30);
    for (let i = 1; i < frames.length; i++) assert.ok(frames[i]! - frames[i - 1]! <= 150, `boşluk ${(frames[i]! - frames[i - 1]!) / 30} sn`);
    assert.ok(cam.slice(1).every((k) => k.ease === "smooth" && Math.abs(k.zoom - 1.05) < 1e-9));
    const busy = [{ frame: 0, zoom: 1, cx: 0.5, cy: 0.5 }];
    assert.deepEqual(fillTempo(busy, [0, 90, 180, 270], 300, 30), busy);
    // A gesture and the expression starting with it are one beat.
    assert.deepEqual(beats([0, 5, 10, 30], 30), [0, 30]);
  });

  await scenario("K speech text and name tags: only on visible speakers' lines with a balon, one at a time; each character introduced once", () => {
    const base = sampleEpisode();
    const scene = base.sahneler[0]!;
    const ep: Episode = { ...base, sahneler: [{ ...scene, satirlar: scene.satirlar.map((l, i) => (i === 1 ? { ...l, balon: "Konstantiniyye benim!" } : i === 2 ? { ...l, balon: "Bin yıl!" } : l)) }, { ...scene, id: "ikinci" }] };
    const tl = buildTimeline(ep, [[fakeAudio(2.4), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)], [fakeAudio(2), fakeAudio(1), fakeAudio(1), fakeAudio(1)]]);
    const plan = buildRenderPlan({ episode: ep, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }, { src: "bg/a.png", kind: "set" }], fps: 30, width: 1920, height: 1080, showCaptions: false, language: "en" });
    assert.equal(plan.language, "en");
    assert.equal(plan.showCaptions, false);
    const [first, second] = plan.shots;
    assert.deepEqual(first!.bubbles!.map((b) => [b.castId, b.text]), [["mehmed", "Konstantiniyye benim!"], ["halil", "Bin yıl!"]]);
    assert.ok(first!.bubbles![0]!.end < first!.bubbles![1]!.start, "aynı anda tek balon");
    assert.deepEqual(first!.nameTags!.map((t) => [t.castId, t.name, t.role]), [["mehmed", "II. Mehmed", "padişah"], ["halil", "Halil Paşa", "sadrazam"]]);
    assert.equal(second!.nameTags!.length, 0, "ikinci sahnede yeniden tanıtılmaz");
    assert.equal(second!.bubbles!.length, 0, "balonsuz satır yazı göstermez");
  });

  await scenario("L period cutaways: narrator stretches become inserts; a silent-acting scene cuts away only for its first narrator line", () => {
    const fps = 30;
    const lines = [{ start: 0, end: 60, onScreen: false }, { start: 70, end: 100, onScreen: false }, { start: 110, end: 150, onScreen: true }, { start: 160, end: 230, onScreen: false }];
    assert.deepEqual(insertWindows(lines, 300, fps), [{ start: 0, end: 108 }, { start: 155, end: 238 }]);
    assert.deepEqual(insertWindows(lines.filter((l) => !l.onScreen), 300, fps, false), [{ start: 0, end: 300 }], "sahnede kimse yok: tüm sahne");
    assert.deepEqual(insertWindows(lines.filter((l) => !l.onScreen), 300, fps, true), [{ start: 0, end: 68 }], "sessiz oyun: yalnız ilk satır");
    assert.deepEqual(insertWindows([{ start: 0, end: 20, onScreen: false }], 300, fps), [], "1,5 sn'den kısa ara plan yok");
    const long = [{ start: 0, end: 400, onScreen: false }, { start: 420, end: 480, onScreen: true }];
    assert.deepEqual(insertWindows(long, 500, fps), [{ start: 0, end: Math.round(MAX_INSERT_S * fps) }], "karakterler varken tablo en fazla MAX_INSERT_S");
    assert.deepEqual(insertWindows(long.slice(0, 1), 500, fps, false), [{ start: 0, end: 500 }], "sahnede kimse yoksa tablo tüm sahne");
    const ep = sampleEpisode();
    const tl = buildTimeline(ep, [[fakeAudio(2.4), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
    const plan = buildRenderPlan({ episode: ep, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], inserts: [{ src: "bg/donem.jpg", caption: "Buondelmonti, 1430" }], fps, width: 1920, height: 1080, showCaptions: false });
    const ins = plan.shots[0]!.inserts!;
    assert.equal(ins.length, 1);
    assert.equal(ins[0]!.start, 0);
    assert.equal(ins[0]!.caption, "Buondelmonti, 1430");
    assert.ok(ins[0]!.end <= Math.round(tl.lines[1]!.start * fps), "karakter konuşmadan önce sete dönülür");
    // A living set (owner, 22 Oct 2026): its first line shows where we are, and a narrator line told while the crowd
    // marches stays on the march — the benchmark hid the legion's wading behind an engraving.
    const living: Episode = {
      ...ep,
      sahneler: [
        {
          ...ep.sahneler[0]!,
          ortam: { zaman: "gece", manzara: "nehir_gecidi", uslup: "roma" },
          kalabalik: [{ ad: "Legio", kostum_paketi: "ottoman-1453", kostum: castBase.kostum, sayi: 6, duzen: "ordu", taraf: "sol", hareket: { tur: "yuru", satir: 3 } }],
          satirlar: [...ep.sahneler[0]!.satirlar.slice(0, 3), { karakter: "anlatici", metin: "And the legion waded across.", duygu: "notr" }, { karakter: "anlatici", metin: "Rome would never be the same.", duygu: "notr" }],
        },
      ],
    };
    const tl3 = buildTimeline(living, [[fakeAudio(2.4), fakeAudio(1.5), fakeAudio(2), fakeAudio(2.2), fakeAudio(2.6)]]);
    const drawnPlan = buildRenderPlan({ episode: living, timeline: tl3, cast: [...toRenderCast(living.oyuncu_kadrosu, "kukla"), ...crowdCast(living, "kukla")], accessories: [], backgrounds: [{ src: "", kind: "drawn", drawn: { zaman: "gece", manzara: "nehir_gecidi", uslup: "roma", tohum: 1 } }], inserts: [{ src: "bg/donem.jpg" }], fps, width: 1920, height: 1080, showCaptions: false });
    const cut = drawnPlan.shots[0]!.inserts ?? [];
    const lineFrames = (i: number) => [Math.round(tl3.lines[i]!.start * fps), Math.round(tl3.lines[i]!.end * fps)] as const;
    assert.ok(!cut.some((w) => w.start < lineFrames(0)[1]), "the first line shows the living set, not the engraving");
    assert.ok(!cut.some((w) => w.start < lineFrames(3)[1] && w.end > lineFrames(3)[0]), "the march's line stays on the march");
    assert.equal(cut.length, 0, "the column is still wading through the last line: it stays on screen too");
    // Without the march, the later narrator lines cut away as before.
    const still: Episode = { ...living, sahneler: [{ ...living.sahneler[0]!, kalabalik: [{ ...living.sahneler[0]!.kalabalik![0]!, hareket: undefined }] }] };
    // Horses (owner, 22 Oct 2026): a rider is marked for the renderer, framed higher, and cannot also sit on a throne.
    const mounted: Episode = { ...living, sahneler: [{ ...living.sahneler[0]!, sahne_duzeni: [{ karakter: "mehmed", x: 0.42, yon: "sag", binek: "at" }] }] };
    assert.equal(validateEpisode(mounted).ok, true, JSON.stringify(validateEpisode(mounted).errors.slice(0, 2)));
    assert.equal(validateEpisode({ ...mounted, sahneler: [{ ...mounted.sahneler[0]!, sahne_duzeni: [{ karakter: "mehmed", x: 0.42, binek: "at", oturuyor: true }] }] }).ok, false, "a rider does not sit on a throne too");
    assert.equal(validateEpisode({ ...mounted, sahneler: [{ ...mounted.sahneler[0]!, sahne_duzeni: [{ karakter: "mehmed", x: 0.42, binek: "deve" }] }] } as never).ok, false, "only horses for now");
    const ridePlan = buildRenderPlan({ episode: mounted, timeline: tl3, cast: [...toRenderCast(mounted.oyuncu_kadrosu, "kukla"), ...crowdCast(mounted, "kukla")], accessories: [], backgrounds: [{ src: "", kind: "drawn", drawn: { zaman: "gece", manzara: "nehir_gecidi", uslup: "roma", tohum: 1 } }], fps, width: 1920, height: 1080, showCaptions: false });
    const rider = ridePlan.shots[0]!.performers.find((p) => p.castId === "mehmed")!;
    assert.equal(rider.mount, "at");
    assert.equal(rider.turns?.length ?? 0, 0, "a rider does not turn his horse round to face whoever speaks (benchmark 3)");
    const walkerPlan = buildRenderPlan({ episode: living, timeline: tl3, cast: [...toRenderCast(living.oyuncu_kadrosu, "kukla"), ...crowdCast(living, "kukla")], accessories: [], backgrounds: [{ src: "", kind: "drawn", drawn: { zaman: "gece", manzara: "nehir_gecidi", uslup: "roma", tohum: 1 } }], fps, width: 1920, height: 1080, showCaptions: false });
    const closeY = (plan: typeof ridePlan) => Math.min(...plan.shots[0]!.camera.filter((c) => c.zoom > 1.3).map((c) => c.cy));
    assert.ok(closeY(ridePlan) < closeY(walkerPlan), "a rider's close shot is framed higher than a walker's");
    // A crowd that lives (owner, 22 Oct 2026): soldiers grip, and the legion cheers at the leader's rallying cry.
    assert.ok(rallyingCry({ metin: "The die is cast!", duygu: "kararli" }) && !rallyingCry({ metin: "Right behind you, sir!", duygu: "korkmus" }) && !rallyingCry({ metin: "We cross.", duygu: "kararli" }));
    const legionExtras = drawnPlan.shots[0]!.extras!;
    assert.ok(legionExtras.every((e) => e.grip), "an army block grips");
    const shouts = living.sahneler[0]!.satirlar.map((l, i) => ({ l, i })).filter((x) => x.l.karakter !== "anlatici" && rallyingCry(x.l));
    if (shouts.length) assert.ok(legionExtras.every((e) => (e.cheers?.length ?? 0) === shouts.length), "every soldier cheers at each rallying cry");
    const stillPlan = buildRenderPlan({ episode: still, timeline: tl3, cast: [...toRenderCast(still.oyuncu_kadrosu, "kukla"), ...crowdCast(still, "kukla")], accessories: [], backgrounds: [{ src: "", kind: "drawn", drawn: { zaman: "gece", manzara: "nehir_gecidi", uslup: "roma", tohum: 1 } }], inserts: [{ src: "bg/donem.jpg" }], fps, width: 1920, height: 1080, showCaptions: false });
    assert.equal(stillPlan.shots[0]!.inserts!.length, 1, "a narrator stretch told while nothing moves still cuts away");
  });

  await scenario("M clean framing: no character is left half in shot at a frame edge", () => {
    const cut = (zoom: number, cx: number, xs: readonly number[]) => {
      const half = 0.5 / zoom;
      return xs.some((x) => (x - BODY_HALF < cx - half && x + BODY_HALF > cx - half) || (x - BODY_HALF < cx + half && x + BODY_HALF > cx + half));
    };
    // The pilot's close-up: speaker at 0.35, neighbour at 0.65 straddling the right edge.
    assert.ok(cut(1.48, 0.35, [0.65]));
    const c = cleanFrame(1.48, 0.35, [0.35], [0.65]);
    assert.ok(!cut(c.zoom, c.cx, [0.65]) && !cut(c.zoom, c.cx, [0.35]), JSON.stringify(c));
    assert.ok(Math.abs(c.cx - 0.35) < 0.12 && c.zoom > 1.3, "küçük bir kaydırma yeter");
    // Three in a row: whatever the frame, nobody is cut and the speaker stays in.
    for (const sx of [0.18, 0.5, 0.82]) {
      const others = [0.18, 0.5, 0.82].filter((x) => x !== sx);
      const f = cleanFrame(1.56, sx, [sx], others);
      assert.ok(!cut(f.zoom, f.cx, [sx, ...others]), `${sx}: ${JSON.stringify(f)}`);
    }
    assert.deepEqual(cleanFrame(1, 0.5, [], [0.12, 0.88]), { zoom: 1, cx: 0.5 });
  });

  await scenario("N crowds: extras stand behind the actors, deterministic, on their side, an army facing across", () => {
    const g = { ad: "yeniçeriler", kostum_paketi: "ottoman-1453", kostum: castBase.kostum, sayi: 20, duzen: "ordu" as const, taraf: "sol" as const, ruh_hali: "coskulu" as const };
    const a = placeCrowd([g], "s1");
    assert.deepEqual(a, placeCrowd([g], "s1"), "aynı dizilim");
    assert.equal(a.length, 20);
    assert.ok(a.every((e) => e.depth >= 0.72 && e.depth <= 1 && e.x >= 0.03 && e.x <= 0.42 && e.facing === "right" && e.mood === "coskulu" && e.castId === "kalabalik-s1-0"));
    assert.ok(new Set(a.map((e) => e.depth)).size >= 3, "ordu birkaç sıra");
    const row = placeCrowd([{ ...g, sayi: 6, duzen: "sira", taraf: "tum", ruh_hali: undefined }], "s2");
    assert.equal(new Set(row.map((e) => e.depth)).size, 1);
    assert.ok(row.every((e) => e.mood === "notr" && e.facing === (e.x < 0.5 ? "right" : "left")));
    const ep = sampleEpisode();
    const withCrowd: Episode = { ...ep, sahneler: [{ ...ep.sahneler[0]!, kalabalik: [g] }] };
    assert.equal(validateEpisode(withCrowd).ok, true, JSON.stringify(validateEpisode(withCrowd).errors));
    assert.equal(crowdCast(withCrowd, "kukla")[0]!.id, "kalabalik-acilis-0");
    const bad = validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, kalabalik: [{ ...g, sayi: 90 }], satirlar: [{ ...ep.sahneler[0]!.satirlar[0]!, balon: "anlatıcıya balon" }] }] });
    assert.ok(bad.errors.some((e) => e.path.endsWith("kalabalik[0].sayi")));
    assert.ok(bad.errors.some((e) => e.code === "BALON_ANLATICI"));
  });

  await scenario("O drawn maps: projection, coast clipping, territories by outline or ISO code, timed by the line that names them", () => {
    const v = mapView([12.5, 43], 1300, 1920, 1080);
    const [cx, cy] = project(v, 12.5, 43);
    assert.ok(Math.abs(cx - 960) < 1e-6 && Math.abs(cy - 540) < 1e-6, "merkez kare ortasında");
    assert.ok(project(v, 13, 43)[0] > 960 && project(v, 12.5, 44)[1] < 540, "doğu sağda, kuzey yukarıda");
    assert.equal(clipRing([[-10, -10], [10, -10], [10, 10], [-10, 10]], 0, 0, 5, 5).length, 4, "kare dikdörtgene kırpılır");
    assert.equal(clipRing([[100, 100], [110, 100], [110, 110]], 0, 0, 5, 5).length, 0, "dışarıdaki halka düşer");
    const square = [[[10, 40], [15, 40], [15, 46], [10, 46], [10, 40]] as const] as const;
    const data = { land: [square], lakes: [], rivers: [[[11, 41], [12, 42], [13, 43]] as const], countries: new Map([["ITA", [square]]]) };
    const map: SceneMap = { merkez: [12.5, 43], genislik_km: 1300, bolgeler: [{ ad: "Rome", renk: "#b8283a", noktalar: [[11, 41], [14, 41], [14, 44]], satir: 1 }, { ad: "Italy", renk: "#2f6fb0", ulkeler: ["ita"] }], sehirler: [{ ad: "Roma", konum: [12.5, 41.9] }], oklar: [{ noktalar: [[12, 44], [12.5, 42]], satir: 0 }] };
    const geo = buildGeoMap(map, data as never, 1920, 1080, (i, order) => (i !== undefined ? i * 100 : 1000 + order));
    assert.ok(geo.land.startsWith("M") && geo.rivers.startsWith("M"));
    assert.deepEqual(geo.territories.map((t) => [t.label, t.start, t.d.length > 0]), [["Rome", 100, true], ["Italy", 1001, true]], "ISO kodu büyük/küçük harf duyarsız");
    assert.equal(geo.arrows[0]!.start, 0);
    assert.equal(geo.cities[0]!.label, "Roma");
    // A close battle map may be 3 km across; 2 is too close for anything to read.
    const ep = sampleEpisode();
    const bad = validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: { merkez: [200, 43], genislik_km: 2, bolgeler: [{ ad: "x", renk: "#ffffff" }] } }] });
    assert.ok(bad.errors.some((e) => e.code === "HARITA_KONUM") && bad.errors.some((e) => e.path.endsWith("genislik_km")) && bad.errors.some((e) => e.code === "HARITA_BOLGE"));
    // Real historical borders: the atlas polygon by name and snapshot year, case-insensitive; no outline needed.
    const withAtlas = { ...data, historical: new Map([[-100, new Map([["roman republic", [square]]])]]) };
    const atlas = buildGeoMap({ merkez: [12.5, 43], genislik_km: 1300, bolgeler: [{ ad: "Roman Republic", renk: "#b8283a", tarihi: { ad: "Roman Republic", yil: -100 } }, { ad: "Unknown", renk: "#2f6fb0", tarihi: { ad: "Atlantis", yil: -100 } }] }, withAtlas as never, 1920, 1080, () => 0);
    assert.deepEqual(atlas.territories.map((t) => [t.label, t.d.length > 0]), [["Roman Republic", true], ["Unknown", false]], "a name the atlas lacks draws nothing, never a wrong place");
    const okAtlas = validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: { merkez: [12.5, 43], genislik_km: 1300, bolgeler: [{ ad: "Rome", renk: "#b8283a", tarihi: { ad: "Roman Republic", yil: -100 } }] } }] });
    assert.ok(!okAtlas.errors.some((e) => e.code === "HARITA_BOLGE"), "tarihi alone is a valid territory");
    assert.deepEqual(nearestSnapshots(-49), [-100, -1]);
    assert.deepEqual(nearestSnapshots(1453), [1400, 1492]);
    assert.deepEqual(nearestSnapshots(1914), [1914]);
    assert.equal(snapshotFile(-100), "world_bc100.geojson");
    assert.equal(snapshotFile(1453), "world_1453.geojson");
  });

  await scenario("O2 map narration: a world over every camera view, camera keys by line, badges and battles, a border change", () => {
    const square = [[[10, 40], [15, 40], [15, 46], [10, 46], [10, 40]] as const] as const;
    const data = { land: [square], lakes: [], rivers: [], countries: new Map() };
    const map: SceneMap = {
      merkez: [12.5, 43], genislik_km: 600,
      kamera: [{ satir: 1, merkez: [20, 41], genislik_km: 2400 }, { satir: 2, merkez: [28.9, 41], genislik_km: 600 }],
      bolgeler: [{ ad: "Old", renk: "#b8283a", noktalar: [[11, 41], [14, 41], [14, 44]], satir: 0, bitis_satir: 2 }, { ad: "New", renk: "#2f6fb0", noktalar: [[11, 41], [16, 41], [16, 45]], satir: 2 }],
      rozetler: [{ karakter: "osman", konum: [29.06, 40.18], satir: 1, yol: [[29.5, 40.5], [29.9, 40.8]] }],
      savaslar: [{ ad: "Bapheus", konum: [29.4, 40.7], satir: 2 }],
    };
    const world = mapWorld(map, 1920, 1080);
    assert.equal(world.keys.length, 3);
    assert.ok(world.bounds.west < 12.5 - 2 && world.bounds.east > 28.9 + 2, "the world spans every view with a margin");
    const geo = buildGeoMap(map, data as never, 1920, 1080, (i) => (i ?? 0) * 100, { relief: "bg/zemin.jpg", castName: (id) => (id === "osman" ? "Osman Gazi" : undefined) });
    assert.ok(geo.world && geo.world.width > 1920 && geo.world.width <= 16_000, "a moving map draws a world larger than the frame");
    assert.deepEqual(geo.camera!.map((c) => c.frame), [0, 100, 200]);
    // Both 600 km views: the one at 41° spans fewer degrees of longitude than the one at 43°, so it is the closest.
    assert.equal(Math.max(...geo.camera!.map((c) => c.zoom)), 1, "the closest view fills the frame");
    assert.ok(geo.camera![0]!.zoom > 0.95 && geo.camera![0]!.zoom < 1);
    assert.ok(geo.camera![1]!.zoom < 0.3 && geo.camera![1]!.zoom > 0.2, "four times wider is a quarter zoom");
    assert.ok(geo.camera![2]!.x > geo.camera![0]!.x, "the camera moves east");
    assert.equal(geo.relief, "bg/zemin.jpg");
    assert.deepEqual(geo.territories.map((t) => [t.label, t.start, t.end]), [["Old", 0, 200], ["New", 200, undefined]], "the old border goes as the new one comes");
    assert.deepEqual([geo.badges![0]!.label, geo.badges![0]!.start, geo.badges![0]!.path.length], ["Osman Gazi", 100, 3]);
    assert.deepEqual([geo.battles![0]!.label, geo.battles![0]!.start], ["Bapheus", 200]);
    const still = buildGeoMap({ merkez: [12.5, 43], genislik_km: 1300 }, data as never, 1920, 1080, () => 0);
    assert.ok(!still.world && !still.camera && !still.relief && !still.badges, "a map without keys is drawn as before");
    // The relief image keeps the world's aspect at the source's own resolution (60 px a degree, x by cos latitude).
    const size = reliefSize(world);
    assert.ok(Math.abs(size.width / size.height - world.view.width / world.view.height) < 0.01 && size.width <= 4096);
    const ep = sampleEpisode();
    const cast = ep.oyuncu_kadrosu[0]!.id;
    const ok = validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: { merkez: [12.5, 43], genislik_km: 600, kamera: [{ satir: 0, merkez: [20, 41], genislik_km: 2400 }], rozetler: [{ karakter: cast, konum: [29, 40] }], savaslar: [{ ad: "x", konum: [29, 40] }] } }] });
    assert.ok(!ok.errors.some((e) => e.code.startsWith("HARITA")), JSON.stringify(ok.errors));
    const bad = validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: { merkez: [12.5, 43], genislik_km: 600, kamera: [{ satir: 99, merkez: [20, 41], genislik_km: 2 }], rozetler: [{ karakter: "yok", konum: [29, 40] }] } }] });
    assert.ok(bad.errors.some((e) => e.code === "HARITA_SATIR") && bad.errors.some((e) => e.path.endsWith("kamera[0].genislik_km")) && bad.errors.some((e) => e.code === "HARITA_ROZET"));
  });

  await scenario("O3 map like the reference (owner, 21 Oct 2026): the period's other states coloured, names placed and sized, campaigns set off with their line, a map shot's gentle camera", () => {
    // Other states of the atlas year: named ones and non-states left out, touching ones never the same colour.
    const box = (w: number, s: number, e: number, n: number) => [[[w, s], [e, s], [e, n], [w, n], [w, s]] as const] as const;
    const snapshot = new Map([["ottoman empire", [box(26, 38, 32, 42)]], ["serbia", [box(19, 42, 23, 45)]], ["bosnia", [box(16, 43, 19.5, 45)]], ["minor states", [box(20, 40, 21, 41)]], ["far away", [box(100, 10, 101, 11)]]]);
    const others = backgroundStates(snapshot as never, { west: 15, east: 35, south: 35, north: 47 }, [{ name: "Ottoman Empire", color: "#3fae3a", polys: snapshot.get("ottoman empire")! as never }], isPolity);
    assert.deepEqual(others.map((o) => o.name).sort(), ["bosnia", "serbia"]);
    assert.notEqual(others[0]!.color, others[1]!.color, "touching neighbours get different colours");
    assert.ok(others.every((o) => STATE_COLOURS.includes(o.color)));
    // A crescent's name sits inside it, sized to the shape; long names go on two lines.
    const v = mapView([20, 40], 2000, 1920, 1080);
    const crescent = [[[16, 36], [24, 36], [24, 44], [16, 44], [16, 42], [22, 42], [22, 38], [16, 38], [16, 36]] as const] as const;
    const at = labelPoint(v, [crescent as never], "Kingdom of Hungary")!;
    const [cx0] = project(v, 22, 40);
    assert.ok(at.x > cx0, `the name is inside the bar of the C, not in its hollow: ${JSON.stringify(at)}`);
    assert.ok(at.size >= 20 && at.size <= 50, `${at.size}`);
    // A name never runs into the next state: in a long narrow state it gets smaller until its whole box is inside.
    const strip: [number, number][] = [[200, 500], [500, 500], [500, 580], [200, 580]];
    const fitted = placeStateLabels({ land: "", lakes: "", rivers: "", territories: [{ d: "", color: "#9a6a34", label: "Kingdom of Hungary", labelX: 350, labelY: 540, labelSize: 50, start: 0 }], cities: [], armies: [], arrows: [] }, 1920, 1080, 1, [strip]).territories[0]!;
    const fs = fitted.labelSize!;
    assert.ok(fs < 50, `smaller than full size: ${fs}`);
    const half = { w: (10 * 0.58 * fs) / 2, h: fs };
    assert.ok(fitted.labelX! - half.w >= 200 && fitted.labelX! + half.w <= 500 && fitted.labelY! - half.h >= 500 && fitted.labelY! + half.h <= 580, `inside the strip: ${JSON.stringify(fitted)}`);
    assert.deepEqual(labelLines("Kingdom of Hungary"), ["Kingdom of", "Hungary"]);
    assert.deepEqual(labelLines("Byzantium"), ["Byzantium"]);
    // Names stay in the picture and off cities; a state written twice under one name keeps one place; an arrow's
    // name moves off a city.
    const placed = placeStateLabels({ land: "", lakes: "", rivers: "", territories: [{ d: "", color: "#3fae3a", label: "Ottoman Empire", labelX: 900, labelY: 10, labelSize: 60, start: 0 }, { d: "", color: "#7a64b8", label: "Vidin", labelX: 400, labelY: 500, labelSize: 30, start: 0 }, { d: "", color: "#3fae3a", label: "Vidin", labelX: 420, labelY: 520, labelSize: 30, start: 90 }], cities: [{ x: 380, y: 500, label: "Vidin" }, { x: 600, y: 300, label: "Belgrade" }], armies: [], arrows: [{ points: [{ x: 500, y: 340 }, { x: 700, y: 340 }], color: "#d7263d", label: "Crusaders", start: 0 }] }, 1920, 1080, 1);
    const [ott, vid1, vid2] = placed.territories;
    assert.ok(ott!.labelY! - 60 >= 0, "the top name is pulled into the picture");
    assert.ok(Math.abs(vid1!.labelY! - 500) > 16 || Math.abs(vid1!.labelX! - 400) > 60, "Vidin's name moved off the city of Vidin");
    assert.deepEqual([vid2!.labelX, vid2!.labelY], [vid1!.labelX, vid1!.labelY], "the state changing hands keeps its name's place");
    assert.deepEqual([placed.arrows[0]!.labelX, placed.arrows[0]!.labelY], [600, 380], "Belgrade is above the short arrow: its name goes below the line");
    // A state too small for its name with its town on its centre (the Zanzibar Short, 4 Nov 2026: "ZANZIBAR (BRITISH
    // OCCUPATION)" over "Zanzibar Town"): the name goes just beside it, off the town.
    const islet: [number, number][] = [[1040, 580], [1072, 580], [1072, 608], [1040, 608]];
    const town = { x: 1056, y: 594, label: "Zanzibar Town" };
    const isle = placeStateLabels({ land: "", lakes: "", rivers: "", territories: [{ d: "", color: "#d7263d", label: "Zanzibar (British Occupation)", labelX: 1056, labelY: 594, labelSize: 46, start: 0 }], cities: [town], armies: [], arrows: [] }, 1920, 1080, 1, [islet]).territories[0]!;
    const isleLines = labelLines("ZANZIBAR (BRITISH OCCUPATION)");
    const iw = (Math.max(...isleLines.map((l) => l.length)) * LABEL_CHAR_W * isle.labelSize!) / 2;
    const ih = (isleLines.length * isle.labelSize!) / 2;
    const townBox = { x0: town.x - 10, y0: town.y - 16, x1: town.x + 16 + town.label.length * 13, y1: town.y + 16 };
    assert.ok(!(isle.labelX! - iw < townBox.x1 && townBox.x0 < isle.labelX! + iw && isle.labelY! - ih < townBox.y1 && townBox.y0 < isle.labelY! + ih), `off the town: ${JSON.stringify(isle)}`);
    assert.ok(Math.hypot(isle.labelX! - 1056, isle.labelY! - 594) < 160, `still beside its island: ${JSON.stringify(isle)}`);
    // A campaign sets off with its line; a map shot keeps a quarter of the scene camera's push.
    const ep = sampleEpisode();
    const cast = ep.oyuncu_kadrosu[1]!.id;
    const map: SceneMap = { merkez: [26, 42], genislik_km: 1500, rozetler: [{ karakter: cast, konum: [26.56, 41.68], satir: 0, yol: [[25.6, 43.1], [24.9, 43.6]], yol_satir: 2 }] };
    const square = [[[15, 35], [35, 35], [35, 48], [15, 48], [15, 35]] as const] as const;
    const geo = buildGeoMap(map, { land: [square], lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, (i) => (i ?? 0) * 100);
    assert.deepEqual([geo.badges![0]!.start, geo.badges![0]!.moveStart, geo.badges![0]!.path.length], [0, 200, 3]);
    assert.ok(validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: map }] }).errors.every((e) => !e.code.startsWith("HARITA")));
    assert.ok(validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: { ...map, rozetler: [{ ...map.rozetler![0]!, yol_satir: 99 }] } }] }).errors.some((e) => e.code === "HARITA_SATIR" && e.path.endsWith("yol_satir")));
    const gentle = mapShotCamera([{ frame: 0, zoom: 1, cx: 0.5, cy: 0.5 }, { frame: 100, zoom: 1.2, cx: 0.42, cy: 0.5 }]);
    assert.deepEqual([gentle[1]!.zoom, gentle[1]!.cx], [1.05, 0.48]);
    // A one-scene preview has no subscribe card.
    const tl = buildTimeline(ep, [[fakeAudio(2), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
    const preview = buildRenderPlan({ episode: ep, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], fps: 30, width: 1920, height: 1080, showCaptions: false, endCard: false });
    assert.ok(preview.shots.every((s) => s.titleCards.every((c) => c.style !== "abone")));
  });

  await scenario("O4 realistic borders from provinces, sea names, scale and the main state (owner, 21 Oct 2026: 'not straight, more realistic')", () => {
    // Three provinces on the grid (units of ADMIN_QUANT_DEG): two side by side in state A, one in state B.
    const sq = (x: number, y: number, w: number) => [x, y, x + w, y, x + w, y + w, x, y + w];
    const unit = (name: string, x: number, y: number) => ({ name, rings: [sq(x, y, 50)], box: { west: x * ADMIN_QUANT_DEG, east: (x + 50) * ADMIN_QUANT_DEG, south: y * ADMIN_QUANT_DEG, north: (y + 50) * ADMIN_QUANT_DEG }, centre: [(x + 25) * ADMIN_QUANT_DEG, (y + 25) * ADMIN_QUANT_DEG] as const });
    const units = [unit("a1", 1000, 2000), unit("a2", 1050, 2000), unit("b1", 1100, 2000)];
    const outlineA = [[[[19.9, 39.9], [22.05, 39.9], [22.05, 41.1], [19.9, 41.1], [19.9, 39.9]]]] as never;
    const outlineB = [[[[22.05, 39.9], [23.2, 39.9], [23.2, 41.1], [22.05, 41.1], [22.05, 39.9]]]] as never;
    const got = assignUnits(units, [[], [{ key: 0, polys: outlineA }], [{ key: 1, polys: outlineB }]], { west: 15, east: 30, south: 35, north: 45 });
    assert.deepEqual([got.get(0)!.map((u) => u.name), got.get(1)!.map((u) => u.name)], [["a1", "a2"], ["b1"]]);
    const a = dissolve(got.get(0)!);
    assert.equal(a.rings.length, 1, "two provinces make one outline");
    const xs = a.rings[0]!.map((p) => p[0]);
    assert.deepEqual([Math.min(...xs), Math.max(...xs)], [20, 22], "the shared edge at 21° is gone, the outline spans both");
    assert.ok(!a.rings[0]!.some((p) => p[0] === 21 && p[1] > 40 && p[1] < 41), "no point inside on the inner edge");
    // The built map: provinces fill the state, its border is the dissolved outline; sea names in the narration's
    // language (Turkish capitals keep their dotted İ), a scale, the first named state is the main one.
    const land = [[[[15, 35], [30, 35], [30, 45], [15, 45], [15, 35]]]];
    const seaPoly = [[[[24, 36], [29, 36], [29, 39], [24, 39], [24, 36]]]];
    const geo = buildGeoMap({ merkez: [22, 40], genislik_km: 1200, bolgeler: [{ ad: "A", renk: "#3fae3a", tarihi: { ad: "a", yil: 1400 } }] }, { land, lakes: [], rivers: [], countries: new Map(), historical: new Map([[1400, new Map([["a", outlineA]])]]), admin: units, seas: [{ name: "Aegean Sea", nameTr: "Ege Denizi", polys: seaPoly }] } as never, 1920, 1080, () => 0, { relief: "bg/zemin.jpg", language: "tr" });
    const t = geo.territories[geo.mainTerritory!]!;
    assert.equal(t.label, "A");
    assert.ok(t.border && t.border.length > 10, "the state carries its own outline");
    assert.ok((t.d.match(/M/g) ?? []).length === 2, "filled with its two provinces");
    assert.deepEqual(geo.seas?.map((s) => s.label), ["EGE DENİZİ"]);
    assert.ok(geo.kmPerPx! > 0.5 && geo.kmPerPx! < 0.7, `1200 km across 1920 px: ${geo.kmPerPx}`);
    // The grid's coast (edges of one province only) is no border: A's border is where it meets B, its coast is padded
    // out to the coastline (map trial, 22 Oct 2026: stepped borders and bare land along every coast up close).
    const coast = coastEdges(units);
    assert.equal(coast.size, 8, "the strip's outer edges: 3 + 3 along, 1 + 1 at the ends");
    assert.equal(dissolve(got.get(0)!, (e) => !coast.has(e)).lines.length, 1, "A's land border: its one edge with B");
    assert.deepEqual(dissolve(got.get(0)!, (e) => !coast.has(e)).lines[0]!.map((p) => p[0]), [22, 22]);
    assert.ok(t.coast && (t.coast.match(/M/g) ?? []).length >= 1, "A's coast is carried separately");
    assert.ok(t.border!.length < t.coast!.length, "the border is only the short edge with B");
    assert.ok(geo.coastPad! > 4 && geo.coastPad! < 6, `3.2 km at ~0.63 km a pixel: ${geo.coastPad}`);
    assert.deepEqual(unitsIn(units, { west: 21.5, east: 30, south: 35, north: 45 }).map((u) => u.name), ["a2", "b1"]);
  });

  await scenario("O8 units on the map (owner, 22 Oct 2026, the reference channel's WW2 map narration): fronts, clusters and sieges of tokens, losses, spacing, the era", () => {
    // Formations: a front evenly along its line, a siege ring that keeps to the land, a cluster on land first.
    assert.deepEqual(formationPoints({ cephe: [[20, 40], [22, 40]] }, 3), [[20, 40], [21, 40], [22, 40]]);
    const westIsLand = (p: [number, number]) => p[0] < 22;
    const ring = formationPoints({ kusatma: [22, 40], km: 40 }, 6, westIsLand);
    assert.equal(ring.length, 6);
    assert.ok(ring.every((p) => p[0] < 22), `a coastal city's siege ring keeps to the land: ${JSON.stringify(ring)}`);
    const lats = ring.map((p) => p[1]);
    assert.ok(Math.max(...lats) > 40.25 && Math.min(...lats) < 39.75, "laid out end to end over the land arc");
    assert.ok(formationPoints({ kusatma: [22, 40], km: 40 }, 6).some((p) => p[0] > 22), "with no land test, the full ring");
    assert.ok(formationPoints({ kusatma: [22, 40], km: 40 }, 4, () => false).some((p) => p[0] > 22), "an island fort (no land round it): the full ring");
    const cluster = formationPoints({ kume: [22, 40], km: 30 }, 5, westIsLand);
    assert.ok(cluster.filter((p) => p[0] < 22).length === 5, "a cluster on the coast stands on its land places");
    // Spacing on screen: tokens given one place part to a full gap; tokens already apart stay where they are.
    const parted = separateTokens(Array.from({ length: 6 }, () => ({ x: 100, y: 100 })), 50);
    for (let a = 0; a < parted.length; a++) for (let b = a + 1; b < parted.length; b++) assert.ok(Math.hypot(parted[a]!.x - parted[b]!.x, parted[a]!.y - parted[b]!.y) >= 49.9, "no two tokens on each other");
    assert.deepEqual(parted, separateTokens(Array.from({ length: 6 }, () => ({ x: 100, y: 100 })), 50), "the same every frame");
    assert.deepEqual(separateTokens([{ x: 0, y: 0 }, { x: 80, y: 0 }], 50), [{ x: 0, y: 0 }, { x: 80, y: 0 }]);
    // The built map: steps in line order, starting with their line; losses carried forward; letters cut to three.
    const land = [[[[15, 35], [30, 35], [30, 45], [15, 45], [15, 35]]]];
    const map: SceneMap = {
      merkez: [22, 40],
      genislik_km: 1200,
      birlikler: [
        { taraf: "Ottomans", renk: "#c0392b", amblem: "hilal", sayi: 4, yerler: [{ satir: 2, kusatma: [22, 40], km: 30, kayip: 1 }, { satir: 0, kume: [20, 40] }] },
        { taraf: "Allies", renk: "#3f6fb5", amblem: "harf", harf: "ABCD", sayi: 3, yerler: [{ satir: 1, cephe: [[23, 39], [23, 41]] }, { satir: 2, cephe: [[23, 39], [23, 41]], kayip: 2 }, { satir: 3, cephe: [[23, 39], [23, 41]], kayip: 5 }] },
      ],
    };
    const geo = buildGeoMap(map, { land, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, (i) => (i ?? 0) * 100, { relief: "bg/zemin.jpg", era: "erken-modern" });
    assert.equal(geo.era, "erken-modern");
    const [ott, allies] = geo.units!;
    assert.deepEqual(ott!.steps.map((s) => [s.start, s.points.length, s.alive]), [[0, 4, 4], [200, 4, 3]], "the gathering first, then the siege with one lost");
    assert.deepEqual(allies!.steps.map((s) => s.alive), [3, 1, 0], "losses add up and never go below none");
    assert.equal(allies!.letters, "ABC");
    assert.equal(ott!.emblem, "hilal");
    assert.ok(allies!.steps[0]!.points[0]!.y > allies!.steps[0]!.points[2]!.y, "a front laid from its first point (south) to its last (north)");
    // Validation.
    const ep = sampleEpisode();
    const withMap = (h: unknown) => validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: h }] } as never);
    const ok = { merkez: [22, 40], genislik_km: 1200, birlikler: [{ taraf: "A", renk: "#c0392b", amblem: "kartal", sayi: 4, yerler: [{ satir: 0, kume: [20, 40] }] }] };
    assert.equal(withMap(ok).ok, true, JSON.stringify(withMap(ok).errors.slice(0, 2)));
    const bad = (u: Record<string, unknown>) => withMap({ ...ok, birlikler: [{ ...ok.birlikler[0], ...u }] }).ok;
    assert.equal(bad({ amblem: "ejderha" }), false, "an emblem from the list");
    assert.equal(bad({ amblem: "harf" }), false, "a letter emblem needs its letters");
    assert.equal(bad({ sayi: 30 }), false, "at most 24 tokens");
    assert.equal(bad({ yerler: [] }), false, "at least one formation");
    assert.equal(bad({ yerler: [{ satir: 0, kume: [20, 40], cephe: [[20, 40], [21, 40]] }] }), false, "one formation a step");
    assert.equal(bad({ yerler: [{ kume: [20, 40] }] }), false, "a step needs its line");
    assert.equal(bad({ yerler: [{ satir: 0, kusatma: [20, 40], km: 0.2 }] }), false, "a siege ring of at least 300 m (a close map's)");
  });

  await scenario("O10 the close battle map (owner, 22 Oct 2026, after DFT Tarih): OSM coast closed into land, elevation tiles, walls, settlements, fights one by one, the chain", () => {
    // Coastline ways with the land on their left: a shore across the box (land to the north), an island, a lagoon.
    const box = { west: 0, east: 10, south: 0, north: 10 };
    const shore: [number, number][] = [[-1, 5], [4, 5], [11, 5]];
    const island: [number, number][] = [[2, 1], [4, 1], [4, 3], [2, 3], [2, 1]];
    const lagoon: [number, number][] = [[6, 7], [6, 8], [8, 8], [8, 7], [6, 7]];
    assert.deepEqual(chainWays([shore.slice(0, 2), shore.slice(1)]), [shore], "ways joined end to start");
    assert.equal(simplifyLine(shore, 0.01).length, 2, "a straight shore keeps its ends");
    const coast = assembleLand([shore, island, lagoon], box, false);
    const area = (ring: readonly (readonly [number, number])[]) => Math.abs(ring.reduce((a, p, i) => a + p[0] * ring[(i + 1) % ring.length]![1] - ring[(i + 1) % ring.length]![0] * p[1], 0) / 2);
    assert.deepEqual(coast.land.map((p) => Math.round(area(p[0]!))).sort((a, b) => a - b), [4, 50], "the north half closed along the box's edge, and the island");
    assert.equal(coast.water.length, 1, "the lagoon is water");
    assert.equal(assembleLand([island], box, true).land.length, 2, "no shore across the box: the box is land (its centre says so), with the island");
    // Elevation tiles for a 24 km box round Constantinople: close tiles, never too many.
    const t = closeTiles({ west: 28.81, east: 29.1, south: 40.96, north: 41.08 }, 1920);
    assert.ok(t.z >= 12 && t.z <= 13 && (t.x1 - t.x0 + 1) * (t.y1 - t.y0 + 1) <= 160, JSON.stringify(t));
    // The close map's ground from the script.
    const land = [[[[28, 40], [30, 40], [30, 42], [28, 42], [28, 40]]]];
    const map: SceneMap = {
      merkez: [28.95, 41.02],
      genislik_km: 20,
      surlar: [{ ad: "Walls", noktalar: [[28.92, 41.04], [28.92, 41.0]], kapilar: [[28.92, 41.02]], gedik: { konum: [28.92, 41.03], satir: 1 } }],
      yerlesimler: [{ tur: "sehir", ad: "City", konum: [28.96, 41.02], km: 2 }, { tur: "ordugah", konum: [28.89, 41.02], km: 1.5, satir: 0 }],
      yapilar: [{ tur: "otag", ad: "Sultan", konum: [28.89, 41.03] }],
      yollar: [{ noktalar: [[28.85, 41.02], [28.92, 41.02]] }],
      arazi: [{ tur: "tepe", konum: [29.0, 41.06] }],
      cizgiler: [{ ad: "The chain", noktalar: [[28.97, 41.01], [28.97, 41.02]], stil: "zincir" }],
      birlikler: [
        { taraf: "A", renk: "#c0392b", amblem: "hilal", sayi: 4, yerler: [{ satir: 0, cephe: [[28.91, 41.04], [28.91, 41.0]] }] },
        { taraf: "B", renk: "#7a3fa0", amblem: "kartal", sayi: 3, yerler: [{ satir: 0, cephe: [[28.93, 41.04], [28.93, 41.0]] }, { satir: 1, cephe: [[28.93, 41.04], [28.93, 41.0]], kayip: 2 }] },
      ],
    };
    const geo = buildGeoMap(map, { land, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, (i) => (i ?? 0) * 100, { relief: "bg/yakin.jpg" });
    const close = geo.close!;
    assert.ok(close.unit >= 9, "a house never smaller than 9 px");
    assert.ok(close.walls[0]!.towers.length > 4 && close.walls[0]!.gates.length === 1);
    assert.equal(close.walls[0]!.breach!.start, 100, "the breach opens with its line");
    const [city, camp] = close.settlements;
    assert.ok(city!.items.length > 50 && camp!.items.length > 10 && camp!.items.every((it) => it.angle === 0), `${city!.items.length} houses, ${camp!.items.length} tents in rows`);
    assert.ok(close.ground.some((g) => g.kind === "tepe") && close.ground.every((g) => Math.hypot(g.x - city!.x, g.y - city!.y) > 20), "the named hill, and no wood or field in the city");
    assert.equal(geo.lines![0]!.chain, true);
    assert.deepEqual(geo.units![1]!.steps[1]!.losses, [2.4, 3.4], "two tokens fall one after the other");
    assert.deepEqual(geo.fights, [{ start: 100, durationS: 4.6 }]);
    // Told on a scene's last line, the losses fall before the cut (owner, 12 Nov 2026: Cannae's Romans fell after it):
    // pressed in when the scene ends 3 s after the line starts, unchanged when it runs on.
    const geoAt = (sceneFrames: number) => buildGeoMap(map, { land, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, (i) => (i ?? 0) * 100, { relief: "bg/yakin.jpg", sceneFrames, fps: 30 });
    const cut = geoAt(190).units![1]!.steps[1]!;
    assert.ok(cut.start + Math.max(...cut.losses!) * 30 <= 190 - 30, `the last token falls a second before the cut (${JSON.stringify(cut.losses)})`);
    assert.deepEqual(geoAt(1000).units![1]!.steps[1]!.losses, [2.4, 3.4], "room enough: as before");
    assert.equal(buildGeoMap({ ...map, genislik_km: 500 }, { land, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, () => 0).close, undefined, "a wide map has no close ground");
    // Validation: the close map's ground only on a close map; the chain style is known.
    const ep = { ...sampleEpisode(), donem: "1453" };
    const withMap = (h: unknown) => validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: h }] } as never);
    assert.equal(withMap(map).ok, true, JSON.stringify(withMap(map).errors.slice(0, 2)));
    assert.deepEqual([...new Set(withMap({ ...map, genislik_km: 500 }).errors.map((e) => e.code))], ["HARITA_YAKIN"]);
    assert.equal(withMap({ ...map, yapilar: [{ tur: "piramit", konum: [28.9, 41] }] }).ok, false);
    assert.equal(withMap({ ...map, cizgiler: [{ ad: "x", noktalar: [[28.9, 41], [28.91, 41]], stil: "duvar" }] }).ok, false);
  });

  await scenario("O11 the close map's names clear of each other and of the tokens (owner, 23 Oct 2026: wall name on the battle's, the chain's at Galata's foot), winding named roads, fire from the breach", () => {
    const land = [[[[28, 40], [30, 40], [30, 42], [28, 42], [28, 40]]]];
    const data = { land, lakes: [], rivers: [], countries: new Map() } as never;
    const map: SceneMap = {
      merkez: [28.95, 41.02],
      genislik_km: 20,
      kamera: [{ satir: 1, merkez: [28.93, 41.02], genislik_km: 10 }],
      surlar: [{ ad: "Theodosian Walls", noktalar: [[28.92, 41.04], [28.92, 41.0]], kapilar: [[28.92, 41.02]], gedik: { konum: [28.92, 41.02], satir: 1 } }],
      yerlesimler: [{ tur: "sehir", noktalar: [[28.925, 41.035], [28.96, 41.035], [28.96, 41.005], [28.925, 41.005]], yanma_satir: 1 }, { tur: "sehir", ad: "Galata", konum: [28.97, 41.03], km: 0.8 }],
      yollar: [{ ad: "Road to Edirne", noktalar: [[28.85, 41.03], [28.92, 41.02]] }],
      cizgiler: [{ ad: "The chain", noktalar: [[28.97, 41.024], [28.97, 41.034]], stil: "zincir" }],
      // The battle at the breach, right where the wall's name would go; the Ottoman front just outside the wall.
      savaslar: [{ ad: "Gate of St. Romanus", konum: [28.92, 41.02], satir: 1 }],
      birlikler: [{ taraf: "Ottomans", renk: "#c0392b", amblem: "hilal", sayi: 6, yerler: [{ satir: 0, cephe: [[28.912, 41.04], [28.912, 41.0]] }] }],
    };
    const geo = buildGeoMap(map, data, 1920, 1080, (i) => (i ?? 0) * 100, { relief: "bg/yakin.jpg" });
    const close = geo.close!;
    // Every named thing has its place, and no two names cover each other at any camera stop they share.
    const named = [
      ...geo.battles!.map((b) => ({ spot: b.labelSpot!, box: nameBox(b.label, 30, true), start: b.start })),
      ...geo.lines!.map((l) => ({ spot: l.labelSpot!, box: nameBox(l.label, 30, true), start: l.start })),
      ...close.walls.map((w) => ({ spot: w.labelSpot!, box: nameBox(w.label!, 26, true), start: 0 })),
      ...close.settlements.filter((s) => s.label).map((s) => ({ spot: s.labelSpot!, box: nameBox(s.label!, 30, true), start: s.start })),
    ];
    assert.ok(named.every((n) => n.spot), "every name placed");
    const stops = cameraStops(geo, 1920, 1080);
    assert.equal(stops.length, 2);
    const rect = (n: (typeof named)[number], k: number) => ({ x0: n.spot.x + (n.spot.dx - n.box.w / 2) * k, x1: n.spot.x + (n.spot.dx + n.box.w / 2) * k, y0: n.spot.y + (n.spot.dy - n.box.h / 2) * k, y1: n.spot.y + (n.spot.dy + n.box.h / 2) * k });
    const hit = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    for (const st of stops)
      named.forEach((a, i) =>
        named.forEach((b, j) => {
          if (j > i && Math.max(a.start, b.start) < st.to) assert.ok(!hit(rect(a, st.k), rect(b, st.k)), `names ${i} and ${j} overlap at the stop from ${st.from}`);
        }),
      );
    // The wall's name is clear of the front's tokens while they stand there.
    const wall = named[2]!;
    for (const p of geo.units![0]!.steps[0]!.points) {
      const r = rect(wall, stops[0]!.k);
      assert.ok(!(p.x > r.x0 - 23 * stops[0]!.k && p.x < r.x1 + 23 * stops[0]!.k && p.y > r.y0 - 23 * stops[0]!.k && p.y < r.y1 + 23 * stops[0]!.k), "the wall's name is not under a token");
    }
    // The road bends between its points but still starts and ends on them; it is named along its way.
    const road = close.roads[0]!;
    const [a, b] = [road[0]!, road[road.length - 1]!];
    assert.ok(road.length > 4, `${road.length} points`);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const off = Math.max(...road.map((p) => Math.abs(((b.y - a.y) * p.x - (b.x - a.x) * p.y + b.x * a.y - b.y * a.x) / len)));
    assert.ok(off > len * 0.01 && off < len * 0.08, `bends ${Math.round((off / len) * 1000) / 10}% of the stretch`);
    assert.deepEqual(windingRoad([a, b], 1, 10, () => false), [a, ...Array.from({ length: Math.ceil(len / 10) - 1 }, (_, j) => ({ x: Math.round((a.x + ((b.x - a.x) * (j + 1)) / Math.ceil(len / 10)) * 10) / 10, y: Math.round((a.y + ((b.y - a.y) * (j + 1)) / Math.ceil(len / 10)) * 10) / 10 })), b], "a bend into the sea stays straight");
    assert.equal(close.roadNames![0]!.label, "Road to Edirne");
    assert.ok(Math.abs(close.roadNames![0]!.angle) <= 90 && close.roadNames![0]!.labelSpot);
    // The burning city catches fire at the breach; Galata (no fire) has none.
    assert.deepEqual(close.settlements[0]!.burnFrom, { x: close.walls[0]!.breach!.x, y: close.walls[0]!.breach!.y });
    assert.equal(close.settlements[1]!.burnFrom, undefined);
    // A wide map is left as it was; a road's name is checked like any name.
    const wide = buildGeoMap({ merkez: [28.95, 41.02], genislik_km: 500, savaslar: [{ ad: "X", konum: [28.95, 41.02] }] }, data, 1920, 1080, () => 0);
    assert.equal(wide.battles![0]!.labelSpot, undefined);
    const ep = { ...sampleEpisode(), donem: "1453" };
    assert.equal(validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: { ...map, yollar: [{ ad: "x".repeat(41), noktalar: [[28.85, 41.03], [28.92, 41.02]] }] } }] } as never).ok, false);
  });

  await scenario("O12 the 1453 moments (owner, 23 Oct 2026: 'no movement at all for the ships hauled over land'): a ship's land stretch, tokens through the breach, the camera on a fleet and on a fight", () => {
    // Land is everything west of 29.0 — a route from the sea at 29.05 over land to 28.95 and back to sea at 29.02.
    const onLand = (p: [number, number]) => p[0] < 29.0;
    const toPx = (p: readonly [number, number]) => ({ x: (p[0] - 28.9) * 10000, y: (41.1 - p[1]) * 10000 });
    const haul = overlandStretches([[29.05, 41.04], [29.0, 41.04], [28.98, 41.04]], toPx, onLand);
    assert.equal(haul.length, 1);
    assert.ok(Math.abs(haul[0]!.from - 0.714) < 0.02 && haul[0]!.to === 1, JSON.stringify(haul));
    assert.deepEqual(overlandStretches([[29.05, 41.04], [29.1, 41.04]], toPx, onLand), [], "all at sea");
    assert.deepEqual(overlandStretches([[29.0005, 41.04], [29.1, 41.04]], toPx, onLand), [], "leaving from the shore is no haul");
    const land = [[[[28, 40], [29, 40], [29, 42], [28, 42], [28, 40]]]];
    const geo = buildGeoMap(
      {
        merkez: [28.98, 41.03],
        genislik_km: 20,
        araclar: [{ tur: "gemi", renk: "#c0392b", sayi: 5, konum: [29.03, 41.04], satir: 1, yol: [[28.99, 41.045], [28.97, 41.04]] }],
        surlar: [{ noktalar: [[28.95, 41.05], [28.95, 41.0]], gedik: { konum: [28.95, 41.025], satir: 2 } }],
        birlikler: [{ taraf: "A", renk: "#c0392b", amblem: "hilal", sayi: 3, yerler: [{ satir: 0, cephe: [[28.94, 41.04], [28.94, 41.01]] }, { satir: 1, cephe: [[28.942, 41.04], [28.942, 41.01]] }, { satir: 2, kume: [28.96, 41.025], km: 0.5 }] }],
      },
      withCoast({ land: [], lakes: [], rivers: [], countries: new Map() } as never, { land: land as never, water: [] }),
      1920,
      1080,
      (i) => (i ?? 0) * 100,
      { relief: "bg/yakin.jpg", year: 1453 },
    );
    assert.equal(geo.vehicles![0]!.kind, "kadirga");
    // A route that ends on land is the writer pointing at the shore's far side: the ships stop at the shore, no haul.
    const shoreX = geo.vehicles![0]!.path[geo.vehicles![0]!.path.length - 1]!.x;
    assert.equal(geo.vehicles![0]!.overland, undefined, JSON.stringify(geo.vehicles![0]!.overland));
    assert.ok(geo.vehicles![0]!.path.length >= 2 && shoreX < geo.vehicles![0]!.path[0]!.x && shoreX > geo.vehicles![0]!.path[0]!.x - 400, `the route kept to the water (ends at ${shoreX})`);
    // A haul goes from water to water: over a strip of land with the sea on both sides.
    const strip = [[[[28.98, 40], [29.0, 40], [29.0, 42], [28.98, 42], [28.98, 40]]]];
    const hauled = buildGeoMap({ merkez: [28.99, 41.04], genislik_km: 20, araclar: [{ tur: "gemi", renk: "#c0392b", sayi: 3, konum: [29.03, 41.04], satir: 1, yol: [[28.99, 41.045], [28.95, 41.04]] }] }, withCoast({ land: [], lakes: [], rivers: [], countries: new Map() } as never, { land: strip as never, water: [] }), 1920, 1080, () => 0, { year: 1453 });
    const dragged = hauled.vehicles![0]!.overland!;
    assert.ok(dragged.length === 1 && dragged[0]!.from > 0.2 && dragged[0]!.to < 0.8, JSON.stringify(dragged));
    // A fleet whose first point stands just up the shore starts in the water beside it and is hauled from the shore (the
    // 1453 haul); far inland, it starts afloat.
    const coastData = withCoast({ land: [], lakes: [], rivers: [], countries: new Map() } as never, { land: strip as never, water: [] });
    const fromShore = buildGeoMap({ merkez: [28.99, 41.04], genislik_km: 20, araclar: [{ tur: "gemi", renk: "#c0392b", konum: [28.9985, 41.04], satir: 1, yol: [[28.99, 41.045], [28.95, 41.04]] }] }, coastData, 1920, 1080, () => 0, { year: 1453 });
    const putOff = fromShore.vehicles![0]!.overland?.[0];
    assert.ok(putOff && putOff.from < 0.06 && putOff.to > 0.3, JSON.stringify(fromShore.vehicles![0]!.overland));
    // A ship the writer set on land (Belgrade: the fleet "at Belgrade" in the fields) stands in the nearest water; one
    // pointed at from 4 km inland stays where it was put.
    const moored = buildGeoMap({ merkez: [28.99, 41.04], genislik_km: 20, araclar: [{ tur: "gemi", renk: "#c0392b", konum: [28.993, 41.04], satir: 0 }] }, coastData, 1920, 1080, () => 0, { year: 1453 });
    const ashore = buildGeoMap({ merkez: [28.99, 41.04], genislik_km: 20, araclar: [{ tur: "top", renk: "#c0392b", konum: [28.993, 41.04], satir: 0 }] }, coastData, 1920, 1080, () => 0, { year: 1453 });
    const [shipX, gunX] = [moored.vehicles![0]!.path[0]!.x, ashore.vehicles![0]!.path[0]!.x];
    assert.ok(shipX > gunX + 20, `the ship moves east off the strip into the water (${gunX} → ${shipX}); a gun stays`);
    // Fire aimed at the ship's written place follows it into the water.
    const duel = buildGeoMap({ merkez: [28.99, 41.04], genislik_km: 20, araclar: [{ tur: "gemi", renk: "#c0392b", konum: [28.993, 41.04], satir: 0 }, { tur: "gemi", renk: "#2e6b3a", konum: [29.02, 41.05], satir: 0, hedef: [28.993, 41.04], ates_satir: 0 }] }, coastData, 1920, 1080, () => 0, { year: 1453 });
    assert.deepEqual(duel.vehicles![1]!.target, duel.vehicles![0]!.path[0], "the shots fall on the moored ship");
    const wide = [[[[28.9, 40], [29.0, 40], [29.0, 42], [28.9, 42], [28.9, 40]]]];
    const inland = buildGeoMap({ merkez: [28.95, 41.04], genislik_km: 20, araclar: [{ tur: "gemi", renk: "#c0392b", konum: [28.95, 41.04], satir: 1, yol: [[29.03, 41.04]] }] }, withCoast({ land: [], lakes: [], rivers: [], countries: new Map() } as never, { land: wide as never, water: [] }), 1920, 1080, () => 0, { year: 1453 });
    assert.equal(inland.vehicles![0]!.overland, undefined, "pointed from 4 km inland: no haul");
    const deep = buildGeoMap({ merkez: [28.95, 41.04], genislik_km: 20, araclar: [{ tur: "gemi", renk: "#c0392b", konum: [28.95, 41.04], satir: 0 }] }, withCoast({ land: [], lakes: [], rivers: [], countries: new Map() } as never, { land: wide as never, water: [] }), 1920, 1080, () => 0, { year: 1453 });
    // (Where the camera holds the view's middle: a tilted close map's world is wider than its view.)
    assert.equal(deep.vehicles![0]!.path[0]!.x, deep.camera?.[0]?.x ?? 960, "4 km inland: left where the writer put it");
    assert.deepEqual(cutRoute([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }], 0, 0.75), [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 15, y: 0 }]);
    // Only where the water is known: on Natural Earth's coast (no OpenStreetMap coast or rivers) a route over land is no haul.
    const unknown = buildGeoMap({ merkez: [28.98, 41.03], genislik_km: 20, araclar: [{ tur: "gemi", renk: "#c0392b", konum: [29.03, 41.04], satir: 1, yol: [[28.99, 41.045], [28.97, 41.04]] }] }, { land, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, () => 0, { year: 1453 });
    assert.equal(unknown.vehicles![0]!.overland, undefined);
    // OpenStreetMap rivers are water on the close map, drawn as wide as they are.
    const river = buildGeoMap({ merkez: [28.98, 41.03], genislik_km: 20, yerlesimler: [{ tur: "koy", konum: [28.98, 41.03], km: 3 }] }, withCoast({ land, lakes: [], rivers: [], countries: new Map() } as never, { land: [], water: [], rivers: [{ line: [[28.9, 41.03], [29.06, 41.03]], km: 0.4 }] }), 1920, 1080, () => 0, {});
    assert.ok(river.close!.rivers![0]!.width > 30 && river.close!.settlements[0]!.items.every((it) => Math.abs(it.y - 540) > river.close!.rivers![0]!.width / 2), "no house in the river");
    // Line 1: the breach is not open yet — no way through; line 2: every token crosses the wall through it.
    const steps = geo.units![0]!.steps;
    assert.equal(steps[1]!.via, undefined);
    assert.deepEqual(steps[2]!.through, [0, 1, 2]);
    assert.deepEqual(steps[2]!.via, { x: geo.close!.walls[0]!.breach!.x, y: geo.close!.walls[0]!.breach!.y });
    assert.deepEqual(throughBreach([{ x: 0, y: 0 }], [{ x: 5, y: 0 }], 10, [{ points: [{ x: 9, y: -5 }, { x: 9, y: 5 }], towers: [], gates: [], breach: { x: 9, y: 0, start: 0 } }]), {}, "a move that does not cross the wall goes straight");
    // A token crossing the wall with the breach beyond its goal would overshoot and turn back (Siege of Baghdad, 13 Nov
    // 2026): it slides straight; one going on past the breach takes it.
    const wallX = [{ points: [{ x: 9, y: -50 }, { x: 9, y: 50 }], towers: [], gates: [], breach: { x: 9, y: 30, start: 0 } }];
    assert.deepEqual(throughBreach([{ x: 0, y: 0 }, { x: 0, y: 25 }], [{ x: 12, y: 0 }, { x: 20, y: 34 }], 10, wallX), { via: { x: 9, y: 30 }, through: [1] });
    // The camera: a fleet's short haul on a wide close view is followed; a fight away from the view gets the camera.
    const fleet = zoomOnShortRoutes({ merkez: [28.95, 41.02], genislik_km: 22, araclar: [{ tur: "gemi", renk: "#c0392b", konum: [29.006, 41.041], satir: 2, yol: [[28.99, 41.047], [28.972, 41.041], [28.957, 41.029]] }] });
    const key = fleet.map.kamera!.find((k) => k.satir === 2)!;
    assert.ok(key.genislik_km >= CLOSE_MIN_ZOOM_KM && key.genislik_km < 22, `fleet followed at ${key.genislik_km} km, never the wide map's 150 km floor`);
    const fight = zoomOnShortRoutes({
      merkez: [28.95, 41.02],
      genislik_km: 22,
      kamera: [{ satir: 2, merkez: [28.98, 41.036], genislik_km: 6.5 }],
      birlikler: [{ taraf: "B", renk: "#7a3fa0", amblem: "kartal", sayi: 4, yerler: [{ satir: 0, cephe: [[28.94, 41.03], [28.93, 41.01]] }, { satir: 3, cephe: [[28.94, 41.03], [28.93, 41.01]], kayip: 1 }] }],
    });
    assert.deepEqual(fight.map.kamera!.find((k) => k.satir === 3), { satir: 3, merkez: [28.935, 41.02], genislik_km: 6.5 }, "the camera pans to the fight at the same width");
    assert.equal(zoomOnShortRoutes({ ...fight.map }).zoomed, 0, "once on it, it stays");
  });

  await scenario("O13 close maps anywhere (owner, 23 Oct 2026: 'our brains must make these maps for any event on Earth — the close map, the castle'): castles by period, OSM walls fitted to the writer's line, layered sources, walled towns, close-map checks", async () => {
    // Castles drawn in the period's manner: closed rings of about the size asked.
    assert.deepEqual([castleStyleFor(1100), castleStyleFor(1529), castleStyleFor(1683), castleStyleFor(1916), castleStyleFor(undefined)], ["halka", "yildiz", "yildiz", "halka", "halka"]);
    for (const style of ["halka", "kare", "yildiz"] as const) {
      const ring = castleRing([20.45, 44.82], 0.8, style);
      assert.deepEqual(ring[0], ring[ring.length - 1], `${style} is closed`);
      const span = Math.max(...ring.map((p) => kmBetween([20.45, 44.82], p)));
      assert.ok(span > 0.3 && span < 0.65, `${style}: ${span.toFixed(2)} km from the centre`);
      assert.deepEqual(castleRing([20.45, 44.82], 0.8, style), ring, "the same place gives the same castle");
    }
    assert.ok(roundness(castleRing([20.45, 44.82], 0.8, "halka")) > 0.7, "a ring is round");
    // A wall mapped as a thin strip: its centre line; pieces joined across a gate; the real walls along the writer's line.
    const strip: [number, number][] = [[28.92, 41.0], [28.92, 41.02], [28.9203, 41.02], [28.9203, 41.0], [28.92, 41.0]];
    assert.ok(roundness(strip) < 0.08);
    const mid = stripCentreline(strip);
    assert.ok(mid.length >= 3 && mid.every((p) => Math.abs(p[0] - 28.92015) < 0.0001), JSON.stringify(mid.slice(0, 2)));
    const joined = joinPieces([[[28.92, 41.0], [28.92, 41.01]], [[28.92, 41.021], [28.92, 41.012]]], 0.25);
    assert.equal(joined.length, 1, "two pieces 220 m apart join");
    assert.equal(joinPieces([[[28.92, 41.0], [28.92, 41.01]], [[28.92, 41.02], [28.92, 41.03]]], 0.25).length, 2, "1 km apart they stay two");
    const real: [number, number][] = [[28.9205, 41.04], [28.921, 41.02], [28.9205, 41.0], [28.93, 40.98]];
    const fit = fitWall([[28.918, 41.035], [28.918, 41.005]], [real, [[28.99, 41.0], [28.99, 41.03]]])!;
    assert.ok(fit && fit.every((p) => p[0] > 28.919 && p[0] < 28.922) && fit[0]![1] > fit[fit.length - 1]![1], "the real wall along the line, in the writer's order, the far one left out");
    assert.equal(fitWall([[28.918, 41.035], [28.918, 41.005]], [[[28.99, 41.0], [28.99, 41.03]]]), undefined, "no real wall near: the writer's line stays");
    // OSM answers: wall ways chained, a castle outline, a gate; Nominatim: only fortifications, never the district.
    const ring = castleRing([20.45, 44.82], 0.8, "halka");
    const way = (tags: Record<string, string>, pts: [number, number][]) => ({ type: "way", tags, geometry: pts.map(([lon, lat]) => ({ lon, lat })) });
    const fromOsm = siteFromOverpass([
      way({ barrier: "city_wall" }, [[28.92, 41.04], [28.921, 41.02]]),
      way({ historic: "citywalls" }, [[28.921, 41.02], [28.92, 41.0]]),
      way({ historic: "castle", name: "Belgrade Fortress" }, ring),
      { type: "node", lon: 28.921, lat: 41.02, tags: { barrier: "city_gate", name: "Topkapı" } },
    ]);
    assert.equal(fromOsm.walls.length, 1, "the two wall ways chain into one");
    assert.equal(fromOsm.castles[0]!.name, "Belgrade Fortress");
    assert.equal(fromOsm.gates[0]!.name, "Topkapı");
    // OpenHistoricalMap (owner's tools list, 6 Nov 2026): only what stood in the episode's year is drawn.
    assert.deepEqual([tagYear("1453"), tagYear("1453-05-29"), tagYear("-0049"), tagYear("~1450"), tagYear(undefined), tagYear("unknown")], [1453, 1453, -49, 1450, undefined, undefined]);
    assert.equal(standingIn({ start_date: "0413", end_date: "1868" }, 1453), true, "Theodosian walls in 1453");
    assert.equal(standingIn({ start_date: "1500" }, 1453), false, "not yet built");
    assert.equal(standingIn({ end_date: "1400" }, 1453), false, "already gone");
    assert.equal(standingIn({}, 1453), true, "undated: kept");
    const ohm = siteFromOverpass([way({ historic: "citywalls", start_date: "0413", end_date: "1868" }, [[28.92, 41.04], [28.921, 41.0]]), way({ historic: "castle", start_date: "1452", name: "Rumeli Hisarı" }, ring), way({ historic: "castle", start_date: "1478", name: "Yedikule" }, ring)].filter((el) => standingIn(el.tags, 1453)));
    assert.deepEqual([ohm.walls.length, ohm.castles.map((c) => c.name)], [1, ["Rumeli Hisarı"]], "Yedikule (1458+) is not in the 1453 map");
    const fromName = siteFromNominatim([
      { category: "boundary", type: "administrative", name: "Rumelihisarı Mahallesi", geojson: { type: "Polygon", coordinates: [ring] } },
      { category: "historic", type: "castle", name: "Belgrade Fortress", geojson: { type: "Polygon", coordinates: [ring] } },
      { category: "building", type: "yes", name: "Walls of Constantinople", geojson: { type: "MultiPolygon", coordinates: [[strip]] } },
    ]);
    assert.equal(fromName.castles.length, 1, "the district is not a castle");
    assert.equal(fromName.walls.length, 1, "the wall strip became a wall line");
    // The preparer: a castle takes its real outline, one OSM lacks is drawn, a wall takes the real trace and its gates.
    const site = { walls: [real], castles: [{ ring, name: "Belgrade Fortress" }], gates: [{ at: [28.921, 41.02] as [number, number], name: "Topkapı" }] };
    const castle = placeWall({ ad: "Belgrade Fortress", kale: { merkez: [20.4505, 44.8203], km: 0.8 } }, site, 1456);
    assert.equal(castle.note.kaynak, "osm");
    assert.ok(castle.wall.noktalar!.length >= 6);
    assert.equal(placeWall({ ad: "Lost Castle", kale: { merkez: [12, 47], km: 0.4 } }, site, 1456).note.kaynak, "kale");
    const wall = placeWall({ ad: "Theodosian Walls", noktalar: [[28.918, 41.035], [28.918, 41.005]] }, site, 1453);
    assert.equal(wall.note.kaynak, "osm");
    assert.deepEqual(wall.wall.kapilar, [[28.921, 41.02]], "the real gate on it");
    assert.equal(placeWall({ ad: "X", noktalar: [[28.918, 41.035], [28.918, 41.005]] }, undefined, 1453).note.kaynak, "yazar");
    const ep: Episode = { ...sampleEpisode(), donem: "1456" };
    const asked: string[][] = [];
    const prepared = await prepareCloseMaps(
      { ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: { merkez: [20.45, 44.82], genislik_km: 6, sehirler: [{ ad: "Belgrade", konum: [20.46, 44.82] }], surlar: [{ ad: "Belgrade Fortress", kale: { merkez: [20.4505, 44.8203], km: 0.8 } }] } }] },
      async (_box, names) => (asked.push([...names]), { site, sources: ["test"] }),
      1456,
    );
    assert.deepEqual(asked[0], ["Belgrade Fortress", "Walls of Belgrade", "Belgrade city walls"]);
    assert.ok(prepared.episode.sahneler[0]!.harita!.surlar![0]!.noktalar!.length >= 6 && prepared.sources[0] === "test");
    assert.equal((await prepareCloseMaps(ep, async () => { throw new Error("no map scene asks"); }, 1456)).notes.length, 0);
    // The Constantinople Short (20 Nov 2026): the writer's east–west line 1.7 km east of the real north–south wall does
    // not fit; the whole map (centre, units, badge) moves onto the real wall and turns with it, the wall becomes the real trace.
    const guessed = { merkez: [28.94, 41.012] as [number, number], genislik_km: 10, surlar: [{ ad: "Theodosian Walls", noktalar: [[28.93, 41.014], [28.95, 41.01]] as [number, number][], gedik: { konum: [28.94, 41.012] as [number, number], satir: 0 } }], birlikler: [{ taraf: "Ottomans", ad: "Janissaries", tur: "kilicli", kanat: "merkez", renk: "#3fae3a", amblem: "hilal", sayi: 6, etiket: "Janissaries", yerler: [{ satir: 0, cephe: [[28.94, 41.0125], [28.945, 41.0115]] }] }], rozetler: [{ karakter: "mehmed", konum: [28.945, 41.0135], satir: 0 }] };
    // The real land wall (6.7 km, sea to sea) and a sea wall 5.5 km east of it: the whole land wall is kept, the sea wall
    // drawn too, the walled city put between them, and the map widened to show the whole wall (owner, 20 Nov 2026).
    const seaWall: [number, number][] = [[28.985, 41.005], [28.983, 41.015], [28.98, 41.025]];
    const snapSite = { walls: [real, seaWall], castles: [], gates: [{ at: [28.921, 41.02] as [number, number], name: "Topkapı" }] };
    const snapped = await prepareCloseMaps({ ...ep, donem: "1453", sahneler: [{ ...ep.sahneler[0]!, harita: { ...guessed, surlar: [{ ...guessed.surlar[0]!, osm_ad: "Walls of Constantinople" }] } as never }] }, async () => ({ site: snapSite, sources: ["test"] }), 1453);
    const sm = snapped.episode.sahneler[0]!.harita!;
    assert.deepEqual(sm.surlar![0]!.noktalar, real, "the whole real land wall: " + JSON.stringify(sm.surlar![0]!.noktalar));
    assert.deepEqual(sm.surlar![0]!.kapilar, [[28.921, 41.02]], "with its real gate");
    assert.equal(sm.surlar!.length, 2, "the sea wall is drawn too");
    // The real wall stands in the writer's frame: the frame is kept (its coast is in the library; Overpass is often down).
    assert.deepEqual([sm.merkez, sm.genislik_km], [[28.94, 41.012], 10], "the writer's frame kept");
    // Named OSM walls: the wall of the writer's name is taken, never the sea wall it meets (Constantinople, 20 Nov 2026:
    // a chain of every wall made the land wall an L along the Marmara).
    const corner: [number, number][] = [[28.93, 40.98], [28.95, 40.982], [28.97, 40.985]];
    const named = snapMapToRealWall(guessed as never, { walls: [real, corner], castles: [], gates: [], namedWalls: [{ name: "Theodosian Wall", line: real }, { name: "Sea Walls", line: corner }] })!;
    assert.deepEqual(named.map.surlar![0]!.noktalar, real, "the named land wall, not the sea wall");
    // A writer's line that already follows a part of the named wall: nothing moves, the whole wall and the city come in.
    const partOfIt = { merkez: [28.94, 41.012] as [number, number], genislik_km: 10, surlar: [{ ad: "Theodosian Walls", osm_ad: "Walls of Constantinople", noktalar: [[28.9208, 41.03], [28.921, 41.02], [28.9207, 41.006]] as [number, number][] }], rozetler: [{ karakter: "mehmed", konum: [28.915, 41.02] as [number, number], satir: 0 }] };
    const whole = snapMapToRealWall(partOfIt as never, { walls: [real, seaWall], castles: [], gates: [], namedWalls: [{ name: "Theodosian Wall", line: real }] })!;
    assert.deepEqual(whole.map.surlar![0]!.noktalar, real, "the whole named wall");
    assert.deepEqual(whole.map.rozetler![0]!.konum, [28.915, 41.02], "nothing moved");
    assert.ok(whole.detail.startsWith("yazarın çizgisi gerçek sura uyuyordu") && (whole.map as { yerlesimler?: unknown[] }).yerlesimler?.length === 1, whole.detail);
    assert.equal(snapMapToRealWall(partOfIt as never, { walls: [real], castles: [], gates: [] }), undefined, "a fitting line without OSM names stays with placeWall");
    const town = (sm as { yerlesimler?: { ad?: string; konum: [number, number]; sur_ici?: boolean }[] }).yerlesimler![0]!;
    assert.ok(town.sur_ici && town.ad === "Constantinople" && town.konum[0] > 28.94 && town.konum[0] < 28.97, "the walled city between the land and sea walls: " + JSON.stringify(town));
    const badge = (sm as { rozetler?: { konum: [number, number] }[] }).rozetler![0]!.konum;
    assert.ok(Math.abs(badge[0] - 28.9205) < 0.012 && badge[1] > 40.99, "the badge moved with it: " + JSON.stringify(badge));
    assert.ok(snapped.notes.some((n) => n.kaynak === "osm" && n.ayrinti.includes("gerçek surlara uymuyordu")), JSON.stringify(snapped.notes));
    // A wall that fits stays put; with no real wall within reach nothing moves.
    assert.equal(snapMapToRealWall({ merkez: [28.92, 41.02], genislik_km: 6, surlar: [{ noktalar: [[28.918, 41.035], [28.918, 41.005]] }] } as never, snapSite), undefined, "a fitting line is not moved");
    assert.equal(snapMapToRealWall({ merkez: [29.5, 41.0], genislik_km: 6, surlar: [{ noktalar: [[29.49, 41.01], [29.51, 41.0]] }] } as never, snapSite), undefined, "no real wall within reach");
    // A walled town fills its walls only; a castle with no points is drawn round its centre.
    const land = [[[[28, 40], [30, 40], [30, 42], [28, 42], [28, 40]]]];
    const walled = buildGeoMap(
      { merkez: [28.95, 41.02], genislik_km: 12, surlar: [{ noktalar: [[28.94, 41.06], [28.94, 40.98]] }, { ad: "Castle", kale: { merkez: [28.9, 41.0], km: 0.6 } }], yerlesimler: [{ tur: "sehir", konum: [28.95, 41.02], km: 5, sur_ici: true }] },
      { land, lakes: [], rivers: [], countries: new Map() } as never,
      1920,
      1080,
      () => 0,
      { relief: "bg/yakin.jpg", year: 1300 },
    );
    const wallX = walled.close!.walls[0]!.points[0]!.x;
    assert.ok(walled.close!.settlements[0]!.items.length > 30 && walled.close!.settlements[0]!.items.every((it) => it.x > wallX), "every house on the town's side of the wall");
    assert.ok(walled.close!.walls[1]!.points.length > 20 && walled.close!.walls[1]!.towers.length > 3, "the drawn castle with its towers");
    // A close map's places: a building checked by its name (a share of the map's width), never moved to the nearest article.
    const placed = await checkMapPlaces("y", { merkez: [28.95, 41.02], genislik_km: 20, yapilar: [{ tur: "kilise", ad: "Hagia Sophia", konum: [28.99, 41.0] }], savaslar: [{ ad: "Gate of St. Romanus", konum: [28.9255, 41.0202] }] }, async (q) =>
      q === "Hagia Sophia" ? [{ title: "Hagia Sophia", lon: 28.98, lat: 41.0086 }] : [{ title: "Fall of Constantinople", lon: 28.98, lat: 41.01 }],
    );
    assert.deepEqual(placed.map.yapilar![0]!.konum, [28.98, 41.0086], "Hagia Sophia 1.3 km off moves to Wikipedia's spot");
    assert.deepEqual(placed.map.savaslar![0]!.konum, [28.9255, 41.0202], "the gate's fight stays where the writer put it");
    assert.equal(placeToleranceKm({ merkez: [0, 0], genislik_km: 20 }), 0.8);
    // The writer's close-map checks: no armies; a fight with the enemy 1.5 km off; a siege told without walls.
    const closeScene = (h: SceneMap, line = "The army reaches the walls and lays siege.") => ({ sahneler: [{ ...ep.sahneler[0]!, id: "y", satirlar: [{ karakter: "anlatici", metin: line, duygu: "notr" }], harita: h }] });
    const lone = mapProblems(closeScene({ merkez: [28.95, 41.02], genislik_km: 20, kamera: [{ satir: 0, merkez: [28.95, 41.02], genislik_km: 10 }] }));
    assert.ok(lone.some((p) => p.includes("has no armies")) && lone.some((p) => p.includes("draws none")), JSON.stringify(lone));
    const apart = mapProblems(closeScene({ merkez: [28.95, 41.02], genislik_km: 20, surlar: [{ noktalar: [[28.92, 41.04], [28.92, 41.0]] }], birlikler: [
      { taraf: "A", renk: "#c0392b", amblem: "hilal", sayi: 4, yerler: [{ satir: 0, cephe: [[28.9, 41.04], [28.9, 41.0]] }] },
      { taraf: "B", renk: "#7a3fa0", amblem: "kartal", sayi: 4, yerler: [{ satir: 0, cephe: [[28.93, 41.04], [28.93, 41.0]], kayip: 1 }] },
    ] }));
    assert.ok(apart.some((p) => p.includes('"B" loses tokens on line 0')), JSON.stringify(apart));
    // A rout: losses on the way back to camp, the enemy at the walls the fleeing side left (Belgrade's fourth trial).
    const rout = (campLat: number) => mapProblems(closeScene({ merkez: [28.95, 41.02], genislik_km: 20, surlar: [{ noktalar: [[28.92, 41.04], [28.92, 41.0]] }], birlikler: [
      { taraf: "A", renk: "#c0392b", amblem: "hilal", sayi: 6, yerler: [{ satir: 0, cephe: [[28.917, 41.03], [28.917, 41.01]] }, { satir: 1, kume: [28.85, campLat], km: 1, kayip: 2 }] },
      { taraf: "B", renk: "#7a3fa0", amblem: "kartal", sayi: 4, yerler: [{ satir: 0, cephe: [[28.923, 41.03], [28.923, 41.01]] }] },
    ] }, "The besiegers storm the walls and are thrown back."));
    assert.ok(!rout(41.02).some((p) => p.includes("loses tokens")), "losses as they flee from the walls");
    // (Since 20 Nov 2026 a siege's map has its besiegers' camp too: SiegeMap, scenario O13b.)
    const fine = mapProblems(closeScene({ merkez: [28.95, 41.02], genislik_km: 20, surlar: [{ noktalar: [[28.92, 41.04], [28.92, 41.0]] }], yerlesimler: [{ tur: "ordugah", konum: [28.9, 41.02] }], birlikler: [
      { taraf: "A", renk: "#c0392b", amblem: "hilal", sayi: 4, yerler: [{ satir: 0, cephe: [[28.917, 41.04], [28.917, 41.0]] }] },
      { taraf: "B", renk: "#7a3fa0", amblem: "kartal", sayi: 4, yerler: [{ satir: 0, cephe: [[28.923, 41.04], [28.923, 41.0]], kayip: 1 }] },
    ] }));
    assert.deepEqual(fine, []);
    // Validation: a castle ring instead of points; a walled town's flag.
    const v = (h: unknown) => validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: { merkez: [20.45, 44.82], genislik_km: 6, ...(h as object) } }] } as never);
    assert.equal(v({ surlar: [{ ad: "Belgrade Fortress", kale: { merkez: [20.45, 44.82], km: 0.8, bicim: "yildiz" } }] }).ok, true);
    assert.equal(v({ surlar: [{ ad: "X" }] }).ok, false, "a wall needs a line or a castle");
    assert.equal(v({ surlar: [{ kale: { merkez: [20.45, 44.82], km: 0.8, bicim: "piramit" } }] }).ok, false);
    assert.equal(v({ yerlesimler: [{ tur: "sehir", konum: [20.45, 44.82], sur_ici: "evet" }] }).ok, false);
  });

  await scenario("O13b a siege's close map is the real siege (owner, 20 Nov 2026, the Constantinople Short: 'no camp, no troop moves, no ships hauled, no realism'): the writer is asked for the camp, the siege line, the guns on the breach, the ships; the real wall fills them in; a new box stands on the library's box when Overpass is down; the X falls on the line of the fall", async () => {
    const ep = sampleEpisode();
    // The Theodosian land wall (north–south, 6.7 km) and the walled city east of it.
    const real: [number, number][] = [[28.9205, 41.04], [28.921, 41.02], [28.9205, 41.0], [28.93, 40.98]];
    const wallLonAt = (lat: number) => {
      for (let i = 1; i < real.length; i++) if ((lat - real[i - 1]![1]) * (lat - real[i]![1]) <= 0) return real[i - 1]![0] + ((real[i]![0] - real[i - 1]![0]) * (lat - real[i - 1]![1])) / (real[i]![1] - real[i - 1]![1]);
      return NaN;
    };
    const OTT = { taraf: "Ottomans", renk: "#3fae3a", amblem: "hilal" as const };
    const BYZ = { taraf: "Byzantines", renk: "#6a3d8f", amblem: "kartal" as const };
    const siege: SceneMap = {
      merkez: [28.94, 41.012],
      genislik_km: 10,
      surlar: [{ ad: "Theodosian Walls", noktalar: real, gedik: { konum: [28.916, 41.0175], satir: 1 } }],
      yerlesimler: [{ tur: "sehir", ad: "Constantinople", konum: [28.955, 41.015], km: 5, sur_ici: true }],
      araclar: [{ tur: "top", renk: "#3fae3a", sayi: 3, konum: [28.912, 41.018], satir: 0 }],
      birlikler: [
        { ...OTT, ad: "Ottoman army", tur: "kilicli", kanat: "merkez", sayi: 8, yerler: [{ satir: 0, cephe: [[28.915, 41.022], [28.915, 41.016]] }, { satir: 1, cephe: [[28.919, 41.019], [28.919, 41.016]], kayip: 2 }] },
        { ...BYZ, ad: "Defenders", tur: "kilicli", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, cephe: [[28.9235, 41.021], [28.9235, 41.017]] }] },
      ],
    };
    const line = (metin: string, karakter = "anlatici") => ({ karakter, metin, duygu: "notr" as const });
    const scene = (id: string, harita: SceneMap, satirlar = [line("Mehmed's cannons pound the land walls."), line("The wall cracks.")]) => ({ ...ep.sahneler[0]!, id, mekan: "Close map: the land walls", satirlar, harita });
    // The writer's map, as the repair round sees it: one line naming what the siege lacks.
    const asked = (sahneler: ReturnType<typeof scene>[]) => mapProblems({ ...ep, sahneler }).filter((p) => p.includes("SIEGE CLOSE MAP"));
    const first = asked([scene("s3", siege)]);
    assert.equal(first.length, 1, JSON.stringify(first));
    for (const want of ["besiegers' camp", "the siege line", "the guns' target"]) assert.ok(first[0]!.includes(want), `${want}: ${first[0]}`);
    assert.ok(!first[0]!.includes("defenders on the wall"), "the defenders stand just inside the wall");
    const deep = { ...siege, birlikler: [siege.birlikler![0]!, { ...siege.birlikler![1]!, yerler: [{ satir: 0, kume: [28.955, 41.015] as [number, number] }] }] };
    assert.ok(siegeMapLacks(scene("s3", deep), true).some((l) => l.includes("defenders on the wall")), "defenders 3 km inside the city are not on the wall");
    // The assault, a second map of the same place: no siege line asked; a breach the lines tell is.
    const assault = scene("s7", { ...siege, surlar: [{ ad: "Theodosian Walls", noktalar: real }] }, [line("Before dawn, Janissaries pour in through the breach."), line("The defenders break.")]);
    const both = asked([scene("s3", siege), assault]);
    assert.ok(both[1]!.includes('"s7"') && both[1]!.includes("the breach the lines tell") && !both[1]!.includes("the siege line"), JSON.stringify(both));
    // A whole siege map: nothing asked.
    const whole: SceneMap = {
      ...siege,
      yerlesimler: [...siege.yerlesimler!, { tur: "ordugah", ad: "Ottoman camp", konum: [28.905, 41.02], km: 1.4 }],
      araclar: [{ ...siege.araclar![0]!, hedef: [28.921, 41.0175] }],
      surlar: [{ ad: "Theodosian Walls", noktalar: real, gedik: { konum: [28.921, 41.0175], satir: 1 } }],
      birlikler: [{ ...siege.birlikler![0]!, yerler: [{ satir: 0, cephe: [[28.915, 41.035], [28.915, 41.0], [28.922, 40.985]] }] }, siege.birlikler![1]!],
    };
    assert.deepEqual(asked([scene("s3", whole)]), [], "camp, siege line, guns on the breach, defenders on the wall");
    assert.ok(asked([scene("s3", { ...whole, araclar: [{ ...whole.araclar![0]!, hedef: [28.95, 41.03] }] })])[0]!.includes("aimed at the breach"), "guns firing into the city, not at the breach");
    // Ships the lines tell: the fleet on the map, a haul over land as a route.
    const harbour: SceneMap = { merkez: [28.975, 41.03], genislik_km: 10, araclar: [{ tur: "gemi", renk: "#3fae3a", sayi: 4, konum: [28.997, 41.036], satir: 0 }] };
    const hauled = scene("s5", harbour, [line("On April 22, Mehmed has his ships dragged over greased logs into the Golden Horn."), line("Take that, chain!", "mehmed")]);
    assert.ok(shipLacks(hauled)[0]!.includes("hauled over land"), JSON.stringify(shipLacks(hauled)));
    assert.deepEqual(shipLacks({ ...hauled, harita: { ...harbour, araclar: [{ ...harbour.araclar![0]!, yol: [[28.997, 41.036], [28.979, 41.039], [28.963, 41.031]], yol_satir: 0 }] } }), [], "the haul drawn as a route");
    assert.ok(shipLacks(scene("s4", { merkez: [28.975, 41.03], genislik_km: 10, kamera: [{ satir: 1, merkez: [28.97, 41.03], genislik_km: 6 }] }, [line("The Byzantines block the harbor; the Ottoman fleet waits behind the chain.")]))[0]!.includes("the fleet the lines tell"));
    assert.ok(asked([hauled])[0]!.startsWith('close map "s5" lacks the ships hauled'), "asked in the repair round too");

    // The fill on the real wall (CloseSite has the trace): breach on the wall, guns on the breach, the camp, the lines.
    const filled = fillSiegeMap(siege, true);
    const fm = filled.map;
    const breach = fm.surlar![0]!.gedik!.konum;
    assert.ok(Math.abs(breach[0] - wallLonAt(breach[1])) < 0.0002, "the breach on the wall: " + JSON.stringify(breach));
    assert.deepEqual(fm.araclar![0]!.hedef, breach, "the guns aim at the breach");
    const camp = fm.yerlesimler!.find((y) => y.tur === "ordugah")!;
    assert.ok(camp && camp.ad === "Ottoman camp" && camp.konum![0] < wallLonAt(camp.konum![1]) - 0.008 && Math.abs(camp.konum![0] - 28.94) < 0.048, "the camp behind the Ottoman lines, in the frame: " + JSON.stringify(camp));
    const ott = fm.birlikler![0]!.yerler[0]! as unknown as { cephe: [number, number][] };
    assert.ok(ott.cephe.length === 6 && lineKm(ott.cephe) > 4 && ott.cephe.every((p) => p[0] < wallLonAt(p[1]) - 0.003), "the siege line outside the whole wall: " + JSON.stringify(ott.cephe));
    assert.deepEqual(fm.birlikler![0]!.yerler[1], siege.birlikler![0]!.yerler[1], "the assault's own front stays");
    const byz = fm.birlikler![1]!.yerler[0]! as unknown as { cephe: [number, number][] };
    assert.ok(lineKm(byz.cephe) > 4 && byz.cephe.every((p) => p[0] - wallLonAt(p[1]) > 0.0005 && p[0] - wallLonAt(p[1]) < 0.0045), "the defenders on the wall: " + JSON.stringify(byz.cephe));
    assert.ok(filled.fixes.length >= 5, JSON.stringify(filled.fixes));
    assert.deepEqual(asked([scene("s3", fm)]), [], "the filled map lacks nothing");
    // A front the director's framing would widen the world for is shortened round the breach until it fits (the
    // Constantinople preview, 20 Nov 2026: a 4.9-km line along the whole land wall widened the Short's world past the
    // cached box and the close map lost its real coast); if nothing fits, the writer's fronts stay.
    const frontKm = (m: typeof fm) => Math.max(...(m.birlikler ?? []).map((u) => lineKm(((u.yerler[0] as unknown as { cephe?: [number, number][] }).cephe ?? []))));
    const short = fillSiegeMap(siege, true, (m) => frontKm(m) <= 3.6);
    const sb = short.map.birlikler![1]!.yerler[0]! as unknown as { cephe: [number, number][] };
    assert.ok(frontKm(short.map) <= 3.6 && lineKm(sb.cephe) > 2, "shortened to fit: " + frontKm(short.map));
    const mid = sb.cephe[Math.floor(sb.cephe.length / 2)]!;
    assert.ok(Math.abs(mid[1] - breach[1]) < 0.012, "centred on the breach: " + JSON.stringify([mid, breach]));
    assert.ok(short.fixes.some((f) => f.includes("kadraja sığan")), JSON.stringify(short.fixes));
    assert.deepEqual(fillSiegeMap(siege, true, () => false).map.birlikler, fillSiegeMap({ ...siege }, false).map.birlikler, "nothing fits: the writer's fronts stay");
    // The second map of the place keeps its fronts; a camp the writer gave stays alone; with nothing telling inside from
    // outside (no walled town, no guns) no camp and no lines are made.
    assert.deepEqual(fillSiegeMap(siege, false).map.birlikler, siege.birlikler);
    assert.equal(fillSiegeMap(whole, true).map.yerlesimler!.filter((y) => y.tur === "ordugah").length, 1);
    const blind = fillSiegeMap({ ...siege, yerlesimler: undefined, araclar: undefined }, true).map;
    assert.ok(!blind.yerlesimler && blind.birlikler === siege.birlikler, "nothing derived without an inside");
    // A town and guns on the same side of the wall contradict each other (a town left behind by a moved wall): nothing.
    const muddled = fillSiegeMap({ ...siege, yerlesimler: [{ tur: "sehir", konum: [28.9, 41.015], km: 3, sur_ici: true }] }, true).map;
    assert.ok(!muddled.yerlesimler!.some((y) => y.tur === "ordugah") && muddled.birlikler === siege.birlikler, "a contradicting inside derives nothing");
    // Guns before the walls and no armies yet (the bombardment map): a siege map — its camp behind the guns, both sides
    // asked; guns aimed at the writer's breach follow it onto the wall.
    const guns: SceneMap = { ...siege, birlikler: undefined, araclar: [{ ...siege.araclar![0]!, hedef: [28.916, 41.0175] }] };
    assert.ok(siegeMapLacks(scene("s3", guns), true).some((l) => l.startsWith("both sides'")));
    const gunMap = fillSiegeMap(guns, true).map;
    const gunCamp = gunMap.yerlesimler!.find((y) => y.tur === "ordugah")!;
    assert.ok(gunCamp.ad === "Siege camp" && gunCamp.konum![0] < wallLonAt(gunCamp.konum![1]), JSON.stringify(gunCamp));
    assert.deepEqual(gunMap.araclar![0]!.hedef, gunMap.surlar![0]!.gedik!.konum, "the guns follow the breach onto the wall");
    assert.deepEqual(fillSiegeMap(harbour, true), { map: harbour, fixes: [] }, "no walls, no siege");

    // A new box when Overpass is down: the library's box of the same place is taken (its real coast and walls).
    const libMap: SceneMap = { merkez: [28.94, 41.012], genislik_km: 10 };
    const lib: LibraryBox = { merkez: [28.94, 41.012], genislik_km: 10, box: closeBox(libMap) };
    assert.deepEqual(libraryBoxFor({ merkez: [28.95, 41.02], genislik_km: 8 }, [lib]), lib);
    assert.equal(libraryBoxFor({ merkez: [29.2, 41.0], genislik_km: 8 }, [lib]), undefined, "another place");
    assert.equal(libraryBoxFor({ merkez: [28.95, 41.02], genislik_km: 30 }, [lib]), undefined, "another scale");
    const same = (a: { west: number; east: number; south: number; north: number }, b: typeof a) => Math.abs(a.west - b.west) + Math.abs(a.east - b.east) + Math.abs(a.south - b.south) + Math.abs(a.north - b.north) < 1e-4;
    const kept: LibraryBox[] = [];
    const lookup = Object.assign(async (box: { west: number; east: number; south: number; north: number }) => (same(box, lib.box) ? { site: { walls: [real], castles: [], gates: [] }, sources: ["overpass"] } : { site: { walls: [], castles: [], gates: [] }, sources: ["nominatim"] }), {
      library: { boxes: async () => [lib], keep: async (e: LibraryBox) => void kept.push(e) },
    });
    const writer = { ...ep, donem: "1453", sahneler: [scene("s3", { merkez: [28.945, 41.015], genislik_km: 9, surlar: [{ ad: "Theodosian Walls", noktalar: [[28.9208, 41.03], [28.921, 41.02], [28.9207, 41.006]] }] })] };
    const onLib = await prepareCloseMaps(writer, lookup, 1453);
    const lm = onLib.episode.sahneler[0]!.harita!;
    assert.deepEqual([lm.merkez, lm.genislik_km], [[28.94, 41.012], 10], "set on the library's box");
    assert.ok(onLib.notes.some((n) => n.kaynak === "kutuphane") && onLib.notes.some((n) => n.kaynak === "osm"), JSON.stringify(onLib.notes));
    assert.equal(kept.length, 0, "nothing new to keep");
    await prepareCloseMaps({ ...writer, sahneler: [scene("s3", { ...libMap, surlar: [{ ad: "Theodosian Walls", noktalar: real }] })] }, lookup, 1453);
    assert.deepEqual(kept.map((k) => k.merkez), [[28.94, 41.012]], "a box Overpass answered for is kept");
    const far = await prepareCloseMaps({ ...writer, sahneler: [scene("s3", { merkez: [29.3, 41.0], genislik_km: 9, surlar: [{ noktalar: [[29.3, 41.01], [29.3, 40.99]] }] })] }, lookup, 1453);
    assert.deepEqual(far.episode.sahneler[0]!.harita!.merkez, [29.3, 41.0], "no library box near: the writer's frame stays");
    // The real index: one line a box, kept once.
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-kutu-"));
    try {
      const real6 = closeSiteLookup({ workRoot: root });
      await real6.library!.keep(lib);
      await real6.library!.keep(lib);
      assert.deepEqual((await real6.library!.boxes()).map((b) => [b.merkez, b.genislik_km]), [[[28.94, 41.012], 10]]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }

    // The fallen's X: Constantine speaks to the end and falls on the last line; Giustiniani is only wounded.
    const cast: Episode["oyuncu_kadrosu"] = [...ep.oyuncu_kadrosu, { ...ep.oyuncu_kadrosu[1]!, id: "constantine", ad: "Constantine XI" }, { ...ep.oyuncu_kadrosu[1]!, id: "giustiniani", ad: "Giovanni Giustiniani" }, { ...ep.oyuncu_kadrosu[1]!, id: "lazar", ad: "Prince Lazar" }];
    const fall = scene("s7", { ...whole, rozetler: [{ karakter: "constantine", konum: [28.925, 41.018], satir: 0, x_satir: 2 }, { karakter: "giustiniani", konum: [28.925, 41.019], satir: 0, x_satir: 1 }] }, [
      line("Before dawn, Janissaries storm the breach. Giustiniani is badly wounded and leaves the wall."),
      line("I am now 80% bandage.", "giustiniani"),
      line("Giovanni, tell Genoa I want my deposit back.", "constantine"),
      line("I'll send a strongly worded letter.", "giustiniani"),
      line("With Giustiniani gone, the defenders panic. Constantine XI charges."),
      line("For Rome!", "constantine"),
      line("The fall of the city is now inevitable."),
    ]);
    const settled = settleFallMarks({ ...ep, oyuncu_kadrosu: cast, sahneler: [fall] });
    assert.deepEqual(settled.episode.sahneler[0]!.harita!.rozetler!.map((r) => [r.karakter, r.x_satir]), [["constantine", 6], ["giustiniani", undefined]], JSON.stringify(settled.fixes));
    assert.deepEqual(directBattleMaps({ ...ep, oyuncu_kadrosu: cast, sahneler: [fall] }).episode.sahneler[0]!.harita!.rozetler!.map((r) => r.x_satir), [6, undefined], "in the director's pass");
    const slain = scene("k", { ...whole, rozetler: [{ karakter: "lazar", konum: [28.925, 41.018], x_satir: 1 }] }, [line("Lazar leads the charge.", "lazar"), line("Lazar is wounded, captured and executed.")]);
    assert.equal(settleFallMarks({ ...ep, oyuncu_kadrosu: cast, sahneler: [slain] }).fixes.length, 0, "an X after his last words on the line of his death stays");
  });

  await scenario("O13d siege guns stand outside the wall in range of it, the wall gives way to the guns, a town burns from its breach (owner, 27 Nov 2026: 'kuşatmaları daha kaliteli yap — konumlandırmaları, efektleri'; the Baghdad Short's guns stood inside the ring they pounded, the Constantinople wall opened before its first shot)", () => {
    const OTT = { taraf: "Ottomans", renk: "#3fae3a", amblem: "hilal" as const };
    const BYZ = { taraf: "Byzantines", renk: "#6a3d8f", amblem: "kartal" as const };
    type Gun = NonNullable<SceneMap["araclar"]>[number];
    const gun = (konum: [number, number], hedef: [number, number], extra: Partial<Gun> = {}): Gun => ({ tur: "top", renk: OTT.renk, sayi: 3, konum, satir: 0, hedef, ates_satir: 0, ...extra });
    // A walled city as a closed ring (Baghdad's), its west wall broken at [28.94, 41.015]; the besiegers camp outside it.
    const ring: [number, number][] = [[28.94, 41.03], [28.97, 41.03], [28.97, 41.0], [28.94, 41.0], [28.94, 41.03]];
    const breach: [number, number] = [28.94, 41.015];
    const walled: SceneMap = {
      merkez: [28.955, 41.015],
      genislik_km: 10,
      surlar: [{ ad: "City Walls", noktalar: ring, gedik: { konum: breach, satir: 1 } }],
      yerlesimler: [{ tur: "sehir", ad: "City", konum: [28.955, 41.015], km: 2, sur_ici: true }],
      birlikler: [
        { ...OTT, ad: "Army", tur: "kilicli", kanat: "merkez", sayi: 8, yerler: [{ satir: 0, cephe: [[28.93, 41.022], [28.93, 41.008]] }] },
        { ...BYZ, ad: "Defenders", tur: "kilicli", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, cephe: [[28.945, 41.02], [28.945, 41.01]] }] },
      ],
    };
    const gunsOf = (map: SceneMap, araclar: Gun[]) => fillSiegeMap({ ...map, araclar }, false);
    const outside = (p: readonly [number, number]) => p[0] < 28.94 - 0.002;
    // A gun inside the walls (the Baghdad Short: three guns in the ring) is set outside, a few hundred metres before the breach.
    const filled = gunsOf(walled, [gun([28.955, 41.017], breach)]);
    const inside = filled.map.araclar![0]!;
    assert.ok(outside(inside.konum), "outside the wall: " + JSON.stringify(inside.konum));
    const range = kmBetween(inside.konum, breach);
    assert.ok(range >= 0.3 && range <= 0.7, "in range of the breach: " + range);
    assert.equal(filled.fixes.filter((f) => f.includes("surun içindeydi")).length, 1, JSON.stringify(filled.fixes));
    // A gun already outside and in range stays (the Constantinople Short's, 0.4 km before the wall).
    const fine = gun([28.935, 41.016], breach);
    assert.deepEqual(gunsOf(walled, [fine]).map.araclar![0]!.konum, fine.konum, "a gun in range stays where the writer put it");
    // The defenders' own guns fire from inside the walls, and a gun the writer hauls (yol) is where its route puts it: both stay.
    const theirs = gun([28.955, 41.017], [28.92, 41.015], { renk: BYZ.renk });
    assert.deepEqual(gunsOf(walled, [theirs]).map.araclar![0]!.konum, theirs.konum, "the defenders' gun stays inside");
    const hauled = gun([28.955, 41.017], breach, { yol: [[28.945, 41.017]], yol_satir: 1 });
    assert.deepEqual(gunsOf(walled, [hauled]).map.araclar![0]!.konum, hauled.konum, "a hauled gun stays");
    // Several guns of a battery stand side by side along the wall, not on one point.
    const pair = gunsOf(walled, [gun([28.955, 41.016], breach), gun([28.956, 41.019], breach)]).map.araclar!;
    assert.ok(pair.every((g) => outside(g.konum)) && kmBetween(pair[0]!.konum, pair[1]!.konum) >= 0.1, "a battery's guns apart: " + kmBetween(pair[0]!.konum, pair[1]!.konum));
    // A gun a mile and more off an open wall is brought up (the Theodosian land wall, the besiegers west of it).
    const real: [number, number][] = [[28.9205, 41.04], [28.921, 41.02], [28.9205, 41.0], [28.93, 40.98]];
    const open: SceneMap = { merkez: [28.94, 41.012], genislik_km: 10, surlar: [{ ad: "Theodosian Walls", noktalar: real, gedik: { konum: [28.921, 41.0175], satir: 1 } }], birlikler: walled.birlikler!.map((u) => ({ ...u, yerler: [{ satir: 0, cephe: u.taraf === "Ottomans" ? [[28.915, 41.022], [28.915, 41.016]] : [[28.9235, 41.021], [28.9235, 41.017]] }] })) as MapUnits[] };
    const far = gunsOf(open, [gun([28.88, 41.017], [28.921, 41.0175])]).map.araclar![0]!;
    assert.ok(kmBetween(far.konum, [28.921, 41.0175]) <= 0.7 && far.konum[0] < 28.92, "brought into range: " + JSON.stringify(far.konum));
    const near = gun([28.912, 41.018], [28.921, 41.0175]);
    assert.deepEqual(gunsOf(open, [near]).map.araclar![0]!.konum, near.konum, "0.7 km off is in range");

    // The wall gives way to the guns: never before the first shot lands; a town burns from where it broke, no sooner.
    const close = {
      unit: 12,
      wallUnit: 9,
      ground: [],
      roads: [],
      walls: [{ points: [{ x: 0, y: 0 }, { x: 0, y: 400 }], towers: [], gates: [], breach: { x: 0, y: 200, start: 272 } }],
      settlements: [{ kind: "sehir" as const, x: 100, y: 200, start: 0, burn: 9, burnFrom: { x: 0, y: 200 }, items: [] }],
      buildings: [],
    };
    const shooter = (fireStart: number, at = { x: 0, y: 200 }) => ({ kind: "top" as const, color: "#3fae3a", count: 3, start: 0, path: [{ x: -150, y: 200 }], target: at, fireStart });
    const opensAt = (told: Parameters<typeof siegeAfterShots>[4], vehicles = [shooter(330)], scene?: number) => siegeAfterShots(close, vehicles, 30, scene, told).walls[0]!.breach!.start;
    assert.equal(opensAt(undefined), 330 + 30 + 12, "after the first shot has landed, not 2 s before it was fired");
    assert.equal(siegeAfterShots(close, [shooter(330)], 30).settlements[0]!.burn, 330 + 30 + 12, "the town catches where the wall broke, when it broke");
    assert.equal(opensAt(undefined, [shooter(330)], 407), 407 - 45, "seen before the short scene ends");
    assert.equal(opensAt({ breachAt: () => 500 }), 500, "on the word that tells it, later than the shot");
    assert.equal(opensAt({ breachAt: () => 500, crossAt: () => 400 }), 400 - 9, "never after the column set off through it");
    assert.equal(opensAt({ crossAt: () => 300 }), 300 - 9, "the column told first opens it first");
    assert.equal(opensAt({ crossAt: () => 272 }), 272, "but never before the line that tells the breach");
    assert.equal(opensAt(undefined, [shooter(100)]), 272, "guns that fired long before: the wall breaks on the writer's line");
    assert.equal(opensAt(undefined, [shooter(272 + 300)]), 272, "guns firing long after: the writer's order stands");
    assert.equal(opensAt(undefined, [shooter(330, { x: 0, y: 3000 })]), 272, "guns firing elsewhere do not hold it");
    assert.equal(opensAt(undefined, []), 272, "no guns: as the writer put it");
    assert.equal(opensAt({ breachAt: () => 100 }, []), 272, "a word before its line is not before the line");
    assert.equal(siegeAfterShots(close, [], 30).settlements[0]!.burn, 272, "a town does not burn from a breach that is not open");
    assert.equal(siegeAfterShots(close, [], 30, undefined, { burnAt: () => 600 }).settlements[0]!.burn, 600, "a town burns on the word that tells its fire");
    assert.equal(siegeAfterShots(close, [], 30, undefined, { burnAt: () => 100 }).settlements[0]!.burn, 272, "never before its line, nor before the wall opens");
    const noBurn = { ...close, settlements: [{ ...close.settlements[0]!, burn: undefined, burnFrom: undefined }] };
    assert.equal(siegeAfterShots(noBurn, [], 30), noBurn, "nothing to move: the same object");
  });

  await scenario("O13e a siege happens one event after another in the order the narration tells it, each on its own word or line, and what is not told yet waits (owner, 27 Nov 2026: 'bunların hepsinin anlatılanla konumlandırmaları, taktik becerileri anlatılanla senkronize olacak'; 'aynı anda değil, anlatılana göre hareket edip konumlanacak')", () => {
    const FPS_ = 30;
    // The narrator's lines with a word every 0.35 s; each line starts at its own second.
    const texts = ["The Ottomans make camp before the walls.", "Cannons blast a breach. Janissaries pour in.", "The wall cracks, and the city burns.", "A village beyond the hills burns too."];
    const starts = [0, 5, 11, 16];
    const timed = texts.map((t, i) => ({ start: starts[i]!, words: t.split(" ").map((w, j) => ({ text: w, start: j * 0.35 })) }));
    const frameOf = (line: number | undefined, word: RegExp) => ((s) => (s === undefined ? undefined : Math.round(s * FPS_)))(toldWordAt(timed as never, line, word));
    const lineStart = (i: number | undefined) => Math.round((starts[i ?? 0] ?? 0) * FPS_);
    const land = [[[[28, 40], [30, 40], [30, 42], [28, 42], [28, 40]]]];
    const data = { land, lakes: [], rivers: [], countries: new Map() } as never;
    const wall: [number, number][] = [[28.92, 41.04], [28.92, 41.0]];
    const OTT = { taraf: "Ottomans", renk: "#3fae3a", amblem: "hilal" as const };
    const siege = (breachLine: number, gunLine: number): SceneMap => ({
      merkez: [28.94, 41.02],
      genislik_km: 10,
      surlar: [{ ad: "Walls", noktalar: wall, gedik: { konum: [28.92, 41.02], satir: breachLine } }],
      yerlesimler: [
        { tur: "sehir", ad: "City", noktalar: [[28.925, 41.035], [28.96, 41.035], [28.96, 41.005], [28.925, 41.005]], yanma_satir: 2 },
        { tur: "koy", ad: "Village", konum: [28.99, 41.03], km: 0.8, yanma_satir: 3 },
      ],
      araclar: [{ tur: "top", renk: OTT.renk, sayi: 3, konum: [28.905, 41.02], satir: 0, hedef: [28.92, 41.02], ates_satir: gunLine }],
      birlikler: [{ ...OTT, ad: "Janissaries", tur: "kilicli", sayi: 6, yerler: [{ satir: 0, cephe: [[28.905, 41.03], [28.905, 41.01]] }, { satir: 1, kume: [28.935, 41.02] }] }],
    });
    const build = (map: SceneMap) => buildGeoMap(map, data, 1920, 1080, lineStart, { era: "erken-modern", year: 1453, fps: FPS_, toldAt: frameOf, lineEnd: (i) => (i + 1 < starts.length ? lineStart(i + 1) - 1 : 21 * FPS_), sceneFrames: 21 * FPS_ });

    // One line tells the bombardment and the breach and the assault: the guns fire on "Cannons", the wall opens once the
    // first shot has landed and the breach is told, and the column sets off after it — in that order, not together.
    const geo = build(siege(1, 1));
    const fire = geo.vehicles![0]!.fireStart!;
    const opens = geo.close!.walls[0]!.breach!.start;
    const column = geo.units![0]!.steps[1]!;
    assert.equal(fire, frameOf(1, TOLD_WORDS.ates), "the guns fire on the word that tells the bombardment");
    assert.ok(column.via && column.through?.length, "the column goes through the breach");
    assert.ok(opens >= fire + 30 && opens >= frameOf(1, TOLD_WORDS.gedik)! && opens < column.start, `fire ${fire} → shot lands ${fire + 30} → wall opens ${opens} → column ${column.start}`);
    assert.ok(column.start >= frameOf(1, /^Janissaries$/i)!, "the column sets off on the word that names it");
    // The city burns on the word of its own line, from where the wall broke; the village on its later line: each waits.
    const [city, village] = geo.close!.settlements;
    assert.equal(city!.burn, frameOf(2, TOLD_WORDS.yangin), "the city burns on the word that tells it");
    assert.ok(city!.burn! > opens && city!.burn! >= lineStart(2), "not while the wall still stands");
    assert.equal(village!.burn, frameOf(3, TOLD_WORDS.yangin), "the village waits for its own line");
    assert.ok(village!.burn! > city!.burn!, "one after the other");
    // A word on another line does not move an event there: a town told burning on line 0 (which has no word for fire) burns
    // from the breach, not when line 2 says "burns".
    const early = build({ ...siege(1, 1), yerlesimler: [{ tur: "sehir", ad: "City", noktalar: [[28.925, 41.035], [28.96, 41.035], [28.96, 41.005], [28.925, 41.005]], yanma_satir: 0 }] });
    assert.ok(early.close!.settlements[0]!.burn! >= opens && early.close!.settlements[0]!.burn! < lineStart(2), "burns " + early.close!.settlements[0]!.burn + ", the wall opened at " + opens + ", line 2 starts at " + lineStart(2));
    // The wall breaks on the line that tells it, never before: told on line 2 (the guns fired on line 1), it holds until then.
    const later = build(siege(2, 1));
    const laterOpens = later.close!.walls[0]!.breach!.start;
    assert.ok(laterOpens >= frameOf(2, TOLD_WORDS.gedik)! && laterOpens >= lineStart(2) && laterOpens > later.vehicles![0]!.fireStart! + 30, `the wall opens on its own line: ${laterOpens}`);
  });

  await scenario("O13c an ambush's close map (owner, 20 Nov 2026, the Lake Trasimene Short after Historia Civilis' video): fog planned and validated, land units kept out of the lake unless driven into it, the ambush's road, column and named ambushers asked", () => {
    const ep = sampleEpisode();
    const line = (metin: string, karakter = "anlatici") => ({ karakter, metin, duygu: "notr" as const });
    // A lake south of a shore road, hills to the north (a made-up box round Trasimene).
    const landPoly: Polygon[] = [[[[11.5, 42.8], [12.6, 42.8], [12.6, 43.6], [11.5, 43.6], [11.5, 42.8]]]];
    const lake: Polygon[] = [[[[12.0, 43.1], [12.2, 43.1], [12.2, 43.175], [12.0, 43.175], [12.0, 43.1]]]];
    const onLand = landOf(landPoly, lake);
    assert.equal(onLand([12.09, 43.19]), true);
    assert.equal(onLand([12.09, 43.15]), false, "the lake is no land");
    const ROM = { taraf: "Romans", renk: "#c0392b", amblem: "kartal" as const };
    const CAR = { taraf: "Carthaginians", renk: "#2e6fd1", amblem: "gunes" as const };
    const road: [number, number][] = [[12.04, 43.185], [12.08, 43.188], [12.12, 43.186], [12.15, 43.184]];
    const valley: [number, number][] = [[12.02, 43.178], [12.16, 43.178], [12.16, 43.196], [12.02, 43.196]];
    const column: MapUnits = { ...ROM, ad: "Roman column", tur: "piyade", kanat: "merkez", sayi: 8, yerler: [{ satir: 0, cephe: road }, { satir: 2, cephe: [[12.05, 43.18], [12.14, 43.178]], kayip: 2 }, { satir: 3, kume: [12.09, 43.15], km: 1, suya: true, kayip: 2 }] };
    const map: SceneMap = {
      merkez: [12.09, 43.19],
      genislik_km: 16,
      yollar: [{ ad: "Road to Rome", noktalar: road }],
      sis: { satir: 0, bitis_satir: 2, alan: valley },
      birlikler: [
        column,
        { ...CAR, ad: "Libyan infantry", tur: "piyade", kanat: "merkez", sayi: 4, yerler: [{ satir: 0, cephe: [[12.06, 43.21], [12.12, 43.21]] }, { satir: 2, cephe: [[12.06, 43.19], [12.12, 43.19]] }] },
        { ...CAR, ad: "Numidian cavalry", tur: "suvari", kanat: "sol", sayi: 3, yerler: [{ satir: 0, kume: [12.03, 43.2] }, { satir: 2, kume: [12.035, 43.186] }] },
      ],
    };
    const told = [line("At dawn a thick fog lay over Lake Trasimene."), line("Flaminius marched his column along the shore road."), line("Hannibal sprang the ambush: his men charged down from the hills."), line("Romans fled into the lake and drowned."), line("Fifteen thousand fell.")];
    const scene = (harita: SceneMap, satirlar = told) => ({ ...ep.sahneler[0]!, id: "t2", mekan: "Close map: the north shore of Lake Trasimene", satirlar, harita });
    const epOf = (harita: SceneMap, satirlar = told) => ({ ...ep, donem: "MÖ 217", sahneler: [scene(harita, satirlar)] }) as never;
    // 1) Validation: the fog's lines and outline, only on a close map; "suya" a later step's, true or false.
    const v = (harita: unknown) => validateEpisode({ ...ep, sahneler: [{ ...scene(map), harita }] } as never);
    assert.equal(v(map).ok, true, JSON.stringify(v(map).errors.slice(0, 3)));
    assert.equal(v({ ...map, sis: { satir: 2, bitis_satir: 1 } }).errors.some((e) => e.code === "HARITA_SIS"), true, "the fog lifts after it comes");
    assert.equal(v({ ...map, sis: { alan: [[12, 43], [12.1, 43]] } }).errors.some((e) => e.code === "HARITA_SIS"), true, "an outline of 3 points or more");
    assert.equal(v({ ...map, sis: { satir: 9 } }).errors.some((e) => e.code === "HARITA_SATIR"), true, "a line the scene has");
    assert.equal(v({ ...map, sis: "yes" }).ok, false);
    assert.equal(v({ ...map, genislik_km: 400 }).errors.some((e) => e.code === "HARITA_YAKIN" && e.path.endsWith(".sis")), true, "fog only on a close map");
    const firstWet = { ...column, yerler: [{ satir: 0, cephe: road, suya: true }] };
    assert.equal(v({ ...map, birlikler: [firstWet, ...map.birlikler!.slice(1)] }).errors.some((e) => e.path.endsWith(".suya")), true, "never driven into the water where it first stands");
    assert.equal(v({ ...map, birlikler: [{ ...column, yerler: [column.yerler[0]!, { ...column.yerler[1]!, suya: "yes" }] }, ...map.birlikler!.slice(1)] }).ok, false);
    // 2) The repair round: a land unit in the lake is asked off it — not a step driven into it, not a fleet, not a front on
    // the real shore that Natural Earth's coarse coast puts a little into the water, and not without a land test.
    const wet = (m: SceneMap) => mapProblems(epOf(m), { onLand }).filter((p) => p.includes("stands in the water"));
    assert.deepEqual(wet(map), [], "drowning in the lake is told with suya");
    const dry: SceneMap = { ...map, birlikler: [{ ...column, yerler: [column.yerler[0]!, column.yerler[1]!, { satir: 3, kume: [12.09, 43.15], km: 1, kayip: 2 }] }, ...map.birlikler!.slice(1)] };
    const asked = wet(dry);
    assert.equal(asked.length, 1, JSON.stringify(asked));
    assert.ok(asked[0]!.includes('"Roman column" stands in the water on line 3') && asked[0]!.includes('"suya": true'), asked[0]);
    assert.deepEqual(mapProblems(epOf(dry)).filter((p) => p.includes("stands in the water")), [], "no land test: not asked");
    const fleet: SceneMap = { ...dry, birlikler: [{ ...dry.birlikler![0]!, taraf: "Roman fleet", ad: "Roman fleet" }, ...map.birlikler!.slice(1)] };
    assert.deepEqual(wet(fleet), [], "a fleet's tokens may stand on water");
    const shore: SceneMap = { ...map, birlikler: [{ ...column, yerler: [column.yerler[0]!, { satir: 2, cephe: [[12.05, 43.17], [12.14, 43.17]], kayip: 2 }] }, ...map.birlikler!.slice(1)] };
    assert.deepEqual(wet(shore), [], "half a kilometre past Natural Earth's shore is the shore");
    // 3) Fog as the lines tell it: asked for where a line tells it, and a line asked for where it is drawn.
    const fog = (m: SceneMap, satirlar = told) => mapProblems(epOf(m, satirlar)).filter((p) => p.includes("— FOG"));
    assert.deepEqual(fog(map), []);
    assert.ok(fog({ ...map, sis: undefined })[0]?.includes("the fog its lines tell"), "fog told, none drawn");
    const noFogLines = [line("At dawn the army stood by Lake Trasimene."), ...told.slice(1)];
    assert.ok(fog(map, noFogLines)[0]?.includes("a line telling the fog"), "fog drawn, never told");
    assert.equal(toldFog("The legion's mistake"), false, "a mistake is no mist");
    assert.equal(toldFog("Pusu kuruldu."), false, "Turkish pusu (ambush) is no pus (haze)");
    assert.equal(toldFog("Sabah göl puslu ve sisliydi."), true);
    // 4) The ambush's map: the road, the victims' long column on it, the named ambushers.
    assert.equal(isAmbushMap(scene(map)), true);
    assert.deepEqual(ambushMapLacks(scene(map)), [], "the full ambush map lacks nothing");
    assert.ok(ambushMapLacks(scene({ ...map, yollar: undefined }))[0]!.includes("the road the victims march on"));
    const lump: SceneMap = { ...map, birlikler: [{ ...column, yerler: [{ satir: 0, kume: [12.09, 43.186] }, ...column.yerler.slice(1)] }, ...map.birlikler!.slice(1)] };
    assert.ok(ambushMapLacks(scene(lump)).some((l) => l.includes('the victims ("Romans") strung out as one long thin column ON the road')), "a lump is no column");
    const unnamed = (u: MapUnits): MapUnits => ({ taraf: u.taraf, renk: u.renk, amblem: u.amblem, sayi: u.sayi, yerler: u.yerler, ...(u.tur ? { tur: u.tur } : {}) });
    const oneAmbusher: SceneMap = { ...map, birlikler: [column, unnamed(map.birlikler![1]!), unnamed(map.birlikler![2]!)] };
    assert.ok(ambushMapLacks(scene(oneAmbusher)).some((l) => l.startsWith("the ambushers as their named units")));
    const pitched = [line("At dawn a thick fog lay over the field."), line("The legions advanced."), line("The two lines charged."), line("The Romans fled."), line("Fifteen thousand fell.")];
    assert.deepEqual(ambushMapLacks(scene({ ...map, yollar: undefined }, pitched)), [], "a pitched battle is no ambush");
    assert.ok(mapProblems(epOf({ ...map, yollar: undefined })).some((p) => p.includes("is an ambush but lacks") && p.endsWith("AMBUSH CLOSE MAP")), "asked in the repair round");
    // 5) The plan: the fog's banks over the valley from its line, thinning from bitis_satir; a land unit's tokens on the
    // lake pulled to the shore (and noted) unless the step drives them into it; no fog on a wide map.
    const data = { land: landPoly, lakes: lake, rivers: [], countries: new Map() } as never;
    const notes: string[] = [];
    const geoOf = (m: SceneMap) => buildGeoMap(m, data, 1920, 1080, (i) => (i ?? 0) * 100, { relief: "bg/yakin.jpg", note: (n) => notes.push(n) });
    const geo = geoOf(map);
    const wv = mapWorld(map, 1920, 1080).view;
    const px = (p: readonly [number, number]) => project(wv, p[0], p[1]);
    const [vx0, vy1] = px(valley[0]!);
    const [vx1, vy0] = px(valley[2]!);
    assert.ok(geo.fog && geo.fog.banks.length >= 4 && geo.fog.banks.length <= 64, JSON.stringify(geo.fog?.banks.length));
    assert.ok(geo.fog!.banks.every((b) => b.x >= vx0 && b.x <= vx1 && b.y >= vy0 && b.y <= vy1 && b.rx > b.ry), "banks lie in the valley, long and low");
    assert.equal(geo.fog!.start, 0);
    assert.equal(geo.fog!.end, 200, "it thins out from its line");
    const whole = geoOf({ ...map, sis: {} }).fog!;
    assert.ok(whole.banks.some((b) => b.y < wv.height * 0.25) && whole.banks.some((b) => b.y > wv.height * 0.75), "no outline: over the whole view");
    assert.equal(geoOf({ ...map, sis: undefined }).fog, undefined);
    assert.equal(buildGeoMap({ ...map, genislik_km: 500 }, data, 1920, 1080, () => 0).fog, undefined, "no fog on a wide map");
    const shoreY = px([12.09, 43.175])[1];
    const drowned = geo.units![0]!.steps[2]!.points;
    assert.ok(drowned.every((p) => p.y > shoreY + 5), "driven into the lake: the tokens stand in it");
    assert.equal(notes.join(" | "), "", "nothing to put right");
    const pulled = geoOf(dry).units![0]!.steps[2]!.points;
    assert.ok(pulled.every((p) => p.y < shoreY), `pulled ashore: ${JSON.stringify(pulled.map((p) => p.y))} vs shore ${shoreY}`);
    assert.ok((notes as string[]).length === 1 && notes[0]!.includes('"Roman column" 3. satırda suda duruyordu') && notes[0]!.includes("8 birliği"), JSON.stringify(notes));
    assert.deepEqual(pullAshore([[12.09, 43.19]], onLand, 4), { points: [[12.09, 43.19]], pulled: 0 }, "a token on land stays");
    assert.equal(pullAshore([[12.1, 43.13]], onLand, 1).pulled, 0, "beyond reach of the shore: left as written");
    // A column along its road keeps its line (it is no front to turn to the enemy): its tokens follow the road.
    const marching = geo.units![0]!.steps[0]!.points;
    const roadPx = road.map((p) => px(p));
    const roadYs = roadPx.map((p) => p[1]);
    assert.ok(marching.every((p) => p.y > Math.min(...roadYs) - 30 && p.y < Math.max(...roadYs) + 30), `on the road: ${JSON.stringify(marching.map((p) => p.y))} vs ${JSON.stringify(roadYs)}`);
    assert.ok(Math.max(...marching.map((p) => p.x)) - Math.min(...marching.map((p) => p.x)) > 0.8 * (roadPx[3]![0] - roadPx[0]![0]), "strung along it, not turned across");
    // 6) A lake mapped as a multipolygon relation (Lake Trasimene, with its islands): its outer ways, drawn any way round,
    // close into the lake (the close map drew no Trasimene before); an island stays water at this scale; no other relation.
    const way = (pts: [number, number][], role = "outer") => ({ type: "way", role, geometry: pts.map(([lon, lat]) => ({ lon, lat })) });
    const rel = { type: "relation", tags: { natural: "water", name: "Lago Trasimeno" }, members: [way([[12.0, 43.1], [12.2, 43.1], [12.2, 43.175]]), way([[12.0, 43.1], [12.0, 43.175]]), way([[12.2, 43.175], [12.0, 43.175]]), way([[12.05, 43.15], [12.06, 43.15], [12.06, 43.16], [12.05, 43.15]], "inner")] };
    const box = { west: 11.9, east: 12.3, south: 43.0, north: 43.3 };
    const got = riversFromOverpass([rel] as never, box);
    assert.equal(got.lakes.length, 1, JSON.stringify(got.lakes));
    assert.ok(landOf(landPoly, got.lakes)([12.09, 43.15]) === false && landOf(landPoly, got.lakes)([12.09, 43.19]), "the relation's lake is water");
    assert.equal(riversFromOverpass([{ ...rel, tags: { landuse: "forest" } }] as never, box).lakes.length, 0);
    assert.equal(joinRings([[[0, 0], [1, 0]], [[1, 1], [1, 0]], [[0, 0], [1, 1]]]).length, 1, "three ways, two reversed, one ring");
  });

  await scenario("O14 the battle itself on the close map (owner, 23 Oct 2026, after the Belgrade trial): speakers talk from their badges at their side's tokens, the map stays wide, the climax is asked for on the close map", () => {
    const ep = sampleEpisode();
    const cast: Episode["oyuncu_kadrosu"] = [
      ep.oyuncu_kadrosu[0]!,
      { ...castBase, id: "mehmed", ad: "Mehmed II", rol: "Ottoman Sultan, age 24", renk: "#b3263a", ses_id: "mehmed" },
      { ...castBase, id: "szilagyi", ad: "Michael Szilágyi", rol: "Defender of Belgrade", renk: "#4e4eb7", ses_id: "szilagyi" },
      { ...castBase, id: "envoy", ad: "Papal Envoy", rol: "Messenger from Rome", renk: "#b7b74e", ses_id: "envoy" },
    ];
    const sides: SceneMap["birlikler"] = [
      { taraf: "Ottomans", renk: "#c0392b", amblem: "hilal", sayi: 8, yerler: [{ satir: 0, kusatma: [20.45, 44.82], km: 2 }] },
      { taraf: "Hungarians", renk: "#2e6b3a", amblem: "kartal", sayi: 3, yerler: [{ satir: 0, kume: [20.451, 44.821], km: 0.6 }] },
    ];
    const siege: Episode["sahneler"][number] = {
      ...ep.sahneler[0]!,
      id: "y-belgrad",
      mekan: "Close battle map: Belgrade Fortress",
      harita: { merkez: [20.45, 44.82], genislik_km: 18, birlikler: sides, surlar: [{ ad: "Belgrade Fortress", kale: { merkez: [20.4505, 44.8203], km: 0.8 } }] },
      satirlar: [
        { karakter: "anlatici", metin: "Mehmed's cannons thunder.", duygu: "notr" },
        { karakter: "mehmed", metin: "If at first you don't succeed, fire 21 more cannons.", duygu: "kararli", balon: "21 more cannons!" },
        { karakter: "szilagyi", metin: "We call this Hungarian hospitality.", duygu: "sinsi", balon: "Hungarian hospitality" },
      ],
    };
    assert.deepEqual([sideStems("Ottomans"), sideStems("Kingdom of Hungary"), sideStems("Bizans")], [["ottoma"], ["hungar"], ["bizan"]]);
    const plan0 = mapSpeakers(siege, cast);
    assert.deepEqual([...plan0.badged].sort(), ["mehmed", "szilagyi"]);
    assert.deepEqual(plan0.sideBadges.map((b) => [b.karakter, b.taraf, b.satir]), [["mehmed", 0, 1], ["szilagyi", 1, 2]], "the sultan by his role, the defender as the side left");
    // On a wide map only a writer's badge speaks; a speaker without one still stands on the map as before.
    const wide = { ...siege, harita: { merkez: [22, 43] as [number, number], genislik_km: 1600, rozetler: [{ karakter: "mehmed", konum: [26.56, 41.68] as [number, number], satir: 0 }] } };
    assert.deepEqual([[...mapSpeakers(wide, cast).badged], mapSpeakers(wide, cast).sideBadges.length], [["mehmed"], 0]);
    // A third speaker of no side on the close map: two speakers for the one side left is no answer, the writer is asked
    // for their badges.
    const crowded = { ...siege, satirlar: [...siege.satirlar, { karakter: "envoy", metin: "The Pope sends his regards.", duygu: "notr" as const }] };
    assert.deepEqual(mapSpeakers(crowded, cast).unplaced, ["szilagyi", "envoy"]);
    assert.ok(mapProblems({ ...ep, oyuncu_kadrosu: cast, sahneler: [crowded] }).some((p) => p.includes('"envoy" speaks on the map but has no badge')));

    // The render plan: no one on the stage, two talking badges at the tokens, the bubbles from the badges, the map wide.
    const square = [[[19, 44], [22, 44], [22, 46], [19, 46], [19, 44]] as const] as const;
    const data = { land: [square], lakes: [], rivers: [], countries: new Map() };
    const episode: Episode = { ...ep, donem: "1456", oyuncu_kadrosu: cast, sahneler: [siege] };
    const tl = buildTimeline(episode, [[fakeAudio(2), fakeAudio(2.5), fakeAudio(2)]]);
    const plan = buildRenderPlan({ episode, timeline: tl, cast: toRenderCast(cast, "kukla"), accessories: [], backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }], mapData: data as never, fps: 30, width: 1920, height: 1080, showCaptions: false });
    const shot = plan.shots.find((s) => s.id === "y-belgrad")!;
    assert.equal(shot.performers.length, 0, "the speakers are not drawn over the battle");
    const badges = shot.geoMap!.badges!;
    assert.deepEqual(badges.map((b) => b.castId), ["mehmed", "szilagyi"]);
    const tokens = shot.geoMap!.units!;
    assert.ok(tokens[0]!.steps[0]!.points.some((p) => p.x === badges[0]!.path[0]!.x && p.y === badges[0]!.path[0]!.y), "mehmed stands at a token of his side");
    // The besieged side's tokens all lie 135–167 px under Mehmed's badge (the ring round them): at a token, Szilágyi's
    // words would cover Mehmed (the Siege of Baghdad Short, 13 Nov 2026, the same clash). He stands beside his tokens,
    // within about a badge's width, clear of Mehmed's whole badge and words (MapBuilder.badgeRoom).
    const szi = badges[1]!.path[0]!;
    const nearest = Math.min(...tokens[1]!.steps[0]!.points.map((p) => Math.hypot(p.x - szi.x, p.y - szi.y)));
    const room = badgeRoom("Mehmed II", "Michael Szilágyi", 1, true, TILT_BADGE_TALL);
    assert.ok(nearest <= 320, `szilagyi stands beside his side's tokens (${nearest.toFixed(0)} px)`);
    assert.ok(Math.abs(szi.x - badges[0]!.path[0]!.x) >= room.x || Math.abs(szi.y - badges[0]!.path[0]!.y) >= room.y, `szilagyi clear of mehmed: ${JSON.stringify(szi)}`);
    const lines = tl.lines.filter((l) => l.sceneIndex === 0);
    const local = (sec: number) => Math.round(sec * 30) - shot.start;
    assert.deepEqual(badges[0]!.talk!.speaking, [{ start: local(lines[1]!.start), end: local(lines[1]!.end) }], "the sultan's badge speaks on his line only");
    assert.ok(badges[0]!.talk!.visemes.length >= 3 && badges[0]!.talk!.faces.some((f) => f.emotion === "kararli"));
    assert.equal(badges[0]!.start, local(lines[1]!.start), "his badge comes with his first line");
    assert.deepEqual(shot.bubbles!.map((b) => [b.castId, b.text]), [["mehmed", "21 more cannons!"], ["szilagyi", "Hungarian hospitality"]]);
    assert.ok(shot.camera.every((c) => c.zoom <= 1.06), `the map stays wide while they speak: ${shot.camera.map((c) => c.zoom)}`);
    assert.equal((shot.nameTags ?? []).length, 0, "the badge carries the name");
    // A writer's badge set on its own side's tokens (Belgrade's fourth trial: Mehmed over his retreating army) moves a
    // little off them; on a wide map it stays where the writer put it.
    const onTokens: SceneMap = { merkez: [20.45, 44.82], genislik_km: 10, birlikler: [{ taraf: "Ottomans", renk: "#c0392b", amblem: "hilal", sayi: 6, yerler: [{ satir: 0, kume: [20.44, 44.8], km: 0.4 }] }], rozetler: [{ karakter: "mehmed", konum: [20.44, 44.8], satir: 0 }] };
    const nudged = buildGeoMap(onTokens, data as never, 1920, 1080, () => 0, { year: 1456 });
    const camp = nudged.units![0]!.steps[0]!.points;
    const centre = { x: camp.reduce((a, p) => a + p.x, 0) / camp.length, y: camp.reduce((a, p) => a + p.y, 0) / camp.length };
    const hidden = (p: { x: number; y: number }) => camp.filter((q) => Math.abs(q.x - p.x) < 75 && q.y > p.y - 140 && q.y < p.y + 6).length;
    const pin = nudged.badges![0]!.path[0]!;
    assert.ok(hidden(pin) < hidden(centre) && Math.hypot(pin.x - centre.x, pin.y - centre.y) <= 3 * 55 * Math.SQRT2 + 2, `off its tokens, beside the camp: ${hidden(centre)} → ${hidden(pin)} at ${JSON.stringify(pin)}`);
    // A cluster or a ring without its "km" takes the close map's own scale (at the wide map's 30–40 km, a 10 km map's
    // defenders stood off it).
    const loose = buildGeoMap({ merkez: [20.45, 44.82], genislik_km: 10, birlikler: [{ taraf: "H", renk: "#2e6b3a", amblem: "kartal", sayi: 6, yerler: [{ satir: 0, kume: [20.45, 44.82] }, { satir: 1, kusatma: [20.45, 44.82] }] }] }, data as never, 1920, 1080, (i) => (i ?? 0) * 100, { year: 1456 });
    assert.ok(loose.units![0]!.steps.every((st) => st.points.every((p) => p.x > 0 && p.x < 1920 && p.y > 0 && p.y < 1080)), JSON.stringify(loose.units![0]!.steps.map((st) => st.points)));
    const kept = buildGeoMap({ ...onTokens, genislik_km: 300 }, data as never, 1920, 1080, () => 0, { year: 1456 });
    const army = kept.units![0]!.steps[0]!.points;
    const there = { x: army.reduce((a, p) => a + p.x, 0) / army.length, y: army.reduce((a, p) => a + p.y, 0) / army.length };
    assert.ok(Math.hypot(kept.badges![0]!.path[0]!.x - there.x, kept.badges![0]!.path[0]!.y - there.y) < 3, "a wide map's badge stays on its place");

    // The climax told off the map (Belgrade: the storming of the breach in a character scene) is asked for on it.
    const breach: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "s6", ortam: { zaman: "gun", manzara: "sur_onu", uslup: "ortacag" }, satirlar: [{ karakter: "anlatici", metin: "The Ottomans storm the breach. The defenders push them back.", duygu: "korkmus" }] };
    const told = mapProblems({ ...episode, sahneler: [siege, breach] });
    assert.ok(told.some((p) => p.includes('climax is never seen on the close map "y-belgrad"') && p.includes('scene "s6" line 0')), JSON.stringify(told));
    const fought: Episode["sahneler"][number] = { ...siege, harita: { ...siege.harita!, birlikler: [sides[0]!, { ...sides[1]!, yerler: [...sides[1]!.yerler, { satir: 2, kume: [20.451, 44.821], km: 0.6, kayip: 1 }] }] } };
    assert.ok(!mapProblems({ ...episode, sahneler: [fought, breach] }).some((p) => p.includes("climax")), "losses on the close map: the reaction scene may follow");
    assert.ok(!mapProblems({ ...episode, sahneler: [siege] }).some((p) => p.includes("climax")), "no fight told: no climax asked for");
    // Belgrade's second trial: the Danube battle fought on a close map with no walls, the storming of the walls in a
    // character scene — the assault is asked for on a close map of the walls.
    const danube: Episode["sahneler"][number] = { ...siege, id: "y-tuna", harita: { merkez: [20.45, 44.82], genislik_km: 25, birlikler: sides, araclar: [{ tur: "gemi", renk: "#c0392b", sayi: 4, konum: [20.45, 44.82], satir: 0, kayip: 3, kayip_satir: 1 }] } };
    const walls: Episode["sahneler"][number] = { ...breach, satirlar: [{ karakter: "anlatici", metin: "The Ottomans storm the walls.", duygu: "korkmus" }] };
    const assault = mapProblems({ ...episode, sahneler: [danube, walls] });
    assert.ok(assault.some((p) => p.includes("assault on the walls is never seen") && p.includes('scene "s6" line 0')), JSON.stringify(assault));
    assert.ok(!assault.some((p) => p.includes("climax is never seen")), "the ships lost are the close map's fight");
    assert.ok(!mapProblems({ ...episode, sahneler: [{ ...danube, harita: { ...danube.harita!, birlikler: undefined } }] }).some((p) => p.includes("has no armies")), "a fleet battle's map may have only its ships");
    assert.ok(!mapProblems({ ...episode, sahneler: [danube, fought, walls] }).some((p) => p.includes("assault")), "the walls fought over on a close map: the scene is the reaction");
  });

  await scenario("O15 the owner's shares after DFT Tarih (23 Oct 2026): a map scene's period picture over its marked line, the video's map / stage / picture shares, the chapter's share asks", () => {
    const ep = sampleEpisode();
    const narrate = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    const map: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "m1", mekan: "Map: the Balkans", harita: { merkez: [22, 43], genislik_km: 1600, kamera: [{ satir: 1, merkez: [20.45, 44.82], genislik_km: 900 }] }, ara_goruntu_satir: 1, satirlar: [narrate("The army marches north."), narrate("At Belgrade the walls wait."), narrate("The siege begins.")] };
    const stage: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "c1", ortam: { zaman: "gun", manzara: "ordugah", uslup: "osmanli" } };
    const episode: Episode = { ...ep, sahneler: [map, stage] };
    const square = [[[[15, 38], [30, 38], [30, 48], [15, 48], [15, 38]]]];
    const tl = buildTimeline(episode, [[fakeAudio(3), fakeAudio(4), fakeAudio(3)], [fakeAudio(2), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
    const plan = buildRenderPlan({ episode, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }, { src: "", kind: "drawn", drawn: { zaman: "gun", manzara: "ordugah", uslup: "osmanli", tohum: 1 } }], inserts: [{ src: "bg/m1-donem.jpg", caption: "Belgrade, 1456" }, undefined], mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never, fps: 30, width: 1920, height: 1080, showCaptions: false });
    const shot = plan.shots.find((s) => s.id === "m1")!;
    const line = tl.lines.find((l) => l.sceneIndex === 0 && l.lineIndex === 1)!;
    const local = (sec: number) => Math.round(sec * 30) - shot.start;
    assert.equal(shot.inserts!.length, 1, "one picture, over its marked line only");
    assert.ok(shot.inserts![0]!.start >= local(line.start) && shot.inserts![0]!.end <= local(line.start) + 6 * 30 && shot.inserts![0]!.caption === "Belgrade, 1456", JSON.stringify(shot.inserts));
    const shares = pictureShares(plan);
    assert.ok(Math.abs(shares.harita + shares.sahne + shares.gorsel - 1) < 0.01 && shares.gorsel > 0 && shares.harita > shares.gorsel, JSON.stringify(shares));
    // Without a marked line the map has no cutaway (the picture was not searched for).
    const unmarked = buildRenderPlan({ episode: { ...episode, sahneler: [{ ...map, ara_goruntu_satir: undefined }, stage] }, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }, { src: "", kind: "drawn", drawn: { zaman: "gun", manzara: "ordugah", uslup: "osmanli", tohum: 1 } }], inserts: [{ src: "bg/m1-donem.jpg" }, undefined], mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never, fps: 30, width: 1920, height: 1080, showCaptions: false });
    assert.equal(unmarked.shots.find((s) => s.id === "m1")!.inserts!.length, 0);
    // Waterloo (6 Nov 2026): a marked line a character says from their badge keeps the map; the picture takes the
    // nearest narrator line.
    const speaker = ep.oyuncu_kadrosu.find((c) => c.gorunur)!.id;
    const quip = { ...map, satirlar: [narrate("The army marches north."), { karakter: speaker, metin: "Did someone say fashionably late?", duygu: "mutlu" as const }, narrate("The siege begins.")] };
    // The opening narrator line is long enough for the map to be seen first (MAP_SEEN_S; a 3-second one keeps the map).
    const tl2 = buildTimeline({ ...episode, sahneler: [quip, stage] }, [[fakeAudio(6), fakeAudio(4), fakeAudio(3)], [fakeAudio(2), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
    const onQuip = buildRenderPlan({ episode: { ...episode, sahneler: [quip, stage] }, timeline: tl2, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }, { src: "", kind: "drawn", drawn: { zaman: "gun", manzara: "ordugah", uslup: "osmanli", tohum: 1 } }], inserts: [{ src: "bg/m1-donem.jpg" }, undefined], mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never, fps: 30, width: 1920, height: 1080, showCaptions: false }).shots.find((s) => s.id === "m1")!;
    const said = tl2.lines.find((l) => l.sceneIndex === 0 && l.lineIndex === 1)!;
    const first = tl2.lines.find((l) => l.sceneIndex === 0 && l.lineIndex === 0)!;
    const at = (sec: number) => Math.round(sec * 30) - onQuip.start;
    assert.equal(onQuip.inserts!.length, 1);
    assert.ok(onQuip.inserts![0]!.end <= at(said.start) + 2 && onQuip.inserts![0]!.start >= at(first.start), `over the narrator's line before the quip: ${JSON.stringify(onQuip.inserts)}`);
    // A chapter mostly on the stage, a map chapter with no picture moment: asked for; the owner's mix passes.
    const sized = (s: Episode["sahneler"][number], sure: number) => ({ ...s, sure_hedef: sure });
    assert.ok(shareProblems({ ...episode, sahneler: [sized(map, 40), sized(stage, 80)] }).some((p) => p.includes("character scenes take 67%")));
    assert.ok(shareProblems({ ...episode, sahneler: [sized({ ...map, ara_goruntu_satir: undefined }, 100), sized(stage, 20)] }).some((p) => p.includes('no map scene marks "ara_goruntu_satir"')));
    assert.deepEqual(shareProblems({ ...episode, sahneler: [sized(map, 100), sized(stage, 20)] }), []);
    assert.deepEqual(shareProblems({ ...episode, sahneler: [sized(map, 20), sized(stage, 40)] }), [], "a short video is told on the stage freely");
    // A Short (owner, 3 Nov 2026, after DFT Tarih's Shorts; ~90% since 23 Nov 2026, after Knowledgia's Shorts): told on
    // the map, at most one short payoff scene on stage; wholly on the map is no fault.
    assert.ok(shareProblems({ ...episode, sahneler: [sized(map, 20), sized(stage, 40)] }, true).some((p) => p.includes("map scenes take 33% of this Short") && p.includes("SHARES OF A SHORT")));
    assert.ok(shareProblems({ ...episode, sahneler: [sized(stage, 10), sized(map, 35), sized(stage, 7)] }, true)[0]!.includes("at most one short character scene"), "the old character hook and payoff: 67% map is asked for more");
    // Every Short asks at least three real picture moments (owner, 27 Nov 2026): the marked map line + two "gorseller".
    // Its picture after the question and the stakes line (OPENING_PICTURE_FLOOR, 27 Nov 2026).
    const rich = { ...map, ara_goruntu_satir: 2, gorseller: [{ satir: 0, en: "The army on the march, 1456" }, { satir: 2, en: "Siege of Belgrade, 1456" }] };
    assert.deepEqual(shareProblems({ ...episode, sahneler: [sized(rich, 52), sized(stage, 8)] }, true), [], "the map and an 8 s payoff");
    assert.deepEqual(shareProblems({ ...episode, sahneler: [sized(rich, 58), sized(map, 2)] }, true), [], "a Short wholly on the map");
    assert.ok(shareProblems({ ...episode, sahneler: [sized(map, 52), sized(stage, 8)] }, true).some((p) => p.includes("asks 1 real picture moment (at least 3)")), "one picture is too few, the 60 s Short too");
    // The question and the stakes line stay on the moving map (Gaugamela Short, 27 Nov 2026: a relief over the stakes line).
    assert.ok(shareProblems({ ...episode, sahneler: [sized(map, 52), sized(stage, 8)] }, true).some((p) => p.includes("OPENING ON THE MAP")), "line 1 of the opening asked");
    assert.ok(!shareProblems({ ...episode, sahneler: [sized(stage, 8), sized(map, 52)] }, true).some((p) => p.includes("OPENING ON THE MAP")), "a later map scene may show it on line 1");
    const kept = keepOpeningOnMap({ ...episode, sahneler: [map, stage] }, 60);
    assert.deepEqual([kept.episode.sahneler[0]!.ara_goruntu_satir, kept.fixes.length], [2, 1], "moved to the third line");
    assert.equal(keepOpeningOnMap({ ...episode, sahneler: [{ ...map, satirlar: map.satirlar.slice(0, 2) }, stage] }, 60).episode.sahneler[0]!.ara_goruntu_satir, undefined, "no later narrator line: the mark is dropped");
    assert.equal(keepOpeningOnMap({ ...episode, sahneler: [map, stage] }, 600).fixes.length, 0, "a long video keeps it");
    // Real period pictures in a 3-minute Short (owner, 11 Nov 2026, after the Gallipoli video): every map scene marks
    // its picture line; unmarked ones are asked for, then marked on their first narrator line as a last resort.
    const bare = { ...map, ara_goruntu_satir: undefined };
    assert.ok(shareProblems({ ...episode, sahneler: [sized(stage, 15), sized(bare, 150), sized(stage, 15)] }, true).some((p) => p.includes(`"${map.id}"`) && p.includes("REAL PERIOD PICTURES")));
    assert.deepEqual(shareProblems({ ...episode, sahneler: [sized(stage, 15), sized(rich, 150), sized(stage, 15)] }, true), []);
    assert.ok(shareProblems({ ...episode, sahneler: [sized(bare, 52), sized(stage, 8)] }, true).some((p) => p.includes("asks 0 real picture moments")), "a minute-long Short need not mark each map, but asks its three pictures");
    // The last resort in a 60 s Short marks only as many map scenes as it lacks for three.
    const bare60 = sized(bare, 20);
    const sixty = markMapPictures({ ...episode, sahneler: [bare60, { ...bare60, id: "m2" }, { ...bare60, id: "m3" }, { ...bare60, id: "m4" }] }, 60);
    assert.deepEqual(sixty.episode.sahneler.map((s) => s.ara_goruntu_satir), [2, 0, 0, undefined], "three marked, the fourth left; the opening's after its stakes line");
    const twoAsked = markMapPictures({ ...episode, sahneler: [{ ...bare60, gorseller: rich.gorseller }, { ...bare60, id: "m2" }, { ...bare60, id: "m3" }] }, 60);
    assert.equal(twoAsked.fixes.length, 1, "two pictures asked already: one map scene marked");
    const quipFirst = { ...bare, satirlar: [{ karakter: speaker, metin: "Ready?", duygu: "mutlu" as const }, narrate("The army marches north.")] };
    const marked = markMapPictures({ ...episode, sahneler: [stage, quipFirst] }, 180);
    assert.equal(marked.episode.sahneler[1]!.ara_goruntu_satir, 1, "the narrator's line, never the character's");
    assert.equal(marked.fixes.length, 1);
    assert.equal(markMapPictures({ ...episode, sahneler: [quipFirst, stage] }, 600).fixes.length, 0, "a long video keeps its one map in three");
    assert.equal(markMapPictures({ ...episode, sahneler: [{ ...quipFirst, satirlar: [quipFirst.satirlar[0]!] }, stage] }, 180).fixes.length, 0, "no narrator line, nothing marked");
    // Validation: the marked line must be one of the scene's.
    assert.equal(validateEpisode(episode).ok, true, JSON.stringify(validateEpisode(episode).errors.slice(0, 2)));
    assert.equal(validateEpisode({ ...episode, sahneler: [{ ...map, ara_goruntu_satir: 3 }, stage] }).ok, false);
  });

  await scenario("O15b the Baghdad Short (owner, 13 Nov 2026, \"2 farklı harita daha görülmeden geçiyor\"): a map scene's picture waits until its map is seen and its opening move ends, a line too short keeps the map, a picture that is a map never covers one", () => {
    const fps = 30;
    assert.equal(MAP_CAMERA_MOVE_S, CAMERA_MOVE_S, "the director's move length is the renderer's");
    assert.deepEqual(DESIGNED_CAPTIONS, [designedCaption("en"), designedCaption("tr")]);
    // The rule alone: 3 s in, or a move begun before then has ended and been held.
    assert.equal(mapPictureFrom(undefined, fps), MAP_SEEN_S * fps);
    assert.equal(mapPictureFrom([{ frame: 0 }, { frame: 9 }], fps), 9 + Math.round((MAP_CAMERA_MOVE_S + MAP_VIEW_HOLD_S) * fps), "the close map's opening zoom at 0.3 s (1:34)");
    assert.equal(mapPictureFrom([{ frame: 0 }, { frame: 9 }, { frame: 105 }], fps), 105 + Math.round((MAP_CAMERA_MOVE_S + MAP_VIEW_HOLD_S) * fps), "a second move begun before the first could be seen pushes it again");
    assert.equal(mapPictureFrom([{ frame: 0 }, { frame: 200 }], fps), MAP_SEEN_S * fps, "a later move is the picture's business no more");

    const ep = sampleEpisode();
    const narrate = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    // Marked on the opening line, with the camera closing in on that line (the Baghdad close map and wide map).
    const map: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "m1", mekan: "Map: Mesopotamia", harita: { merkez: [40, 36], genislik_km: 1600, kamera: [{ satir: 0, merkez: [44.4, 33.3], genislik_km: 900 }] }, ara_goruntu_satir: 0, arka_plan_sorgusu: { ...ep.sahneler[0]!.arka_plan_sorgusu, an: "Ottoman cannons battering the walls of Baghdad, defenders on the ramparts" }, satirlar: [narrate("Murad marches on Baghdad with a hundred thousand men."), narrate("The walls wait."), narrate("The siege begins.")] };
    const stage: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "c1", ortam: { zaman: "gun", manzara: "ordugah", uslup: "osmanli" } };
    const square = [[[[30, 28], [50, 28], [50, 44], [30, 44], [30, 28]]]];
    const plan = (m: Episode["sahneler"][number], firstS: number, insert: { src: string; caption?: string; designed?: boolean }, pictures?: { satir: number; src: string; caption?: string }[]) => {
      const episode: Episode = { ...ep, sahneler: [m, stage] };
      const tl = buildTimeline(episode, [[fakeAudio(firstS), fakeAudio(4), fakeAudio(3)], [fakeAudio(2), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
      const p = buildRenderPlan({ episode, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }, { src: "", kind: "drawn", drawn: { zaman: "gun", manzara: "ordugah", uslup: "osmanli", tohum: 1 } }], inserts: [insert, undefined], ...(pictures ? { pictures: [pictures, undefined] } : {}), mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never, fps, width: 1920, height: 1080, showCaptions: false });
      return { shot: p.shots.find((s) => s.id === "m1")!, tl };
    };
    const { shot, tl } = plan(map, 7, { src: "bg/m1-donem.jpg", caption: "Verovering van Bagdad door de Turken, 1638" });
    const line = tl.lines.find((l) => l.sceneIndex === 0 && l.lineIndex === 0)!;
    const cam = shot.geoMap!.camera!;
    assert.ok(cam.length >= 2 && cam[1]!.frame > 0 && cam[1]!.frame < fps, `the camera closes in on the opening line: ${JSON.stringify(cam)}`);
    assert.equal(shot.inserts!.length, 1, JSON.stringify(shot.inserts));
    const ins = shot.inserts![0]!;
    // Before the fix the picture came 0.2 s into the line, 0.5 s after the map appeared, while the camera still moved.
    assert.ok(ins.start >= MAP_SEEN_S * fps && ins.start >= cam[1]!.frame + Math.round((MAP_CAMERA_MOVE_S + MAP_VIEW_HOLD_S) * fps), `the map is seen first: ${JSON.stringify(ins)} camera ${JSON.stringify(cam)}`);
    assert.ok(ins.end <= Math.round(line.end * fps) - shot.start + Math.round(0.25 * fps) + 1 && ins.end - ins.start >= Math.round(1.5 * fps), `inside its line, long enough: ${JSON.stringify(ins)}`);
    // A line too short for the map and the picture: the map wins.
    assert.equal(plan(map, 3.2, { src: "bg/m1-donem.jpg" }).shot.inserts!.length, 0);
    // A further picture on the opening line waits the same way.
    const extra = plan({ ...map, ara_goruntu_satir: undefined }, 7, { src: "bg/m1-donem.jpg" }, [{ satir: 0, src: "bg/m1-g1.jpg", caption: "Siege of Baghdad, 1638" }]).shot;
    assert.ok(extra.inserts!.length === 1 && extra.inserts![0]!.start >= mapPictureFrom(extra.geoMap!.camera, fps), JSON.stringify(extra.inserts));
    // The real pictures a Short shows (owner, 27 Nov 2026: at least three): a designed picture is never counted.
    const asPlan = (shot: typeof extra) => ({ shots: [shot] }) as unknown as Parameters<typeof realPictureCount>[0];
    assert.equal(realPictureCount(asPlan(extra)), 1, "the real further picture counts");
    assert.equal(realPictureCount(asPlan(plan(map, 7, { src: "bg/m1-an.png", caption: DESIGNED_CAPTIONS[0], designed: true }).shot)), 0, "a designed picture is not a real one");
    // The wide map's designed "illustration of the moment" was itself an old-style map of the region: never over a map.
    const asMap = { ...map, arka_plan_sorgusu: { ...map.arka_plan_sorgusu, an: "Map of the Ottoman and Safavid Empires in 1638, with Sultan Murad IV's army marching to Baghdad" } };
    assert.equal(plan(asMap, 7, { src: "bg/m1-an.png", caption: designedCaption("en"), designed: true }).shot.inserts!.length, 0, "a designed map over the map");
    assert.equal(plan(map, 7, { src: "bg/m1-an.png", caption: designedCaption("en"), designed: true }).shot.inserts!.length, 1, "a designed moment that is no map stays");
    assert.equal(plan(map, 7, { src: "bg/m1-donem.jpg", caption: "Map of Persia and Mesopotamia, 1640 · Source: Wikimedia Commons" }).shot.inserts!.length, 0, "a period map by its file title");
    assert.ok(isMapPicture(undefined, "Ottoman Safavid war map 17th century") && isMapPicture(undefined, "An early modern map of the region") && isMapPicture("Karte von Persien, 1700"));
    assert.ok(!isMapPicture(undefined, "Murad studies a map in his tent") && !isMapPicture(undefined, "Napoleon's map table at dawn") && !isMapPicture(designedCaption("en"), "Ottoman cannons battering the walls") && !isMapPicture("Detail-View of Baghdad, Tavernier 1713"));
  });

  await scenario("O16 marks over the map after DFT Tarih (owner, 23 Oct 2026): strength bar with its numbers, white flag, flames, a glowing state and a ring, the date stamp, a red X over a beaten ruler's badge", () => {
    assert.deepEqual(["15,000–25,000", "1.000", "80 000", "c. 7,000 men", "2.5 million", "11 legions, 47,000 men", "none"].map(strengthValue), [20000, 1000, 80000, 7000, 2500000, 47000, 0]);
    const land = [[[[15, 35], [30, 35], [30, 45], [15, 45], [15, 35]]]];
    const map: SceneMap = {
      merkez: [22, 40],
      genislik_km: 1200,
      bolgeler: [{ ad: "Hungary", renk: "#c0392b", noktalar: [[18, 41], [24, 41], [24, 44], [18, 44]], satir: 0 }],
      rozetler: [{ karakter: "mehmed", konum: [21, 40], satir: 0, x_satir: 3 }],
      guc: [{ satir: 1, taraflar: [{ ad: "Ottomans", renk: "#3fae3a", sayi: "80,000" }, { ad: "Hungarians", renk: "#c0392b", sayi: "15,000–25,000" }] }, { satir: 3, taraflar: [{ ad: "Ottomans", renk: "#3fae3a", sayi: "60,000" }, { ad: "Hungarians", renk: "#c0392b", sayi: "20,000" }] }],
      teslim: [{ konum: [20.45, 42.8], satir: 3, ad: "Belgrade surrenders" }],
      yanginlar: [{ konum: [21, 42], satir: 2 }, { konum: [22, 42], satir: 2, km: 60, bitis_satir: 3 }],
      vurgular: [{ bolge: "hungary", satir: 1 }, { konum: [20.45, 42.8], km: 80, satir: 2, bitis_satir: 3 }],
      tarih: [{ satir: 2, metin: "29 August 1521" }, { satir: 0, metin: "1521" }],
    };
    const lineEnd = (i: number) => (i < 4 ? i * 100 + 80 : undefined);
    const geo = buildGeoMap(map, { land, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, (i) => (i ?? 0) * 100, { lineEnd, fps: 30, castName: () => "Suleiman" });
    assert.deepEqual(geo.strength!.map((s) => [s.start, s.sides[0].value, s.sides[1].value, s.sides[1].count]), [[100, 80000, 20000, "15,000–25,000"], [300, 60000, 20000, "20,000"]]);
    assert.deepEqual([geo.flags!.length, geo.flags![0]!.start, geo.flags![0]!.label], [1, 300, "Belgrade surrenders"]);
    assert.deepEqual(geo.fires!.map((f) => [f.start, f.end]), [[200, undefined], [200, 300]]);
    assert.ok(geo.fires![1]!.size > geo.fires![0]!.size, "a 60 km fire is drawn wider than the default");
    // The glow names the state by its bolgeler name (any case), and lasts at least its line or GLOW_MIN_S.
    const hungary = geo.territories.findIndex((t) => t.label === "Hungary");
    assert.deepEqual([geo.glows![0]!.territory, geo.glows![0]!.start, geo.glows![0]!.end], [hungary, 100, 195]);
    assert.ok(geo.glows![1]!.x !== undefined && geo.glows![1]!.r! > 0 && geo.glows![1]!.end === 300 && geo.glows![1]!.territory === undefined);
    assert.deepEqual(geo.dates, [{ start: 0, text: "1521" }, { start: 200, text: "29 August 1521" }], "dates in line order");
    assert.equal(geo.badges![0]!.crossed, 300);
    // Validation: two sides with numbers, a glow names a state of this map or a place, every mark has its line.
    const ep = { ...sampleEpisode(), donem: "1521" };
    const four = Array.from({ length: 4 }, (_, i) => ({ karakter: "anlatici", metin: `Line ${i}.`, duygu: "notr" as const }));
    const withMap = (h: SceneMap) => validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: h, satirlar: four }] } as never);
    assert.equal(withMap(map).ok, true, JSON.stringify(withMap(map).errors.slice(0, 3)));
    assert.equal(withMap({ ...map, guc: [{ satir: 1, taraflar: [map.guc![0]!.taraflar[0]] as never }] }).ok, false, "a bar needs both sides");
    assert.equal(withMap({ ...map, guc: [{ satir: 1, taraflar: [map.guc![0]!.taraflar[0], { ad: "X", renk: "#000000", sayi: "many" }] }] }).ok, false, "a number in digits");
    assert.equal(withMap({ ...map, vurgular: [{ bolge: "Serbia", satir: 1 }] }).ok, false, "a glow names a state on this map");
    assert.equal(withMap({ ...map, vurgular: [{ bolge: "Hungary", konum: [20, 42], satir: 1 }] }).ok, false, "a state or a place, not both");
    assert.equal(withMap({ ...map, teslim: [{ konum: [20, 42], satir: 9 }] }).ok, false, "the flag's line exists");
    assert.equal(withMap({ ...map, rozetler: [{ ...map.rozetler![0]!, x_satir: 7 }] }).ok, false);
  });

  await scenario("O17 info cards over the darkened picture after DFT Tarih: a chart box by box with portraits, a list line by line, a counter — timed by their lines, laid out as a tree, validated", () => {
    const lines = [0, 1, 2, 3, 4].map((i) => ({ lineIndex: i, start: i * 90, end: i * 90 + 80 }));
    const cards = infoCardsOf({
      bilgi_kartlari: [
        { tur: "sema", baslik: "Rome's two camps", satir: 1, dugumler: [{ ad: "Roman Senate" }, { ad: "Optimates", ust: 0, renk: "#3f6fb5", karakterler: ["halil"] }, { ad: "Populares", ust: 0, karakterler: ["mehmed"], satir: 2 }] },
        { tur: "liste", baslik: "Advantages", satir: 3, maddeler: [{ metin: "Veteran legions", satir: 3 }, { metin: "Speed", satir: 4 }] },
        { tur: "sayac", satir: 0, deger: 1_000_000, etiket: "killed", bitis_satir: 1 },
        { tur: "sayac", satir: 9, deger: 5, etiket: "a line that does not exist" },
      ],
    }, lines, 30, 1000);
    assert.equal(cards.length, 3, "a card on a missing line is dropped");
    const [chart, list, counter] = cards;
    assert.deepEqual(chart!.nodes!.map((n) => [n.label, n.parent, n.start, n.castIds?.[0]]), [["Roman Senate", undefined, 108, undefined], ["Optimates", 0, 144, "halil"], ["Populares", 0, 180, "mehmed"]], "unlined boxes 1.2 s apart, a lined one at its line");
    assert.deepEqual([chart!.start, chart!.end], [90, 284], "until a beat after the last line it names");
    assert.deepEqual(list!.items!.map((x) => x.start), [270, 360]);
    assert.deepEqual([counter!.start, counter!.end, counter!.value], [0, 120, 1_000_000], "at least INFO_CARD_MIN_S even when bitis_satir comes sooner");
    // The chart is a tree: children under their parent, the parent centred over them.
    const at = chartLayout(chart!.nodes!, 1920, 300, 720);
    assert.ok(at[1]!.y > at[0]!.y && at[1]!.y === at[2]!.y && Math.abs(at[0]!.x - (at[1]!.x + at[2]!.x) / 2) < 1 && at[1]!.x < at[2]!.x, JSON.stringify(at));
    // The director puts them on the shot.
    const ep = sampleEpisode();
    const withCards: Episode = { ...ep, sahneler: [{ ...ep.sahneler[0]!, bilgi_kartlari: [{ tur: "liste", baslik: "Why", satir: 0, maddeler: [{ metin: "One" }, { metin: "Two" }] }] }] };
    const tl = buildTimeline(withCards, [ep.sahneler[0]!.satirlar.map(() => fakeAudio(2))]);
    const plan = buildRenderPlan({ episode: withCards, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], fps: 30, width: 1920, height: 1080, showCaptions: false });
    assert.equal(plan.shots.find((s) => s.id === ep.sahneler[0]!.id)!.infoCards!.length, 1);
    // Validation.
    const v = (c: unknown) => validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, bilgi_kartlari: [c] }] } as never);
    assert.equal(v(withCards.sahneler[0]!.bilgi_kartlari![0]).ok, true, JSON.stringify(v(withCards.sahneler[0]!.bilgi_kartlari![0]).errors.slice(0, 2)));
    assert.equal(v({ tur: "liste", satir: 0, maddeler: [{ metin: "One" }, { metin: "Two" }] }).ok, false, "a list needs its title");
    assert.equal(v({ tur: "sema", satir: 0, dugumler: [{ ad: "A", ust: 1 }, { ad: "B" }] }).ok, false, "a box hangs from an earlier one");
    assert.equal(v({ tur: "sema", satir: 0, dugumler: [{ ad: "A" }, { ad: "B", ust: 0, karakterler: ["anlatici"] }] }).ok, false, "portraits of visible cast only");
    assert.equal(v({ tur: "sayac", satir: 0, deger: 100 }).ok, false, "a counter needs its label");
    assert.equal(v({ tur: "harita", satir: 0 }).ok, false);
  });

  await scenario("O17b the two armies as a card off the map (the Cannae Short, 9 Nov 2026: \"eighty-six thousand men. Hannibal? Only fifty thousand.\" over two standing puppets)", () => {
    const lines = [0, 1].map((i) => ({ lineIndex: i, start: i * 90, end: i * 90 + 80 }));
    const strength = { tur: "guc" as const, satir: 1, taraflar: [{ ad: "Romans", renk: "#d9d9d9", sayi: "86,000" }, { ad: "Carthaginians", renk: "#4b5320", sayi: "15,000–25,000" }] as const };
    const [card] = infoCardsOf({ bilgi_kartlari: [strength] }, lines, 30, 1000);
    assert.deepEqual(card!.sides, [{ label: "Romans", color: "#d9d9d9", count: "86,000", value: 86_000 }, { label: "Carthaginians", color: "#4b5320", count: "15,000–25,000", value: 20_000 }], "the map bar's numbers: a range counts as its middle");
    assert.equal(card!.kind, "guc");
    assert.ok(card!.start === 90 && card!.end > 170, "from its line until a beat after it");
    const ep = sampleEpisode();
    const v = (c: unknown) => validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, bilgi_kartlari: [c] }] } as never);
    const one = { ...strength, satir: 0 };
    assert.equal(v(one).ok, true, JSON.stringify(v(one).errors.slice(0, 2)));
    assert.equal(v({ ...one, taraflar: [one.taraflar[0]] }).ok, false, "exactly two sides");
    assert.equal(v({ ...one, taraflar: [one.taraflar[0], { ...one.taraflar[1], renk: "green" }] }).ok, false, "a side's colour is #RRGGBB");
    assert.equal(v({ ...one, taraflar: [one.taraflar[0], { ...one.taraflar[1], sayi: "many" }] }).ok, false, "a side's number in digits");
    const withCard: Episode = { ...ep, sahneler: [{ ...ep.sahneler[0]!, bilgi_kartlari: [one] }] };
    const plan = buildRenderPlan({ episode: withCard, timeline: buildTimeline(withCard, [ep.sahneler[0]!.satirlar.map(() => fakeAudio(2))]), cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], fps: 30, width: 1080, height: 1920, showCaptions: false });
    assert.equal(plan.shots.find((s) => s.id === ep.sahneler[0]!.id)!.infoCards![0]!.sides![1].value, 20_000, "on the shot, also in a vertical Short");
  });

  await scenario("O18 close-map tactics after DFT Tarih's Pharsalus: blocks by kind with strength labels, a front three lines deep away from the enemy, plan arrows that go, the named unit framed, a rout that scatters, siege lines with their length", () => {
    // Three lines deep: the front line first and fullest, each rear line further from the enemy (east here), staggered.
    const front: [number, number][] = [[22, 40], [22, 40.2]];
    const deep = deepFront(front, 8, 3, 1, [22.5, 40.1]);
    assert.equal(deep.length, 8);
    assert.ok(deep.slice(0, 3).every((p) => Math.abs(p[0] - 22) < 1e-9), "the front line stays on the writer's line");
    assert.ok(deep.slice(3, 6).every((p) => p[0] < 22 - 0.005) && deep.slice(6).every((p) => p[0] < deep[3]![0] - 0.005), "rear lines step back, away from the enemy");
    assert.ok(Math.abs(deep[3]![1] - deep[0]![1]) > 1e-4, "the second line is staggered");
    assert.deepEqual(formationPoints({ cephe: front, hatlar: 3 }, 8, undefined, undefined, { gapKm: 1 }), deepFront(front, 8, 3, 1), "formationPoints builds the deep front");
    assert.equal(lineKm([[0, 0], [0, 1]]).toFixed(1), "110.6");
    const scattered = routScatter([[22, 40], [22, 40]], 2, 1);
    assert.ok(scattered[0]![0] !== scattered[1]![0] && Math.abs(scattered[0]![0] - 22) < 0.05, "a rout scatters each token its own way, near the place given");
    const land = [[[[15, 35], [30, 35], [30, 45], [15, 45], [15, 35]]]];
    const map: SceneMap = {
      merkez: [22.2, 40.1],
      genislik_km: 40,
      birlikler: [
        { taraf: "Caesar", renk: "#c0392b", amblem: "kartal", sayi: 9, tur: "piyade", etiket: "22,000 men", vurgu: [1], yerler: [{ satir: 0, cephe: front, hatlar: 3 }, { satir: 2, cephe: [[22.2, 40], [22.2, 40.2]], hatlar: 3 }] },
        { taraf: "Pompey", renk: "#3f6fb5", amblem: "kartal", sayi: 6, tur: "suvari", yerler: [{ satir: 0, kume: [22.5, 40.1] }, { satir: 2, cephe: [[22.25, 40], [22.25, 40.2]], kayip: 2 }, { satir: 3, kume: [22.9, 40.3], bozgun: true, etiket: "Routed" }] },
      ],
      oklar: [{ noktalar: [[22.5, 40.25], [22.3, 40.35], [22.1, 40.3]], stil: "plan", satir: 1, bitis_satir: 2 }, { noktalar: [[21, 40], [22, 40]], satir: 0 }],
      kusatma_hatlari: [{ ad: "Siege line", noktalar: [[22, 40.3], [22.2, 40.3]], satir: 1 }, { noktalar: [[22.2, 40.3], [22.2, 40.31]], satir: 2, sure_sn: 3 }],
    };
    const geo = buildGeoMap(map, { land, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, (i) => (i ?? 0) * 100, { fps: 30, lineEnd: (i) => i * 100 + 80 });
    const [caesar, pompey] = geo.units!;
    assert.deepEqual([caesar!.kind, caesar!.label, caesar!.highlights], ["piyade", "22,000 men", [{ start: 100, end: 195 }]]);
    assert.ok(caesar!.steps[0]!.points[3]!.x < caesar!.steps[0]!.points[0]!.x, "Caesar's rear lines stand west of his front, away from Pompey");
    assert.deepEqual([pompey!.kind, pompey!.steps[2]!.rout, pompey!.steps[2]!.label, pompey!.steps[1]!.rout], ["suvari", true, "Routed", undefined]);
    assert.deepEqual(geo.arrows.map((a) => [a.plan, a.end, a.color]), [[true, 200, "#3fae3a"], [undefined, undefined, "#e0283c"]], "a plan arrow is green by default and goes with its line");
    assert.deepEqual(geo.siegeLines!.map((s) => [s.start, s.durationS, s.label]), [[100, 6, "Siege line · 17 km"], [200, 3, "1.1 km"]]);
    // Validation: kinds from the list, lines deep only on a front, a rout not where the side first stands.
    const ep = { ...sampleEpisode(), donem: "MÖ 48" };
    const four = Array.from({ length: 4 }, (_, i) => ({ karakter: "anlatici", metin: `Line ${i}.`, duygu: "notr" as const }));
    const withMap = (h: SceneMap) => validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: h, satirlar: four }] } as never);
    assert.equal(withMap(map).ok, true, JSON.stringify(withMap(map).errors.slice(0, 3)));
    const side = (patch: object) => ({ ...map, birlikler: [{ ...map.birlikler![0]!, ...patch }, map.birlikler![1]!] });
    assert.equal(withMap(side({ tur: "tank" })).ok, false);
    assert.equal(withMap(side({ yerler: [{ satir: 0, kume: [22, 40], hatlar: 2 }] })).ok, false, "hatlar only on a front");
    assert.equal(withMap(side({ yerler: [{ satir: 0, kume: [22, 40], bozgun: true }] })).ok, false, "no rout on the first formation");
    assert.equal(withMap(side({ vurgu: [7] })).ok, false, "a highlight on a line of the scene");
    assert.equal(withMap({ ...map, oklar: [{ noktalar: front, stil: "cizgi" as never }] }).ok, false);
    assert.equal(withMap({ ...map, kusatma_hatlari: [{ noktalar: [[22, 40]], satir: 0 }] }).ok, false, "a siege line needs two points");
    // The normalizer drops the writer's usual slips instead of spending a repair round.
    const draft = normalizeDraft({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: side({ yerler: [{ satir: 0, kume: [22, 40], hatlar: 2, bozgun: true }] }), satirlar: four }] }, []);
    assert.equal(validateEpisode(draft.value).ok, true, JSON.stringify(validateEpisode(draft.value).errors.slice(0, 2)));
  });

  await scenario("O19 pictures of the moment and the photo documentary after DFT Tarih: further pictures over their lines (film too), a photo scene that is pictures end to end with headline strips, designed pictures labelled, validated", () => {
    // Further pictures over their lines, never overlapping, film kept as film.
    const lines = [0, 1, 2].map((i) => ({ start: i * 4, end: i * 4 + 3.5 }));
    const lineAt = (i: number) => lines[i];
    const local = (s: number) => Math.round(s * 30);
    const own: V3Insert[] = [{ src: "bg/a.jpg", start: 60, end: 160, kenBurns: { fromZoom: 1, toZoom: 1.1, fromX: 0, toX: 0 } }];
    const merged = withPictures(own, [{ satir: 1, src: "bg/b.png", caption: "designed" }, { satir: 2, src: "bg/c-film.mp4", video: true }, { satir: 9, src: "bg/x.png" }], lineAt, local, 400, 30, 6);
    // The earlier cutaway gives way, a missing line is dropped, and two 13 frames apart meet (PICTURE_ABUT_S: the set
    // between them flashed).
    assert.deepEqual(merged.map((w) => [w.src, w.start, w.end, w.video]), [["bg/a.jpg", 60, 126, undefined], ["bg/b.png", 126, 246, undefined], ["bg/c-film.mp4", 246, 353, true]]);
    const apart = withPictures([], [{ satir: 1, src: "bg/b.png" }, { satir: 2, src: "bg/c.png" }], (i) => [{ start: 0, end: 3 }, { start: 4, end: 7 }, { start: 8.5, end: 12 }][i], local, 400, 30, 6);
    assert.deepEqual(apart.map((w) => [w.start, w.end]), [[126, 218], [261, 368]], "1.4 s apart: both keep their own lines");
    // A photo scene: its own picture from the start, each further one until the next, the last to the end.
    const seq = photoSequence({ src: "bg/own.jpg", caption: "Baghdad, 1990" }, [{ satir: 2, src: "bg/p2.jpg" }, { satir: 1, src: "bg/p1.jpg" }], lineAt, local, 400, 30);
    assert.deepEqual(seq.map((w) => [w.src, w.start, w.end]), [["bg/own.jpg", 0, 117], ["bg/p1.jpg", 117, 237], ["bg/p2.jpg", 237, 400]]);
    assert.ok(seq[0]!.kenBurns.toZoom > seq[0]!.kenBurns.fromZoom && seq[1]!.kenBurns.toZoom < seq[1]!.kenBurns.fromZoom, "pictures in a row drift in turn");
    // The director: a photo scene puts no one on stage, its strips come with their lines.
    const ep = sampleEpisode();
    const narrate = (metin: string, serit?: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const, kaynak: ["tdv-rumeli"], ...(serit ? { serit } : {}) });
    const photoScene: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "f1", kip: "fotograf", sahne_duzeni: undefined, satirlar: [narrate("August 1990.", "Kuwait's waters are heating up"), narrate("The tanks roll south."), narrate("The world watches.", "The West takes sides")], gorseller: [{ satir: 1, en: "Iraqi tanks Kuwait 1990", film: true }] };
    const episode: Episode = { ...ep, donem: "1990", sahneler: [photoScene] };
    assert.equal(validateEpisode(episode).ok, true, JSON.stringify(validateEpisode(episode).errors.slice(0, 3)));
    const tl = buildTimeline(episode, [[fakeAudio(3), fakeAudio(3), fakeAudio(3)]]);
    const plan = buildRenderPlan({ episode, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/fotograf-zemin.png", kind: "archival" }], inserts: [{ src: "bg/f1-donem.jpg" }], pictures: [[{ satir: 1, src: "bg/f1-g1-film.mp4", video: true }]], fps: 30, width: 1920, height: 1080, showCaptions: false });
    const shot = plan.shots.find((s) => s.id === "f1")!;
    assert.deepEqual([shot.performers.length, shot.inserts!.length, shot.inserts![1]!.video, shot.inserts![1]!.end, shot.strips!.map((s) => s.text)], [0, 2, true, shot.duration, ["Kuwait's waters are heating up", "The West takes sides"]]);
    assert.ok(pictureShares(plan).gorsel > 0.9, "a photo scene counts as pictures");
    assert.equal(stageEmptyScenes(episode).fixes.length, 0, "no stand-in actor on a photo scene");
    // Validation: no character speaks in a photo scene, no photo mode on a map, a picture needs its line and search.
    const v = (s: object) => validateEpisode({ ...episode, sahneler: [{ ...photoScene, ...s }] } as never);
    assert.equal(v({ satirlar: [...photoScene.satirlar, { karakter: "mehmed", metin: "Hi.", duygu: "notr" }] }).ok, false);
    assert.equal(v({ harita: { merkez: [44, 30], genislik_km: 900 } }).ok, false);
    assert.equal(v({ gorseller: [{ satir: 5, en: "x" }] }).ok, false);
    assert.equal(v({ gorseller: [{ satir: 0 }] }).ok, false);
    assert.equal(v({ satirlar: [narrate("Long.", "x".repeat(71))] }).ok, false, "a strip is a headline");
    // The designed picture's prompt: a period painting, never photo-real, never text.
    const d = momentDesign(momentText(undefined, "Siege of Troy", "The Greeks hide in the horse."), { donem: "MÖ 1180" });
    assert.ok(/oil painting/.test(d.prompt) && /photorealistic/.test(d.negative) && /text/.test(d.negative) && /church/.test(d.negative) && d.prompt.includes("Siege of Troy"));
    assert.equal(momentText("Achilles drags Hector's body", "x", "y"), "Achilles drags Hector's body");
    assert.deepEqual([maxDesignedPictures(90), maxDesignedPictures(1200)], [4, 20]);
  });

  await scenario("O21 the first AYAS trial (23 Oct 2026): a Turkish battle name means the battle Turkish books mean; a battle told with no close map is asked for one", () => {
    const prompt = topicPrompt("Kosava savaşı", "konunun geçtiği dönem");
    assert.ok(prompt.includes('"Kosova Savaşı" (or "Kosava") is the Battle of Kosovo of 1389') && prompt.includes("Choose a modern conflict only when"));
    const ep = sampleEpisode();
    const narrate = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    const still: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "m1", mekan: "Map: the Balkans", harita: { merkez: [21, 42.6], genislik_km: 900, bolgeler: [{ ad: "Serbia", renk: "#c0392b", noktalar: [[20, 42], [22, 42], [22, 44], [20, 44]], satir: 1 }] }, satirlar: [narrate("June 1389."), narrate("The Battle of Kosovo begins."), narrate("The Serbian line is routed.")] };
    assert.ok(mapProblems({ ...ep, sahneler: [still] }).some((p) => p.includes("no close battle map shows it")), "a battle told on a regional map only");
    const close: Episode["sahneler"][number] = { ...still, id: "m2", harita: { merkez: [21.1, 42.7], genislik_km: 20, birlikler: [{ taraf: "Ottomans", renk: "#3fae3a", amblem: "hilal", sayi: 6, tur: "piyade", yerler: [{ satir: 0, cephe: [[21.05, 42.65], [21.05, 42.75]] }, { satir: 2, cephe: [[21.1, 42.65], [21.1, 42.75]] }] }, { taraf: "Serbs", renk: "#c0392b", amblem: "kartal", sayi: 6, tur: "piyade", yerler: [{ satir: 0, cephe: [[21.15, 42.65], [21.15, 42.75]] }, { satir: 2, cephe: [[21.12, 42.65], [21.12, 42.75]], kayip: 3 }] }] } };
    assert.ok(!mapProblems({ ...ep, sahneler: [still, close] }).some((p) => p.includes("no close battle map")), "a close map with the armies is enough");
    assert.ok(!mapProblems({ ...ep, sahneler: [{ ...still, satirlar: [narrate("The Serbs and the Ottomans trade."), narrate("Caravans come and go.")] }] }).some((p) => p.includes("close battle map")), "no battle, no close map asked");
  });

  await scenario("O22 PC health beyond the card (owner, 23 Oct 2026): a nearly full disk stops, short RAM or a throttling processor rests, low disks warn", async () => {
    const ok = { gpuC: 60, cpu: { performance: 145, load: 80 }, freeRamGb: 12, disks: [{ path: "D:", freeGb: 600 }, { path: "C:", freeGb: 240 }] };
    assert.deepEqual(healthVerdict(ok), { warnings: [] });
    assert.ok(healthVerdict({ ...ok, disks: [{ path: "D:", freeGb: 8 }] }).stop?.includes("D: sürücüsünde 8 GB boş"));
    assert.deepEqual(healthVerdict({ ...ok, disks: [{ path: "C:", freeGb: 20 }] }).warnings, ["C: sürücüsünde yalnız 20 GB boş"]);
    assert.ok(healthVerdict({ ...ok, freeRamGb: 2 }).wait?.startsWith("RAM 2 GB"));
    assert.ok(healthVerdict({ ...ok, cpu: { performance: 60, load: 95 } }).wait?.includes("işlemci yavaşlıyor"));
    assert.equal(cpuThrottled({ performance: 60, load: 20 }), false, "an idle processor at a low clock is resting, not throttling");
    assert.equal(cpuThrottled(undefined), false, "an unreadable processor never blocks");
    assert.equal(healthLine(ok), "GPU 60 °C · işlemci hız %145 yük %80 · RAM 12 GB boş · D: 600 GB boş · C: 240 GB boş");
    // The waiting: RAM first freed (Ollama unloaded), then fit; a full disk throws V3_DISK_LOW.
    let freed = 0;
    const lines: string[] = [];
    const h = await waitForPcHealth([os.tmpdir()], (s) => lines.push(s), { free: async () => void freed++, sleepMs: 1 });
    assert.ok(h.freeRamGb >= 0 && h.disks.length === 1 && freed <= 1);
  });

  await scenario("O23 costume fittings (the first AYAS trial: 16 puppets in one row, every head crop cut at the collar): at most three a still, 640 px cells", () => {
    assert.equal(STILL_ROW_MAX, 3);
    assert.deepEqual(rowCells(3), { cell: 640, centres: [320, 960, 1600] });
    assert.deepEqual(rowCells(1), { cell: 1920, centres: [960] });
    // Sixteen parts are fitted in six stills, never a 120 px cell again.
    const rows = Array.from({ length: Math.ceil(16 / STILL_ROW_MAX) }, (_, r) => Math.min(STILL_ROW_MAX, 16 - r * STILL_ROW_MAX));
    assert.deepEqual(rows, [3, 3, 3, 3, 3, 1]);
    assert.ok(rows.every((n) => rowCells(n).cell >= 640));
  });

  await scenario("O24 portraits of medieval people (Kosovo 1389 trial): a known later portrait is taken when none from their lifetime passes; a rate-limited preview tries other widths", () => {
    const v = (puan: number, donem: number | undefined, extra: object = {}) => ({ title: `p${puan}-${donem}`, puan, donem, gosterilen: "", sorun: "", tur: "eser" as const, ...extra });
    const murad = [v(7, 4), v(0, 0, { tur: "harita" }), v(9, 2), v(10, 1, { modern: true })];
    assert.equal(traditionalPortrait(murad, 1389)?.title, "p9-2", "Veronese's Murad I: subject 9, the only later portrait the judge is sure of");
    assert.equal(traditionalPortrait(murad, 1914), undefined, "after 1500 a lifetime likeness is expected");
    assert.equal(traditionalPortrait([v(7, 2), v(9, 1, { okunamadi: true })], 1389), undefined, "not sure enough, or unreadable");
    assert.equal(traditionalPortrait([v(9, 3, { tur: "fotograf" })], -44), undefined, "a photograph of a statue's copy is not a portrait");
    assert.deepEqual(previewUrls("https://upload.wikimedia.org/x/thumb/a/ab/F.jpg/500px-F.jpg"), ["https://upload.wikimedia.org/x/thumb/a/ab/F.jpg/500px-F.jpg", "https://upload.wikimedia.org/x/thumb/a/ab/F.jpg/330px-F.jpg", "https://upload.wikimedia.org/x/thumb/a/ab/F.jpg/250px-F.jpg", "https://upload.wikimedia.org/x/thumb/a/ab/F.jpg/960px-F.jpg", "https://upload.wikimedia.org/x/thumb/a/ab/F.jpg/640px-F.jpg"]);
    assert.deepEqual(previewUrls("https://images.metmuseum.org/a.jpg"), ["https://images.metmuseum.org/a.jpg"]);
  });

  await scenario("O24b a portrait must name the person (Caesar Short, 2 Nov 2026: drawn after a bust of Pompey); a ruler's number must match", () => {
    const pic = (title: string, description = "") => ({ title: `File:${title}`, description });
    const caesar = { ad: "Julius Caesar", wiki: "Julius Caesar" };
    assert.equal(namesPerson(pic("(Venice) Pompey the Great, Museo Archeologico Nazionale.jpg"), caesar), false, "Pompey from Caesar's own article");
    assert.equal(namesPerson(pic("Augustus Bevilacqua Glyptothek Munich 317.jpg"), caesar), false);
    for (const t of ["Bust of Gaius Iulius Caesar in Naples.jpg", "Retrato de Julio César (26724093101) (cropped).jpg", "Caesar-Altes-Museum-Berlin.jpg", "Lionel Royer - Vercingetorix Throwing down His Weapons at the feet of Julius Caesar.jpg"]) assert.equal(namesPerson(pic(t), caesar), true, t);
    assert.equal(namesPerson(pic("Tusculum bust.jpg", "Portrait of Julius Caesar, Tusculum"), caesar), true, "the description's start may name them");
    const murad = { ad: "Murad I", wiki: "Murad I" };
    assert.equal(namesPerson(pic("Paolo Veronese (Nachfolger) - Bildnis des Sultans Murad I. (1359-1389).jpg"), murad), true);
    assert.equal(namesPerson(pic("Lütfi Abdullah - Scene of Feasting from Sultan Murad III's Siyer-i Nebi.jpg"), murad), false, "Murad III is not Murad I");
    assert.equal(namesPerson(pic("Painting of Mir Ali Murad Khan Talpur of Khairpur.jpg"), murad), false, "a namesake without the number");
    assert.equal(namesPerson(pic("Gentile Bellini - Sultan Mehmet II.jpg"), { ad: "Mehmed II", wiki: "Mehmed II" }), true, "Mehmet/Mehmed");
    assert.equal(namesPerson(pic("Ataturk1930s.jpg"), { ad: "Mustafa Kemal Atatürk", wiki: "Mustafa Kemal Atatürk" }), true, "a photograph names him too");
    // The realm after "of" names no one (Zanzibar remake, 4 Nov 2026: Zanzibar's stamps came up as Hamoud's pictures).
    const hamoud = { ad: "Hamoud bin Mohammed", wiki: "Hamoud bin Mohammed of Zanzibar" };
    assert.equal(namesPerson(pic("1899ca 5a Zanzibar Yv62 Mi60 SG197 bistre.jpg"), hamoud), false);
    assert.equal(namesPerson(pic("Hamoud bin mhamed (cropped).jpg"), hamoud), true);
    assert.equal(namesPerson(pic("Joan of Arc miniature graded.jpg"), { ad: "Joan of Arc", wiki: "Joan of Arc" }), true, "the name before 'of' still counts");
    assert.equal(LEAD_MIN_HEIGHT <= 248, true, "Wikipedia's 192×248 crop of Hamoud's face is kept");
  });

  await scenario("O24c no photograph of someone from before photography (Cannae Short, 9 Nov 2026: Hannibal Mejbri and Hannibal Hamlin came up for Hannibal Barca)", () => {
    const pic = (title: string, description = "") => ({ title: `File:${title}`, description });
    assert.deepEqual(portraitQueries("Hannibal", -216), ["Hannibal portrait", "Hannibal painting"], "no photograph search in 216 BC");
    assert.deepEqual(portraitQueries("Napoleon", 1815), ["Napoleon portrait", "Napoleon painting"]);
    assert.deepEqual(portraitQueries("Atatürk", 1922), ["Atatürk portrait", "Atatürk painting", "Atatürk photograph"]);
    assert.deepEqual(portraitQueries("Someone", undefined), ["Someone portrait", "Someone painting", "Someone photograph"], "unknown period keeps the old searches");
    assert.equal(laterPhotograph(pic("Hannibal Hamlin, photo portrait seated, c1860-65-retouched.jpg"), -216), true, "a namesake's photograph");
    assert.equal(laterPhotograph(pic("Hannibal Hamlin, photo portrait seated, c1860-65-retouched.jpg"), 1861), false, "Hamlin himself, in his own time");
    assert.equal(laterPhotograph(pic("Hannibal Barca bust, photo by Ruthven.jpg"), -216), false, "a photographed bust is how an ancient face survives");
    assert.equal(laterPhotograph(pic("Carthage coin Hannibal.jpg", "Photograph of a Carthaginian shekel"), -216), false);
    assert.equal(laterPhotograph(pic("Pauwels Casteels - Hannibal in the Alps.jpg"), -216), false, "a painting");
    assert.equal(laterPhotograph(pic("Photographer at work.jpg"), -216), false, "a word that only starts like photo");
    assert.equal(namesPerson(pic("Hannibal Mejbri 21032026 (4).jpg"), { ad: "Hannibal", wiki: "Hannibal" }), true, "the name test alone cannot tell a namesake — the search must not ask for photographs");
  });

  await scenario("O25 Kosovo 1389 maps: two fronts on one line are pushed apart, badges resting on one spot move aside, an inland close map asks no coast, a later atlas year is flagged", () => {
    // Fronts: Serbs north at frame 0, both written on the same line at frame 100.
    const units = [
      { steps: [{ start: 0, points: [{ x: 100, y: 80 }, { x: 200, y: 80 }] }, { start: 100, points: [{ x: 100, y: 100 }, { x: 200, y: 100 }] }] },
      { steps: [{ start: 0, points: [{ x: 100, y: 120 }, { x: 200, y: 120 }] }, { start: 100, points: [{ x: 100, y: 100 }, { x: 200, y: 100 }] }] },
    ];
    separateFronts(units, 40);
    assert.deepEqual([units[0]!.steps[1]!.points[0]!.y, units[1]!.steps[1]!.points[0]!.y], [80, 120], "each side back to its own side, 40 px apart");
    assert.deepEqual(units[0]!.steps[0]!.points[0]!.y, 80, "formations already apart stay");
    const one = [{ steps: [{ start: 0, points: [{ x: 0, y: 0 }] }] }, { steps: [{ start: 0, points: [{ x: 0, y: 0 }] }] }];
    separateFronts(one, 40);
    assert.deepEqual([one[0]!.steps[0]!.points[0]!.y, one[1]!.steps[0]!.points[0]!.y], [-20, 20], "on one spot: the first side north");
    // Badges: Murad marches to Lazar's place and stops beside him, not on him.
    const badges = spaceBadges([{ label: "Prince Lazar", start: 0, path: [{ x: 500, y: 300 }] }, { label: "Murad I", start: 0, moveStart: 50, path: [{ x: 900, y: 400 }, { x: 505, y: 305 }] }], undefined, 1080);
    assert.equal(badges[0]!.path[0]!.x, 500, "the one already there stays");
    assert.ok(badges[1]!.path[1]!.x - 500 >= 140 && badges[1]!.path[0]!.x === 900, JSON.stringify(badges[1]));
    assert.deepEqual(spaceBadges([{ label: "A", start: 0, end: 40, path: [{ x: 0, y: 0 }] }, { label: "B", start: 50, path: [{ x: 0, y: 0 }] }], undefined, 1080)[1]!.path[0], { x: 0, y: 0 }, "not on the map at the same time");
    // Guadalcanal (12 Nov 2026): Abe, Callaghan and Scott ~1 km apart in the melee; the old pass set Callaghan just a
    // scroll's width from Abe, then back towards him away from Scott — badge 14 % on badge, his words 32 % on Scott's.
    // Now each stands where the drawn boxes (scroll ends, a speaker's swell, its words over the lower one) meet none.
    const melee = spaceBadges([
      { label: "Hiroaki Abe", start: 287, path: [{ x: 762.9, y: 459.4 }] },
      { label: "Daniel J. Callaghan", start: 421, path: [{ x: 942.8, y: 394.2 }] },
      { label: "Norman Scott", start: 287, path: [{ x: 1171, y: 326.3 }] },
    ], undefined, 1080, true);
    const meleeBox = (b: (typeof melee)[number], swell: number) => {
      const half = Math.max(49, (b.label.length * 11.5 + 34) / 2 + 12) * swell;
      const p = b.path[0]!;
      return { x0: p.x - half, x1: p.x + half, y0: p.y - 131 * swell - 120, y1: p.y + 6 };
    };
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]] as const)
      for (const talker of [i, j]) {
        const [a, b] = [meleeBox(melee[i]!, talker === i ? 1.14 : 1), meleeBox(melee[j]!, talker === j ? 1.14 : 1)];
        assert.ok(!(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1), `${melee[i]!.label} / ${melee[j]!.label}: ${JSON.stringify(melee.map((m) => m.path[0]))}`);
      }
    assert.deepEqual([melee[0]!.path[0], melee[2]!.path[0]], [{ x: 762.9, y: 459.4 }, { x: 1171, y: 326.3 }], "the first two stay");
    const moved = Math.hypot(melee[1]!.path[0]!.x - 942.8, melee[1]!.path[0]!.y - 394.2);
    assert.ok(moved < 450, `the latecomer moves only as far as it must: ${moved}`);
    // The flat map's badge is wider (name plate over the ring): the same two names need more room there.
    const flat = spaceBadges([{ label: "Prince Lazar", start: 0, path: [{ x: 500, y: 300 }] }, { label: "Murad I", start: 0, path: [{ x: 505, y: 300 }] }], undefined, 1080, false);
    assert.ok(Math.abs(flat[1]!.path[0]!.x - 500) >= (12 * 9 + 18) + (7 * 9 + 18) || Math.abs(flat[1]!.path[0]!.y - 300) >= 175, JSON.stringify(flat[1]));
    // The Siege of Baghdad Short tilted (14 Nov 2026): Murad IV marched onto Bektash Khan's place on a wide world (zoom
    // 0.569, TILT_BADGE_TALL); float rounding counted every try one room away as a clash and the badge stayed put.
    const cam = [{ frame: 0, x: 9143, y: 5211.5, zoom: 0.67 }, { frame: 298, x: 8000, y: 4500, zoom: 0.569 }];
    for (const tall of [1, 1.35]) {
      const baghdad = spaceBadges([{ label: "Murad IV", start: 9, moveStart: 298, path: [{ x: 1, y: 1 }, { x: 9143, y: 5211.5 }] }, { label: "Bektash Khan", start: 298, path: [{ x: 9143, y: 5211.5 }] }], cam, 1080, true, tall);
      const [a, b] = [baghdad[0]!.path.at(-1)!, baghdad[1]!.path.at(-1)!];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 300, `tall ${tall}: the two badges stay on one place ${JSON.stringify([a, b])}`);
    }
    // Gallipoli (10 Nov 2026): each commander's badge at his army's own place hid "ANZAC" and "OTTOMAN 19TH DIVISION";
    // the badges now stand beside the markers, each on its own army's outer side, on no marker at all.
    const armies = [{ x: 500, y: 600, label: "ANZAC", start: 30 }, { x: 600, y: 520, label: "Ottoman 19th Division", start: 60 }];
    const onArmies = badgesBesideArmies([{ label: "Sir Ian Hamilton", start: 30, path: [{ x: 500, y: 600 }] }, { label: "Mustafa Kemal", start: 60, path: [{ x: 600, y: 520 }] }, { label: "Far Away", start: 0, path: [{ x: 1500, y: 200 }] }, { label: "Marching", start: 0, path: [{ x: 1500, y: 900 }, { x: 1700, y: 900 }] }], armies, undefined, 1080);
    const armyBox = (a: (typeof armies)[number]) => ({ x0: a.x - Math.max(42, (a.label.length > 14 ? Math.ceil(a.label.length / 2) + 2 : a.label.length) * 10.5 + 14), x1: a.x + Math.max(42, (a.label.length > 14 ? Math.ceil(a.label.length / 2) + 2 : a.label.length) * 10.5 + 14), y0: a.y - 130, y1: a.y });
    const badgeBox = (b: { label: string; path: readonly { x: number; y: number }[] }) => ({ x0: b.path[0]!.x - ((b.label.length * 11.5 + 34) / 2 + 12), x1: b.path[0]!.x + ((b.label.length * 11.5 + 34) / 2 + 12), y0: b.path[0]!.y - 131, y1: b.path[0]!.y });
    const hit = (a: { x0: number; x1: number; y0: number; y1: number }, b: typeof a) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    for (const b of onArmies.slice(0, 2)) for (const a of armies) assert.ok(!hit(badgeBox(b), armyBox(a)), `${b.label} on ${a.label}: ${JSON.stringify(b.path)}`);
    assert.ok(!hit(badgeBox(onArmies[0]!), badgeBox(onArmies[1]!)), "the two commanders apart");
    assert.ok(onArmies[0]!.path[0]!.x < 500 && onArmies[1]!.path[0]!.x > 600, "each on his own army's outer side");
    assert.deepEqual(onArmies[2]!.path, [{ x: 1500, y: 200 }], "a badge on no marker stays");
    assert.deepEqual(onArmies[3]!.path, [{ x: 1500, y: 900 }, { x: 1700, y: 900 }], "a travelling badge keeps its route");
    assert.deepEqual(badgesBesideArmies([{ label: "Early", start: 0, end: 20, path: [{ x: 500, y: 600 }] }], armies, undefined, 1080)[0]!.path, [{ x: 500, y: 600 }], "gone before the army comes");
    // Zoomed in twice, the badge is half as big on the world: it moves half as far.
    const near = badgesBesideArmies([{ label: "Sir Ian Hamilton", start: 30, path: [{ x: 500, y: 600 }] }], [armies[0]!], [{ frame: 0, x: 500, y: 600, zoom: 2 }], 1080)[0]!.path[0]!;
    assert.ok(Math.abs(500 - near.x) < Math.abs(500 - onArmies[0]!.path[0]!.x) && Math.abs(500 - near.x) > 50, JSON.stringify(near));
    // Gallipoli's close map (10 Nov 2026): both fronts written on one diagonal, end to end — one single-file column. Each
    // turns round its middle to lie across the way to the enemy; length and middle kept.
    const kmOf = (p: readonly [number, number], q: readonly [number, number]) => Math.hypot((p[0] - q[0]) * Math.cos((40.28 * Math.PI) / 180), p[1] - q[1]);
    const ottoman: [number, number][] = [[26.28, 40.28], [26.29, 40.29]];
    const anzac: [number, number][] = [[26.27, 40.27], [26.28, 40.28]];
    const mid = (l: readonly (readonly [number, number])[]) => [(l[0]![0] + l[1]![0]) / 2, (l[0]![1] + l[1]![1]) / 2] as [number, number];
    const turned = faceEnemy(ottoman, mid(anzac));
    assert.ok(kmOf(mid(turned), mid(ottoman)) < 1e-9 && Math.abs(kmOf(turned[0]!, turned[1]!) / kmOf(ottoman[0]!, ottoman[1]!) - 1) < 1e-3, "middle and length kept");
    const dirOf = (l: readonly (readonly [number, number])[]) => [(l[1]![0] - l[0]![0]) * Math.cos((40.28 * Math.PI) / 180), l[1]![1] - l[0]![1]] as const;
    const toEnemy = [(mid(anzac)[0] - mid(ottoman)[0]) * Math.cos((40.28 * Math.PI) / 180), mid(anzac)[1] - mid(ottoman)[1]] as const;
    const across = (f: readonly [number, number] | readonly number[], e: readonly number[]) => Math.abs(f[0]! * e[0]! + f[1]! * e[1]!) / (Math.hypot(f[0]!, f[1]!) * Math.hypot(e[0]!, e[1]!));
    assert.ok(across(dirOf(turned), toEnemy) < 0.01, `across the way to the enemy: ${JSON.stringify(turned)}`);
    assert.ok(across(dirOf(faceEnemy(anzac, mid(ottoman))), dirOf(turned)) > 0.9999, "the two fronts face each other, parallel");
    // A front already across, or oblique enough to read as one (60°), stays as written.
    const oblique: [number, number][] = [[26.28, 40.28], [26.2675, 40.2845]];
    assert.deepEqual(faceEnemy(oblique, [26.27, 40.27]), oblique);
    // The clash: on top of the enemy, it lies along the charging front when one is given, else stays.
    const charge: [number, number][] = [[26.27005, 40.2804], [26.28307, 40.27271]];
    assert.deepEqual(faceEnemy(anzac, mid(charge)), anzac, "no enemy front given");
    assert.ok(across(dirOf(faceEnemy(anzac, mid(charge), charge)), dirOf(charge)) > 0.9999, "along the charge's line");
    assert.deepEqual(faceEnemy([[26.28, 40.28]], [26.27, 40.27]), [[26.28, 40.28]], "a one-point front has no direction");
    // Inland: a box in a big square of land asks no coast; one at the land's edge does.
    const land = [[[[10, 30], [40, 30], [40, 55], [10, 55], [10, 30]]]] as never;
    assert.equal(inland({ west: 20.9, east: 21.2, south: 42.6, north: 42.8 }, land), true);
    assert.equal(inland({ west: 39.9, east: 40.2, south: 42.6, north: 42.8 }, land), false);
    // A later atlas year on a story with a battle.
    const ep = { ...sampleEpisode(), donem: "1389" };
    const narrate = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    const later: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "m1", mekan: "Map: the Balkans", harita: { merkez: [22, 42], genislik_km: 1500, bolgeler: [{ ad: "Ottoman Empire", renk: "#3fae3a", tarihi: { ad: "Ottoman Empire", yil: 1400 }, satir: 0 }], kamera: [{ satir: 1, merkez: [21, 42.6], genislik_km: 900 }] }, satirlar: [narrate("Murad marches to Kosovo."), narrate("The armies are routed.")] };
    assert.ok(mapProblems({ ...ep, sahneler: [later] }).some((p) => p.includes("uses the atlas of 1400") && p.includes("use the atlas of 1300")));
    const drawn = { ...later, harita: { ...later.harita!, bolgeler: [...later.harita!.bolgeler!, { ad: "Serbia", renk: "#3a5eb3", noktalar: [[20, 42], [22, 42], [22, 44], [20, 44]] as [number, number][], satir: 0 }] } };
    assert.ok(!mapProblems({ ...ep, sahneler: [drawn] }).some((p) => p.includes("uses the atlas")), "the other side drawn as it was");
  });

  await scenario("O26 a failed likeness part goes back to the catalog item it replaced (Kosovo 1389: Murad I lost his white beard)", () => {
    const ep = sampleEpisode();
    const mehmed = ep.oyuncu_kadrosu.find((c) => c.id === "mehmed")!;
    const before: Episode = { ...ep, oyuncu_kadrosu: ep.oyuncu_kadrosu.map((c) => (c.id === "mehmed" ? { ...c, kostum: { ...c.kostum!, sakal: "sakal-beyaz", bas: "padisah-kavugu" } } : c)) };
    const ordered: Episode = { ...ep, oyuncu_kadrosu: ep.oyuncu_kadrosu.map((c) => (c.id === "mehmed" ? { ...c, kostum: { ...mehmed.kostum!, sakal: "yeni:Murad I's full white beard", bas: "yeni:Murad I's tall white turban", el_on: "yeni:Murad I's curved sword" } } : c)) };
    const made = new Map([["head:murad i's tall white turban", "murad-turban-abc123"]]);
    const k = applyParts(ordered, made, before).oyuncu_kadrosu.find((c) => c.id === "mehmed")!.kostum!;
    assert.equal(k.bas, "gardirop/murad-turban-abc123", "made: the new part");
    assert.equal(k.sakal, "sakal-beyaz", "failed: back to the catalog beard");
    assert.equal(k.el_on, undefined, "failed with nothing before: removed");
    assert.equal(applyParts(ordered, made).oyuncu_kadrosu.find((c) => c.id === "mehmed")!.kostum!.sakal, undefined, "without the script's costumes: removed as before");
    // Waterloo (6 Nov 2026): never another named person's face part — not kept, not given back after a failed order.
    const vuk = "vuk-brankovic-s-short-dark-brown-full-be-b780e6";
    const real = (k: Record<string, unknown>) => ep.oyuncu_kadrosu.map((c) => (c.id === "mehmed" ? { ...c, ad: "Blücher", portre: { wiki: "Gebhard Leberecht von Blücher" }, kostum: { ...mehmed.kostum!, ...k } } : c)) as Episode["oyuncu_kadrosu"];
    const blucher = (e: Episode) => e.oyuncu_kadrosu.find((c) => c.id === "mehmed")!.kostum!;
    assert.equal(blucher(applyParts({ ...ep, oyuncu_kadrosu: real({ sakal: "yeni:Blücher's white moustache" }) }, new Map(), { ...ep, oyuncu_kadrosu: real({ sakal: vuk }) })).sakal, undefined, "failed: Vuk's beard is not given back");
    assert.equal(blucher(applyParts({ ...ep, oyuncu_kadrosu: real({ sakal: `gardirop/${vuk}` }) }, new Map())).sakal, undefined, "kept from the script: removed");
    assert.equal(blucher(applyParts({ ...ep, oyuncu_kadrosu: real({ sakal: "gardirop/gebhard-leberecht-von-blucher-s-white-moustache-1a2b3c" }) }, new Map())).sakal, "gardirop/gebhard-leberecht-von-blucher-s-white-moustache-1a2b3c", "his own");
    assert.equal(blucher(applyParts({ ...ep, oyuncu_kadrosu: real({ biyik: "ottoman-1453/biyik-beyaz" }) }, new Map())).biyik, "ottoman-1453/biyik-beyaz", "a catalog part is anyone's");
    assert.equal(foreignFacePart("french-infantry-shako-hat-0418bb", ["Blücher"]), false, "no owner");
    assert.equal(blucher(applyParts({ ...ep, oyuncu_kadrosu: ep.oyuncu_kadrosu.map((c) => (c.id === "mehmed" ? { ...c, kostum: { ...mehmed.kostum!, sakal: vuk } } : c)) }, new Map())).sakal, vuk, "a character without a portrait keeps the writer's choice");
  });

  await scenario("O27 Kosovo 1389 review: the tent scene is drawn inside the tent, the side the narrator names is framed on a still close map", () => {
    const ep = sampleEpisode();
    const narrate = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    // "Murad's tent" written as the camp outside becomes the tent's inside; "the camp" stays the camp.
    const tent = normalizeDraft({ ...ep, sahneler: [{ ...ep.sahneler[0]!, mekan: "Murad's tent, midday", ortam: { zaman: "gun", manzara: "ordugah", uslup: "osmanli" } }, { ...ep.sahneler[0]!, id: "s2", mekan: "Ottoman camp after battle", ortam: { zaman: "aksam", manzara: "ordugah", uslup: "osmanli" } }] }, []);
    const scenes = (tent.value as Episode).sahneler;
    assert.deepEqual([scenes[0]!.ortam!.manzara, scenes[1]!.ortam!.manzara], ["cadir_ici", "ordugah"]);
    assert.equal(validateEpisode(tent.value).ok, true);
    // Named highlights: a line naming one side frames it; "both armies" frames neither; a writer's own highlights stay.
    assert.deepEqual([sideStem("Ottomans"), sideStem("Serbian Coalition"), sideStem("The Army of Hungary")], ["ottom", "serbi", "hunga"]);
    const units = (taraf: string) => ({ taraf, renk: "#3fae3a", amblem: "hilal" as const, sayi: 4, yerler: [{ satir: 0, cephe: [[21.03, 42.67], [21.07, 42.67]] as [number, number][] }] });
    const close: Episode["sahneler"][number] = { ...ep.sahneler[0]!, harita: { merkez: [21.05, 42.68], genislik_km: 20, birlikler: [units("Ottomans"), units("Serbian Coalition")] }, satirlar: [narrate("Both armies line up on the field."), narrate("Murad leads the Ottoman center."), narrate("Lazar commands the Serbian center."), narrate("Ottoman and Serbian horsemen clash.")] };
    assert.deepEqual(withNamedHighlights(close).harita!.birlikler!.map((u) => u.vurgu), [[1], [2]]);
    const own = { ...close, harita: { ...close.harita!, birlikler: [{ ...units("Ottomans"), vurgu: [3] }, units("Serbian Coalition")] } };
    assert.equal(withNamedHighlights(own), own, "the writer's highlights win");
    const wide = { ...close, harita: { ...close.harita!, genislik_km: 900 } };
    assert.equal(withNamedHighlights(wide), wide, "only on the close map");
  });

  await scenario("O28 the director's pass the owner asked the brains to do themselves (Kosovo 1389, directed by hand): badges with their naming line, a fallen ruler's X, a rout, a charge arrow for the subject only", () => {
    const ep = sampleEpisode();
    const cast = [...ep.oyuncu_kadrosu, { ...ep.oyuncu_kadrosu[1]!, id: "lazar", ad: "Prince Lazar", ses_id: "lazar" }];
    const narrate = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    const unit = (taraf: string, renk: string, yerler: SceneMap["birlikler"] extends readonly (infer U)[] | undefined ? U extends { yerler: infer Y } ? Y : never : never) => ({ taraf, renk, amblem: "kalkan" as const, sayi: 4, yerler });
    const battle: Episode["sahneler"][number] = {
      ...ep.sahneler[0]!,
      id: "y1",
      harita: {
        merkez: [21.05, 42.68],
        genislik_km: 16,
        rozetler: [{ karakter: "mehmed", konum: [21.05, 42.66] }, { karakter: "lazar", konum: [21.05, 42.70] }],
        birlikler: [
          unit("Serbian Coalition", "#3a5eb3", [{ satir: 0, cephe: [[21.03, 42.695], [21.07, 42.695]] }, { satir: 1, cephe: [[21.03, 42.677], [21.07, 42.677]], kayip: 1 }, { satir: 3, kume: [21.05, 42.72], kayip: 1 }]),
          unit("Ottomans", "#3fae3a", [{ satir: 0, cephe: [[21.03, 42.67], [21.07, 42.67]] }, { satir: 1, cephe: [[21.03, 42.67], [21.07, 42.67]], kayip: 1 }]),
        ],
      },
      satirlar: [narrate("The Serbian heavy cavalry charges into the Ottoman lines."), narrate("Mehmed holds the center."), narrate("Lazar fights on."), narrate("The Serbian coalition collapses and Lazar is killed.")],
    };
    const d = directBattleMaps({ ...ep, oyuncu_kadrosu: cast, sahneler: [battle] });
    const h = d.episode.sahneler[0]!.harita!;
    assert.deepEqual(h.rozetler!.map((r) => [r.karakter, r.satir, r.x_satir]), [["mehmed", 1, undefined], ["lazar", 2, 3]], "each appears with his naming line; Lazar falls on line 3");
    assert.deepEqual(h.birlikler![0]!.yerler.map((y) => y.bozgun), [undefined, undefined, true], "the Serbs rout as they run away on line 3");
    assert.deepEqual(h.oklar!.map((o) => [o.satir, o.renk]), [[0, "#3a5eb3"]], "one arrow, the subject's (not the Ottomans named after it)");
    assert.equal(validateEpisode(d.episode).ok, true, JSON.stringify(validateEpisode(d.episode).errors.slice(0, 2)));
    // What the writer gave stays.
    const given = { ...battle, harita: { ...battle.harita!, oklar: [{ noktalar: [[21.05, 42.7], [21.05, 42.68]] as [number, number][], satir: 0 }], rozetler: [{ karakter: "lazar", konum: [21.05, 42.7] as [number, number], satir: 0, x_satir: 2 }] } };
    const kept = directBattleMaps({ ...ep, oyuncu_kadrosu: cast, sahneler: [given] }).episode.sahneler[0]!.harita!;
    assert.deepEqual([kept.oklar!.length, kept.rozetler![0]!.x_satir], [1, 2]);
    // A wide map: the X only (badges keep their lines there).
    const wide = { ...battle, harita: { ...battle.harita!, genislik_km: 900, birlikler: undefined } };
    assert.deepEqual(directBattleMaps({ ...ep, oyuncu_kadrosu: cast, sahneler: [wide] }).episode.sahneler[0]!.harita!.rozetler!.map((r) => [r.satir, r.x_satir]), [[undefined, undefined], [undefined, 3]]);

    // The battle goes on on the next close map (Gaugamela Short, 27 Nov 2026: "Darius flees … the Persian line falls
    // apart" over an empty field): the empty close map takes the armies where they stood, the side told breaking routs.
    const after = { ...battle, id: "s-flee", harita: { merkez: [21.06, 42.69] as [number, number], genislik_km: 6, rozetler: [{ karakter: "mehmed", konum: [21.05, 42.66] as [number, number] }], kamera: [{ satir: 1, merkez: [21.06, 42.69] as [number, number], genislik_km: 2 }] }, satirlar: [narrate("Mehmed rides along the line."), narrate("The Serbian line falls apart."), narrate("Night falls.")] };
    const carried = directBattleMaps({ ...ep, oyuncu_kadrosu: cast, sahneler: [battle, after] });
    const ch = carried.episode.sahneler[1]!.harita!;
    assert.deepEqual([ch.birlikler!.length, ch.genislik_km, ch.merkez], [2, 16, [21.05, 42.68]], "both sides, on the earlier field");
    assert.deepEqual(ch.birlikler![0]!.yerler[0], { satir: 0, kume: [21.05, 42.72] }, "the Serbs where they ended the battle");
    assert.deepEqual(ch.birlikler!.map((u) => u.yerler.map((y) => [y.satir, y.bozgun ?? false])), [[[0, false], [1, true]], [[0, false], [1, false]]], "the Serbs rout on the line telling it, the Ottomans follow");
    assert.ok(formationLat(ch.birlikler![0]!.yerler[1]!) > 42.72, "away from the Ottomans (north)");
    assert.deepEqual(ch.kamera, [], "a 2 km camera key would show grass between the armies");
    assert.ok(carried.fixes.some((x) => x.startsWith("s-flee: yakın harita boştu")), carried.fixes.join(" | "));
    assert.equal(validateEpisode(carried.episode).ok, true, JSON.stringify(validateEpisode(carried.episode).errors.slice(0, 2)));
    // Told but not shown (owner, 27 Nov 2026: "anlatılanla senkronize"): the empty field telling a collapse is asked; once
    // the armies are carried and rout on that line, nothing is; a line telling only an intent never is.
    const raw = { ...ep, oyuncu_kadrosu: cast, sahneler: [battle, after] };
    assert.deepEqual(toldNotShown(raw).map((t) => [t.sahne, t.satir]), [["y1", 0], ["s-flee", 1]], "before the director's pass the charge has no arrow yet either");
    assert.deepEqual(toldNotShown(carried.episode), []);
    assert.ok(mapProblems(raw).some((p) => p.includes('scene "s-flee" line 1') && p.includes("TOLD BUT NOT SHOWN")));
    const intent = { ...after, satirlar: [narrate("Mehmed wants to attack the Serbian line."), narrate("Night falls.")] };
    assert.deepEqual(toldNotShown({ ...raw, sahneler: [battle, intent] }).filter((t) => t.sahne === "s-flee"), [], "a wish is no move");
    // Not carried: a scene with its own units, a wide map, a field far away.
    assert.equal(directBattleMaps({ ...ep, oyuncu_kadrosu: cast, sahneler: [battle, { ...after, harita: { ...after.harita, merkez: [23, 44] as [number, number] } }] }).episode.sahneler[1]!.harita!.birlikler, undefined, "another field");
    assert.equal(directBattleMaps({ ...ep, oyuncu_kadrosu: cast, sahneler: [battle, { ...after, harita: { ...after.harita, genislik_km: 900 } }] }).episode.sahneler[1]!.harita!.birlikler, undefined, "a wide map");
  });

  await scenario("O20 format after DFT Tarih: 25–45 minute episodes, a series whose next episode knows what was told, the series on the cover, the chapter card as a parchment that stays a little longer", async () => {
    const ep = sampleEpisode();
    assert.equal(validateEpisode({ ...ep, hedef_sure_sn: 1800 }).ok, true, "30 minutes");
    assert.equal(validateEpisode({ ...ep, hedef_sure_sn: 1801 }).ok, false, "no 45-minute episodes for now");
    assert.equal(validateEpisode({ ...ep, hedef_sure_sn: 90 }).ok, true, "a 90-second trial");
    assert.equal(validateEpisode({ ...ep, dizi: { ad: "Fatih", no: 6 } }).ok, true);
    assert.equal(validateEpisode({ ...ep, dizi: { ad: "Fatih", no: 0 } }).ok, false);
    // The series file: episodes in order, a remake replaces its own number, the brief has only the earlier ones.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "v3-dizi-"));
    try {
      const chapter = (metin: string): Episode["sahneler"][number] => ({ ...ep.sahneler[0]!, yazi_karti: [{ metin, alt_metin: "Chapter 1", stil: "bolum" }] });
      await recordEpisode(root, "Fatih", { no: 2, konu: "Rumelihisarı", baslik: "The Throat Cutter", ozet: episodeSummary({ konu: "Rumelihisarı", sahneler: [chapter("A fortress in 139 days"), chapter("The toll")] }) });
      await recordEpisode(root, "Fatih", { no: 1, konu: "The young sultan", baslik: "A Boy on the Throne", ozet: "first" });
      await recordEpisode(root, "Fatih", { no: 1, konu: "The young sultan", baslik: "A Boy on the Throne (remake)", ozet: "again" });
      const record = await loadSeries(root, "Fatih");
      assert.deepEqual(record.bolumler.map((b) => [b.no, b.baslik]), [[1, "A Boy on the Throne (remake)"], [2, "The Throat Cutter"]]);
      assert.equal(record.bolumler[1]!.ozet, "Rumelihisarı: A fortress in 139 days → The toll");
      const brief = seriesBrief(record, 3);
      assert.deepEqual([brief.no, brief.onceki.map((b) => b.no)], [3, [1, 2]]);
      assert.ok(seriesText(brief).includes('episode 3 of the series "Fatih"') && seriesText(brief).includes("The Throat Cutter") && seriesText(seriesBrief(record, 1)).includes("first episode"));
      assert.equal(seriesLabel({ ad: "Fatih", no: 6 }), "Fatih 06");
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
    // The cover carries the series; a chapter card holds 3 s.
    const withCard: Episode = { ...ep, dizi: { ad: "Fatih", no: 6 }, sahneler: [{ ...ep.sahneler[0]!, yazi_karti: [{ metin: "The Red Apple", alt_metin: "Chapter 3", stil: "bolum" }] }] };
    const tl = buildTimeline(withCard, [ep.sahneler[0]!.satirlar.map(() => fakeAudio(2.5))], { ...DEFAULT_TIMELINE, introS: 3.5 });
    const plan = buildRenderPlan({ episode: withCard, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], fps: 30, width: 1920, height: 1080, showCaptions: false });
    assert.equal(plan.shots[0]!.titleCards[0]!.subtext, "Fatih 06 · 1452");
    const card = plan.shots[1]!.titleCards.find((c) => c.style === "bolum")!;
    assert.equal(card.end - card.start, 90);
    // An order can be a series episode: the producer gets the flags.
    const cmd = productionCommand("R", { id: "x", konu: "Fall of Constantinople", donem: "1453", sure: "40dk", dil: "en", ton: "epik", kaynak: "owner", olusturuldu: "", durum: "bekliyor", dizi: { ad: "Fatih", no: 6 } }, "out", "openai");
    assert.deepEqual(cmd.args.slice(cmd.args.indexOf("--dizi"), cmd.args.indexOf("--dizi") + 4), ["--dizi", "Fatih", "--dizi-no", "6"]);
    // A retouch round resumes as a retouch round (Kosovo 1389: restarted under the cooler GPU rule).
    const retouch = productionCommand("R", { id: "x", konu: "k", donem: "1389", sure: "3dk", dil: "en", ton: "mizahi", kaynak: "owner", olusturuldu: "", durum: "bekliyor", devamAdimi: "gardirop", rotusTuru: 1 }, "out", "openai");
    assert.deepEqual(retouch.args.slice(-4), ["--from-step", "gardirop", "--rotus-turu", "1"]);
    assert.ok(!cmd.args.includes("--rotus-turu"), "no round, no flag");
  });

  await scenario("O9 vehicles on the map: a ship looks like its period's, only what the period had, routes and fire timed by their lines", () => {
    assert.deepEqual([shipLook(-480), shipLook(1453), shipLook(1571), shipLook(1805), shipLook(1916), shipLook(undefined)], ["kadirga", "kadirga", "kadirga", "yelkenli", "gemi", "gemi"]);
    const land = [[[[15, 35], [30, 35], [30, 45], [15, 45], [15, 35]]]];
    const map: SceneMap = {
      merkez: [22, 40],
      genislik_km: 1200,
      araclar: [
        { tur: "gemi", renk: "#c0392b", sayi: 9, konum: [20, 39], satir: 0, yol: [[22, 39.5]], yol_satir: 1, bitis_satir: 3 },
        { tur: "top", renk: "#c0392b", sayi: 2, konum: [21, 40], satir: 1, hedef: [22, 40], ates_satir: 2 },
      ],
    };
    const geo = buildGeoMap(map, { land, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, (i) => (i ?? 0) * 100, { year: 1453 });
    const [fleet, guns] = geo.vehicles!;
    assert.deepEqual([fleet!.kind, fleet!.count, fleet!.start, fleet!.moveStart, fleet!.end, fleet!.path.length], ["kadirga", 6, 0, 100, 300, 2], "1453's fleet is galleys, at most six drawn");
    assert.deepEqual([guns!.kind, guns!.start, guns!.fireStart, guns!.moveStart], ["top", 100, 200, undefined]);
    assert.ok(guns!.target!.x > guns!.path[0]!.x, "the target east of the guns");
    // Validation: a tank in 1453 is no history; the period's own vehicles pass.
    const ep = { ...sampleEpisode(), donem: "1453" };
    const withMap = (h: unknown, donem = "1453") => validateEpisode({ ...ep, donem, sahneler: [{ ...ep.sahneler[0]!, harita: h }] } as never);
    assert.equal(withMap(map).ok, false, "at most six travel together");
    const six: SceneMap = { ...map, araclar: map.araclar!.map((a) => ({ ...a, sayi: Math.min(6, a.sayi ?? 1) })) };
    assert.equal(withMap(six).ok, true, JSON.stringify(withMap(six).errors.slice(0, 2)));
    const tank = withMap({ ...map, araclar: [{ tur: "tank", renk: "#c0392b", konum: [21, 40], satir: 0 }] });
    assert.deepEqual(tank.errors.map((e) => e.code), ["HARITA_ARAC_DONEM"]);
    assert.equal(withMap({ ...map, araclar: [{ tur: "tank", renk: "#c0392b", konum: [21, 40], satir: 0 }] }, "1916–1918").ok, true, "tanks from the Somme on");
    assert.equal(withMap({ ...map, araclar: [{ tur: "top", renk: "#c0392b", konum: [21, 40], satir: 0 }] }, "MÖ 49").ok, false, "no cannon at the Rubicon");
    assert.equal(withMap({ ...map, araclar: [{ tur: "fil", renk: "#c0392b", konum: [21, 40], satir: 0 }] }, "MÖ 218").ok, true, "Hannibal's elephants");
    assert.equal(withMap({ ...map, araclar: [{ tur: "gemi", renk: "#c0392b", konum: [21, 40] }] }).ok, false, "a vehicle needs its line");
    assert.equal(withMap({ ...map, araclar: [{ tur: "araba", renk: "#c0392b", konum: [21, 40], satir: 0 }] }).ok, false, "a kind from the list");
    // Losses (the Belgrade trial: the broken flotilla): lost one by one at the tokens' pace, the group's last first.
    const sinking = buildGeoMap({ ...map, araclar: [{ tur: "gemi", renk: "#c0392b", sayi: 4, konum: [20, 39], satir: 0, kayip: 2, kayip_satir: 2 }, { tur: "top", renk: "#c0392b", sayi: 2, konum: [21, 40], satir: 0, kayip: 5, kayip_satir: 1 }] }, { land, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, (i) => (i ?? 0) * 100, { year: 1456 });
    assert.deepEqual([sinking.vehicles![0]!.lossStart, sinking.vehicles![0]!.losses], [200, [2.4, 3.4]]);
    assert.deepEqual(sinking.vehicles![1]!.losses, [2.4, 3.4], "no more lost than there are");
    assert.equal(withMap({ ...six, araclar: [{ tur: "gemi", renk: "#c0392b", konum: [21, 40], satir: 0, kayip: 1, kayip_satir: 0 }] }).ok, true);
    assert.equal(withMap({ ...six, araclar: [{ tur: "gemi", renk: "#c0392b", konum: [21, 40], satir: 0, kayip: 1 }] }).ok, false, "a loss needs its line");
  });

  await scenario("O9b a side's emblem only from the year it was borne (Cannae measurement, 9 Nov 2026: \"a religious cross on the map\" in 216 BC)", () => {
    const ep = sampleEpisode();
    const map = (amblem: string): SceneMap => ({ merkez: [22, 40], genislik_km: 1200, birlikler: [{ taraf: "Romans", renk: "#c0392b", amblem: amblem as never, sayi: 4, yerler: [{ satir: 0, kume: [20, 40] }] }] });
    const withMap = (amblem: string, donem: string) => validateEpisode({ ...ep, donem, sahneler: [{ ...ep.sahneler[0]!, harita: map(amblem) }] } as never);
    const cannae = withMap("hac", "216 BC");
    assert.deepEqual(cannae.errors.map((e) => e.code), ["HARITA_AMBLEM_DONEM"], JSON.stringify(cannae.errors.slice(0, 2)));
    assert.ok(cannae.errors[0]!.path.endsWith("birlikler[0].amblem") && cannae.errors[0]!.message.includes("312"), cannae.errors[0]!.message);
    assert.equal(withMap("hac", "MÖ 216").ok, false, "the Turkish BC form too");
    assert.equal(withMap("kartal", "216 BC").ok, true, "Rome's eagle at Cannae");
    assert.equal(withMap("hac", "312").ok, true, "Constantine's army at the Milvian Bridge");
    assert.equal(withMap("hac", "1389").ok, true, "a Christian side in 1389");
    assert.equal(withMap("orak_cekic", "1905").ok, false, "no hammer and sickle before the revolution");
    assert.equal(withMap("orak_cekic", "1941").ok, true);
    assert.equal(withMap("hac", "Antik çağ").ok, true, "a period without a year is not judged");
    // The writer is told before it picks one.
    assert.match(writingPrompt({ konu: "Cannae", donem: "216 BC", hedefSureSn: 180, ton: "epik", dil: "en" }, []), /no "hac" \(cross\) before 312 AD[\s\S]*no "orak_cekic" before 1917/);
  });

  await scenario("O7 the living map (owner, 22 Oct 2026): a conquest sweeps from where the army came, the old owner's name goes as the front passes, armies march, lines glow, the camera follows a march", () => {
    // Four provinces in a row from west to east (1° each, centres 20.5…23.5), all in the conquered land.
    const sq = (x: number, y: number, w: number) => [x, y, x + w, y, x + w, y + w, x, y + w];
    const unit = (name: string, x: number) => ({ name, rings: [sq(x, 2000, 50)], box: { west: x * ADMIN_QUANT_DEG, east: (x + 50) * ADMIN_QUANT_DEG, south: 40, north: 41 }, centre: [(x + 25) * ADMIN_QUANT_DEG, 40.5] as const });
    const units = [unit("p1", 1000), unit("p2", 1050), unit("p3", 1100), unit("p4", 1150)];
    const land = [[[[15, 35], [30, 35], [30, 45], [15, 45], [15, 35]]]];
    const all: [number, number][] = [[19.9, 39.9], [24.1, 39.9], [24.1, 41.1], [19.9, 41.1]];
    const map: SceneMap = {
      merkez: [22, 40.5],
      genislik_km: 1200,
      bolgeler: [
        { ad: "Senate", renk: "#3f6fb5", noktalar: all, etiket_konum: [23.5, 40.5], satir: 0 },
        { ad: "Caesar", renk: "#c0392b", noktalar: all, yayilma: { satir: 1, kaynak: [20, 40.5] } },
      ],
      ordular: [{ ad: "Caesar", konum: [20, 40.5], renk: "#c0392b", yol: [[22, 40.5], [24, 40.5]], yol_satir: 1 }],
      cizgiler: [{ ad: "Rubicon", noktalar: [[20.2, 40], [20.2, 41]], satir: 0 }],
    };
    const geo = buildGeoMap(map, { land, lakes: [], rivers: [], countries: new Map(), admin: units } as never, 1920, 1080, (i) => (i ?? 0) * 100, { relief: "bg/zemin.jpg" });
    const caesar = geo.territories.find((t) => t.spread)!;
    assert.equal(caesar.start, 100, "the sweep starts with its line");
    const delays = caesar.spread!.map((b) => b.delay);
    assert.equal(delays.length, 4, "one band per distance step here");
    assert.ok(delays[0] === 0 && delays[3] === 1 && delays.every((d, i) => i === 0 || d > delays[i - 1]!), `nearest province first, the farthest last: ${delays}`);
    assert.equal(caesar.sweepScale, undefined, "the march reaches past the last province: the front keeps the army's own pace");
    const shortMarch = buildGeoMap({ ...map, ordular: [{ ...map.ordular![0]!, yol: [[21, 40.5]] }] }, { land, lakes: [], rivers: [], countries: new Map(), admin: units } as never, 1920, 1080, (i) => (i ?? 0) * 100, { relief: "bg/zemin.jpg" });
    assert.equal(shortMarch.territories.find((t) => t.spread)!.sweepScale, 2.2, "land far beyond a short march falls after the army arrives (capped)");
    const senate = geo.territories.find((t) => t.label === "Senate")!;
    assert.deepEqual(senate.covered, { start: 100, delay: 1 }, "its name (in the easternmost province) goes when the front reaches it");
    assert.equal(geo.armies[0]!.path!.length, 3);
    assert.equal(geo.armies[0]!.moveStart, 100);
    assert.equal(geo.lines![0]!.label, "Rubicon");
    // A second region under a state's name (its conquest) carries no second name.
    const twice = buildGeoMap({ ...map, bolgeler: [{ ad: "Caesar", renk: "#c0392b", noktalar: all }, { ad: "Caesar", renk: "#c0392b", noktalar: [[25, 40], [26, 40], [26, 41]] }] }, { land, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, () => 0, { relief: "bg/zemin.jpg" });
    assert.deepEqual(twice.territories.filter((t) => t.label).map((t) => t.label), ["Caesar"]);
    // Validation of the new fields.
    const ep = sampleEpisode();
    const withMap = (h: unknown) => validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: h }] } as never);
    assert.equal(withMap(map).ok, true, JSON.stringify(withMap(map).errors.slice(0, 2)));
    assert.equal(withMap({ ...map, cizgiler: [{ ad: "x", noktalar: [[1, 1]] }] }).ok, false, "a line needs two points");
    assert.equal(withMap({ ...map, ordular: [{ ...map.ordular![0]!, yol_satir: 9 }] }).ok, false, "a march's line must exist");
    assert.equal(withMap({ ...map, bolgeler: [{ ...map.bolgeler![1]!, yayilma: { kaynak: [20, 40.5] } }] }).ok, false, "a sweep needs its line");
    // The camera: Pompey's flight far from where it looks is followed; a march already in view is not.
    const pompey: SceneMap = { merkez: [13.4, 43.6], genislik_km: 545, kamera: [{ satir: 0, merkez: [13.4, 43.6], genislik_km: 545 }], rozetler: [{ karakter: "pompey", konum: [12.5, 41.9], yol: [[17.94, 40.63]], yol_satir: 1 }] };
    const followed = zoomOnShortRoutes(pompey);
    assert.equal(followed.zoomed, 1);
    assert.equal(followed.map.kamera![1]!.satir, 1);
    const inView: SceneMap = { merkez: [12.5, 43], genislik_km: 1300, ordular: [{ ad: "a", konum: [9.2, 44.5], renk: "#c0392b", yol: [[15.8, 41.4]], yol_satir: 0 }] };
    assert.equal(zoomOnShortRoutes(inView).zoomed, 0, "a ~620 km march across the middle of a 1300 km map is seen as it is");
    const small: SceneMap = { ...inView, ordular: [{ ad: "a", konum: [12.2, 44.4], renk: "#c0392b", yol: [[13.84, 42.12]], yol_satir: 0 }] };
    assert.equal(zoomOnShortRoutes(small).zoomed, 1, "a 300 km march on a 1300 km map: the camera moves in to follow it");
  });

  await scenario("O5 places checked against Wikipedia, maps across the Pacific, a city named by its battle once", async () => {
    // A far-off city moves to Wikipedia's place and takes the badge and route points on it along; a near one stays;
    // a failed lookup is reported, never taken for confirmed.
    const wiki: Record<string, { title: string; lon: number; lat: number }[]> = {
      Persepolis: [{ title: "Persepolis", lon: 52.89, lat: 29.935 }],
      Athens: [{ title: "Athens", lon: 23.727, lat: 37.984 }, { title: "Athens, Georgia", lon: -83.38, lat: 33.95 }],
      "Battle of Thermopylae": [{ title: "Battle of Thermopylae", lon: 22.536, lat: 38.796 }],
    };
    const lookup = async (q: string) => {
      if (q === "Sardis") throw new Error("offline");
      return wiki[q] ?? [];
    };
    const map: SceneMap = {
      merkez: [38, 35], genislik_km: 4000,
      sehirler: [{ ad: "Persepolis", konum: [45, 35] }, { ad: "Athens", konum: [23.75, 38.0] }, { ad: "Sardis", konum: [28.04, 38.49] }],
      savaslar: [{ ad: "Thermopylae 480 BC", konum: [24.5, 40.2] }],
      rozetler: [{ karakter: "xerxes", konum: [45, 35], yol: [[40, 37], [45, 35]] }],
    };
    const r = await checkMapPlaces("s1", map, lookup);
    assert.deepEqual(r.fixes.map((x) => [x.ad, x.to, x.kaynak]), [["Persepolis", [52.89, 29.935], "Wikipedia: Persepolis"], ["Thermopylae 480 BC", [22.536, 38.796], "Wikipedia: Battle of Thermopylae"]]);
    assert.deepEqual(r.map.sehirler!.find((c) => c.ad === "Athens")!.konum, [23.75, 38.0], "Athens was right (and never Athens, Georgia)");
    assert.deepEqual(r.map.rozetler![0]!.konum, [52.89, 29.935], "the badge on the old spot moved with the city");
    assert.deepEqual(r.map.rozetler![0]!.yol, [[40, 37], [52.89, 29.935]]);
    assert.deepEqual(r.unchecked, ["Sardis"]);
    assert.ok(distanceKm([28.98, 41.01], [29.06, 40.19]) > 80 && distanceKm([28.98, 41.01], [29.06, 40.19]) < 100, "Istanbul–Bursa ~91 km");
    assert.equal(decidePlace("Tokyo", [139.7, 35.7], [{ title: "Tokyo", lon: 139.69, lat: 35.69 }]), undefined, "within 40 km: kept");
    // Japan to Hawaii: the camera crosses the Pacific (Hawaii at 202°), not the world; the world runs past 180°.
    const pacific: SceneMap = { merkez: [172, 31], genislik_km: 8500, kamera: [{ satir: 0, merkez: [140, 37], genislik_km: 3200 }, { satir: 1, merkez: [-157.9, 21.6], genislik_km: 2000 }] };
    const world = mapWorld(pacific, 1920, 1080);
    assert.ok(world.bounds.west < 140 && world.bounds.east > 202 && world.bounds.east - world.bounds.west < 120, JSON.stringify(world.bounds));
    assert.equal(shiftFor({ lon0: 172 }, -157.9), 360);
    assert.equal(shiftFor({ lon0: 20 }, 28), 0, "a map away from 180° never shifts");
    const sea = [[[[100, 0], [180, 0], [180, 60], [100, 60], [100, 0]]], [[[-180, 0], [-120, 0], [-120, 60], [-180, 60], [-180, 0]]]];
    const geo = buildGeoMap({ ...pacific, sehirler: [{ ad: "Tokyo", konum: [139.69, 35.69] }, { ad: "Pearl Harbor", konum: [-157.95, 21.35] }], savaslar: [{ ad: "Pearl Harbor", konum: [-157.95, 21.35] }] }, { land: sea, lakes: [], rivers: [], countries: new Map() } as never, 1920, 1080, () => 0);
    assert.deepEqual(geo.cities.map((c) => c.label), ["Tokyo"], "Pearl Harbor is written once, by its battle");
    assert.ok(geo.battles![0]!.x > geo.cities[0]!.x, "Hawaii is drawn east of Tokyo across the Pacific");
    assert.ok((geo.land.match(/M/g) ?? []).length === 2 && !geo.land.includes("NaN"));
  });

  await scenario("P draft normaliser: narrator never visible, English garment names, made-up parts become orders", () => {
    const ep = sampleEpisode();
    const draft = JSON.parse(JSON.stringify(ep)) as { oyuncu_kadrosu: Record<string, unknown>[]; sahneler: Record<string, unknown>[] };
    draft.oyuncu_kadrosu[0] = { ...draft.oyuncu_kadrosu[0], gorunur: true, kostum: { giysi: "tunic" } };
    (draft.oyuncu_kadrosu[1]!.kostum as Record<string, unknown>).giysi = "Military Uniform";
    (draft.oyuncu_kadrosu[1]!.kostum as Record<string, unknown>).sakal = "sakal-koyu";
    (draft.oyuncu_kadrosu[2]!.kostum as Record<string, unknown>).bas = "none";
    (draft.oyuncu_kadrosu[2]!.kostum as Record<string, unknown>).el_on = "legionary-shield";
    draft.sahneler[0] = { ...draft.sahneler[0], sahne_duzeni: [{ karakter: "anlatici", x: 0.5 }, { karakter: "mehmed", x: 0.3 }] };
    const catalog = [{ pack: "ottoman-1453", title: "o", items: { head: ["padisah-kavugu"], beard: ["sakal-beyaz"] } }, { pack: "byzantine-1453", title: "b", items: { beard: ["sakal-koyu"] } }];
    const { value, fixes } = normalizeDraft(draft, catalog);
    const v = value as Episode;
    assert.equal(v.oyuncu_kadrosu[0]!.gorunur, false);
    assert.equal(v.oyuncu_kadrosu[0]!.kostum, undefined);
    assert.equal(v.oyuncu_kadrosu[1]!.kostum!.giysi, "uniforma");
    assert.equal(v.oyuncu_kadrosu[1]!.kostum!.sakal, "byzantine-1453/sakal-koyu");
    assert.equal(v.oyuncu_kadrosu[2]!.kostum!.bas, undefined);
    assert.equal(v.oyuncu_kadrosu[2]!.kostum!.el_on, "yeni:legionary shield");
    assert.deepEqual(v.sahneler[0]!.sahne_duzeni!.map((b) => b.karakter), ["mehmed"]);
    assert.ok(fixes.length >= 6);
    assert.equal(validateEpisode(value).ok, true, JSON.stringify(validateEpisode(value).errors.slice(0, 3)));
  });

  await scenario("P2 draft normaliser: emotions and gestures outside the rig's lists (the Rubicon's dropped length rounds) map to the nearest, never fail the script", () => {
    const ep = sampleEpisode();
    const draft = JSON.parse(JSON.stringify(ep)) as { sahneler: { satirlar: Record<string, unknown>[] }[] };
    const lines = draft.sahneler[0]!.satirlar;
    Object.assign(lines[0]!, { duygu: "amused", jest: "shrug" });
    Object.assign(lines[1]!, { duygu: "şaşkın", jest: "facepalm" });
    if (lines[2]) Object.assign(lines[2], { duygu: "wistful", jest: "dramatic flourish" });
    const { value, fixes } = normalizeDraft(draft, []);
    const v = value as Episode;
    assert.deepEqual([v.sahneler[0]!.satirlar[0]!.duygu, v.sahneler[0]!.satirlar[0]!.jest], ["mutlu", "omuz_silk"]);
    assert.deepEqual([v.sahneler[0]!.satirlar[1]!.duygu, v.sahneler[0]!.satirlar[1]!.jest], ["saskin", "yuz_avucla"]);
    if (lines[2]) assert.deepEqual([v.sahneler[0]!.satirlar[2]!.duygu, v.sahneler[0]!.satirlar[2]!.jest], ["notr", undefined], "unknown: neutral, gesture left out");
    assert.ok(fixes.some((f) => f.includes('"amused" → mutlu')));
    assert.equal(validateEpisode(value).ok, true, JSON.stringify(validateEpisode(value).errors.slice(0, 3)));
    const clean = normalizeDraft(JSON.parse(JSON.stringify(ep)), []);
    assert.ok(!clean.fixes.some((f) => /duygu|jest|sfx/.test(f)), "valid values are left alone");
    // Sound effects too (the Caesar remake lost all three length rounds over seven names outside the library).
    const sounds = JSON.parse(JSON.stringify(ep)) as { sahneler: { satirlar: Record<string, unknown>[] }[] };
    sounds.sahneler[0]!.satirlar.forEach((l, i) => Object.assign(l, { sfx: ["coins_jingle", "crowd laugh", "dice roll", "mystic hum"][i] }));
    const heard = (normalizeDraft(sounds, []).value as Episode).sahneler[0]!.satirlar.map((l) => l.sfx);
    assert.deepEqual(heard, ["para", "kalabalik", "para", undefined]);
    // A close map's building kinds (the first Zanzibar Short lost its draft over one): by their near word, else left out.
    const zanzibar = { merkez: [39.19, -6.16], genislik_km: 2, yapilar: [{ tur: "Sultan's palace", konum: [39.19, -6.16], satir: 0 }, { tur: "lighthouse", konum: [39.18, -6.16], satir: 0 }, { tur: "warship", konum: [39.18, -6.15], satir: 0 }, { tur: "kale", konum: [39.2, -6.16], satir: 0 }] };
    const built = normalizeDraft({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: zanzibar }] }, []);
    const kinds = (built.value as Episode).sahneler[0]!.harita!.yapilar!.map((y) => y.tur);
    assert.deepEqual(kinds, ["saray", "kule", "kale"], "palace → saray, lighthouse → kule, an unknown kind left out, a valid one kept");
    assert.ok(built.fixes.some((f) => f.includes('"warship" → silindi')));
    assert.ok(validateEpisode(built.value).errors.every((e) => !e.path.includes("yapilar")), JSON.stringify(validateEpisode(built.value).errors.filter((e) => e.path.includes("yapilar"))));
  });

  await scenario("P3 costume review: the historian reads colours by name; a part set to null, or a hat left out when hair is given, is removed (the Rubicon's legionary and Cicero)", async () => {
    assert.equal(colourName("#7a64b8"), "purple", "the 13th Legionary's tunic");
    assert.equal(colourName("#b22222"), "red");
    assert.equal(colourName("#e8b23a"), "yellow/gold");
    assert.equal(colourName("#e8e8e8"), "white");
    assert.equal(colourName("#22406a"), "dark blue");
    assert.equal(colourName("purple"), "purple", "not a hex code: as it is");
    const ep = sampleEpisode();
    const prompts: string[] = [];
    const answer = JSON.stringify({
      sorunlar: [{ kim: "mehmed", sorun: "x" }, { kim: "halil", sorun: "y" }],
      duzeltmeler: [
        { kim: "mehmed", kostum: { ...castBase.kostum, renkler: { ...castBase.kostum.renkler, ana: "#b22222" }, bas: null } },
        { kim: "halil", kostum: { sac: { stil: "kisa", renk: "#333333" } } },
      ],
    });
    const model: AIProvider = {
      generate: async (p: string) => {
        prompts.push(p);
        return { content: answer, finishReason: "stop", refused: false, complete: true, truncated: false };
      },
    };
    const reviewed = await reviewCostumes(ep, [], { cacheDir: "", judge: model, budget: new V3Budget({ providers: { ollama: model } }), critic: { provider: "ollama" }, council: new CouncilLog(), log: () => {} });
    assert.match(prompts[0]!, /mehmed: ana #b3263a = red, ikincil #e8b23a = yellow\/gold/);
    assert.match(prompts[0]!, /purple was for emperors/);
    const [mehmed, halil] = [reviewed.oyuncu_kadrosu[1]!, reviewed.oyuncu_kadrosu[2]!];
    assert.equal(mehmed.kostum!.bas, undefined, '"bas": null removes the hat (it used to break the episode and the fix was dropped)');
    assert.equal(mehmed.kostum!.renkler.ana, "#b22222");
    assert.equal(halil.kostum!.bas, undefined, "hair given without a hat: the hat goes");
    assert.equal(halil.kostum!.sakal, "sakal-beyaz", "a part the correction does not name stays");
    assert.equal(validateEpisode(reviewed).ok, true);
  });

  await scenario("P3c the costume review knows the age of uniforms and reads the costume lessons (Gallipoli, 10 Nov 2026: armour and a zağanos helmet for a 1915 commander)", async () => {
    const prompts: string[] = [];
    const model: AIProvider = {
      generate: async (p: string) => {
        prompts.push(p);
        return { content: JSON.stringify({ sorunlar: [], duzeltmeler: [] }), finishReason: "stop", refused: false, complete: true, truncated: false };
      },
    };
    const deps = { cacheDir: "", judge: model, budget: new V3Budget({ providers: { ollama: model } }), critic: { provider: "ollama" as const }, council: new CouncilLog(), log: () => {} };
    const ep = { ...sampleEpisode(), donem: "1915" };
    await reviewCostumes(ep, [], deps, ["Ottoman soldiers in 1915 wore the cloth kabalak; no steel helmet."]);
    assert.match(prompts[0]!, /in the ages of armour \(antiquity to the 17th century\)/);
    assert.match(prompts[0]!, /From the 18th century on, officers and soldiers wear their army's uniform of that very year/);
    assert.match(prompts[0]!, /adopted only after 1915/);
    assert.match(prompts[0]!, /LESSONS FROM EARLIER VIDEOS[\s\S]*cloth kabalak; no steel helmet/);
    assert.match(prompts[0]!, /never his toga/, "the Cannae rule stays for the ages of armour");
    await reviewCostumes(ep, [], deps);
    assert.ok(!/LESSONS FROM EARLIER VIDEOS/.test(prompts[1]!), "no lessons: no empty block");
  });

  await scenario("P3d the part historian and the chief read the costume lessons the illustrator gets (Gallipoli: M1916 Stahlhelm asked for 1915, the portrait's black kalpak sent back as brown)", async () => {
    const prompts: string[] = [];
    let answer = JSON.stringify({ onem: "buyuk", sorunlar: ["should be a German M1916 Stahlhelm"] });
    const model: AIProvider = {
      generate: async (p: string) => {
        prompts.push(p);
        return { content: answer, finishReason: "stop", refused: false, complete: true, truncated: false };
      },
    };
    const deps = { cacheDir: "", judge: model, budget: new V3Budget({ providers: { ollama: model } }), critic: { provider: "ollama" as const }, council: new CouncilLog(), log: () => {} };
    const order = { slot: "head" as const, tarif: "Ottoman WWI kabalak cloth helmet" };
    const lessons = ["No steel helmet in 1915 (the M1916 Stahlhelm came 1916-18)."];
    const h = await historianOnPart(order, "1915", "a rounded khaki cloth helmet", undefined, deps, lessons);
    assert.equal(h.onem, "buyuk");
    assert.match(prompts[0]!, /LESSONS FROM EARLIER VIDEOS[\s\S]*M1916 Stahlhelm came 1916-18/);
    assert.match(prompts[0]!, /they win over your own memory/);
    answer = JSON.stringify({ karar: "kabul", talimat: "" });
    await chiefOnPart(order, 1, false, 9, h, deps, lessons);
    assert.match(prompts[1]!, /M1916 Stahlhelm came 1916-18/);
    assert.match(prompts[1]!, /a historian's note that goes against a lesson is ignored/);
    await historianOnPart(order, "1915", "x", undefined, deps);
    assert.ok(!/LESSONS FROM EARLIER VIDEOS/.test(prompts[2]!), "without lessons the prompt is as before");
    assert.equal(lessonBlock([]), "");
  });

  await scenario("P3b a pack name's typo and a bare library part (Cannae Short, 9 Nov 2026: \"gardirob\", the render stopped on its pack.json)", () => {
    const catalog = [{ pack: "ottoman-1453", title: "o", items: { head: ["padisah-kavugu"] } }, { pack: "gardirop", title: "g", items: { head: ["roman-legionary-helmet-with-a-red-crest-b64362"] } }];
    const ep = sampleEpisode();
    const draft = JSON.parse(JSON.stringify(ep)) as { oyuncu_kadrosu: Record<string, unknown>[]; sahneler: Record<string, unknown>[] };
    draft.oyuncu_kadrosu[1]!.kostum_paketi = "gardirob";
    draft.sahneler[0] = { ...draft.sahneler[0], kalabalik: [{ ad: "Army", kostum_paketi: "gardirob", kostum: { giysi: "zirh", renkler: { ana: "#8b0000", ikincil: "#333333", ic: "#cccccc", sus: "#e8b23a" }, bas: "roman-legionary-helmet-with-a-red-crest-b64362", ayakkabi: "kahve-mest" } }] };
    const { value, fixes } = normalizeDraft(draft, catalog);
    const v = value as Episode;
    assert.equal(v.oyuncu_kadrosu[1]!.kostum_paketi, "gardirop");
    assert.equal(v.sahneler[0]!.kalabalik![0]!.kostum_paketi, "gardirop");
    assert.ok(fixes.some((f) => f.includes('"gardirob" katalogda yok → gardirop')), fixes.join(" | "));
    const far = JSON.parse(JSON.stringify(ep)) as { oyuncu_kadrosu: Record<string, unknown>[] };
    far.oyuncu_kadrosu[1]!.kostum_paketi = "roman-army";
    assert.equal((normalizeDraft(far, catalog).value as Episode).oyuncu_kadrosu[1]!.kostum_paketi, "ottoman-1453", "nothing near: the first pack");
    // The historian's correction with a bare id of another pack gets the pack; an id no pack has keeps the old part.
    assert.deepEqual(qualifyParts({ giysi: "zirh", bas: "roman-legionary-helmet-with-a-red-crest-b64362" }, "ottoman-1453", catalog), { giysi: "zirh", bas: "gardirop/roman-legionary-helmet-with-a-red-crest-b64362" });
    assert.deepEqual(qualifyParts({ bas: "padisah-kavugu", sakal: "made-up-beard", el_on: "yeni:a spear" }, "ottoman-1453", catalog), { bas: "padisah-kavugu", el_on: "yeni:a spear" });
  });

  await scenario("Q opening cover and closing subscribe card: everything shifts by the cover, the title shows on it, the last seconds carry the card", () => {
    const ep = sampleEpisode();
    const audio = [[fakeAudio(2.4), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]];
    const plain = buildTimeline(ep, audio);
    const tl = buildTimeline(ep, audio, { sceneLead: 0.3, sceneTail: 0.45, replyGap: 0.28, sameSpeakerGap: 0.16, introS: 3.5 });
    assert.equal(tl.intro, 3.5);
    assert.ok(Math.abs(tl.lines[0]!.start - (plain.lines[0]!.start + 3.5)) < 1e-9 && Math.abs(tl.duration - (plain.duration + 3.5)) < 1e-9);
    const plan = buildRenderPlan({ episode: ep, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], inserts: [{ src: "bg/donem.jpg" }], language: "en", fps: 30, width: 1920, height: 1080, showCaptions: false });
    const [cover, scene] = plan.shots;
    assert.deepEqual([cover!.id, cover!.start, cover!.duration, cover!.background.src], ["kapak", 0, 105, "bg/donem.jpg"]);
    assert.deepEqual(cover!.titleCards.map((c) => [c.style, c.text, c.subtext]), [["kapak", "Test", "1452"]]);
    assert.equal(scene!.start, 105, "ilk sahne kapaktan sonra başlar");
    const card = scene!.titleCards.find((c) => c.style === "abone")!;
    assert.deepEqual([card.text, card.end, card.end - card.start], ["SUBSCRIBE", scene!.duration, Math.min(scene!.duration, 150)]);
    const noCover = buildRenderPlan({ episode: ep, timeline: plain, cast: [], accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], fps: 30, width: 1920, height: 1080, showCaptions: false });
    assert.equal(noCover.shots[0]!.id, ep.sahneler[0]!.id, "kapak yoksa ilk çekim sahnedir");
    assert.equal(noCover.shots[0]!.titleCards.find((c) => c.style === "abone")!.text, "ABONE OL");
  });

  await scenario("R map readability (owner review of the Rubicon map): no name twice, no army on a city, a lone character off the names", () => {
    const base = { land: "", lakes: "", rivers: "", territories: [], cities: [{ x: 960, y: 300, label: "Ariminum" }, { x: 960, y: 900, label: "Rome" }] };
    const m = declutterMap({ ...base, armies: [{ x: 961, y: 302, label: "Caesar", color: "#b8283a", start: 0 }], arrows: [{ points: [{ x: 900, y: 320 }, { x: 960, y: 900 }], color: "#b8283a", label: "CAESAR ", start: 0 }, { points: [{ x: 0, y: 0 }, { x: 5, y: 5 }], color: "#000000", label: "Pompey", start: 0 }] }, 1080);
    assert.equal(m.arrows[0]!.label, undefined, "the arrow repeats the army's name: its label goes");
    assert.equal(m.arrows[1]!.label, "Pompey", "a different name stays");
    assert.ok(m.armies[0]!.x < 960 - 60 && m.armies[0]!.y === 300, `the army moves left of the city, whose name is on its right: ${JSON.stringify(m.armies[0])}`);
    const edge = declutterMap({ ...base, cities: [{ x: 40, y: 500, label: "Brundisium" }], armies: [{ x: 40, y: 500, label: "Pompey", color: "#2f6fb0", start: 0 }], arrows: [] }, 1080);
    assert.ok(edge.armies[0]!.x === 40 && edge.armies[0]!.y < 500, "no room on the left: the army goes above");
    const far = declutterMap({ ...base, armies: [{ x: 300, y: 300, label: "Caesar", color: "#b8283a", start: 0 }], arrows: [] }, 1080);
    assert.deepEqual(far.armies[0], { x: 300, y: 300, label: "Caesar", color: "#b8283a", start: 0 }, "an army away from cities stays");
    // The Rubicon map: Rome low in the middle of the frame; the lone character moves aside.
    assert.notEqual(mapStageX({ ...base, cities: [{ x: 960, y: 900, label: "Rome" }], armies: [], arrows: [] }, 1920, 1080), 0.5);
    assert.equal(mapStageX({ ...base, cities: [{ x: 960, y: 200, label: "Rome" }], armies: [], arrows: [] }, 1920, 1080), 0.5, "names high in the frame: the middle stays");
    const ep = sampleEpisode();
    const mapScene: Episode = { ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: { merkez: [12.5, 43], genislik_km: 700, sehirler: [{ ad: "Rome", konum: [12.5, 42.2] }] }, satirlar: [ep.sahneler[0]!.satirlar[0]!, ep.sahneler[0]!.satirlar[1]!] }] };
    const square = [[[5, 35], [20, 35], [20, 50], [5, 50], [5, 35]] as const] as const;
    const data = { land: [square], lakes: [], rivers: [], countries: new Map() };
    const tl = buildTimeline(mapScene, [[fakeAudio(2), fakeAudio(1.5)]]);
    const plan = buildRenderPlan({ episode: mapScene, timeline: tl, cast: toRenderCast(mapScene.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }], mapData: data as never, fps: 30, width: 1920, height: 1080, showCaptions: false });
    const mehmed = plan.shots[0]!.performers.find((p) => p.castId === "mehmed")!;
    assert.notEqual(mehmed.x, 0.5, "the lone speaker on the map does not stand on Rome");
  });

  await scenario("R2 a lone character over a map points at each loss and each shot when it happens", () => {
    const ep = sampleEpisode();
    const harita = { merkez: [12.5, 43], genislik_km: 700, sehirler: [{ ad: "Rome", konum: [12.5, 42.2] }], araclar: [{ tur: "gemi", renk: "#c0392b", sayi: 2, konum: [8, 38], satir: 0, kayip: 1, kayip_satir: 1 }] };
    const mapScene: Episode = { ...ep, sahneler: [{ ...ep.sahneler[0]!, harita, satirlar: [ep.sahneler[0]!.satirlar[0]!, { ...ep.sahneler[0]!.satirlar[1]!, metin: "The ships went down.", jest: undefined, hedef: undefined }] } as never] };
    const square = [[[5, 35], [20, 35], [20, 50], [5, 50], [5, 35]] as const] as const;
    const data = { land: [square], lakes: [], rivers: [], countries: new Map() };
    const tl = buildTimeline(mapScene, [[fakeAudio(2), fakeAudio(3)]]);
    const plan = buildRenderPlan({ episode: mapScene, timeline: tl, cast: toRenderCast(mapScene.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }], mapData: data as never, fps: 30, width: 1920, height: 1080, showCaptions: false });
    const shot = plan.shots[0]!;
    const lossAt = shot.geoMap!.vehicles![0]!.lossStart!;
    assert.ok(lossAt !== undefined, "the map has a loss");
    assert.equal(shot.performers.length, 1, "one character on the map");
    const lone = shot.performers[0]!;
    const g = lone.gestures.find((x) => x.gesture === "isaret_et" && x.start === lossAt);
    assert.ok(g, `the lone character points at the loss at frame ${lossAt}: ${JSON.stringify(lone.gestures)}`);
    assert.ok(g!.toward === "left" || g!.toward === "right");
    assert.ok(lone.faces.some((x) => x.start === lossAt && x.emotion === "saskin"), "and is startled");
    assert.ok((lone.turns ?? []).some((t) => t.frame === lossAt), "and turns to it");
  });

  await scenario("S an empty narrated scene gets the lead as a silent actor, who acts the narration out; the QC measures empty stretches", () => {
    const ep = sampleEpisode();
    const outro = { ...ep.sahneler[0]!, id: "kapanis", satirlar: [{ karakter: "anlatici", metin: "Ve böylece her şey değişti.", duygu: "uzgun" as const, kaynak: ["tdv-rumeli"] }, { karakter: "anlatici", metin: "Abone olmayı unutmayın, bir dahaki sefere görüşürüz!", duygu: "mutlu" as const, kurgu: true }] };
    const withOutro: Episode = { ...ep, sahneler: [ep.sahneler[0]!, outro] };
    const { episode: staged, fixes } = stageEmptyScenes(withOutro);
    assert.deepEqual(staged.sahneler[1]!.sahne_duzeni, [{ karakter: "mehmed", x: 0.5 }], "the lead (most lines) stands in");
    assert.equal(fixes.length, 1);
    assert.equal(staged.sahneler[0], withOutro.sahneler[0], "a scene with someone on stage is untouched");
    assert.equal(stageEmptyScenes(staged).fixes.length, 0, "a second pass changes nothing");
    assert.ok(validateEpisode(staged).ok, JSON.stringify(validateEpisode(staged).errors));
    for (const keep of [{ harita: { merkez: [12, 43] as [number, number], genislik_km: 500 } }, { kalabalik: [{ ad: "halk", kostum_paketi: "ottoman-1453", kostum: castBase.kostum, sayi: 6, duzen: "sira" as const }] }]) {
      assert.equal(stageEmptyScenes({ ...withOutro, sahneler: [ep.sahneler[0]!, { ...outro, ...keep }] }).fixes.length, 0, "maps and crowd scenes are left alone");
    }
    const tl = buildTimeline(staged, [[fakeAudio(2.4), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)], [fakeAudio(2.5), fakeAudio(3)]]);
    const input = { timeline: tl, cast: toRenderCast(staged.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" as const }, { src: "bg/b.png", kind: "set" as const }], inserts: [undefined, { src: "bg/donem.jpg" }], fps: 30, width: 1920, height: 1080, showCaptions: false };
    const plan = buildRenderPlan({ ...input, episode: staged });
    const shot = plan.shots[1]!;
    const lead = shot.performers.find((p) => p.castId === "mehmed")!;
    assert.ok(lead, "the lead is on stage in the outro");
    assert.deepEqual(lead.gestures.map((g) => g.gesture), ["isaret_et", "el_salla"], "a gesture on the longer line, a wave on the episode's last");
    assert.ok(lead.faces.some((x) => x.emotion === "uzgun") && lead.faces.some((x) => x.emotion === "mutlu"), "faces follow the narration");
    assert.ok(shot.inserts!.length === 1 && shot.inserts![0]!.end - shot.inserts![0]!.start <= Math.round(MAX_INSERT_S * 30), "the period picture is a short cutaway");
    assert.ok(longestEmptyStretch(plan) <= MAX_INSERT_S + 0.01, `${longestEmptyStretch(plan)}`);
    // Before the fix: the outro was one picture with nobody, the whole scene long.
    const before = buildRenderPlan({ ...input, episode: withOutro, backgrounds: [{ src: "bg/a.png", kind: "set" }, { src: "bg/donem.jpg", kind: "archival" }], inserts: [undefined, undefined] });
    assert.ok(Math.abs(longestEmptyStretch(before) - before.shots[1]!.duration / 30) < 0.01, "an empty shot counts whole");
    assert.equal(before.shots[0]!.performers.length > 0 && before.shots[1]!.performers.length, 0);
    // The scene where someone speaks keeps its own acting.
    assert.ok(!plan.shots[0]!.performers.some((p) => p.gestures.some((g) => g.gesture === "el_salla")));
  });

  await scenario("O6b the 1914 atlas gave Eastern Thrace to Bulgaria (Gallipoli video, 10 Nov 2026): the erratum moves it to the Ottomans", () => {
    // Shapes like the pinned file's: Bulgaria reaching to the Bosphorus and Gallipoli, the Ottoman Empire in Asia only.
    const bulgaria = [[[[22.3, 41.3], [25.0, 40.8], [26.0, 40.6], [26.2, 40.05], [27.3, 40.7], [29.1, 41.2], [28.0, 42.05], [27.9, 43.5], [22.3, 44.2], [22.3, 41.3]]]] as never;
    const ottoman = [[[[26.2, 36.0], [45.0, 36.0], [45.0, 41.5], [29.2, 41.1], [26.3, 39.9], [26.2, 36.0]]]] as never;
    const snap = new Map<string, Polygon[]>([["bulgaria", bulgaria], ["ottoman empire", ottoman], ["greece", []]]);
    const fixed = applyAtlasErrata(snap, 1914);
    const owner = (lon: number, lat: number) => [...fixed].filter(([, p]) => inStateLand(lon, lat, p)).map(([n]) => n);
    for (const [name, lon, lat] of [["Edirne", 26.56, 41.21], ["Kırklareli", 27.42, 41.68], ["Tekirdağ", 27.39, 41.1], ["İstanbul", 28.57, 41.2]] as const) assert.deepEqual(owner(lon, lat), ["ottoman empire"], name);
    for (const [name, lon, lat] of [["Burgas", 27.3, 42.5], ["Yambol", 26.6, 42.25], ["Haskovo", 25.83, 41.89], ["Western Thrace", 25.15, 41.19]] as const) assert.deepEqual(owner(lon, lat), ["bulgaria"], name);
    assert.equal(fixed.get("bulgaria")![0]!.length, 2, "the moved land is a hole in Bulgaria's outline");
    assert.equal(fixed.get("ottoman empire")!.length, 2, "and a polygon of its own for the Ottomans");
    assert.equal(snap.get("bulgaria")![0]!.length, 1, "the loaded snapshot itself is left as it was");
    assert.deepEqual([...applyAtlasErrata(snap, 1920)].map(([n, p]) => [n, p.length]), [...snap].map(([n, p]) => [n, p.length]), "another year is not touched");
    assert.ok(ATLAS_ERRATA.every((e) => e.to === e.to.toLowerCase() && e.from.every((f) => f === f.toLowerCase())), "names as loadSnapshot keys them");
    // Provinces: one group holding both states gives Edirne to the Ottomans alone (it went to both before the hole counted).
    const unit = (name: string, lon: number, lat: number) => ({ name, rings: [], box: { west: lon - 0.1, east: lon + 0.1, south: lat - 0.1, north: lat + 0.1 }, centre: [lon, lat] as const });
    const got = assignUnits([unit("Edirne", 26.56, 41.21), unit("Yambol", 26.6, 42.25)], [[], [], [{ key: 0, polys: fixed.get("ottoman empire")! }, { key: 1, polys: fixed.get("bulgaria")! }]], { west: 20, east: 46, south: 35, north: 45 });
    assert.deepEqual([got.get(0)?.map((u) => u.name), got.get(1)?.map((u) => u.name)], [["Edirne"], ["Yambol"]]);
    // The clip itself: a square cut by a convex triangle keeps only the inside.
    const piece = clipToConvex([[0, 0], [4, 0], [4, 4], [0, 4]], [[2, -1], [6, 3], [2, 7]]);
    assert.ok(piece.length >= 3 && piece.every(([x]) => x >= 2 - 1e-9), JSON.stringify(piece));
    assert.equal(clipToConvex([[0, 0], [1, 0], [1, 1]], [[5, 5], [6, 5], [6, 6]]).length, 0, "apart: nothing");
  });

  await scenario("O6 the first AYAS order's map: an atlas year the atlas lacks moves to the nearest snapshot with the state; a route too short to see brings the camera in", async () => {
    // Snapshots: -100 has the Roman Republic, -1 (closer to -49) has only the Roman Empire.
    const atlas = new Map<number, Set<string>>([[-100, new Set(["roman republic", "parthia"])], [-1, new Set(["roman empire", "parthia"])]]);
    const has = async (y: number, name: string) => atlas.get(y)?.has(name) ?? false;
    assert.equal(await atlasYear(-49, "Roman Republic", has), -100, "the nearest snapshot that has the state");
    assert.equal(await atlasYear(-49, "Parthia", has), -1, "both have it: the closer one");
    assert.equal(await atlasYear(-49, "Atlantis", has), -1, "none has it: the nearest snapshot, so the other states keep their colours");
    assert.equal(await atlasYear(-100, "Atlantis", async () => false), -100, "a snapshot year stays");
    const rubicon: SceneMap = { merkez: [12.5, 44], genislik_km: 1800, bolgeler: [{ ad: "Roman Republic", renk: "#e8b23a", tarihi: { ad: "Roman Republic", yil: -49 }, satir: 1 }], oklar: [{ noktalar: [[12.3, 44], [12.6, 44.1]], renk: "#b3263a", etiket: "Caesar", satir: 2 }] };
    const ep = sampleEpisode();
    const withMap: Episode = { ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: rubicon }, ...ep.sahneler.slice(1)] };
    const fixed = await withAtlasYears(withMap, has);
    assert.deepEqual(fixed.moved, [{ sahne: ep.sahneler[0]!.id, ad: "Roman Republic", from: -49, to: -100 }]);
    assert.equal(fixed.episode.sahneler[0]!.harita!.bolgeler![0]!.tarihi!.yil, -100);
    assert.equal(withMap.sahneler[0]!.harita!.bolgeler![0]!.tarihi!.yil, -49, "the input is not changed");
    assert.equal((await withAtlasYears(fixed.episode, has)).moved.length, 0, "a second run changes nothing");
    // The 25 km crossing on 1,800 km: the camera moves in on the arrow's middle with the arrow's line.
    const z = zoomOnShortRoutes(rubicon);
    assert.equal(z.zoomed, 1);
    const key = z.map.kamera![0]!;
    assert.equal(key.satir, 2);
    assert.ok(Math.abs(key.merkez[0] - 12.45) < 1e-9 && Math.abs(key.merkez[1] - 44.05) < 1e-9);
    assert.equal(key.genislik_km, MIN_ZOOM_KM, "a 25 km arrow fills a third of a city-wide view");
    assert.equal(zoomOnShortRoutes(z.map).zoomed, 0, "once the camera is in, the arrow is long enough");
    const long = zoomOnShortRoutes({ ...rubicon, oklar: [{ noktalar: [[12.3, 44], [12.5, 41.9]], satir: 1 }] });
    assert.equal(long.zoomed, 0, "Ariminum to Rome (~230 km) is seen on 1,800 km");
    const own = zoomOnShortRoutes({ ...rubicon, kamera: [{ satir: 2, merkez: [12, 44], genislik_km: 900 }] });
    assert.equal(own.zoomed, 0, "the writer's own camera move on that line is kept");
    const longer = zoomOnShortRoutes({ ...rubicon, oklar: [{ noktalar: [[12.0, 44.3], [12.6, 44.1], [12.5, 43.6]], satir: 0 }] });
    assert.ok(longer.map.kamera![0]!.genislik_km > MIN_ZOOM_KM && distanceKm([12.0, 44.3], [12.6, 44.1]) > 40);
    assert.deepEqual(withRouteZoom(withMap).scenes, [ep.sahneler[0]!.id]);
  });

  await scenario("O29 Kosovo 1389 final review (26 Oct 2026): a silent badge stays whole in the picture; an arrow's name keeps off the tokens and off the speaker's words", () => {
    const ep = sampleEpisode();
    const cast: Episode["oyuncu_kadrosu"] = [
      ep.oyuncu_kadrosu[0]!,
      { ...castBase, id: "bayezid", ad: "Bayezid", rol: "Murad's son", renk: "#3fae3a", ses_id: "bayezid" },
      { ...castBase, id: "lazar", ad: "Prince Lazar", rol: "Serbian ruler", renk: "#3a5eb3", ses_id: "lazar" },
    ];
    // The video's s7: Bayezid's counterattack from his badge up through both fronts, Lazar's badge near the top edge.
    const turn: Episode["sahneler"][number] = {
      ...ep.sahneler[0]!,
      id: "s7-battle-turns",
      mekan: "Close map: Kosovo field",
      harita: {
        merkez: [21.05, 42.68],
        genislik_km: 12,
        birlikler: [
          { taraf: "Ottomans", renk: "#3fae3a", amblem: "hilal", sayi: 5, yerler: [{ satir: 0, cephe: [[21.03, 42.683], [21.07, 42.683]] }] },
          { taraf: "Serbian Coalition", renk: "#3a5eb3", amblem: "kalkan", sayi: 4, yerler: [{ satir: 0, cephe: [[21.03, 42.69], [21.07, 42.69]] }] },
        ],
        rozetler: [{ karakter: "bayezid", konum: [21.05, 42.674], satir: 0 }, { karakter: "lazar", konum: [21.035, 42.703], satir: 0 }],
        oklar: [{ noktalar: [[21.05, 42.678], [21.05, 42.694]], renk: "#3fae3a", etiket: "Bayezid's counterattack", satir: 0, bitis_satir: 2 }],
      },
      satirlar: [
        { karakter: "anlatici", metin: "Bayezid takes command and counterattacks.", duygu: "notr" },
        { karakter: "bayezid", metin: "Dad's out, I'm in.", duygu: "kararli", balon: "New management!" },
        { karakter: "anlatici", metin: "The Serbian coalition collapses.", duygu: "notr" },
      ],
    };
    const square = [[[19, 41], [23, 41], [23, 44], [19, 44], [19, 41]] as const] as const;
    const episode: Episode = { ...ep, donem: "1389", oyuncu_kadrosu: cast, sahneler: [turn] };
    const tl = buildTimeline(episode, [[fakeAudio(3), fakeAudio(2.5), fakeAudio(3)]]);
    const plan = buildRenderPlan({ episode, timeline: tl, cast: toRenderCast(cast, "kukla"), accessories: [], backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }], mapData: { land: [square], lakes: [], rivers: [], countries: new Map() } as never, fps: 30, width: 1920, height: 1080, showCaptions: false });
    const m = plan.shots.find((s) => s.id === "s7-battle-turns")!.geoMap!;
    // The picture the camera frames (a tilted close map's world is wider than its view, the camera holding the view).
    const c0 = m.camera?.[0];
    const view = c0 ? { x0: c0.x - 960 / c0.zoom, y0: c0.y - 540 / c0.zoom, x1: c0.x + 960 / c0.zoom, y1: c0.y + 540 / c0.zoom } : { x0: 0, y0: 0, x1: 1920, y1: 1080 };
    const lazar = m.badges!.find((b) => b.castId === "lazar")!.path[0]!;
    assert.ok(lazar.y - 140 >= view.y0 && lazar.y < view.y1, `Lazar's portrait is not cut at the top edge: ${JSON.stringify(lazar)}`);
    const ar = m.arrows[0]!;
    const box = nameBox(ar.label!, 32, Boolean(m.relief));
    const name = { x0: ar.labelX! - box.w / 2, y0: ar.labelY! - box.h / 2, x1: ar.labelX! + box.w / 2, y1: ar.labelY! + box.h / 2 };
    const hit = (r: { x0: number; y0: number; x1: number; y1: number }) => r.x0 < name.x1 && name.x0 < r.x1 && r.y0 < name.y1 && name.y0 < r.y1;
    for (const side of m.units!) for (const p of side.steps[0]!.points) assert.ok(!hit({ x0: p.x - 34, y0: p.y - 34, x1: p.x + 34, y1: p.y + 34 }), `the arrow's name is off the token at ${p.x},${p.y}: ${JSON.stringify(name)}`);
    const bay = m.badges!.find((b) => b.castId === "bayezid")!.path[0]!;
    assert.ok(!hit({ x0: bay.x - 200, y0: bay.y - 240, x1: bay.x + 200, y1: bay.y + 6 }), "nor under Bayezid's badge and his words");
    assert.ok(name.x0 >= view.x0 && name.x1 <= view.x1 && name.y0 >= view.y0 && name.y1 <= view.y1, "inside the picture");
  });

  await scenario("O30 Kosovo 1389 final review: a character a line tells killed falls on the stage at that word and stays down; a death to come or a capture does not", () => {
    assert.deepEqual(toldKilled("Murad I is assassinated—the only Ottoman sultan ever killed in battle.", "Murad I"), { word: "assassinated", at: 11 / 70 });
    assert.equal(toldKilled("Today: the only Ottoman sultan ever killed in battle.", "Murad I"), undefined, "the line does not name him");
    assert.equal(toldKilled("Murad would be killed before sunset.", "Murad I"), undefined, "not yet");
    assert.equal(toldKilled("Lazar is captured.", "Prince Lazar"), undefined, "a capture is no fall");
    assert.equal(toldKilled("Murad çadırında öldürülecek.", "Murad I"), undefined, "Turkish future");
    assert.ok(toldKilled("Murad çadırında öldürüldü.", "Murad I"));
    const ep = sampleEpisode();
    const cast: Episode["oyuncu_kadrosu"] = [
      ep.oyuncu_kadrosu[0]!,
      { ...castBase, id: "murad", ad: "Murad I", rol: "Ottoman Sultan", renk: "#b3263a", ses_id: "murad" },
      { ...castBase, id: "milos", ad: "Miloš Obilić", rol: "Serbian knight", renk: "#4e4eb7", ses_id: "milos" },
    ];
    const tent: Episode["sahneler"][number] = {
      ...ep.sahneler[0]!,
      id: "s6-tent",
      satirlar: [
        { karakter: "milos", metin: "Message for the Sultan!", duygu: "sinsi" },
        { karakter: "anlatici", metin: "Murad I is assassinated in his tent.", duygu: "notr" },
        { karakter: "murad", metin: "Well, that escalated quickly.", duygu: "saskin" },
      ],
    };
    const episode: Episode = { ...ep, donem: "1389", oyuncu_kadrosu: cast, sahneler: [tent] };
    const audio = (d: number, words: string[]): LineAudio => ({ ...fakeAudio(d), words: words.map((text, i) => ({ text, start: (i * d) / words.length, end: ((i + 1) * d) / words.length })) });
    const tl = buildTimeline(episode, [[fakeAudio(2), audio(3, ["Murad", "I", "is", "assassinated", "in", "his", "tent."]), fakeAudio(2)]]);
    const plan = buildRenderPlan({ episode, timeline: tl, cast: toRenderCast(cast, "kukla"), accessories: [], backgrounds: [{ src: "bg/cadir.png", kind: "archival" }], fps: 30, width: 1920, height: 1080, showCaptions: false });
    const shot = plan.shots.find((s) => s.id === "s6-tent")!;
    const murad = shot.performers.find((p) => p.castId === "murad")!;
    const told = tl.lines.find((l) => l.lineIndex === 1)!;
    assert.equal(murad.falls, Math.round(told.start * 30) - shot.start + Math.round((3 / 7) * 3 * 30), "at the word 'assassinated'");
    assert.equal(shot.performers.find((p) => p.castId === "milos")!.falls, undefined, "the killer stays up");
    // His last words from the floor: the camera does not close in on the air where his face was.
    const last = Math.round(tl.lines.find((l) => l.lineIndex === 2)!.start * 30) - shot.start;
    const onHim = shot.camera.filter((k) => k.frame >= last);
    assert.ok(onHim.length && onHim.every((k) => k.zoom <= 1.3 + 1e-9), JSON.stringify(onHim));
  });

  await scenario("O31 first Short (Caesar and the pirates, 2 Nov 2026): ship sets, the length as a ceiling, the hook, the lead", () => {
    // A ship's place gets a ship's set; a log cabin, a harbour full of ships and a camp ashore stay ashore.
    assert.deepEqual(
      ["Pirate ship cabin, off the coast of Asia Minor, 75 BC", "Pirate ship, off the coast of Asia Minor", "Aboard Caesar's galley", "Below deck, the hold", "Lincoln's log cabin, Kentucky", "Harbour of Miletus, ships at anchor", "Pirate camp on the shore, Cilicia"].map(shipboardSet),
      ["gemi_kamarasi", "gemi_guvertesi", "gemi_guvertesi", "gemi_kamarasi", undefined, undefined, undefined],
    );
    const ep = sampleEpisode();
    const base = ep.sahneler[0]!;
    const drafted = normalizeDraft({ ...ep, sahneler: [{ ...base, mekan: "Pirate ship cabin, off the coast of Asia Minor, 75 BC", ortam: { zaman: "gun", manzara: "ova", uslup: "roma" } }, { ...base, id: "s2", mekan: "Open sea", ortam: { zaman: "gun", manzara: "ship_deck", uslup: "roma" } }, { ...base, id: "s3", mekan: "Pirate camp on the shore", ortam: { zaman: "aksam", manzara: "sahil", uslup: "roma" } }] }, []);
    assert.deepEqual((drafted.value as Episode).sahneler.map((s) => s.ortam!.manzara), ["gemi_kamarasi", "gemi_guvertesi", "sahil"]);
    assert.equal(validateEpisode(drafted.value).ok, true);

    // A Short's ordered length is a target with a ceiling of at least 90 s (owner, 4 Dec 2026: "sınır 90 saniye olsun";
    // the tulip Short ordered at 60 s ran 66.5 s), a long video's a target ±10%.
    assert.deepEqual([lengthOk(66.5, 60), lengthOk(90, 60), lengthOk(90.5, 60)], [true, true, false]);
    assert.deepEqual([lengthOk(51, 60), lengthOk(60, 60), lengthOk(95, 60), lengthOk(25, 60), lengthOk(115, 120), lengthOk(105, 120), lengthOk(170, 180), lengthOk(181, 180), lengthOk(80, 180), lengthOk(290, 300), lengthOk(265, 300)], [true, true, false, false, true, true, true, false, false, true, false]);
    // Not much under it (owner, 13 Nov 2026: "en fazla 3 dakika, 2:30'un altına fazla inmesin"): the Guadalcanal Short's
    // 107 s of 180 failed now, 150 s passes; its writer aims at ~389 English words (~165 s), not 359 (and 254 accepted).
    assert.deepEqual([lengthOk(107.5, 180), lengthOk(143, 180), lengthOk(150, 180)], [false, false, true]);
    assert.equal(wordBudget({ konu: "x", donem: "x", hedefSureSn: 180, ton: "mizahi", dil: "en" }), 389);

    // Who opens: the narrator (the Short's lesson for the script brain) or a visible character.
    const characterFirst: Episode = { ...ep, sahneler: [{ ...base, satirlar: base.satirlar.slice(1) }] };
    assert.deepEqual([opensOnNarrator(ep), opensOnNarrator(characterFirst)], [true, false]);

    // The narrator's 2.4 s first line: in a Short the lead (most lines) acts at once; a normal video is left alone.
    assert.equal(episodeLead(ep), "mehmed");
    const tl = buildTimeline(ep, [[fakeAudio(2.4), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
    const cast = toRenderCast(ep.oyuncu_kadrosu, "kukla");
    const input = { episode: ep, timeline: tl, cast, accessories: [], backgrounds: [{ src: "", kind: "drawn" as const, drawn: { zaman: "gun" as const, manzara: "gemi_guvertesi" as const, uslup: "roma" as const, tohum: 7 } }], fps: 30, ...STAGE_SIZE, endCard: false, showCaptions: false };
    const wide = buildRenderPlan(input);
    const short = buildRenderPlan({ ...input, output: SHORTS_SIZE });
    assert.equal(short.shots[0]!.lead, "mehmed");
    const hooked = short.shots[0]!.performers.find((p) => p.castId === "mehmed")!;
    assert.ok(hooked.gestures.some((g) => g.start <= 5 && g.gesture === "isaret_et") && hooked.effects.some((e) => e.effect === "unlem" && e.start <= 5), JSON.stringify(hooked.gestures));
    assert.ok(!wide.shots[0]!.performers.find((p) => p.castId === "mehmed")!.gestures.some((g) => g.start <= 5));
    const hookShort = openingHook(short)!;
    assert.deepEqual([hookShort.kind, hookShort.castId, hookShort.at <= HOOK_S], ["hareket", "mehmed", true]);
    const hookWide = openingHook(wide)!;
    assert.deepEqual([hookWide.kind, hookWide.castId], ["replik", "mehmed"]);
    assert.ok(hookWide.at > HOOK_S);
    // A Short that opens on a character's line gets no extra move.
    const tl2 = buildTimeline(characterFirst, [[fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
    const spoken = buildRenderPlan({ ...input, episode: characterFirst, timeline: tl2, output: SHORTS_SIZE });
    assert.equal(Math.min(...spoken.shots[0]!.performers.find((p) => p.castId === "mehmed")!.gestures.map((g) => g.start)), Math.round(tl2.lines[0]!.start * 30) + 2);
    assert.equal(openingHook(spoken)!.kind, "replik");
  });

  await scenario("O33 portraits by measured faces (Caesar remake): a crowd scene or a group never reaches the judge; a bust, or a picture with no face found, does", () => {
    // Measured with scripts/v3/face_count.py on the Commons previews (2 Nov 2026).
    const royer = { w: 960, h: 640, faces: Array.from({ length: 14 }, (_, i) => [34.6 - i, 0.8] as const) };
    const siemiradzki = { w: 960, h: 533, faces: [[28.4, 0.89], [27, 0.82], [26.1, 0.62], [23.5, 0.75], [20.8, 0.83]] as const };
    const naples = { w: 800, h: 1450, faces: [[541.5, 0.85]] as const };
    const trio = { w: 900, h: 600, faces: [[120, 0.9], [110, 0.9], [100, 0.9]] as const };
    assert.match(portraitFaceProblem(royer)!, /%5'i \(14 yüz\)/);
    assert.ok(portraitFaceProblem(siemiradzki));
    assert.match(portraitFaceProblem(trio)!, /3 benzer/);
    assert.deepEqual([portraitFaceProblem(naples), portraitFaceProblem({ w: 500, h: 500, faces: [] })], [undefined, undefined]);
    // A lone figure in a full-length or equestrian portrait (Waterloo, 6 Nov 2026: David's "Napoleon in His Study" 9%
    // with a small second face, "Crossing the Alps" 6%) reaches the judge; a crowd of small faces still does not.
    const study = { w: 640, h: 1000, faces: [[90, 0.9], [30, 0.6]] as const };
    const alps = { w: 800, h: 1000, faces: [[60, 0.9]] as const };
    const elba = { w: 1000, h: 700, faces: Array.from({ length: 45 }, (_, i) => [21 - i * 0.2, 0.7] as const) };
    assert.deepEqual([portraitFaceProblem(study), portraitFaceProblem(alps)], [undefined, undefined]);
    assert.match(portraitFaceProblem(elba)!, /45 yüz/);
    assert.ok(portraitFaceProblem({ w: 800, h: 1000, faces: [[40, 0.9]] }), "a lone face under 5% is still a distant figure");
    // A design drawn without a portrait is reused only after another search; one drawn from a portrait or checked is kept.
    assert.equal(portraitRetry({}, {}), true);
    assert.equal(portraitRetry({ portre: { baslik: "File:David.jpg" } }, {}), false);
    assert.equal(portraitRetry({}, { benzerlik: 7 }), false);
  });

  await scenario("O34 the told is shown (Caesar remake, story score 3/10): the writer's \"oyun\", else the narration's verbs on the characters it names", () => {
    const cast = [{ id: "caesar", ad: "Julius Caesar" }, { id: "pirate-captain", ad: "Pirate Captain" }, { id: "roman-friend", ad: "Roman Friend" }];
    const told = toldActs("Caesar's friends quickly raised fifty talents. The pirates laughed. Caesar laughed louder.", cast);
    assert.deepEqual(told.map((a) => [a.karakter, a.jest, a.efekt ?? "-"]), [["caesar", "kutla", "parilti"], ["roman-friend", "kutla", "parilti"], ["pirate-captain", "kutla", "-"], ["caesar", "kutla", "-"]]);
    assert.ok(told[2]!.at > 0.4 && told[3]!.at > told[2]!.at, "each from where its sentence starts");
    assert.deepEqual(toldActs("Legend has it, once freed, Caesar chased down the pirates.", cast).map((a) => [a.karakter, a.jest]), [["caesar", "yumruk_kaldir"], ["pirate-captain", "yumruk_kaldir"]]);
    assert.deepEqual(toldActs("The sea was calm that year.", cast), []);
    // The writer's acts: validated, cleaned, played on the stage; a narrator act or an unknown character is dropped.
    const ep = sampleEpisode();
    const draft = JSON.parse(JSON.stringify(ep)) as { sahneler: { satirlar: Record<string, unknown>[] }[] };
    draft.sahneler[0]!.satirlar[0]!.oyun = [{ karakter: "halil", jest: "think", duygu: "sly", efekt: "sparkles" }, { karakter: "anlatici", jest: "kutla" }, { karakter: "yok" }];
    const cleaned = normalizeDraft(draft, []).value as Episode;
    assert.deepEqual(cleaned.sahneler[0]!.satirlar[0]!.oyun, [{ karakter: "halil", jest: "dusun", duygu: "sinsi" }]);
    assert.equal(validateEpisode(cleaned).ok, true);
    assert.equal(validateEpisode({ ...cleaned, sahneler: [{ ...cleaned.sahneler[0]!, satirlar: [{ ...cleaned.sahneler[0]!.satirlar[0]!, oyun: [{ karakter: "anlatici" }] }, ...cleaned.sahneler[0]!.satirlar.slice(1)] }] }).ok, false, "only drawn characters act");
    const tl = buildTimeline(cleaned, [[fakeAudio(2.4), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
    const plan = buildRenderPlan({ episode: cleaned, timeline: tl, cast: toRenderCast(cleaned.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" }], fps: 30, width: 1920, height: 1080, showCaptions: false });
    const halil = plan.shots[0]!.performers.find((p) => p.castId === "halil")!;
    const from = Math.round(tl.lines[0]!.start * 30) + 6;
    assert.ok(halil.gestures.some((g) => g.gesture === "dusun" && g.start === from), JSON.stringify(halil.gestures));
    assert.ok(halil.faces.some((x) => x.emotion === "sinsi" && x.start === from));
  });

  await scenario("O34b Siege of Baghdad Short (story 2–4/10): impatience, loss, siege and march are acted by the named; \"lost his hat\", the month March, pounds, a storm, \"a patient\" are not", () => {
    const cast = [{ id: "murad-iv", ad: "Murad IV" }, { id: "vizier", ad: "Grand Vizier" }, { id: "bektash-khan", ad: "Bektash Khan" }];
    const acts = (text: string) => toldActs(text, cast).map((a) => [a.karakter, a.jest, a.duygu]);
    // The measured lines.
    assert.deepEqual(acts("Baghdad, December 1638. The Ottomans have been pounding these walls for weeks. Sultan Murad IV is not a patient man."), [["murad-iv", "elleri_belde", "kizgin"]]);
    assert.deepEqual(acts("Murad IV marches from Istanbul with 108,589 men."), [["murad-iv", "isaret_et", "kararli"]]);
    assert.deepEqual(acts("Murad IV prefers his sieges like his coffee: strong, direct, and preferably over before breakfast."), [["murad-iv", "yumruk_kaldir", "kararli"]]);
    assert.deepEqual(acts("The Ottomans lose their Grand Vizier, but the breach is unstoppable."), [["vizier", "yuz_avucla", "uzgun"]], "a loss, not the breach");
    assert.deepEqual(acts("Murad IV will soon commemorate his victory with grand kiosks back in Istanbul."), [["murad-iv", "kutla", "mutlu"]], "\"grand kiosks\" is not the Grand Vizier");
    // Other forms, English and Turkish.
    for (const [text, jest] of [["Murad IV ran out of patience.", "elleri_belde"], ["Murad IV storms the Ak Gate.", "yumruk_kaldir"], ["Bektash Khan lost his only son.", "yuz_avucla"], ["Murad IV set out for Baghdad.", "isaret_et"], ["Murad IV marched on Baghdad.", "isaret_et"],
      ["Sultan Murad IV sabırsız bir adamdı.", "elleri_belde"], ["Murad IV sadrazamını kaybetti.", "yuz_avucla"], ["Murad IV Bağdat'ı kuşattı.", "yumruk_kaldir"], ["Murad IV İstanbul'dan Bağdat'a yürüdü.", "isaret_et"], ["Murad IV sefere çıktı.", "isaret_et"]] as const) {
      assert.deepEqual(acts(text).map((a) => a[1]), [jest], text);
    }
    // Nouns, the month and small losses act nothing.
    for (const text of ["Murad IV lost his hat in the wind.", "Murad IV never lost a battle.", "Murad IV didn't lose his army.", "In March 1638, Murad IV left his tulips.", "From March to May Murad IV wrote poems.", "The Ides of March came for Murad IV.",
      "Murad IV weighed 200 pounds.", "A storm hit Murad IV's camp.", "Murad IV was a patient man.", "Murad IV visited a patient.", "Murad IV bir dahaki sefere bekleyecek.", "Murad IV şapkasını kaybetti.", "The grand bazaar laughed at the great joke."]) {
      assert.deepEqual(acts(text), [], text);
    }
  });

  await scenario("O34c Fall of Constantinople Short (story 3/10): a charge, a fight, a defence and an entry are acted by the named; \"charged with treason\", \"in charge\", \"held the throne\", \"entered into an alliance\" are not", () => {
    const cast = [{ id: "constantine-xi", ad: "Constantine XI" }, { id: "mehmed-ii", ad: "Mehmed II" }, { id: "giustiniani", ad: "Giovanni Giustiniani" }];
    const acts = (text: string) => toldActs(text, cast).map((a) => [a.karakter, a.jest, a.duygu]);
    // The measured lines.
    assert.deepEqual(acts("Constantine XI throws off his regalia and charges."), [["constantine-xi", "yumruk_kaldir", "kararli"]]);
    assert.deepEqual(acts("Mehmed II enters Hagia Sophia. The city falls. The Byzantine Empire is no more."), [["mehmed-ii", "isaret_et", "kararli"]]);
    assert.deepEqual(acts("Giustiniani and Constantine XI hold the breach with 8,000 men."), [["constantine-xi", "yumruk_kaldir", "kararli"], ["giustiniani", "yumruk_kaldir", "kararli"]]);
    // Other forms, English and Turkish.
    for (const [text, jest] of [["Constantine fights on.", "yumruk_kaldir"], ["Constantine fought to the last.", "yumruk_kaldir"], ["Giustiniani holds the walls.", "yumruk_kaldir"], ["Giustiniani defended the gate.", "yumruk_kaldir"], ["Mehmed rode into the city.", "isaret_et"], ["Mehmed entered Constantinople.", "isaret_et"],
      ["Konstantin surları savundu.", "yumruk_kaldir"], ["Konstantin son ana kadar savaştı.", "yumruk_kaldir"], ["Mehmed Ayasofya'ya girdi.", "isaret_et"]] as const) {
      const turkish = [{ id: "constantine-xi", ad: "Konstantin" }, { id: "mehmed-ii", ad: "Mehmed II" }, { id: "giustiniani", ad: "Giustiniani" }, { id: "constantine-en", ad: "Constantine" }];
      assert.deepEqual(toldActs(text, turkish).map((a) => a.jest), [jest], text);
    }
    // Charges of law, being in charge, a reign and a pact act nothing.
    for (const text of ["Giustiniani was charged with treason.", "Mehmed is in charge.", "Mehmed served them free of charge.", "Constantine took charge of the city.", "Mehmed held the throne for thirty years.", "Mehmed entered into an alliance with Venice.", "Constantine was no fighter.", "Mehmed loved a good fight."]) {
      assert.deepEqual(acts(text), [], text);
    }
  });

  await scenario("O34d Fall of Constantinople Short (story 3/10 at 126 s): \"the last emperor\" is the one whose role alone holds that title; guns pounding the walls are a siege; a shared or missing title and \"in general\" name no one", () => {
    const cast = [{ id: "constantine-xi", ad: "Constantine XI", rol: "Last Byzantine Emperor" }, { id: "mehmed-ii", ad: "Mehmed II", rol: "Ottoman Sultan" }, { id: "giustiniani", ad: "Giovanni Giustiniani", rol: "Genoese general" }];
    const acts = (text: string, c: typeof cast = cast) => toldActs(text, c).map((a) => [a.karakter, a.jest, a.duygu]);
    // The measured line: the emperor is never named.
    assert.deepEqual(acts("The fall of the city is now inevitable. The last emperor fights on, but history is not on his side."), [["constantine-xi", "yumruk_kaldir", "kararli"]]);
    assert.deepEqual(toldActs("The fall of the city is now inevitable. The last emperor fights on.", cast)[0]!.at > 0.5, true, "from the sentence that tells it");
    assert.deepEqual(acts("The young sultan rode into the city."), [["mehmed-ii", "isaret_et", "kararli"]]);
    assert.deepEqual(acts("The Genoese general holds the breach."), [["giustiniani", "yumruk_kaldir", "kararli"]]);
    assert.deepEqual(acts("Mehmed's seventy cannons pound the land walls."), [["mehmed-ii", "yumruk_kaldir", "kararli"]]);
    assert.deepEqual(acts("Son imparator surları savundu.", [{ id: "constantine-xi", ad: "Konstantin", rol: "Son Bizans İmparatoru" }, cast[1]!, cast[2]!]), [["constantine-xi", "yumruk_kaldir", "kararli"]], "Turkish title, capital İ");
    // A title two hold, a title no one holds, a bare English title and "in general" name no one.
    const twoSultans = [{ id: "mehmed-ii", ad: "Mehmed II", rol: "Ottoman Sultan" }, { id: "murad-ii", ad: "Murad II", rol: "Former Sultan" }];
    for (const [text, c] of [["The sultan charges.", twoSultans], ["The king charges.", cast], ["In general, the defenders fight on.", cast], ["An emperor never fights.", cast]] as const) {
      assert.deepEqual(acts(text, c as typeof cast), [], text);
    }
    // Pounds of weight and money stay nothing; without a role nothing changes (O34b, O34c).
    assert.deepEqual(acts("Mehmed II weighed 200 pounds."), []);
    assert.deepEqual(toldActs("The last emperor fights on.", [{ id: "constantine-xi", ad: "Constantine XI" }]), []);
  });

  await scenario("O34e Eiffel Tower con Short (story 0–2/10): a sale, a con, an escape, a return and an arrest are acted by the named; earlier verbs keep their act; \"a fool\", \"in return\", \"forged an alliance\" and \"satır\" are not", () => {
    const cast = [{ id: "lustig", ad: "Victor Lustig" }, { id: "poisson", ad: "André Poisson" }];
    const acts = (text: string) => toldActs(text, cast).map((a) => [a.karakter, a.jest, a.duygu]);
    // The measured lines.
    assert.deepEqual(acts("Lustig returns to Paris to sell the Tower again. This time, someone calls the police."), [["lustig", "isaret_et", "sinsi"]]);
    assert.deepEqual(acts("Poisson pays about 70,000 francs, bribe included. Lustig vanishes to Austria."), [["poisson", "kutla", "mutlu"], ["lustig", "el_salla", "sinsi"]], "the payment keeps its earlier act");
    // Other forms, English and Turkish.
    for (const [text, jest] of [["Lustig sold the Eiffel Tower twice.", "isaret_et"], ["Lustig swindled the dealers.", "isaret_et"], ["Lustig tricked the dealers.", "isaret_et"], ["Lustig escaped to Austria.", "el_salla"], ["Lustig slipped away.", "el_salla"],
      ["Lustig was arrested in New York.", "sasir"], ["Lustig came back to Paris.", "isaret_et"], ["Lustig kuleyi sattı.", "isaret_et"], ["Lustig hurdacıları dolandırdı.", "isaret_et"], ["Lustig Avusturya'ya kaçtı.", "el_salla"], ["Lustig tutuklandı.", "sasir"], ["Lustig Paris'e geri döndü.", "isaret_et"]] as const) {
      assert.deepEqual(toldActs(text, cast).map((a) => a.jest), [jest], text);
    }
    // A noun, a bargain, a pact and a line of text act nothing.
    for (const text of ["Lustig was no fool.", "Poisson wanted prestige in return to his town.", "Lustig forged an alliance with Dapper Dan.", "Lustig bir satır yazdı.", "Poisson visited the Acropolis.", "Lustig knew the tricks of the trade."]) {
      assert.deepEqual(acts(text), [], text);
    }
  });

  await scenario("O32 a Short's vertical window: holds the lead while no one speaks, glides to a speaker, back to the lead after a pause; the name tag waits for it", () => {
    const fps = 30;
    const turns = [{ castId: "a", start: 60, end: 120 }, { castId: "b", start: 130, end: 190 }, { castId: "b", start: 200, end: 230 }, { castId: "a", start: 400, end: 450 }];
    const aims = windowAims(turns, fps);
    assert.deepEqual(aims.map((a) => [a.frame, a.castId ?? "-"]), [[-Infinity, "-"], [55, "a"], [125, "b"], [239, "-"], [395, "a"], [459, "-"]]);
    const xOf = (id: string | undefined) => (id === "a" ? 300 : id === "b" ? 1500 : 900);
    const at = (frame: number) => windowCentre(aims, frame, fps, xOf);
    assert.deepEqual([at(0), at(55), at(70), at(140), at(220), at(254)], [900, 900, 300, 1500, 1500, 900], "lead, then a, b, the same b again, back to the lead");
    // The tag waits for the glide; the same speaker again, or the lead the window rests on, shows it at once.
    assert.equal(windowArrival(aims, "b", 130, fps, xOf), 140);
    assert.equal(windowArrival(aims, "b", 200, fps, xOf), 200);
    // The tag goes when the window leaves its speaker: a to b at 125, b back to the lead at 239; the lead never "leaves" itself.
    assert.deepEqual([windowDeparture(aims, "a", 60, fps, xOf), windowDeparture(aims, "b", 130, fps, xOf), windowDeparture(aims, "b", 200, fps, xOf), windowDeparture(aims, "a", 400, fps, xOf)], [125, 239, 239, 459]);
    const leadFirst = windowAims([{ castId: "l", start: 20, end: 80 }], fps);
    assert.equal(windowArrival(leadFirst, "l", 20, fps, (id) => (id === "l" || id === undefined ? 900 : 0)), 20);
    assert.equal(windowDeparture(leadFirst, "l", 20, fps, (id) => (id === "l" || id === undefined ? 900 : 0)), Infinity);
    // A glide cut short by the next speaker goes on from where the window is.
    const quick = windowAims([{ castId: "a", start: 60, end: 64 }, { castId: "b", start: 66, end: 120 }], fps);
    for (let fr = 50; fr < 90; fr++) assert.ok(Math.abs(windowCentre(quick, fr + 1, fps, xOf) - windowCentre(quick, fr, fps, xOf)) < 160, `jump at ${fr}`);
    assert.equal(windowCentre(quick, 90, fps, xOf), 1500);
  });

  await scenario("O35 Caesar Short review (3 Nov 2026): the told comes on and is run, two side by side in the window, no black word card, no picture over the acting, bubbles say what is said", () => {
    const cast = [{ id: "caesar", ad: "Julius Caesar" }, { id: "pirate-captain", ad: "Pirate Captain" }, { id: "roman-friend", ad: "Roman Friend" }];
    assert.deepEqual(toldChases("Legend has it, once freed, Caesar chased down the pirates and crucified them—just as he’d promised.", cast), [{ chaser: "caesar", chased: ["pirate-captain"], at: 0 }]);
    assert.deepEqual(toldChases("The pirates laughed. Caesar laughed louder.", cast), []);
    assert.deepEqual(toldChases("Sezar korsanları kovaladı.", [{ id: "sezar", ad: "Sezar" }, { id: "korsan", ad: "Korsan Kaptan" }]).map((c) => [c.chaser, c.chased]), [["sezar", ["korsan"]]]);
    // The Caesar Short's bubbles: a faithful cut stays; one that says something else gives way to the spoken words.
    const pairs: [string, string, string][] = [
      ["Twenty talents! Or else!", "Hand over twenty talents or else!", "Twenty talents! Or else!"],
      ["Raise my ransom, please.", "Only twenty? I’m worth at least fifty!", "Only twenty? I’m worth at least fifty!"],
      ["Fifty? Wait, what?", "Uh... Sure? Fifty it is!", "Uh... Sure? Fifty it is!"],
      ["Nice joke, Caesar!", "Ha! Good one, Roman. Roll the dice!", "Ha! Good one, Roman. Roll the dice!"],
      ["I’ll crucify you. Promise.", "When I’m free, I’ll crucify you all.", "I’ll crucify you. Promise."],
      ["Aim higher next time.", "Next time, pirates, aim higher.", "Aim higher next time."],
      ["Totally fine!", "Well, the walls have stood for a thousand years, but I think we can still try. Ready?", "Ready?"],
    ];
    for (const [balon, metin, want] of pairs) assert.equal(faithfulBubble(balon, metin), want, balon);

    // A scene with the lead alone while the narrator tells a chase (the Short's payoff on the beach).
    const ep0 = sampleEpisode();
    const scene: EpisodeScene = {
      ...ep0.sahneler[0]!,
      sahne_duzeni: [{ karakter: "mehmed", x: 0.5 }],
      yazi_karti: [{ metin: "Edirne, 1452", stil: "yer_tarih" }, { metin: "PAYBACK", stil: "kelime", satir: 1 }],
      satirlar: [
        { karakter: "mehmed", metin: "Only twenty? I’m worth at least fifty!", duygu: "kararli", balon: "Raise my ransom, please." },
        { karakter: "anlatici", metin: "Legend has it, Mehmed chased Halil Pasha out of the palace and across the city.", duygu: "notr", kaynak: ["tdv-rumeli"] },
        { karakter: "mehmed", metin: "Next time, Halil, aim higher.", duygu: "mutlu" },
      ],
    };
    const ep: Episode = { ...ep0, sahneler: [scene] };
    const tl = buildTimeline(ep, [[fakeAudio(2.2), fakeAudio(4), fakeAudio(1.8)]]);
    const input = { episode: ep, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "", kind: "drawn" as const, drawn: { zaman: "aksam" as const, manzara: "sahil" as const, uslup: "roma" as const, tohum: 3 } }], inserts: [{ src: "period/x.jpg" }], fps: 30, ...STAGE_SIZE, endCard: false, showCaptions: false };
    const wide = buildRenderPlan(input).shots[0]!;
    const short = buildRenderPlan({ ...input, output: SHORTS_SIZE }).shots[0]!;
    // A long video stays as written: Halil is not brought on, the picture covers the narration, the word card shows.
    assert.deepEqual(wide.performers.map((p) => p.castId), ["mehmed"]);
    assert.ok(wide.inserts?.length === 1 && wide.titleCards.some((c) => c.style === "kelime"));
    // The Short: Halil comes on beside Mehmed, flees scared; Mehmed runs after him, stops a step behind, fist raised.
    const narr = tl.lines[1]!;
    const [ns, ne] = [Math.round(narr.start * 30) - Math.round(tl.scenes[0]!.start * 30), Math.round(narr.end * 30) - Math.round(tl.scenes[0]!.start * 30)];
    const mehmed = short.performers.find((p) => p.castId === "mehmed")!;
    const halil = short.performers.find((p) => p.castId === "halil")!;
    assert.ok(Math.abs(Math.abs(halil.x - mehmed.x) - VERTICAL_SPACING) < 1e-9, `${mehmed.x} ${halil.x}`);
    const flee = halil.moves[0]!;
    const run = mehmed.moves[0]!;
    assert.ok(flee.run && flee.start > ns && flee.start < ne && Math.sign(flee.toX - flee.fromX) === Math.sign(halil.x - mehmed.x), JSON.stringify(halil.moves));
    assert.ok(run.run && run.start > flee.start && Math.abs(Math.abs(flee.toX - run.toX) - VERTICAL_SPACING) < 1e-9, JSON.stringify(mehmed.moves));
    assert.ok(halil.faces.some((f) => f.emotion === "korkmus" && f.start === flee.start) && !halil.gestures.some((g) => g.gesture === "yumruk_kaldir"));
    assert.ok(mehmed.gestures.some((g) => g.gesture === "yumruk_kaldir" && g.start === run.end));
    // ...seen whole: no camera key closer than the window allows, no picture over the acting, no black word card.
    assert.ok(short.camera.every((k) => k.zoom <= VERTICAL_MAX_ZOOM + 1e-9), JSON.stringify(short.camera.map((k) => k.zoom)));
    assert.deepEqual(short.inserts, []);
    // ...unless the picture was designed for the moment: it shows what the stage cannot (the second Caesar Short's
    // army on the shore was never cut in over the acted payoff).
    // (A chase keeps every picture away: no cutaway while anyone moves.) A told laugh, acted where it stands:
    const laugh: Episode = { ...ep, sahneler: [{ ...scene, yazi_karti: undefined, satirlar: [scene.satirlar[0]!, { ...scene.satirlar[1]!, metin: "Mehmed laughed at Halil Pasha all evening, and the whole court laughed along." }, scene.satirlar[2]!] }] };
    const laughInput = { ...input, episode: laugh, output: SHORTS_SIZE };
    assert.equal(buildRenderPlan(laughInput).shots[0]!.inserts?.length ?? 0, 0, "a found painting stays off the acting");
    assert.equal(buildRenderPlan({ ...laughInput, inserts: [{ src: "bg/s4-an.png", designed: true }] }).shots[0]!.inserts?.length, 1);
    assert.deepEqual(short.titleCards.map((c) => [c.style, c.start]), [["yer_tarih", 0]]);
    // The bubble that said something else now says the spoken words.
    assert.equal(short.bubbles?.[0]?.text, "Only twenty? I’m worth at least fifty!");

    // A word card on the scene's first line opens with the scene (the beach flashed 9 frames before "PAYBACK").
    const opening: Episode = { ...ep, sahneler: [{ ...scene, sahne_duzeni: undefined, yazi_karti: [{ metin: "PAYBACK", stil: "kelime" }], satirlar: scene.satirlar.slice(1) }] };
    const tl2 = buildTimeline(opening, [[fakeAudio(4), fakeAudio(1.8)]]);
    assert.ok(tl2.lines[0]!.start - tl2.scenes[0]!.start > 0.05, "the first line starts a little into the scene");
    assert.equal(buildRenderPlan({ ...input, episode: opening, timeline: tl2 }).shots[0]!.titleCards[0]!.start, 0);

    // The window: two side by side are framed together; a partner a whole window away does not pull; it never jumps.
    const winW = 1080 / (1920 / 1080);
    assert.equal(pairAim(800, 125, [{ x: 1100 }], winW), 950);
    assert.equal(pairAim(800, 125, [{ x: 800 + 1.4 * winW }], winW), 800);
    const lo = 800 + 125 - winW / 2;
    assert.equal(pairAim(800, 125, [{ x: 800 - 0.85 * winW }], winW), lo, "too far for both: the speaker stays whole at the window's edge");
    for (let d = 200; d < 1000; d += 5) assert.ok(Math.abs(pairAim(800, 125, [{ x: 800 + d + 5 }], winW) - pairAim(800, 125, [{ x: 800 + d }], winW)) < 12, `jump at ${d}`);
    assert.equal(pairAim(800, 125, [], winW), 800);
    // A shot sliding in moves the whole frame, a Short's window with it, measured on the frame's own width: the window
    // keeps showing its own part of the stage (the Taranto Short's window showed another part of the map: sea 49% → 2%).
    for (let t = 0.05; t < 1; t += 0.1) {
      const s = transitionLook("kaydir", t, 1080, 1920).incoming;
      assert.ok(s.dx >= 0 && s.dx <= 1080 && !s.iris, JSON.stringify(s));
    }
    // ...with whom they talk, fixed for the line (Caesar between his friend and the pirate flipped mid-line); and the
    // narration's actor in turn (the chaser here).
    const talk = windowAims([{ castId: "a", start: 60, end: 120 }, { castId: "b", start: 130, end: 190 }], 30);
    assert.deepEqual(talk.map((a) => [a.castId ?? "-", a.partner ?? "-"]), [["-", "a"], ["a", "b"], ["b", "a"], ["-", "b"]]);
    assert.deepEqual(short.focus?.map((x) => [x.castId, x.start >= ns, x.end === ne]), [["mehmed", true, true]]);
    assert.equal(wide.focus, undefined);
  });

  await scenario("W2 a Short told on the map (owner, 3 Nov 2026: ~70% map after DFT Tarih's Shorts): the window follows the map's beats, waits while a badge speaks, the strength bar clears the date stamp", () => {
    const fps = 30;
    const winW = 1080 / (1920 / 1080);
    const map = {
      arrows: [{ points: [{ x: 100, y: 500 }, { x: 1700, y: 500 }], color: "#c00", start: 30 }],
      armies: [{ x: 1500, y: 300, label: "Caesar", color: "#c00", start: 0, path: [{ x: 1800, y: 300 }], moveStart: 90 }],
      battles: [{ x: 300, y: 700, label: "Pharmacusa", start: 150 }],
      units: [{ side: "pirates", color: "#333", emblem: "", steps: [{ start: 0, points: [{ x: 900, y: 600 }], alive: 1 }, { start: 200, points: [{ x: 1000, y: 600 }], alive: 1 }] }],
      fights: [{ start: 240, durationS: 2 }],
      // A still badge from the first frame; a marching one from the arrow's line on.
      badges: [{ castId: "caesar", label: "Caesar", start: 0, path: [{ x: 1400, y: 300 }] }, { castId: "pirate", label: "Pirate", start: 30, path: [{ x: 200, y: 400 }, { x: 600, y: 400 }] }],
      territories: [],
    } as unknown as V3GeoMap;
    const beats = mapBeats(map, fps);
    // The army sets out at 90 and is shown arriving 4.5 s later (225); everything else when it starts.
    assert.deepEqual(beats.map((b) => b.frame), [0, 30, 90, 150, 200, 225, 240]);
    // The first beat holds what stands there from the start (the army, the badge and the tokens, merged within 0.3 s).
    assert.deepEqual([...beats[0]!.xs].sort((a, b) => a - b), [900, 1400, 1500]);
    assert.equal(beats[0]!.badge, undefined, "a still badge is a place, not followed");
    assert.equal(beats[1]!.last, 600, "the latest of a merged beat ends it: the pirate's march");
    assert.equal(beats[1]!.badge, 1, "a marching badge is followed");
    assert.deepEqual([beats[2]!.last, beats[5]!.last], [1500, 1800], "an army is seen setting out, then arriving");
    // A long arrow: seen arriving — its head stays inside the window.
    const aim = beatAim([100, 1700], 1700, winW);
    assert.ok(Math.abs(aim - 1700) < winW / 2 && aim < 1700, String(aim));
    assert.equal(beatAim([900, 1000], 1000, winW), 950, "a short move is centred");
    assert.equal(beatAt(beats, 0, fps), 0);
    assert.equal(beatAt(beats, 160, fps), 3);
    assert.equal(beatAt(beats, 10_000, fps), beats.length - 1);
    // A badge speaking from 140 to 200: the battle (150), the move (200) and the arrival (225) wait; the fight (240) is
    // followed; after the words the window comes back to the map (a rest aim, resolved to the latest beat).
    const turns = [{ castId: "caesar", start: 140, end: 200 }];
    const aims = withMapBeats(windowAims(turns, fps), beats, turns, fps);
    const ids = aims.map((a) => a.castId ?? "-");
    assert.deepEqual(ids, ["-", `${MAP_BEAT_ID}0`, `${MAP_BEAT_ID}1`, `${MAP_BEAT_ID}2`, "caesar", "-", `${MAP_BEAT_ID}6`]);
    assert.ok(aims.slice(1).every((a, i) => a.frame >= aims[i]!.frame), "in time order");
    const xs = beats.map((b) => beatAim(b.xs, b.last, winW));
    const xOf = (frame: number) => (id: string | undefined) => (id?.startsWith(MAP_BEAT_ID) ? xs[Number(id.slice(MAP_BEAT_ID.length))]! : id === "caesar" ? 1400 : xs[beatAt(beats, frame, fps)]!);
    const at = (frame: number) => windowCentre(aims, frame, fps, xOf(frame));
    assert.equal(at(170), 1400, "on the speaker while the badge speaks");
    assert.equal(at(230), xs[5], "back on the map after the words: the latest beat, the army arriving");
    assert.equal(at(300), xs[6], "the fight");
    // No beats: the aims are the speakers' alone.
    assert.deepEqual(withMapBeats(windowAims(turns, fps), [], turns, fps), windowAims(turns, fps));

    // The strength bar and the date stamp: side by side on the wide frame, the bar under the stamp on a Short's.
    const marks = { dates: [{ start: 0, text: "June 1389" }], strength: [{ start: 0, sides: [{ label: "Ottomans", color: "#3a3", count: "30,000", value: 30_000 }, { label: "Serbs", color: "#35b", count: "25,000", value: 25_000 }] }] } as unknown as V3GeoMap;
    const overlap = (a: { x0: number; y0: number; x1: number; y1: number }, b: typeof a) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    const [wideDate, wideBar] = hudBoxes(marks, 10, 1920, 1080);
    assert.deepEqual([wideBar!.y1, overlap(wideDate!, wideBar!)], [150, false], "the 16:9 frame as before");
    const [tallDate, tallBar] = hudBoxes(marks, 10, 1080, 1920);
    assert.ok(tallBar!.y0 === 0 && barTop(1080, 1920) * 1 > tallDate!.y1 - 1, "the bar's top under the stamp");
    assert.ok(overlap(tallDate!, tallBar!), "their boxes meet: names are kept from under both");
  });

  await scenario("W3 the Zanzibar Short's map (owner-approved jobs, 3 Nov 2026): events land on the words that tell them, the window sees the sinking, badges stay whole in the frame, long scrolls keep names off", () => {
    const fps = 30;
    // "At 9:00 sharp, the British ships open fire. The palace is hit. The royal yacht? Sunk before…" (line 0) — the writer
    // put the fleet's fire on line 1, which never says it.
    const lines = [
      { start: 10, words: [{ text: "At", start: 0.1, end: 0.2 }, { text: "open", start: 2, end: 2.2 }, { text: "fire.", start: 2.24, end: 2.6 }, { text: "hit.", start: 3.4, end: 3.6 }, { text: "yacht?", start: 4.7, end: 5 }, { text: "Sunk", start: 5.5, end: 5.8 }] },
      { start: 20, words: [{ text: "Maybe", start: 0, end: 0.3 }, { text: "basement.", start: 1, end: 1.4 }] },
    ];
    assert.equal(toldWordAt(lines, 0, TOLD_WORDS.kayip), 15.5, "punctuation off, on the episode's clock");
    assert.equal(toldWordAt(lines, 1, TOLD_WORDS.ates), 12.24, "the line that says it, nearest first");
    assert.equal(toldWordAt(lines, 1, /^tea$/i), undefined);
    assert.equal(toldWordAt(lines, undefined, TOLD_WORDS.ates), undefined);
    for (const w of ["sunk", "sank", "sinks", "destroyed", "battı", "batırıldı"]) assert.ok(TOLD_WORDS.kayip.test(w), w);
    for (const w of ["fire", "shelled", "bombardment", "ateş", "bombalandı"]) assert.ok(TOLD_WORDS.ates.test(w), w);
    for (const w of ["hit", "ablaze", "burning", "yandı", "alevler"]) assert.ok(TOLD_WORDS.yangin.test(w), w);
    // A badge's X on the word telling the death (Siege of Baghdad, 13 Nov 2026: Tayyar Mehmed Pasha crossed out 7 s early).
    for (const w of ["shot", "killed", "slain", "falls", "öldü", "öldürüldü", "şehit"]) assert.ok(TOLD_WORDS.olum.test(w), w);
    for (const w of ["shoots", "fallback", "deadline"]) assert.ok(!TOLD_WORDS.olum.test(w), w);
    assert.ok(!TOLD_WORDS.kayip.test("sunset") && !TOLD_WORDS.ates.test("fireworks") && !TOLD_WORDS.yangin.test("history"));
    // "fire" alone is the guns'; "caught fire" (the remake's "The palace, made mostly of wood, caught fire immediately") the place's.
    assert.ok(!TOLD_WORDS.yangin.test("fire") && TOLD_WORDS.yangin.test("caught fire") && TOLD_WORDS.yangin.test("set fire"));
    const remake = [{ start: 0, words: [{ text: "opened", start: 1, end: 1.3 }, { text: "fire.", start: 1.3, end: 1.6 }, { text: "wood,", start: 3, end: 3.3 }, { text: "caught", start: 3.4, end: 3.7 }, { text: "fire", start: 3.7, end: 4 }] }];
    assert.equal(toldWordAt(remake, 0, TOLD_WORDS.yangin), 3.7, "on the pair's second word");
    assert.equal(toldWordAt(remake, 0, TOLD_WORDS.ates), 1.3, "the guns' fire comes first");

    // Built map: the shot starts at 10 s; the fleet fires on "fire", the palace burns on "hit" (not before the shells
    // land), the yacht's first loss on "Sunk".
    const square = [[[39.1, -6.25], [39.25, -6.25], [39.25, -6.05], [39.1, -6.05], [39.1, -6.25]] as const] as const;
    const data = { land: [square], lakes: [], rivers: [], countries: new Map() };
    const zan: SceneMap = {
      merkez: [39.19, -6.16],
      genislik_km: 8,
      araclar: [
        { tur: "gemi", renk: "#2e6fd1", sayi: 5, konum: [39.15, -6.2], satir: 0, hedef: [39.19, -6.16], ates_satir: 1 },
        { tur: "gemi", renk: "#b3263a", sayi: 1, konum: [39.24, -6.1], satir: 0, kayip: 1, kayip_satir: 0 },
      ],
      yanginlar: [{ konum: [39.19, -6.16], satir: 0 }],
    } as unknown as SceneMap;
    const local = (sec: number) => Math.round(sec * fps) - 10 * fps;
    const toldAt = (i: number | undefined, w: RegExp) => {
      const s = toldWordAt(lines, i, w);
      return s === undefined ? undefined : local(s);
    };
    const start = (i: number | undefined) => (i !== undefined && lines[i] ? local(lines[i]!.start) : 0);
    const told = buildGeoMap(zan, data as never, 1920, 1080, start, { toldAt, fps });
    const [fleet, yacht] = told.vehicles!;
    assert.equal(fleet!.fireStart, local(12.24), "on 'fire.' in line 0");
    assert.equal(told.fires![0]!.start, local(13.4), "on 'hit.', after the shells land");
    assert.equal(yacht!.lossStart! + Math.round(yacht!.losses![0]! * fps), local(15.5), "goes down on 'Sunk'");
    // Without words (or a line that tells nothing) the line starts as before; a fire never before its shells land.
    const plain = buildGeoMap(zan, data as never, 1920, 1080, start, { fps });
    assert.deepEqual([plain.vehicles![0]!.fireStart, plain.vehicles![1]!.lossStart, plain.fires![0]!.start], [start(1), start(0), start(1) + fps]);

    // The window: the sinking is a beat when the first one goes down, a fire where it starts.
    const beats = mapBeats(told, fps);
    const sink = local(15.5);
    assert.ok(beats.some((b) => b.frame === sink), JSON.stringify(beats.map((b) => b.frame)));
    assert.ok(beats.some((b) => b.frame === told.fires![0]!.start));

    // A badge stays whole: slid in from the edge while its place is in view, fading as its place leaves.
    const view = { x0: 600, y0: 0, x1: 1200, y1: 1080 };
    const size = { half: 180, up: 131 };
    assert.deepEqual(badgeEdgeFit({ x: 900, y: 500 }, size, view, 14, 60), { dx: 0, dy: 0, alpha: 1 });
    assert.deepEqual(badgeEdgeFit({ x: 1150, y: 500 }, size, view, 14, 60), { dx: 1186 - 1330, dy: 0, alpha: 1 }, "slid left, whole");
    assert.equal(badgeEdgeFit({ x: 1230, y: 500 }, size, view, 14, 60).alpha, 0.5, "its place 30 px out: half faded");
    assert.equal(badgeEdgeFit({ x: 1300, y: 500 }, size, view, 14, 60).alpha, 0, "gone");
    assert.equal(badgeEdgeFit({ x: 900, y: 60 }, size, view, 14, 60).dy, 85, "pushed down from the top");
    assert.equal(badgeEdgeFit({ x: 900, y: 500 }, { half: 400, up: 131 }, view, 14, 60).dx, 0, "wider than the view: centred");
    assert.deepEqual(badgeExtent("Sultan Khalid bin Barghash", true), { half: 178.5, up: 131 });
    // Together (the remake, 4 Nov 2026): Rawson's badge cut by the left edge must not slide onto Khalid's beside it —
    // it stays and fades as the edge cuts in; a badge with room still slides.
    const pair = badgeEdgeFits(
      [
        { at: { x: 660, y: 500 }, size, shown: 1 },
        { at: { x: 1000, y: 500 }, size, shown: 1 },
      ],
      view,
      14,
      60,
    );
    assert.deepEqual([pair[0]!.dx, pair[0]!.alpha], [0, 0], "120 of its 360 px cut: gone, not slid onto Khalid");
    assert.deepEqual(pair[1], { dx: 0, dy: 0, alpha: 1 }, "Khalid, whole inside, untouched");
    const alone = badgeEdgeFits([{ at: { x: 660, y: 500 }, size, shown: 1 }, { at: { x: 1000, y: 500 }, size, shown: 0 }], view, 14, 60);
    assert.equal(alone[0]!.dx, 134, "the other not on the map yet: it slides in");
    const slight = badgeEdgeFits([{ at: { x: 760, y: 500 }, size, shown: 1 }, { at: { x: 1000, y: 500 }, size, shown: 1 }], view, 14, 60);
    assert.ok(slight[0]!.dx === 0 && slight[0]!.alpha < 0.5 && slight[1]!.alpha === 1, "20 px cut beside a whole one: mostly gone — one whole badge, not two half ones");
    // Both cut (the window between them): the less cut one comes in whole, the other goes; the speaker comes first.
    const both = badgeEdgeFits([{ at: { x: 640, y: 500 }, size, shown: 1 }, { at: { x: 1100, y: 500 }, size, shown: 1 }], view, 14, 60);
    assert.deepEqual([both[1]!.dx, both[1]!.alpha, both[0]!.alpha], [-94, 1, 0]);
    const talking = badgeEdgeFits([{ at: { x: 640, y: 500 }, size, shown: 1, priority: 1 }, { at: { x: 1100, y: 500 }, size, shown: 1 }], view, 14, 60);
    assert.deepEqual([talking[0]!.dx, talking[0]!.alpha, talking[1]!.alpha], [154, 1, 0]);

    // The close map keeps names off a badge's real scroll: "Sultan Khalid bin Barghash" is ~360 px wide, not 150.
    const box = badgeBox("Sultan Khalid bin Barghash", true);
    assert.ok(box.x1 - box.x0 > 380 && box.y0 < -140, JSON.stringify(box));
    assert.ok(badgeBox("Ali", true).x1 >= 49 && badgeBox("Ali", false).x1 >= 54, "a short name: the ring's width");
  });

  await scenario("W4 the Waterloo Short's battle labels (owner-approved job, 6 Nov 2026): kept whole in the frame, off the date stamp, the badges and each other", () => {
    // The quality brain's layout faults of the final cut, in the frame's own px (1080×1920, world = screen here).
    const view = { x0: 0, y0: 0, x1: 1080, y1: 1920 };
    const o = { margin: 12, fade: 40, reach: 8 * 27 };
    const cut = (p: { x: number; y: number }, half: { x: number; y: number }) => p.x - half.x < view.x0 || p.x + half.x > view.x1 || p.y - half.y < view.y0 || p.y + half.y > view.y1;
    const meets = (p: { x: number; y: number }, half: { x: number; y: number }, b: { x0: number; y0: number; x1: number; y1: number }) => p.x - half.x < b.x1 && b.x0 < p.x + half.x && p.y - half.y < b.y1 && b.y0 < p.y + half.y;
    // "French infantry" 173 px past the left edge while its unit stands at the edge: slid in whole.
    const infantry =labelSpot({ x: -173 + 167, y: 585 }, { x: 167, y: 27 }, { x: 40, y: 640 }, view, [], o);
    assert.equal(infantry.alpha, 1);
    assert.ok(!cut(infantry, { x: 167, y: 27 }), JSON.stringify(infantry));
    assert.equal(infantry.x, 12 + 167, "just inside the margin");
    // Its unit gone past the edge: the label goes with it instead of standing cut or pointing at nothing.
    assert.equal(labelSpot({ x: 1387 + 185, y: 1492 }, { x: 185, y: 27 }, { x: 1150, y: 1492 }, view, [], o).alpha, 0);
    // "74,326 men" under the date stamp "Afternoon, 18 June 1815": moved just below it, not over it.
    const stamp = { x0: 403, y0: 30, x1: 1034, y1: 94 };
    const men = labelSpot({ x: 566, y: 60 }, { x: 138, y: 32 }, { x: 566, y: 260 }, view, [stamp], o);
    assert.ok(!meets(men, { x: 138, y: 32 }, stamp) && men.alpha === 1, JSON.stringify(men));
    assert.ok(men.y - 32 >= stamp.y1 && men.y - 32 - stamp.y1 < 20, "the nearest free place: right under the stamp");
    // "Prussian infantry" inside Blücher's badge: out under it; and a second label settled after it does not take that place.
    const blucher = { x0: 306, y0: 1326, x1: 1053, y1: 1576 };
    const pruss = labelSpot({ x: 721, y: 1488 }, { x: 185, y: 27 }, { x: 721, y: 1420 }, view, [blucher], o);
    assert.ok(!meets(pruss, { x: 185, y: 27 }, blucher) && pruss.alpha === 1, JSON.stringify(pruss));
    const taken = { x0: pruss.x - 185, x1: pruss.x + 185, y0: pruss.y - 27, y1: pruss.y + 27 };
    const other = labelSpot({ x: 721, y: 1488 }, { x: 150, y: 27 }, { x: 721, y: 1420 }, view, [blucher, taken], o);
    assert.ok(other.alpha === 0 || (!meets(other, { x: 150, y: 27 }, taken) && !meets(other, { x: 150, y: 27 }, blucher)), JSON.stringify(other));
    // No free place within reach: it fades rather than print over the badge.
    const wall = { x0: 0, y0: 1000, x1: 1080, y1: 1920 };
    assert.equal(labelSpot({ x: 540, y: 1488 }, { x: 185, y: 27 }, { x: 540, y: 1488 }, view, [wall], { ...o, reach: 100 }).alpha, 0);
    // Nothing in the way: the label stays where its formation put it.
    assert.deepEqual(labelSpot({ x: 540, y: 900 }, { x: 140, y: 30 }, { x: 540, y: 960 }, view, [stamp], o), { x: 540, y: 900, alpha: 1 });
  });

  await scenario("W5 close-battle moves in the narrator's order (owner, 9 Nov 2026: \"anlatırken videoda başka hareket veya gösterim olmaması lazım\"): each unit sets off on its name, the unnamed after, a hold stays still, one step per line", () => {
    // The Cannae Short: on one line all six units set off at its first frame and a holding unit turned as the enemy moved.
    const at = (x: number, y: number) => ({ x, y });
    const line = (y: number, n: number, x0: number) => Array.from({ length: n }, (_, i) => at(x0 + i * 60, y));
    const units = [
      { side: "Romans", name: "Roman heavy infantry", kind: "kilicli", steps: [{ start: 0, points: line(300, 3, 500), alive: 3 }, { start: 90, points: line(420, 3, 500), alive: 3 }] },
      { side: "Romans", name: "Roman cavalry", kind: "suvari", steps: [{ start: 0, points: line(300, 2, 900), alive: 2 }, { start: 90, points: line(300, 2, 200), alive: 2 }] },
      { side: "Carthaginians", name: "Gauls and Spaniards", kind: "kilicli", steps: [{ start: 0, points: line(600, 3, 500), alive: 3 }, { start: 90, points: line(560, 3, 500), alive: 3 }] },
      { side: "Carthaginians", name: "Carthaginian cavalry", kind: "suvari", steps: [{ start: 0, points: line(600, 2, 200), alive: 2 }, { start: 90, points: line(600, 2, 900), alive: 2 }] },
      // Told to hold on line 1; its formation was rebuilt facing the moved enemy (turned a little).
      { side: "Carthaginians", name: "African veterans", kind: "kilicli", steps: [{ start: 0, points: line(500, 2, 1100), alive: 2 }, { start: 90, points: line(510, 2, 1105), alive: 2 }, { start: 200, points: line(400, 2, 1100), alive: 2 }, { start: 200, points: line(380, 2, 1100), alive: 1, losses: [0.4] }] },
    ];
    const src = (holds: boolean[], lines: number[]) => lines.map((satir, i) => ({ satir, hold: holds[i] ?? false }));
    const sources = [src([false, false], [0, 1]), src([false, false], [0, 1]), src([false, false], [0, 1]), src([false, false], [0, 1]), src([false, true, false, false], [0, 1, 2, 2])];
    // Line 1 (frames 90–300): "Hannibal's center, the Gauls and Spaniards, bulges forward; the Roman heavy infantry push in."
    const words: Record<number, { w: string; f: number }[]> = { 1: [["Hannibal's", 92], ["center", 100], ["the", 110], ["Gauls", 118], ["and", 125], ["Spaniards", 130], ["bulges", 140], ["forward", 150], ["the", 165], ["Roman", 172], ["heavy", 180], ["infantry", 188], ["push", 196], ["in", 200]].map(([w, f]) => ({ w: w as string, f: f as number })) };
    const told = (l: number, re: RegExp) => words[l]?.find((x) => re.test(x.w.replace(/[^\p{L}\p{N}'’-]+/gu, "")))?.f;
    const times = { start: (l: number) => [0, 90, 200][l]!, end: (l: number) => [89, 300, 400][l], told };
    const out = narrateMoves(units, sources, times, 30, (n) => Array.from({ length: n }, (_, j) => 0.4 + j));
    const startOf = (ui: number, si: number) => out.units[ui]!.steps[si]!.start;
    // Named units on their words, in the order told: "Gauls" (118) before "heavy" (180).
    assert.equal(startOf(2, 1), 118, "Gauls and Spaniards on 'Gauls'");
    assert.equal(startOf(0, 1), 180, "the heavy infantry on 'heavy', not on 'Roman' — both Roman units carry that word");
    // Not named (two cavalries: neither kind nor side tells which): one after another once the named ones are under way.
    assert.deepEqual([startOf(1, 1), startOf(3, 1)], [180 + 48, 180 + 96]);
    // The hold keeps its places exactly; its later move is still a move.
    assert.equal(out.units[4]!.steps[1]!.points, out.units[4]!.steps[0]!.points);
    assert.ok(!out.moved.has("4|1"), "a hold is no move");
    // Two formations for one line are one step: the later stands, its loss counted from the line before.
    assert.equal(out.units[4]!.steps.length, 3);
    assert.deepEqual([out.units[4]!.steps[2]!.alive, out.units[4]!.steps[2]!.losses, out.units[4]!.steps[2]!.points[0]], [1, [0.4], at(1100, 380)]);
    assert.equal(out.moved.get("2|1"), 118, "the arrow and callout of a move find its start");
    // A word only one unit has is its own; one its side's units share names them together; one another side's unit
    // carries names neither.
    const re = unitWords([{ name: "African veterans", side: "C" }, { name: "African veterans (right)", side: "C" }, { name: "Gauls and Spaniards", side: "C" }, { name: "Roman cavalry", side: "R" }, { name: "Carthaginian cavalry", side: "C" }]);
    assert.deepEqual([re[0]!.own, re[0]!.group?.test("African"), re[1]!.group?.test("veterans"), re[2]!.own?.test("Spaniards"), re[3]!.own?.test("Roman"), re[3]!.own?.test("cavalry") ?? false], [undefined, true, true, true, true, false]);
    assert.equal(wordStem("Hannibal's"), "hannibal");
    // The Cannae line itself: "The African veterans swing in. Hasdrubal's horsemen hit the Roman rear." — both African
    // wings on "African", together; the Carthaginian horse on "horsemen"; the Roman cavalry, named by no word of its
    // own, on "Roman" (its side's shared word), after the horse is under way.
    const wing = (x: number) => ({ start: 0, points: [at(x, 500), at(x, 560)], alive: 2 });
    const turned = (x: number) => ({ start: 90, points: [at(x, 400), at(x, 460)], alive: 2 });
    const cannae = [
      { side: "Carthaginians", name: "African veterans", kind: "kilicli", steps: [wing(300), turned(500)] },
      { side: "Carthaginians", name: "African veterans (right)", kind: "kilicli", steps: [wing(900), turned(700)] },
      { side: "Carthaginians", name: "Carthaginian cavalry", kind: "suvari", steps: [wing(200), turned(1000)] },
      { side: "Romans", name: "Roman cavalry", kind: "suvari", steps: [wing(1000), turned(200)] },
    ];
    const said: Record<number, { w: string; f: number }[]> = { 1: [["The", 90], ["African", 96], ["veterans", 104], ["swing", 112], ["in", 118], ["Hasdrubal's", 130], ["horsemen", 140], ["hit", 150], ["the", 154], ["Roman", 158], ["rear", 166]].map(([w, f]) => ({ w: w as string, f: f as number })) };
    const out2 = narrateMoves(cannae, cannae.map(() => src([false, false], [0, 1])), { start: (l: number) => [0, 90][l]!, end: (l: number) => [89, 300][l], told: (l: number, r: RegExp) => said[l]?.find((x) => r.test(x.w.replace(/[^\p{L}\p{N}'’-]+/gu, "")))?.f }, 30, (n) => Array.from({ length: n }, () => 0.4));
    assert.deepEqual(out2.units.map((u) => u.steps[1]!.start), [96, 96, 144, 192]);
  });

  await scenario("W5 the Taranto Short (11 Nov 2026, owner: \"no enactment on the map; the viewer must live the moment\"): each line's acting units framed in the window, ships in clear water, a lone character beside the action", () => {
    const win = shortWindow(STAGE_SIZE, SHORTS_SIZE);
    assert.ok(Math.abs(win.width - 0.3164) < 0.001 && win.aspect === 0.5625, JSON.stringify(win));
    // s5 as delivered: two waves of six planes, three battleships, RouteZoom's 5 km stops on the planes' lines.
    const s5: SceneMap = {
      merkez: [17.25, 40.47],
      genislik_km: 10,
      araclar: [
        { tur: "ucak", renk: "#3a7e6b", sayi: 6, konum: [17.23, 40.49], satir: 0, yol: [[17.23, 40.49], [17.25, 40.47]], yol_satir: 1, kayip: 1, kayip_satir: 2 },
        { tur: "ucak", renk: "#3a7e6b", sayi: 6, konum: [17.27, 40.45], satir: 2, yol: [[17.27, 40.45], [17.25, 40.47]], yol_satir: 3, kayip: 1, kayip_satir: 3 },
        { tur: "gemi", renk: "#b3263a", sayi: 3, konum: [17.25, 40.47], satir: 0, kayip: 1, kayip_satir: 1 },
      ],
      kamera: [{ satir: 1, merkez: [17.24, 40.48], genislik_km: 5 }, { satir: 3, merkez: [17.26, 40.46], genislik_km: 5 }],
    };
    assert.equal(framesAction(lineAction(s5, 0), s5.merkez!, 10, win, true), false, "line 0: the planes' wedge reaches the frame's top");
    assert.equal(framesAction(lineAction(s5, 1), [17.24, 40.48], 5, win, true), false, "line 1: a 1.7 km run is wider than a 5 km stop's window");
    assert.equal(framesAction(lineAction(s5, 2), [17.24, 40.48], 5, win, true), false, "line 2: the second wave off the stage");
    const framed = frameLineAction(s5, win);
    assert.deepEqual(framed.lines, [0, 1, 2, 3]);
    for (const line of [0, 1, 2, 3]) {
      const k = framed.map.kamera!.filter((c) => c.satir <= line).pop()!;
      assert.ok(framesAction(lineAction(s5, line), k.merkez, k.genislik_km, win, true), `line ${line} framed by ${JSON.stringify(k)}`);
    }
    // A stop that already frames its line is kept: the 16:9 window holds the same raid on a 15 km map.
    assert.equal(frameLineAction({ ...s5, genislik_km: 15, kamera: [] }, { width: 1, aspect: 0.5625 }).lines.length, 0);
    // One fleet at one place on a close map is a speck: the camera moves in to a few streets; a wide map only pans.
    const speck = frameLineAction({ merkez: [17.25, 40.47], genislik_km: 10, araclar: [{ tur: "gemi", renk: "#b3263a", sayi: 3, konum: [17.25, 40.47], satir: 0 }] }, win);
    assert.deepEqual(speck.map.kamera, [{ satir: 0, merkez: [17.25, 40.47], genislik_km: CLOSE_MIN_ZOOM_KM }]);
    const far = frameLineAction({ merkez: [17.2, 40.5], genislik_km: 1200, araclar: [{ tur: "gemi", renk: "#2e4a7d", konum: [8.0, 40.5], satir: 1 }] }, win);
    assert.deepEqual(far.map.kamera, [{ satir: 1, merkez: [8, 40.5], genislik_km: 1200 }]);

    // Ships in clear water: land west of 29.0 with a small dock cut into the quay beside the written place.
    const square = [[[[28, 40], [29, 40], [29, 42], [28, 42], [28, 40]]]];
    const dock = [[[[28.996, 41.039], [28.9995, 41.039], [28.9995, 41.041], [28.996, 41.041], [28.996, 41.039]]]];
    const data = withCoast({ land: [], lakes: [], rivers: [], countries: new Map() } as never, { land: square as never, water: dock as never });
    const harbour: SceneMap = { merkez: [28.99, 41.04], genislik_km: 10, araclar: [{ tur: "gemi", renk: "#b3263a", konum: [28.995, 41.04], satir: 0 }, { tur: "gemi", renk: "#b3263a", sayi: 3, konum: [28.995, 41.04], satir: 0 }] };
    const { onLand } = landTest(harbour, data, mapView(harbour.merkez!, 10, 1920, 1080));
    const [one, three] = shipStarts(harbour, onLand, true, 1920);
    assert.ok(one![0] < 29.0 && !onLand([one![0], one![1]]), `one ship: the nearest water, the dock, as before (${one})`);
    assert.ok(three![0] > 29.003, `three ships: clear water off the quay, not the dock (${three})`);
    assert.deepEqual(withShipsAfloat(harbour, data, 1920, 1080).araclar![1]!.konum, [three![0], three![1]], "the framing sees them where they are drawn");

    // A lone character over the map: s6's sailor stood at 0.26, the ships (1053, 486) and the admiral (960, 540) off his window.
    const marks = [{ name: "gemi ×3", x: 1053, y: 486, reach: 63 }, { name: "Campioni", x: 960, y: 540, reach: 70 }];
    const at = besideAction(marks, 0.26, 1920, 1080, win)!;
    const centre = loneWindowCentre(at, (1053 + 960) / 2 / 1920, win);
    assert.ok(marks.every((m) => Math.abs(m.x - centre * 1920) <= (win.width / 2) * 1920 - m.reach && !behindFigure(m, at, 1920, 1080)), `beside at ${at}, window at ${centre}`);
    assert.equal(besideAction(marks, at, 1920, 1080, win), undefined, "already beside: kept");

    // The whole Short: a fleet written on land, a sailor speaking over the map — nothing acts out of the window or behind him.
    const ep = sampleEpisode();
    const cast: Episode["oyuncu_kadrosu"] = [ep.oyuncu_kadrosu[0]!, { ...castBase, id: "sailor", ad: "Giuseppe", rol: "Italian sailor", ses_id: "sailor" }];
    const scene: Episode["sahneler"][number] = {
      ...ep.sahneler[0]!,
      id: "t-liman",
      mekan: "Close map: the harbour",
      harita: { merkez: [28.97, 41.04], genislik_km: 10, araclar: [{ tur: "gemi", renk: "#b3263a", sayi: 3, konum: [28.99, 41.04], satir: 0, kayip: 1, kayip_satir: 1 }] },
      satirlar: [
        { karakter: "anlatici", metin: "The battleship sinks at her mooring.", duygu: "notr" },
        { karakter: "sailor", metin: "I just polished that deck!", duygu: "uzgun", balon: "I just polished that!" },
      ],
    };
    const episode: Episode = { ...ep, donem: "1940", oyuncu_kadrosu: cast, sahneler: [scene] };
    const tl = buildTimeline(episode, [[fakeAudio(3), fakeAudio(3)]]);
    const plan = buildRenderPlan({
      episode,
      timeline: tl,
      cast: toRenderCast(cast, "kukla"),
      accessories: [],
      backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }],
      mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never,
      coasts: new Map([["t-liman", { land: square as never, water: [] }]]),
      fps: 30,
      ...STAGE_SIZE,
      output: SHORTS_SIZE,
      endCard: false,
      showCaptions: false,
    });
    assert.equal(plan.shots[0]!.performers.length, 1);
    assert.deepEqual(mapFramingFaults(plan), [], JSON.stringify(mapFramingFaults(plan)));
  });

  await scenario("W6 the Taranto Short's follow-ups (owner, 11 Nov 2026): what points at a ship goes where it is drawn, ships stand where their battle was, a badge's step aside and a camera move are framed, a night map", async () => {
    const win = shortWindow(STAGE_SIZE, SHORTS_SIZE);
    // Land west of 29.0 with a small dock: three battleships written on the quay are drawn in clear water off it.
    const square = [[[[28, 40], [29, 40], [29, 42], [28, 42], [28, 40]]]];
    const dock = [[[[28.996, 41.039], [28.9995, 41.039], [28.9995, 41.041], [28.996, 41.041], [28.996, 41.039]]]];
    const data = withCoast({ land: [], lakes: [], rivers: [], countries: new Map() } as never, { land: square as never, water: dock as never });
    const quay: [number, number] = [28.995, 41.04];
    const harbour: SceneMap = {
      merkez: [28.99, 41.04],
      genislik_km: 10,
      zaman: "gece",
      araclar: [
        { tur: "ucak", renk: "#3a7e6b", sayi: 6, konum: [28.97, 41.05], satir: 0, yol: [[28.97, 41.05], quay], yol_satir: 0, hedef: quay },
        { tur: "gemi", renk: "#b3263a", sayi: 3, konum: quay, satir: 0, kayip: 1, kayip_satir: 0 },
      ],
      rozetler: [{ karakter: "mehmed", konum: quay, satir: 0 }],
    };
    // Item 1: the planes' route end, their target and the admiral's badge follow the ships into the water.
    const drawn = withShipsAfloat(harbour, data, 1920, 1080);
    const ship = drawn.araclar![1]!.konum;
    assert.ok(ship[0] > 29.003, `the ships in clear water (${ship})`);
    assert.deepEqual([drawn.araclar![0]!.yol![1], drawn.araclar![0]!.hedef, drawn.rozetler![0]!.konum], [ship, ship, ship]);
    // (W7: the planes, written on land, now come in over the water and their route starts there.)
    assert.deepEqual(drawn.araclar![0]!.yol![0], drawn.araclar![0]!.konum, "the planes' route starts where they are drawn");
    const geo = buildGeoMap(harbour, data, 1920, 1080, (index, order) => (index !== undefined ? index * 90 : order * 36), { fps: 30 });
    const [planes, ships] = geo.vehicles!;
    assert.deepEqual([planes!.path[planes!.path.length - 1], planes!.target], [ships!.path[0], ships!.path[0]], "the planes fly to the ships as drawn and aim at them");
    // The battleship goes down after the torpedoes land, not before (a second after they are dropped).
    assert.ok(ships!.lossStart! >= planes!.fireStart! + 30, `loss ${ships!.lossStart} after the shot ${planes!.fireStart}`);
    assert.ok(TOLD_WORDS.ates.test("Torpedoes") && TOLD_WORDS.ates.test("bombs") && !TOLD_WORDS.ates.test("nets"), "a plane's fire is told by its torpedoes and bombs");
    // The night map: the script's "zaman" reaches the drawn map; the validator knows the times of day.
    assert.equal(geo.zaman, "gece");
    const ep = sampleEpisode();
    const night = (zaman: string) => validateEpisode({ ...ep, sahneler: [{ ...ep.sahneler[0]!, harita: { merkez: [17.25, 40.47], genislik_km: 10, zaman } }] } as never);
    assert.ok(night("gece").ok, JSON.stringify(night("gece").errors));
    assert.ok(night("midnight").errors.some((e) => e.path.endsWith("harita.zaman")), "an unknown time of day is refused");

    // Item 7: s5 at 16.9 s — the admiral's badge on the planes' end steps a little aside (MapBuilder), the window follows
    // it and the second wave was cut. Its step is part of what the camera frames.
    const s5: SceneMap = {
      merkez: [17.25, 40.47],
      genislik_km: 10,
      araclar: [{ tur: "ucak", renk: "#3a7e6b", sayi: 6, konum: [17.27, 40.45], satir: 3, yol: [[17.27, 40.45], [17.25, 40.47]], yol_satir: 3, kayip: 1, kayip_satir: 3 }],
      rozetler: [{ karakter: "luigi", konum: [17.25, 40.47], satir: 3 }],
      kamera: [{ satir: 3, merkez: [17.26, 40.46], genislik_km: 5 }],
    };
    const acting = lineAction(s5, 3);
    assert.ok(acting.some((p) => p.driftKm && Math.abs(p.driftKm - (55 * 10) / 1920) < 1e-9), "the badge may stand a step off its place");
    const framed = frameLineAction(s5, win);
    const k = framed.map.kamera!.find((c) => c.satir === 3)!;
    assert.ok(framesAction(acting, k.merkez, k.genislik_km, win, true));
    // Even with the badge a step to the far side, every drawing is inside the window centred on them all.
    const kx = 111.32 * Math.cos((k.merkez[1] * Math.PI) / 180);
    const xs = [...acting.map((p) => (p.at[0] - k.merkez[0]) * kx), (17.25 - k.merkez[0]) * kx - acting.find((p) => p.driftKm)!.driftKm!];
    const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
    const reach = (153 * 0.5625 * k.genislik_km) / 1080;
    assert.ok(xs.every((x) => Math.abs(x - mid) + reach <= (k.genislik_km * win.width) / 2 + 1e-9), JSON.stringify({ k, xs, mid }));

    // s6 at 9.3 s: the camera closed in on the ships and brought the admiral's badge, up since the start, half behind the
    // sailor — no event happened then, so the check never looked (the plan's own numbers).
    const plan = {
      fps: 30,
      width: 1080,
      height: 1920,
      stage: { width: 1920, height: 1080 },
      shots: [
        {
          id: "s6-battleships-hit",
          start: 0,
          duration: 400,
          performers: [{ x: 0.3955, moves: [] }],
          geoMap: {
            world: { width: 5280, height: 2970 },
            camera: [{ frame: 0, x: 2640, y: 1485, zoom: 0.4 }, { frame: 280, x: 2944.9, y: 1175.1, zoom: 1 }],
            badges: [{ castId: "a", label: "Admiral Inigo Campioni", start: 9, path: [{ x: 2640, y: 1485 }] }],
            vehicles: [{ kind: "gemi", color: "#b3263a", count: 3, start: 9, lossStart: 237, losses: [0], path: [{ x: 2945.5, y: 1177.5 }] }],
          },
        },
      ],
    };
    assert.deepEqual(mapFramingFaults(plan as never), [{ at: 9.3, shot: "s6-battleships-hit", ayrinti: "kamera hareketiyle Admiral Inigo Campioni karakterin arkasında" }]);
    // As rebuilt with the badge standing with its fleet (item 1): the camera closes in on both with line 0, and the sailor
    // stands beside them.
    const beside = { ...plan, shots: [{ ...plan.shots[0]!, performers: [{ x: 0.6045, moves: [] }], geoMap: { ...plan.shots[0]!.geoMap, camera: [{ frame: 0, x: 2640, y: 1485, zoom: 0.4 }, { frame: 9, x: 2944.9, y: 1175.1, zoom: 1 }], badges: [{ ...plan.shots[0]!.geoMap.badges[0]!, path: [{ x: 2848.3, y: 1080.3 }] }] } }] };
    assert.deepEqual(mapFramingFaults(beside as never), []);

    // Item 7: the ships were drawn in the Mar Piccolo — the writer put them on the town and the nearest water was there;
    // the battle's own article stands in the Mar Grande. The place check now looks at the ships where a fleet fights.
    const taranto: [number, number] = [17.25, 40.47];
    const asked: string[] = [];
    const lookup = async (q: string) => {
      asked.push(q);
      if (q === "Battle of Taranto") return [{ title: "Battle of Taranto", lon: 17.2075, lat: 40.4511 }, { title: "Taranto", lon: 17.2431, lat: 40.4711 }];
      if (q === "Taranto") return [{ title: "Taranto", lon: 17.2431, lat: 40.4711 }];
      return [];
    };
    const scene = (id: string, harita: SceneMap) => ({ ...ep.sahneler[0]!, id, harita });
    const story: Episode = {
      ...ep,
      donem: "1940",
      sahneler: [
        scene("s3", { merkez: taranto, genislik_km: 30, sehirler: [{ ad: "Taranto", konum: taranto }], araclar: [{ tur: "gemi", renk: "#b3263a", sayi: 6, konum: taranto, satir: 0 }] }),
        scene("s5", { merkez: taranto, genislik_km: 10, araclar: [{ tur: "ucak", renk: "#3a7e6b", sayi: 6, konum: [17.23, 40.49], satir: 0, yol: [[17.23, 40.49], taranto], yol_satir: 1, hedef: taranto }, { tur: "gemi", renk: "#b3263a", sayi: 3, konum: taranto, satir: 0, kayip: 1, kayip_satir: 1 }], rozetler: [{ karakter: "halil", konum: taranto, satir: 0 }] }),
        scene("s7", { merkez: [15.5, 41.5], genislik_km: 600, sehirler: [{ ad: "Taranto", konum: taranto }], araclar: [{ tur: "gemi", renk: "#b3263a", sayi: 3, konum: taranto, satir: 0, yol: [taranto, [14.25, 40.85]], yol_satir: 1 }] }),
      ],
    };
    const checked = await checkEpisodePlaces(story, lookup);
    const grande: [number, number] = [17.2075, 40.4511];
    const [s3, s5b, s7] = checked.episode.sahneler.map((s) => s.harita!);
    assert.deepEqual(s3!.araclar![0]!.konum, grande, "the harbour's fleet at the battle's place");
    assert.deepEqual(s3!.sehirler![0]!.konum, taranto, "the town stays (0.6 km from its article, inside the 1.2 km of a 30 km map)");
    assert.deepEqual([s5b!.araclar![1]!.konum, s5b!.araclar![0]!.yol![1], s5b!.araclar![0]!.hedef, s5b!.rozetler![0]!.konum], [grande, grande, grande, grande], "the planes, their aim and the admiral's badge go with the ships");
    assert.deepEqual(s5b!.araclar![0]!.konum, [17.23, 40.49]);
    assert.deepEqual(s7!.araclar![0]!.konum, taranto, "a wide map's fleet keeps the town (40 km tolerance)");
    assert.deepEqual(checked.fixes.filter((x) => x.tur === "arac").map((x) => [x.sahne, x.kaynak, x.km]), [["s3", "Wikipedia: Battle of Taranto", 4.2], ["s5", "Wikipedia: Battle of Taranto", 4.2]]);
    assert.equal(asked.filter((q) => q === "Battle of Taranto").length, 2, "asked once a map");
    // Where no fleet fights, ships are not looked up.
    asked.length = 0;
    const calm = await checkEpisodePlaces({ ...story, sahneler: [story.sahneler[0]!] }, lookup);
    assert.deepEqual([calm.episode.sahneler[0]!.harita!.araclar![0]!.konum, asked.includes("Battle of Taranto")], [taranto, false]);
    // An offline Wikipedia moves nothing and says so.
    const offline = await checkEpisodePlaces(story, async (q) => (q.startsWith("Battle of") ? Promise.reject(new Error("offline")) : lookup(q)));
    assert.deepEqual([offline.episode.sahneler[1]!.harita!.araclar![1]!.konum, offline.unchecked.includes("Battle of Taranto")], [taranto, true]);
  });

  await scenario("W7 the Taranto Short's last map faults (12 Nov 2026): a lone character clear at every camera stop, planes that attack a ship come in over the water", () => {
    // Land west of 29.0, open water east of it (as the close map's coast).
    const square = [[[[28, 40], [29, 40], [29, 42], [28, 42], [28, 40]]]];
    const data = withCoast({ land: [], lakes: [], rivers: [], countries: new Map() } as never, { land: square as never, water: [] });
    const ships: [number, number] = [29.01, 41.04];
    const raid: SceneMap = {
      merkez: [29.0, 41.04],
      genislik_km: 10,
      araclar: [
        { tur: "ucak", renk: "#3a7e6b", sayi: 6, konum: [28.98, 41.05], satir: 0, yol: [[28.98, 41.05], ships], yol_satir: 1, hedef: ships },
        { tur: "gemi", renk: "#b3263a", sayi: 3, konum: ships, satir: 0 },
      ],
    };
    const { onLand } = landTest(raid, data, mapView(raid.merkez!, 10, 1920, 1080));
    // Item 2: the planes the writer set out on land come in over the water, no nearer the ships than they were written.
    const [start] = shipStarts(raid, onLand, true, 1920);
    const km = (p: readonly number[], q: readonly number[]) => Math.hypot((p[0]! - q[0]!) * 111.32 * Math.cos((41.04 * Math.PI) / 180), (p[1]! - q[1]!) * 110.57);
    assert.ok(onLand([28.98, 41.05]) && !onLand([start![0], start![1]]), `over the water (${start})`);
    assert.ok(km(start!, ships) >= km([28.98, 41.05], ships) - 1e-9 && km(start!, [28.98, 41.05]) < 5, `from the nearest water no nearer the ships (${start})`);
    const geo = buildGeoMap(raid, data, 1920, 1080, (index, order) => (index !== undefined ? index * 90 : order * 36), { fps: 30 });
    const route = geo.vehicles![0]!.path;
    assert.equal(route.length, 2, `the written first point on land is dropped, not flown over (${JSON.stringify(route)})`);
    // A carrier the writer drew, an airfield drawn on the map, a raid on a town inland, a wide map: left where written.
    const carrier = { ...raid, araclar: [...raid.araclar!, { tur: "gemi" as const, renk: "#2e4a7d", konum: [28.98, 41.05] as [number, number], satir: 0 }] };
    assert.deepEqual(shipStarts(carrier, onLand, true, 1920)[0], [28.98, 41.05], "from the carrier");
    assert.deepEqual(shipStarts({ ...raid, sehirler: [{ ad: "Yesilkoy airfield", konum: [28.98, 41.05] }] }, onLand, true, 1920)[0], [28.98, 41.05], "from the airfield");
    const inland: SceneMap = { ...raid, araclar: [{ ...raid.araclar![0]!, yol: [[28.98, 41.05], [28.97, 41.03]], hedef: [28.97, 41.03] }] };
    assert.deepEqual(shipStarts(inland, onLand, true, 1920)[0], [28.98, 41.05], "a raid on land sets out where written");
    assert.deepEqual(shipStarts(raid, onLand, false, 1920)[0], [28.98, 41.05], "no known water: as written");

    // Item 1: s3 at 0.3 s — the narrator's line 0 brings the camera in on the six ships, the lone character speaks line 1
    // over the wide view: placed for that view he stood in front of the ships when the camera closed in.
    const ep = sampleEpisode();
    const cast: Episode["oyuncu_kadrosu"] = [ep.oyuncu_kadrosu[0]!, { ...castBase, id: "officer", ad: "Luigi", rol: "Italian officer", ses_id: "officer" }];
    const scene: Episode["sahneler"][number] = {
      ...ep.sahneler[0]!,
      id: "t-savunma",
      mekan: "Close map: the harbour's defences",
      harita: { merkez: [28.99, 41.04], genislik_km: 30, araclar: [{ tur: "gemi", renk: "#b3263a", sayi: 6, konum: ships, satir: 0 }], kamera: [{ satir: 1, merkez: [28.99, 41.04], genislik_km: 17 }] },
      satirlar: [
        { karakter: "anlatici", metin: "The harbour is heavily defended.", duygu: "notr" },
        { karakter: "officer", metin: "Except the balloons blew away.", duygu: "uzgun", balon: "The balloons blew away." },
        { karakter: "anlatici", metin: "Only a third of the nets are in place.", duygu: "notr" },
      ],
    };
    const episode: Episode = { ...ep, donem: "1940", oyuncu_kadrosu: cast, sahneler: [scene] };
    const plan = buildRenderPlan({
      episode,
      timeline: buildTimeline(episode, [[fakeAudio(4), fakeAudio(3), fakeAudio(3)]]),
      cast: toRenderCast(cast, "kukla"),
      accessories: [],
      backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }],
      mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never,
      coasts: new Map([["t-savunma", { land: square as never, water: [] }]]),
      fps: 30,
      ...STAGE_SIZE,
      output: SHORTS_SIZE,
      endCard: false,
      showCaptions: false,
    });
    const shot = plan.shots[0]!;
    assert.ok((shot.geoMap!.camera ?? []).length >= 3, `the camera closes in and goes wide again (${JSON.stringify(shot.geoMap!.camera)})`);
    assert.deepEqual(mapFramingFaults(plan), [], JSON.stringify(mapFramingFaults(plan)));
    const win = shortWindow(STAGE_SIZE, SHORTS_SIZE);
    assert.equal(loneMisses(shot.geoMap!, shot.performers[0]!.x, shot.duration, STAGE_SIZE.width, STAGE_SIZE.height, win), 0);
    // A spot already clear at every stop is kept.
    assert.equal(clearAtEveryStop(shot.geoMap!, shot.performers[0]!.x, shot.duration, STAGE_SIZE.width, STAGE_SIZE.height, win), shot.performers[0]!.x);
    // The same scene on the full 16:9 frame (a long video, or a Short laid out whole, 12 Nov 2026): no window, and the
    // fleet the camera closes in on is never behind him either.
    const wide = buildRenderPlan({
      episode,
      timeline: buildTimeline(episode, [[fakeAudio(4), fakeAudio(3), fakeAudio(3)]]),
      cast: toRenderCast(cast, "kukla"),
      accessories: [],
      backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" }],
      mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never,
      coasts: new Map([["t-savunma", { land: square as never, water: [] }]]),
      fps: 30,
      ...STAGE_SIZE,
      endCard: false,
      showCaptions: false,
    }).shots[0]!;
    const m = wide.geoMap!;
    assert.ok((m.camera ?? []).some((k) => k.frame > 0), `the camera moves (${JSON.stringify(m.camera)})`);
    const stops = [...new Set([...actionFrames(m), ...(m.camera ?? []).map((k) => k.frame)])].filter((f) => f > 0 && f < wide.duration);
    const behind = stops.flatMap((f) => standingAt(m, f, STAGE_SIZE.width, STAGE_SIZE.height).filter((k) => behindFigure(k, wide.performers[0]!.x, STAGE_SIZE.width, STAGE_SIZE.height)).map((k) => `${(f / 30).toFixed(1)} s ${k.name}`));
    assert.deepEqual(behind, [], `at ${wide.performers[0]!.x}`);
    assert.equal(loneMisses(m, wide.performers[0]!.x, wide.duration, STAGE_SIZE.width, STAGE_SIZE.height), 0);
    // Moved off the fleet, a character does not stand on a name instead (what mapStageX kept them off): the nearer clear
    // spot, right of the ships, is on "Taranto"; the one left of them is free.
    const named = { cities: [{ label: "Taranto", x: 680, y: 700 }], armies: [], territories: [], arrows: [], vehicles: [{ kind: "gemi", color: "#b3263a", count: 3, start: 9, path: [{ x: 500, y: 600 }] }] } as unknown as NonNullable<typeof shot.geoMap>;
    assert.ok(loneMisses(named, 0.36, 300, 1920, 1080) > 0 && loneMisses(named, 0.16, 300, 1920, 1080) === 0, "the name counts");
    assert.equal(clearAtEveryStop(named, 0.27, 300, 1920, 1080), 0.16);

    // The Constantinople Short's s4 at 36.2 s (20 Nov 2026, the plan's own numbers, laid out on the whole frame): the map's
    // camera closed in on the six galleys on the frame Mehmed's badge came on. The placer skipped every camera stop on an
    // action frame, so Halil (0.74) was "clear" and stood in front of the galleys; the check saw them behind him.
    const chain = {
      world: { width: 5431, height: 3055 },
      cities: [],
      armies: [],
      territories: [],
      arrows: [],
      camera: [{ frame: 0, x: 2715.5, y: 1527.5, zoom: 0.583 }, { frame: 181, x: 2715.5, y: 1527.5, zoom: 1 }],
      badges: [{ castId: "mehmed", label: "Mehmed II", start: 181, path: [{ x: 2485.1, y: 1985.5 }] }],
      vehicles: [{ kind: "kadirga", color: "#3fae3a", count: 6, start: 9, path: [{ x: 2945.9, y: 1374.8 }] }],
    } as unknown as NonNullable<typeof shot.geoMap>;
    const chainPlan = (x: number) => ({ fps: 30, width: 1920, height: 1080, shots: [{ id: "s4-chain-golden-horn", start: 0, duration: 473, performers: [{ x, moves: [] }], geoMap: chain }] });
    assert.deepEqual(mapFramingFaults(chainPlan(0.74) as never), [{ at: 6, shot: "s4-chain-golden-horn", ayrinti: "kamera hareketiyle kadirga ×6 karakterin arkasında" }]);
    assert.equal(loneMisses(chain, 0.74, 473, 1920, 1080), 1, "a camera stop on an action frame counts what stands behind him");
    // He moves just beside the galleys (right of them, nearest his spot), where nothing is behind him at any stop.
    const moved = clearAtEveryStop(chain, 0.74, 473, 1920, 1080);
    assert.equal(moved, 0.76);
    assert.deepEqual(mapFramingFaults(chainPlan(moved) as never), []);
  });

  await scenario("X1 smoother transitions (owner, 12 Nov 2026: \"daha akıcı geçişler\"): the last shot stays under the next one's transition, a dissolve within one place, the map camera never jumps, drifts and pictures ease", () => {
    // One timing rule for the renderer and the quality brain; a dissolve takes longest, never longer than its shot.
    assert.deepEqual((["kes", "kaydir", "murekkep", "beyaz", "cozul"] as V3Transition[]).map((k) => transitionFrames({ transitionIn: k, duration: 90 }, 30)), [0, 12, 14, 12, 15]);
    assert.equal(transitionFrames({ transitionIn: "cozul", duration: 8 }, 30), 8);
    assert.ok(TRANSITION_S.cozul > TRANSITION_S.kaydir);
    // The outgoing shot is drawn for exactly the next one's transition, and only when the next one follows straight on.
    const prev = { start: 0, duration: 90 };
    assert.equal(exitFrames(prev, { start: 90, duration: 60, transitionIn: "cozul" }, 30), 15);
    assert.equal(exitFrames(prev, { start: 90, duration: 60, transitionIn: "kes" }, 30), 0);
    assert.equal(exitFrames(prev, { start: 96, duration: 60, transitionIn: "cozul" }, 30), 0);
    // No transition frame is all old or all new picture.
    assert.ok(transitionProgress(0, 12) > 0 && transitionProgress(11, 12) < 1);
    const W = 1920, H = 1080;
    for (let f = 0; f < 15; f++) {
      const t = transitionProgress(f, 15);
      // A slide meets the picture it covers: the dark ground never shows between them.
      const s = transitionLook("kaydir", t, W, H);
      assert.ok(s.incoming.dx <= W + s.outgoing.dx + 1e-9 && s.incoming.opacity === 1 && s.outgoing.opacity === 1, `slide gap at ${f}`);
      // A dissolve: the old picture stays whole under the new one, which comes in a little more each frame.
      const d = transitionLook("cozul", t, W, H);
      assert.ok(d.outgoing.opacity === 1 && d.incoming.opacity > 0 && d.incoming.opacity < 1 && d.incoming.dx === 0 && d.incoming.blur === 0);
      if (f) assert.ok(d.incoming.opacity > transitionLook("cozul", transitionProgress(f - 1, 15), W, H).incoming.opacity);
      // The white flash never covers the picture whole and opens over the last one, not on a white frame.
      const b = transitionLook("beyaz", t, W, H);
      assert.ok(b.flash <= FLASH_PEAK && FLASH_PEAK < 1);
      assert.equal(b.incoming.opacity, t < 0.5 ? 0 : 1);
    }
    assert.ok(transitionLook("beyaz", transitionProgress(0, 12), W, H).flash < 0.1, "the old flash opened fully white");
    // The ink iris has passed every corner when it ends.
    const iris = transitionLook("murekkep", 1, W, H).incoming.iris!;
    const corner = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => Math.hypot(x! - iris.cx, y! - iris.cy)));
    assert.ok(iris.r - iris.feather >= corner - 1e-6, JSON.stringify(iris));
    assert.equal(transitionLook("murekkep", 0, W, H).incoming.iris!.r, 0);

    // The director's own choice: a cut into the first scene, an iris on a mood change, a dissolve within one place (its
    // name folded the Turkish way) or from map to map, a slide to another place.
    const sc = (duygu: string, mekan: string, map = false) => ({ duygu, mekan, ...(map ? { harita: { merkez: [28.9, 41] } } : {}) }) as unknown as Pick<EpisodeScene, "duygu" | "mekan" | "harita">;
    assert.equal(autoTransition(undefined, sc("merak", "Topkapı")), "kes");
    assert.equal(autoTransition(sc("merak", "Topkapı"), sc("gerilim", "Topkapı")), "murekkep");
    assert.equal(autoTransition(sc("merak", "İSTANBUL  Sarayı"), sc("merak", "istanbul sarayı ")), "cozul");
    assert.equal(autoTransition(sc("merak", "Kosovo", true), sc("merak", "Balkanlar", true)), "cozul");
    assert.equal(autoTransition(sc("merak", "Roma"), sc("merak", "Rubicon")), "kaydir");

    // Continuity across a cut (180-degree rule): the next scene in the same place, unblocked, keeps the shared characters
    // on the sides they ended on — mirrored, facings turned — and the writer's own blocking is never touched.
    const talk = (ids: string[]) => ({ id: "s2", satirlar: ids.map((karakter) => ({ karakter, metin: "…", duygu: "notr" })) }) as unknown as EpisodeScene;
    const ended = new Map([["caesar", { x: 0.73, facing: "left" as const }], ["brutus", { x: 0.27, facing: "right" as const }]]);
    const swapped = placeScene(talk(["caesar", "brutus"]), new Set(["caesar", "brutus"]));
    assert.ok(swapped.get("caesar")!.x < swapped.get("brutus")!.x, "without the rule Caesar speaks first and stands left: the pair swapped sides");
    assert.equal(keepScreenSides(ended, swapped, {}), true);
    assert.ok(swapped.get("caesar")!.x > 0.5 && swapped.get("brutus")!.x < 0.5, JSON.stringify([...swapped]));
    assert.equal(swapped.get("caesar")!.facing, "left");
    assert.equal(swapped.get("brutus")!.facing, "right");
    const kept = placeScene(talk(["brutus", "caesar"]), new Set(["caesar", "brutus"]));
    const before = JSON.stringify([...kept]);
    assert.equal(keepScreenSides(ended, kept, {}), false, "already in order: unchanged");
    assert.equal(JSON.stringify([...kept]), before);
    const blocked = { sahne_duzeni: [{ karakter: "caesar", x: 0.3 }] } as unknown as EpisodeScene;
    const own = placeScene({ ...talk(["caesar", "brutus"]), ...blocked }, new Set(["caesar", "brutus"]));
    assert.equal(keepScreenSides(ended, own, blocked), false, "the writer's blocking wins");
    assert.equal(own.get("caesar")!.x, 0.3);
    assert.equal(keepScreenSides(undefined, placeScene(talk(["caesar"]), new Set(["caesar"])), {}), false, "no last scene: nothing to keep");
    const lone = placeScene(talk(["caesar"]), new Set(["caesar"]));
    assert.equal(keepScreenSides(ended, lone, {}), false, "a lone centred figure is on neither side to swap from");

    // The map camera: a key that comes while the camera is still moving turns it from where it is, never jumps back to
    // the last key (the move restarted from the previous target).
    const fps = 30;
    const keys = [{ frame: 0, x: 0, y: 0, zoom: 1 }, { frame: 30, x: 1000, y: 500, zoom: 2 }, { frame: 60, x: 2000, y: 0, zoom: 1.2 }];
    let last = mapCameraAt(keys, 0, fps, W, H);
    for (let fr = 1; fr < 200; fr++) {
      const c = mapCameraAt(keys, fr, fps, W, H);
      assert.ok(Math.abs(c.x - last.x) < 90 && Math.abs(c.y - last.y) < 30 && Math.abs(Math.log(c.zoom / last.zoom)) < 0.05, `camera jump at frame ${fr}: ${JSON.stringify(last)} → ${JSON.stringify(c)}`);
      last = c;
    }
    assert.deepEqual(mapCameraAt(keys, 60 + Math.round(fps * CAMERA_MOVE_S), fps, W, H), { x: 2000, y: 0, zoom: 1.2 });
    // Keys far apart move as before: the last one reached, then the new one.
    const apart = [keys[0]!, keys[1]!, { ...keys[2]!, frame: 300 }];
    const rest = mapCameraAt(apart, 300, fps, W, H);
    assert.ok(Math.abs(rest.x - 1000) < 1e-9 && Math.abs(rest.y - 500) < 1e-9 && Math.abs(rest.zoom - 2) < 1e-9);

    // Ken Burns and depth drift ease in and out gently and go on past the end (under the next shot's dissolve).
    assert.equal(drift(0), 0);
    assert.ok(Math.abs(drift(1) - 1) < 1e-12 && Math.abs(drift(0.5) - 0.5) < 1e-12);
    assert.ok(drift(0.05) < 0.05 && drift(0.95) > 0.95, "slower than linear at both ends");
    for (let p = 0; p < 1.2; p += 0.01) assert.ok(drift(p + 0.01) > drift(p), `drift stops at ${p}`);
    // A period picture fades in and out eased, over 0.4 s (it was 6 frames, linear); one the scene opens on is there.
    assert.equal(insertOpacity(0, 0, 90, fps), 1);
    assert.ok(insertOpacity(30, 30, 120, fps) > 0 && insertOpacity(30, 30, 120, fps) < 0.1);
    assert.ok(insertOpacity(36, 30, 120, fps) < 0.9, "still fading where the old fade had ended");
    assert.equal(insertOpacity(30 + 12, 30, 120, fps), 1);
    assert.ok(insertOpacity(119, 30, 120, fps) < 0.1 && insertOpacity(120, 30, 120, fps) === 0);
    assert.ok(insertOpacity(12, 10, 19, fps) > 0, "a short window fades within a third of itself");
  });

  await scenario("a speech's height counts the lines its words really break into (Guadalcanal hook stood above the frame)", () => {
    const charW = 64 * 0.6;
    assert.equal(wrappedLines("WHY IS THAT DESTROYER DANGEROUSLY CLOSE?!", 549, charW), 4, "the letter count guessed 3");
    assert.equal(wrappedLines("Well, there goes my ride home.", 2000, 26), 1);
    assert.equal(wrappedLines("Supercalifragilistic", 100, 26), 1, "a word wider than the line keeps its own line");
  });

  await scenario("the tilted close map is on for every close map unless ATOLYE_V3_EGIK_HARITA=0 (owner, 13 Nov 2026: \"düzeltip aç\"): =0, the map and its world are as before; on, a close map gets its tilt and a world its tilted camera never sees past; a wide map never", () => {
    const land = [[[[28, 40], [30, 40], [30, 42], [28, 42], [28, 40]]]];
    const data = { land, lakes: [], rivers: [], countries: new Map() } as never;
    const close: SceneMap = {
      merkez: [28.95, 41.02],
      genislik_km: 20,
      birlikler: [{ taraf: "A", renk: "#c0392b", amblem: "hilal", sayi: 4, yerler: [{ satir: 0, cephe: [[28.91, 41.04], [28.91, 41.0]] }] }],
    };
    const wide: SceneMap = { merkez: [28.95, 41.02], genislik_km: 600 };
    const saved = process.env.ATOLYE_V3_EGIK_HARITA;
    process.env.ATOLYE_V3_EGIK_HARITA = "0";
    try {
      const offGeo = buildGeoMap(close, data, 1920, 1080, () => 0, { relief: "bg/yakin.jpg" });
      const offWorld = mapWorld(close, 1920, 1080);
      const offWide = buildGeoMap(wide, data, 1920, 1080, () => 0);
      assert.equal(closeMapTilt(close), undefined, "=0 turns it off");
      assert.equal(offGeo.tilt, undefined);
      assert.equal(offGeo.world, undefined, "a one-view close map keeps the frame as its world");
      assert.equal(closeMapTilt(close, {}), CLOSE_MAP_TILT_DEG, "on by default");
      assert.equal(closeMapTilt(close, { ATOLYE_V3_EGIK_HARITA: "1" }), CLOSE_MAP_TILT_DEG);
      assert.equal(closeMapTilt(close, { ATOLYE_V3_EGIK_HARITA: " 0 " }), undefined);
      assert.equal(closeMapTilt(wide, {}), undefined, "only a close map");
      delete process.env.ATOLYE_V3_EGIK_HARITA;
      const on = buildGeoMap(close, data, 1920, 1080, () => 0, { relief: "bg/yakin.jpg" });
      assert.equal(on.tilt, CLOSE_MAP_TILT_DEG);
      assert.ok(on.world && on.camera?.length === 1 && on.camera[0]!.zoom === 1, JSON.stringify({ world: on.world, camera: on.camera }));
      // The renderer never shows ground past a quarter of the picture beyond it (TILT_WORLD_PAST), which the world holds.
      assert.equal(TILT_WORLD_SPAN, 1 + 2 * TILT_WORLD_PAST);
      // Everything the renderer's tilted camera shows (tiltSeen's cover of the frame, framing the action: tiltAt) lies on
      // the world's ground, at every frame of the scene.
      const cam = on.camera![0]!;
      for (const frame of [0, 30, 300]) {
        const c = tiltSeen(tiltAt(on, frame, 30, 1920, 1080)!, { x0: 0, y0: 0, x1: 1920, y1: 1080 }).cover;
        assert.ok(cam.x + c.x0 - 960 >= 0 && cam.x + c.x1 - 960 <= on.world!.width, `x ${cam.x + c.x0 - 960}..${cam.x + c.x1 - 960} of ${on.world!.width}`);
        assert.ok(cam.y + c.y0 - 540 >= 0 && cam.y + c.y1 - 540 <= on.world!.height, `y ${cam.y + c.y0 - 540}..${cam.y + c.y1 - 540} of ${on.world!.height}`);
      }
      // The units stand where they stood against the view (the world only grew round it).
      const offU = offGeo.units![0]!.steps[0]!.points[0]!;
      const onU = on.units![0]!.steps[0]!.points[0]!;
      assert.ok(Math.abs(onU.x - cam.x - (offU.x - 960)) < 1.5 && Math.abs(onU.y - cam.y - (offU.y - 540)) < 1.5, JSON.stringify({ offU, onU, cam }));
      // The flat map's woods and fields stand where they stood (the same seeds), more of them round it.
      const offGround = offGeo.close!.ground;
      assert.ok(offGround.length > 5 && on.close!.ground.length > offGround.length, `${offGround.length} → ${on.close!.ground.length}`);
      for (const g of offGround) assert.ok(on.close!.ground.some((h) => h.seed === g.seed && h.kind === g.kind && Math.abs(h.x - cam.x - (g.x - 960)) < 1.5 && Math.abs(h.y - cam.y - (g.y - 540)) < 1.5), `ground ${g.seed} kept`);
      assert.deepEqual(buildGeoMap(wide, data, 1920, 1080, () => 0), offWide, "a wide map is untouched");
      process.env.ATOLYE_V3_EGIK_HARITA = "0";
      assert.deepEqual(mapWorld(close, 1920, 1080), offWorld, "switched off again: the same world");
      assert.deepEqual(buildGeoMap(close, data, 1920, 1080, () => 0, { relief: "bg/yakin.jpg" }), offGeo, "switched off again: the same map");
    } finally {
      if (saved === undefined) delete process.env.ATOLYE_V3_EGIK_HARITA;
      else process.env.ATOLYE_V3_EGIK_HARITA = saved;
    }
  });

  await scenario("a tilted close map keeps its rivers when its wider box goes unanswered (Waterloo s2, 14 Nov 2026: the ~200 km Belgian box timed out on every Overpass mirror and the tilted map lost the Dyle and every lake): the flat map's own box is asked then; a flat map asks only its own", async () => {
    const map: SceneMap = { merkez: [4.4, 50.68], genislik_km: 120 };
    const saved = process.env.ATOLYE_V3_EGIK_HARITA;
    try {
      delete process.env.ATOLYE_V3_EGIK_HARITA;
      const flatBox = mapWorld(map, 1920, 1080, false).bounds;
      const wideBox = mapWorld(map, 1920, 1080, true).bounds;
      assert.ok(wideBox.east - wideBox.west > (flatBox.east - flatBox.west) * 1.4, "the tilted world is wider");
      const asked: string[] = [];
      const lookup = async (w: { bounds: typeof flatBox }) => {
        asked.push(JSON.stringify(w.bounds));
        return JSON.stringify(w.bounds) === JSON.stringify(flatBox) ? { rivers: ["Dyle"], lakes: [] } : undefined;
      };
      assert.deepEqual(await closeWaterFor(map, { bounds: wideBox }, lookup), { rivers: ["Dyle"], lakes: [] });
      assert.deepEqual(asked, [JSON.stringify(wideBox), JSON.stringify(flatBox)]);
      // Answered at once: no second question.
      asked.length = 0;
      assert.deepEqual(await closeWaterFor(map, { bounds: flatBox }, lookup), { rivers: ["Dyle"], lakes: [] });
      assert.equal(asked.length, 1);
      // =0: the flat map asks its own box only, as before.
      process.env.ATOLYE_V3_EGIK_HARITA = "0";
      asked.length = 0;
      assert.equal(await closeWaterFor(map, { bounds: wideBox }, lookup), undefined);
      assert.equal(asked.length, 1);
    } finally {
      if (saved === undefined) delete process.env.ATOLYE_V3_EGIK_HARITA;
      else process.env.ATOLYE_V3_EGIK_HARITA = saved;
    }
  });

  await scenario("both views on the maps (owner, 13 Nov 2026: \"daha fazla 2.5D … ama dikey de kullanabilir\", \"bu iki görünüşü de kullansın\", \"uzun videolarda da olsun\"): a close map tilts 30°, a medium map with action 24°→18°, an overview stays straight down; a map opens straight down and glides into the tilt as the action starts, back when the region is read again; dikey/egik force; every video (and long-video chapter) shows both; =0 everything flat as before", () => {
    const env = {};
    const off = { ATOLYE_V3_EGIK_HARITA: "0" };
    const unit = (yerler: MapUnitsYer[]) => ({ taraf: "A", renk: "#c0392b", amblem: "hilal" as const, sayi: 4, yerler });
    const close: SceneMap = { merkez: [28.95, 41.02], genislik_km: 20, birlikler: [unit([{ satir: 0, cephe: [[28.91, 41.04], [28.91, 41.0]] }, { satir: 2, cephe: [[28.94, 41.04], [28.94, 41.0]] }])] };
    const closeNow: SceneMap = { ...close, birlikler: [unit([{ satir: 0, kayip: 1, cephe: [[28.91, 41.04], [28.91, 41.0]] }])] };
    const march: SceneMap = { merkez: [22, 43], genislik_km: 900, bolgeler: [{ ad: "Serbia", renk: "#3f6fb5", noktalar: [[20, 42], [23, 42], [23, 45], [20, 45]] }], ordular: [{ ad: "Ottomans", konum: [24, 42], renk: "#c0392b", satir: 0, yol: [[21, 44]], yol_satir: 1 }] };
    const overview: SceneMap = { merkez: [22, 43], genislik_km: 900, bolgeler: [{ ad: "Serbia", renk: "#3f6fb5", noktalar: [[20, 42], [23, 42], [23, 45], [20, 45]] }] };
    const continent: SceneMap = { ...march, genislik_km: 2600 };
    // The auto rule, by the map's kind.
    assert.equal(mapTilt(close, env), CLOSE_MAP_TILT_DEG);
    assert.equal(mapTilt(march, env), tiltDegFor(900));
    assert.ok(tiltDegFor(121) === MEDIUM_TILT_DEG.near && tiltDegFor(MEDIUM_TILT_MAX_KM) === MEDIUM_TILT_DEG.far && tiltDegFor(900) > 18 && tiltDegFor(900) < 24 && tiltDegFor(30000) >= 12, [121, 900, 2000, 30000].map(tiltDegFor).join());
    assert.deepEqual([20, 120, 121, 600, 900, 1200, 1800, 2000, 2600, 30000].map(tiltDegFor), [30, 30, 24, 21, 20, 19, 18, 18, 17, 12]);
    // The glide (TILT_GLIDE_S): 0 → 1 smoothly, and a change mid-glide turns back from where it is, never a jump.
    const g = { tilt: 20, tiltViews: [{ frame: 0, on: false }, { frame: 90, on: true }, { frame: 110, on: false }] };
    assert.equal(tiltShare({ tilt: 20 }, 0, 30), 1, "no views: tilted all through");
    assert.equal(tiltShare({}, 0, 30), 0, "a flat map");
    assert.equal(tiltShare({ tilt: 20, tiltViews: [{ frame: 0, on: false }, { frame: 90, on: true }] }, 90 + 30 * TILT_GLIDE_S, 30), 1);
    let was = 0;
    let peak = 0;
    for (let f = 0; f <= 200; f++) {
      const s = tiltShare(g, f, 30);
      assert.ok(s >= 0 && s <= 1 && Math.abs(s - was) < 0.06, `frame ${f}: ${was} → ${s}`);
      peak = Math.max(peak, s);
      was = s;
    }
    assert.ok(peak > 0.2 && peak < 1 && tiltShare(g, 110, 30) === peak && tiltShare(g, 110 + 30 * TILT_GLIDE_S, 30) === 0, `peak ${peak}`);
    assert.equal(mapTilt(overview, env), undefined, "an overview without action stays straight down");
    assert.equal(mapTilt(continent, env), undefined, "a continent stays straight down");
    assert.equal(mapTilt({ ...overview, kamera: [{ satir: 1, merkez: [21, 44], genislik_km: 300 }] }, env), tiltDegFor(900), "a push in on the action tilts");
    // Forced either way.
    assert.equal(mapTilt({ ...close, gorunus: "dikey" }, env), undefined);
    assert.equal(mapTilt({ ...march, gorunus: "dikey" }, env), undefined);
    assert.equal(mapTilt({ ...overview, gorunus: "egik" }, env), tiltDegFor(900));
    assert.equal(mapTilt({ ...continent, gorunus: "egik" }, env), tiltDegFor(2600));
    assert.ok(tiltDegFor(2600) < MEDIUM_TILT_DEG.far && tiltDegFor(2600) >= 12);
    // Off: nothing tilts, whatever the writer asked.
    for (const m of [close, march, { ...overview, gorunus: "egik" as const }, { ...march, gorunus: "ikisi" as const }]) assert.equal(mapTilt(m, off), undefined);
    // When: straight down while the scene is set, tilted from the first action line; tilted from the start when it acts at once.
    assert.deepEqual(mapViews(close, env)?.views, [{ satir: 0, on: false }, { satir: 2, on: true }]);
    assert.deepEqual(mapViews(closeNow, env)?.views, [{ satir: 0, on: true }]);
    assert.deepEqual(mapViews(march, env)?.views, [{ satir: 0, on: false }, { satir: 1, on: true }]);
    assert.deepEqual(mapViews({ ...march, gorunus: "egik" }, env)?.views, [{ satir: 0, on: true }]);
    assert.deepEqual(mapActionLines(march), [1]);
    // ...and back straight down when the camera pulls back over the region after the march (or a border comes in).
    const reread: SceneMap = { ...march, kamera: [{ satir: 1, merkez: [22, 43], genislik_km: 500 }, { satir: 3, merkez: [22, 43], genislik_km: 1200 }] };
    assert.deepEqual(mapViews(reread, env)?.views, [{ satir: 0, on: false }, { satir: 1, on: true }, { satir: 3, on: false }]);
    assert.deepEqual(mapViews({ ...march, bolgeler: [...march.bolgeler!, { ad: "Ottoman Serbia", renk: "#c0392b", noktalar: [[20, 42], [23, 42], [23, 45]], satir: 2 }] }, env)?.views.at(-1), { satir: 2, on: false });
    // The plan: the views as frames, from each line's start; none when tilted all through (the plan as before).
    const land = [[[[15, 38], [30, 38], [30, 48], [15, 48], [15, 38]]]];
    const data = { land, lakes: [], rivers: [], countries: new Map() } as never;
    const saved = process.env.ATOLYE_V3_EGIK_HARITA;
    delete process.env.ATOLYE_V3_EGIK_HARITA;
    try {
      const geo = buildGeoMap(march, data, 1920, 1080, (i) => (i ?? 0) * 90, { relief: "bg/r.jpg" });
      assert.equal(geo.tilt, tiltDegFor(900));
      assert.deepEqual(geo.tiltViews, [{ frame: 0, on: false }, { frame: 90, on: true }]);
      assert.ok(geo.world && geo.camera?.length, "a tilted medium map gets its wider world");
      assert.equal(buildGeoMap(closeNow, data, 1920, 1080, () => 0).tiltViews, undefined, "tilted all through: no views");
      // The renderer: straight down (drawn exactly as a flat map) before, gliding TILT_GLIDE_S, then the full fit; never a jump,
      // never ground past the world's (no sky) on the way.
      assert.equal(tiltAt(geo, 60, 30, 1920, 1080), undefined);
      assert.equal(tiltShare(geo, 90, 30), 0);
      const mid = tiltAt(geo, 90 + Math.round((30 * TILT_GLIDE_S) / 2), 30, 1920, 1080)!;
      const full = tiltAt(geo, 90 + Math.round(30 * TILT_GLIDE_S) + 1, 30, 1920, 1080)!;
      assert.ok(mid.deg > 0 && mid.deg < full.deg && full.deg === geo.tilt, `${mid.deg} → ${full.deg}`);
      let last = { deg: 0, s: 1, ys: 540, cx: 960 };
      const cam = geo.camera![0]!;
      for (let f = 90; f <= 90 + 30 * TILT_GLIDE_S + 2; f++) {
        const t = tiltAt(geo, f, 30, 1920, 1080) ?? { deg: 0, s: 1, ys: 540, cx: 960 };
        assert.ok(Math.abs(t.deg - last.deg) < 1.2 && Math.abs(Math.log(t.s / last.s)) < 0.03 && Math.abs(t.ys - last.ys) < 12 && Math.abs(t.cx - last.cx) < 20, `frame ${f}: ${JSON.stringify(last)} → ${JSON.stringify(t)}`);
        last = t;
        if (!t.deg) continue;
        const c = tiltSeen(t as never, { x0: 0, y0: 0, x1: 1920, y1: 1080 }).cover;
        assert.ok(cam.x + c.x0 - 960 >= -1 && cam.x + c.x1 - 960 <= geo.world!.width + 1 && cam.y + c.y0 - 540 >= -1, `frame ${f}: ${JSON.stringify(c)} of ${JSON.stringify(geo.world)}`);
      }
      // A Short laid out in its old vertical window (W < H): the same rules, the tilt framing the action inside the frame.
      const tall = tiltAt(geo, 400, 30, 1080, 1920)!;
      const p = tiltProject(tall, 1080 / 2 + cam.zoom * (geo.armies[0]!.path!.at(-1)!.x - cam.x), 1920 / 2 + cam.zoom * (geo.armies[0]!.path!.at(-1)!.y - cam.y));
      assert.ok(tall.deg === geo.tilt && p.x > 0 && p.x < 1080 && p.y > 0 && p.y < 1920, JSON.stringify({ tall, p }));
      // Names go where the camera frames (Baghdad s2, 14 Nov 2026: "MEDITERRANEAN SEA", centred on the sea's part of the
      // tilted map's wider world, stood off the frame and vanished): a sea reaching far west of the view is named in view,
      // on the tilted map as on the flat one.
      const sea = { ...(data as object), seas: [{ name: "Test Sea", polys: [[[[0, 38], [18, 38], [18, 48], [0, 48], [0, 38]]]] }] } as never;
      const named = buildGeoMap(march, sea, 1920, 1080, (i) => (i ?? 0) * 90, { relief: "bg/r.jpg" });
      const k0 = named.camera![0]!;
      const seaAt = named.seas?.[0];
      assert.ok(seaAt && Math.abs(960 + k0.zoom * (seaAt.x - k0.x) - 960) < 960 && Math.abs(540 + k0.zoom * (seaAt.y - k0.y) - 540) < 540, JSON.stringify({ seaAt, k0, world: named.world }));
      // A state's name keeps clear of a city's name by its upright height on the foreshortened tilted ground (TILT_BADGE_TALL;
      // Gallipoli s4, 14 Nov 2026: "OTTOMAN EMPIRE", clear of "Gallipoli" flat, sat on it tilted).
      const named2 = { land: "", lakes: "", rivers: "", territories: [{ d: "", color: "#3fae3a", label: "Serbia", start: 0, labelX: 500, labelY: 500, labelSize: 40 }], cities: [{ x: 490, y: 500 + 20 + 16 + 4, label: "Nis" }], armies: [], arrows: [] } as unknown as V3GeoMap;
      assert.equal(placeStateLabels(named2, 1920, 1080, 1).territories[0]!.labelY, 500, "flat: clear as it is");
      const up = placeStateLabels(named2, 1920, 1080, 1, undefined, TILT_BADGE_TALL).territories[0]!;
      assert.ok(up.labelY !== undefined && Math.abs(up.labelY - 540) >= (40 * TILT_BADGE_TALL) / 2 + 16 - 1e-6, `tilted: moved off the city's name: ${JSON.stringify(up)}`);
      // =0: the medium map is drawn flat on its own world, exactly as before (no tilt, no views, the flat world).
      process.env.ATOLYE_V3_EGIK_HARITA = "0";
      const flat = buildGeoMap(march, data, 1920, 1080, (i) => (i ?? 0) * 90, { relief: "bg/r.jpg" });
      assert.ok(flat.tilt === undefined && flat.tiltViews === undefined && flat.world === undefined && flat.camera === undefined, JSON.stringify({ tilt: flat.tilt, world: flat.world }));
      assert.deepEqual(mapWorld(march, 1920, 1080), mapWorld(march, 1920, 1080, false));
    } finally {
      if (saved === undefined) delete process.env.ATOLYE_V3_EGIK_HARITA;
      else process.env.ATOLYE_V3_EGIK_HARITA = saved;
    }
    // Every video shows both views: all tilted → the first one the writer left opens straight down ("ikisi"); all
    // straight down → the one with action (or a camera move) tilts; a mix is left alone; =0 leaves it all.
    const scene = (id: string, harita: SceneMap) => ({ id, harita });
    const allTilted = { sahneler: [scene("s1", { ...closeNow, gorunus: "egik" as const }), scene("s2", closeNow), scene("s3", { merkez: [0, 0], genislik_km: 5 })] };
    const fixed = withBothViews(allTilted, env);
    assert.deepEqual(fixed.scenes, ["s2"]);
    assert.equal(fixed.episode.sahneler[1]!.harita.gorunus, "ikisi");
    assert.ok(mapLooksUsed(fixed.episode.sahneler[1]!.harita, env).flat && mapViews(fixed.episode.sahneler[1]!.harita, env)?.late, "acting at once: tilts a little into the scene");
    const allFlat = { sahneler: [scene("s1", overview), scene("s2", { ...overview, kamera: [{ satir: 2, merkez: [21, 44], genislik_km: 700 }] }), scene("s3", { ...overview, gorunus: "dikey" as const })] };
    const tilted = withBothViews(allFlat, env);
    assert.deepEqual(tilted.scenes, ["s2"], "the one with a camera move");
    assert.deepEqual(mapViews(tilted.episode.sahneler[1]!.harita, env)?.views, [{ satir: 0, on: false }, { satir: 2, on: true }]);
    const mixed = { sahneler: [scene("s1", overview), scene("s2", close)] };
    assert.equal(withBothViews(mixed, env).episode, mixed);
    assert.equal(withBothViews(allTilted, off).episode, allTilted);
    // A long video: every chapter on its own (LongForm.prefixScenes' "b<n>-").
    const long = { sahneler: [scene("b1-rise-s2", overview), scene("b1-rise-s4", march), scene("b2-war-s1", closeNow), scene("b2-war-s3", closeNow), scene("b3-end-s1", overview)] };
    const perChapter = withBothViews(long, env);
    assert.deepEqual(perChapter.scenes, ["b2-war-s1", "b3-end-s1"]);
    for (const ch of ["b1", "b2", "b3"]) {
      const used = perChapter.episode.sahneler.filter((s) => chapterOf(s.id) === ch).map((s) => mapLooksUsed(s.harita, env));
      assert.ok(used.some((u) => u.flat) && used.some((u) => u.tilted), ch);
    }
    // The quality brain's plan check (QC row): seconds per view, per chapter.
    const shot = (id: string, duration: number, geoMap?: Partial<V3GeoMap>) => ({ id, sceneId: id, duration, ...(geoMap ? { geoMap } : {}) });
    const mix = mapViewMix({ fps: 30, shots: [shot("b1-a-s1", 300, {}), shot("b1-a-s2", 300, { tilt: 30, tiltViews: [{ frame: 0, on: false }, { frame: 120, on: true }] }), shot("b2-b-s1", 300, { tilt: 30 }), shot("b2-b-s2", 90)] } as never);
    assert.deepEqual(mix, [{ bolum: "b1", dikey: 14, egik: 6, ikisi: true }, { bolum: "b2", dikey: 0, egik: 10, ikisi: false }]);
    // A long video's cover (the first map behind the title) belongs to no chapter; a Short's maps are one group.
    assert.deepEqual(mapViewMix({ fps: 30, shots: [shot("kapak", 90, {}), shot("b1-a-s1", 300, { tilt: 30, tiltViews: [{ frame: 0, on: false }, { frame: 120, on: true }] })] } as never).map((m) => m.bolum), ["b1"]);
    assert.deepEqual(mapViewMix({ fps: 30, shots: [shot("kapak", 90, {}), shot("s2", 300, { tilt: 30 })] } as never), [{ bolum: "", dikey: 3, egik: 10, ikisi: true }]);
  });

  await scenario("both views through the whole director, a long video's chapters too (owner, 13 Nov 2026: \"uzun videolarda da olsun\"): the long-form episode's chapters go through the same MapBuilder and Director, each chapter's maps opening straight down and tilting", () => {
    const ep = sampleEpisode();
    const narrate = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    const lines = [narrate("The Balkans in 1389."), narrate("The army marches north."), narrate("They meet at Kosovo."), narrate("The day is lost.")];
    const unit = (yerler: MapUnitsYer[]) => ({ taraf: "A", renk: "#c0392b", amblem: "hilal" as const, sayi: 4, yerler });
    const wide: SceneMap = { merkez: [22, 43], genislik_km: 1500, ordular: [{ ad: "Ottomans", konum: [24, 42], renk: "#c0392b", satir: 0, yol: [[21, 42.6]], yol_satir: 1 }] };
    const battle: SceneMap = { merkez: [21.1, 42.7], genislik_km: 20, birlikler: [unit([{ satir: 0, kayip: 1, cephe: [[21.08, 42.72], [21.08, 42.68]] }])] };
    const sc = (id: string, harita: SceneMap) => ({ ...ep.sahneler[0]!, id, mekan: "Map", harita, sahne_duzeni: [], satirlar: lines });
    const long = { ...ep, sahneler: [sc("b1-rise-s1", wide), sc("b2-war-s1", battle), sc("b2-war-s2", battle)] };
    const both = withBothViews(long, {});
    assert.deepEqual(both.scenes, ["b2-war-s1"]);
    const square = [[[[15, 38], [30, 38], [30, 48], [15, 48], [15, 38]]]];
    const saved = process.env.ATOLYE_V3_EGIK_HARITA;
    delete process.env.ATOLYE_V3_EGIK_HARITA;
    try {
      const plan = buildRenderPlan({ episode: both.episode, timeline: buildTimeline(both.episode, both.episode.sahneler.map(() => [fakeAudio(3), fakeAudio(3), fakeAudio(3), fakeAudio(3)])), cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: both.episode.sahneler.map(() => ({ src: "bg/harita-zemin.png", kind: "archival" as const })), mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never, fps: 30, width: 1920, height: 1080, showCaptions: false });
      const maps = plan.shots.filter((s) => s.geoMap);
      assert.equal(maps.length, 3);
      assert.equal(maps[0]!.geoMap!.tilt, tiltDegFor(1500));
      assert.deepEqual(maps[0]!.geoMap!.tiltViews?.map((v) => v.on), [false, true], "the wide map opens straight down and tilts with the march");
      assert.ok(maps[0]!.geoMap!.tiltViews![1]!.frame > 0);
      assert.deepEqual(maps[1]!.geoMap!.tiltViews?.map((v) => v.on), [false, true], "the first battle map opens straight down");
      assert.equal(maps[2]!.geoMap!.tiltViews, undefined, "the second one tilted all through");
      assert.deepEqual(mapViewMix(plan).map((m) => [m.bolum, m.ikisi]), [["b1", true], ["b2", true]]);
      // A Short in the old vertical window: the same plan's maps.
      const short = buildRenderPlan({ episode: both.episode, timeline: buildTimeline(both.episode, both.episode.sahneler.map(() => [fakeAudio(3), fakeAudio(3), fakeAudio(3), fakeAudio(3)])), cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: both.episode.sahneler.map(() => ({ src: "bg/harita-zemin.png", kind: "archival" as const })), mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never, fps: 30, ...STAGE_SIZE, output: SHORTS_SIZE, endCard: false, showCaptions: false });
      assert.deepEqual(short.shots.filter((s) => s.geoMap).map((s) => s.geoMap!.tiltViews?.map((v) => v.on) ?? "egik"), [[false, true], [false, true], "egik"]);
      // =0: the same video without a tilt anywhere.
      process.env.ATOLYE_V3_EGIK_HARITA = "0";
      const flat = buildRenderPlan({ episode: long, timeline: buildTimeline(long, long.sahneler.map(() => [fakeAudio(3), fakeAudio(3), fakeAudio(3), fakeAudio(3)])), cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: long.sahneler.map(() => ({ src: "bg/harita-zemin.png", kind: "archival" as const })), mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never, fps: 30, width: 1920, height: 1080, showCaptions: false });
      assert.ok(flat.shots.every((s) => !s.geoMap?.tilt && !s.geoMap?.tiltViews));
      assert.equal(withBothViews(long).episode, long);
    } finally {
      if (saved === undefined) delete process.env.ATOLYE_V3_EGIK_HARITA;
      else process.env.ATOLYE_V3_EGIK_HARITA = saved;
    }
  });

  await scenario("the close map's army of dots (owner, 13 Nov 2026, Siege of Baghdad Short: \"askerleri küçük yuvarlak halinde … her yuvarlak birlik 1000 askere denk gelsin\"): \"nokta\" on every close map with unit kinds unless ATOLYE_V3_BIRLIK_STILI=blok, a heap marked for its discs, and a legend in the top left clear of the date stamp and the strength bar", () => {
    const land = [[[[28, 40], [30, 40], [30, 42], [28, 42], [28, 40]]]];
    const data = { land, lakes: [], rivers: [], countries: new Map() } as never;
    const close: SceneMap = {
      merkez: [28.95, 41.02],
      genislik_km: 20,
      birlikler: [
        { taraf: "Ottomans", renk: "#3fae3a", amblem: "hilal", tur: "piyade", sayi: 4, etiket: "35,000 infantry", yerler: [{ satir: 0, cephe: [[28.91, 41.04], [28.95, 41.04]] }] },
        { taraf: "Safavids", renk: "#e67e22", amblem: "aslan", tur: "suvari", sayi: 3, yerler: [{ satir: 0, kume: [28.95, 41.0] }] },
      ],
    };
    const kindless: SceneMap = { ...close, birlikler: close.birlikler!.map((u) => ({ ...u, tur: undefined })) };
    const wide: SceneMap = { ...close, genislik_km: 600 };
    assert.equal(closeUnitStyle({}), "nokta", "on by default");
    assert.equal(closeUnitStyle({ ATOLYE_V3_BIRLIK_STILI: " Blok " }), "blok");
    assert.equal(closeUnitStyle({ ATOLYE_V3_BIRLIK_STILI: "nokta" }), "nokta");
    const saved = process.env.ATOLYE_V3_BIRLIK_STILI;
    try {
      delete process.env.ATOLYE_V3_BIRLIK_STILI;
      const dotted = buildGeoMap(close, data, 1920, 1080, () => 0, { relief: "bg/yakin.jpg" });
      assert.equal(dotted.unitStyle, "nokta");
      assert.deepEqual(dotted.units!.map((u) => u.steps[0]!.heap), [undefined, true], "a cluster's step is a heap, a front's not");
      assert.equal(buildGeoMap(kindless, data, 1920, 1080, () => 0, { relief: "bg/yakin.jpg" }).unitStyle, undefined, "no kinds: emblem tokens as before");
      assert.equal(buildGeoMap(wide, data, 1920, 1080, () => 0).unitStyle, undefined, "a wide map never");
      process.env.ATOLYE_V3_BIRLIK_STILI = "blok";
      const blocks = buildGeoMap(close, data, 1920, 1080, () => 0, { relief: "bg/yakin.jpg" });
      assert.equal(blocks.unitStyle, "blok");
      assert.deepEqual({ ...blocks, unitStyle: "nokta" }, dotted, "the switch changes the style and nothing else");
    } finally {
      if (saved === undefined) delete process.env.ATOLYE_V3_BIRLIK_STILI;
      else process.env.ATOLYE_V3_BIRLIK_STILI = saved;
    }
    // The legend: from the first unit on, in the top left, off the date stamp and the strength bar; one row for the scale
    // (written numbers only) and one per side, each of its colours; none on a block map.
    const meets = (a: { x0: number; y0: number; x1: number; y1: number }, b: typeof a) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    const units = [
      { side: "Ottomans", color: "#3fae3a", emblem: "hilal", kind: "piyade", label: "35,000 infantry", steps: [{ start: 9, points: [{ x: 900, y: 300 }, { x: 970, y: 300 }], alive: 2 }] },
      { side: "Safavids", color: "#e67e22", emblem: "aslan", kind: "piyade", steps: [{ start: 9, points: [{ x: 900, y: 600 }], alive: 1 }] },
      { side: "Safavids", color: "#7a3b10", emblem: "aslan", kind: "suvari", steps: [{ start: 9, points: [{ x: 1000, y: 600 }], alive: 1 }] },
    ];
    const marks = { unitStyle: "nokta", units, dates: [{ start: 0, text: "25 December 1638" }], strength: [{ start: 0, sides: [{ label: "Ottomans", color: "#3fae3a", count: "35,000", value: 35_000 }, { label: "Safavids", color: "#e67e22", count: "40,000", value: 40_000 }] }] } as unknown as V3GeoMap;
    assert.equal(dotLegend(marks, 5, 1920, 1080), undefined, "not before the first unit");
    const wideLegend = dotLegend(marks, 30, 1920, 1080)!;
    assert.ok(wideLegend.x0 < 100 && wideLegend.y0 < 100, `top left: ${wideLegend.x0},${wideLegend.y0}`);
    assert.deepEqual(wideLegend.rows.map((r) => [r.side, r.colors.length]), [[undefined, 1], ["Ottomans", 1], ["Safavids", 2]]);
    assert.equal(legendScaleText(wideLegend.menPerDot, "en"), "= 1,000 men");
    assert.equal(legendScaleText(wideLegend.menPerDot, "tr"), "= 1.000 asker");
    const wideBoxes = hudBoxes(marks, 30, 1920, 1080);
    assert.equal(wideBoxes.length, 3, "date, bar and legend: map names keep off all three");
    assert.ok(!meets(wideBoxes[2]!, wideBoxes[0]!) && !meets(wideBoxes[2]!, wideBoxes[1]!), "clear of the stamp and the bar");
    // A narrow frame's strength bar reaches the corner: the legend goes under it.
    const tall = hudBoxes(marks, 30, 1080, 1920);
    assert.ok(!meets(tall[2]!, tall[0]!) && !meets(tall[2]!, tall[1]!) && tall[2]!.y0 >= tall[1]!.y1, JSON.stringify(tall));
    assert.equal(dotLegend({ ...marks, unitStyle: "blok" } as V3GeoMap, 30, 1920, 1080), undefined);
    assert.equal(hudBoxes({ ...marks, unitStyle: "blok" } as V3GeoMap, 30, 1920, 1080).length, 2);
    // Estimated armies only (no number written): the sides' colours, no scale claimed.
    assert.deepEqual(dotLegend({ ...marks, units: units.map((u) => ({ ...u, label: undefined })), strength: undefined } as unknown as V3GeoMap, 30, 1920, 1080)!.rows.map((r) => r.side), ["Ottomans", "Safavids"]);
    // The map's place-and-date stamp (TitleCard's top-left plate) stood where the legend stands: the legend goes under it,
    // for the whole map, so it never jumps when the stamp leaves.
    const stamp = [{ text: "BAGHDAD", subtext: "15 November 1638", start: 0, end: 84, style: "yer_tarih" as const }];
    const stamped = dotLegend(marks, 30, 1920, 1080, stamp)!;
    assert.ok(meets(wideLegend, stampBox(stamp[0]!, 1920, 1080)) && !meets(stamped, stampBox(stamp[0]!, 1920, 1080)), JSON.stringify([wideLegend.y0, stamped.y0, stampBox(stamp[0]!, 1920, 1080)]));
    assert.equal(dotLegend(marks, 300, 1920, 1080, stamp)!.y0, stamped.y0, "decided once per map");
    assert.ok(!meets(hudBoxes(marks, 30, 1920, 1080, stamp)[2]!, stampBox(stamp[0]!, 1920, 1080)), "the names MapView keeps out of the legend's box follow it");
    // A vertical Short's legend stood in the corner until the strength bar came, then jumped under it: one place from
    // every entry of the bar.
    const barLater = { ...marks, strength: [{ ...marks.strength![0]!, start: 100, end: 200 }] } as V3GeoMap;
    const places = [30, 150, 260].map((f) => dotLegend(barLater, f, 1080, 1920)!.y0);
    assert.ok(places.every((y) => y === places[0]) && places[0]! >= hudBoxes(barLater, 150, 1080, 1920)[1]!.y1, JSON.stringify(places));
    // A Short with no strength bar (Gaugamela, 27 Nov 2026): the corner legend stood at 30 px, 88 % under the player's
    // top bar; now it starts below it, and a 16:9 legend keeps its place.
    const barless = { ...marks, strength: undefined } as V3GeoMap;
    const shortLegend = dotLegend(barless, 30, 1080, 1920)!;
    const legendBox = { tur: "hud", ad: "legend", x: shortLegend.x0, y: shortLegend.y0, w: shortLegend.x1 - shortLegend.x0, h: shortLegend.y1 - shortLegend.y0 } as Parameters<typeof shortsUiCover>[0];
    assert.equal(shortsUiCover(legendBox, 1080, 1920), 0, JSON.stringify(shortLegend));
    assert.equal(dotLegend(barless, 30, 1920, 1080)!.y0, 30, "a 16:9 legend as before");
  });

  await scenario("a close map's coast never runs a straight shore from a stray coast piece to the box's corner (tilted 1453, 13 Nov 2026), and a flat map keeps the coast the library already holds", async () => {
    const box = { west: 0, east: 10, south: 0, north: 10 };
    const shore: [number, number][] = [[-1, 5], [4, 5], [11, 5]];
    const clean = assembleLand([shore], box, false);
    // A tiny island simplified to a closed sliver of three points, and a coast piece ending inside the box at both ends.
    const sliver: [number, number][] = [[7, 8], [7.0001, 8.0002], [7, 8]];
    const stray: [number, number][] = [[2, 7], [2.5, 7.4], [3, 7.2]];
    assert.deepEqual(assembleLand([shore, sliver, stray], box, false), clean, "dropped, not joined along the box's edge");
    // The library: a flat map reads the coast an older assembly left for its box; a tilted one does not (inland here,
    // so nothing is fetched).
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-kiyi-"));
    try {
      const world = { bounds: { west: 28.9, east: 29.0, south: 41.0, north: 41.05 } };
      const b = world.bounds;
      const r4 = (n: number) => Math.round(n * 10_000) / 10_000;
      const lbox = { west: r4(b.west - (b.east - b.west) * 0.05), east: r4(b.east + (b.east - b.west) * 0.05), south: r4(b.south - (b.north - b.south) * 0.05), north: r4(b.north + (b.north - b.south) * 0.05) };
      const key = createHash("sha256").update(JSON.stringify({ v: 1, box: lbox })).digest("hex").slice(0, 20);
      const old = { land: [[[[28.9, 41.0], [29.0, 41.0], [29.0, 41.02], [28.9, 41.0]]]], water: [] };
      mkdirSync(path.join(root, "_kutuphane", "osm-kiyi"), { recursive: true });
      writeFileSync(path.join(root, "_kutuphane", "osm-kiyi", `${key}.json`), JSON.stringify(old));
      const everywhere = [[[[20, 30], [40, 30], [40, 50], [20, 50], [20, 30]]]] as never;
      assert.deepEqual(await closeCoastFor({ workRoot: root }, world, everywhere, () => {}, true), old, "flat: the library's coast as it was");
      assert.equal(await closeCoastFor({ workRoot: root }, world, everywhere, () => {}, false), undefined, "tilted: built anew (inland: no coast)");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  await scenario("Overpass down for a world camera stops widened: the coast of a library box that holds the whole box stands in, never one covering only part (Constantinople remake s3, 20 Nov 2026)", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-kiyi-"));
    const prevFetch = globalThis.fetch;
    try {
      const paths = { workRoot: root };
      const wide = coastBox({ bounds: { west: 28.80, east: 29.10, south: 40.95, north: 41.10 } });
      const part = coastBox({ bounds: { west: 28.95, east: 29.20, south: 40.95, north: 41.10 } });
      const huge = coastBox({ bounds: { west: 27.0, east: 31.0, south: 40.0, north: 42.0 } });
      const write = async (v: number, box: typeof wide, land: unknown) => {
        mkdirSync(path.dirname(coastFile(paths, v, box)), { recursive: true });
        writeFileSync(coastFile(paths, v, box), JSON.stringify({ land, water: [] }));
        await keepCoastBox(paths, v, box);
      };
      await write(2, wide, [[[[28.8, 41.0], [29.1, 41.0], [29.1, 41.1], [28.8, 41.0]]]]);
      await write(2, part, [[[[29.0, 41.0], [29.2, 41.0], [29.2, 41.1], [29.0, 41.0]]]]);
      await write(2, huge, [[[[27, 40], [31, 40], [31, 42], [27, 40]]]]);
      await keepCoastBox(paths, 2, wide);
      assert.equal((await coastBoxes(paths)).length, 3, "each box once in the index");
      // The widened world of a close map (inside the wide box, past the part box's west edge).
      const world = { bounds: { west: 28.88, east: 29.02, south: 41.0, north: 41.06 } };
      assert.deepEqual(coveringCoastBox(coastBox(world), await coastBoxes(paths))?.box, wide, "the smallest box holding it, not the part one nor the wider one");
      assert.equal(coveringCoastBox(coastBox({ bounds: { west: 30.9, east: 31.3, south: 41.0, north: 41.06 } }), await coastBoxes(paths)), undefined, "only part covered: none");
      // Overpass down (every mirror refuses): the wide box's coast is used; the world's own box is not invented in the index.
      globalThis.fetch = (async () => {
        throw new Error("offline");
      }) as typeof fetch;
      const notes: string[] = [];
      const sea = [[[[0, 0], [1, 0], [1, 1], [0, 0]]]] as never;
      const got = await closeCoastFor(paths, world, sea, (s) => notes.push(s), false);
      assert.deepEqual(got?.land, [[[[28.8, 41.0], [29.1, 41.0], [29.1, 41.1], [28.8, 41.0]]]]);
      assert.ok(notes.some((n) => n.includes("kaplayan daha geniş kutunun kıyısı")), notes.join(" | "));
      assert.equal((await coastBoxes(paths)).length, 3);
      // The library's own box of the world is read first and recorded in the index.
      await write(2, coastBox(world), [[[[28.9, 41.0], [29.0, 41.0], [29.0, 41.05], [28.9, 41.0]]]]);
      assert.deepEqual((await closeCoastFor(paths, world, sea, () => {}, false))?.land, [[[[28.9, 41.0], [29.0, 41.0], [29.0, 41.05], [28.9, 41.0]]]]);
    } finally {
      globalThis.fetch = prevFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  await scenario("Overpass down for a slightly moved close map: the rivers and lakes of a library box holding it stand in, rivers clipped to it (Lake Trasimene Short, 21 Nov 2026: the lake vanished)", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-nehir-"));
    const prevFetch = globalThis.fetch;
    try {
      const paths = { workRoot: root };
      const wide = coastBox({ bounds: { west: 11.95, east: 12.25, south: 43.1, north: 43.3 } });
      const lake = [[[12.0, 43.12], [12.2, 43.12], [12.2, 43.19], [12.0, 43.19], [12.0, 43.12]]] as never;
      mkdirSync(path.dirname(riverFile(paths, 2, wide)), { recursive: true });
      writeFileSync(riverFile(paths, 2, wide), JSON.stringify({ rivers: [{ line: [[11.96, 43.2], [12.24, 43.2]], km: 30, name: "Long river" }], lakes: [lake] }));
      // A file kept before the index: its box enters the index the first time it is read.
      assert.equal((await riverBoxes(paths)).length, 0);
      assert.ok(await closeRiversFor(paths, { bounds: wide }));
      assert.deepEqual((await riverBoxes(paths)).map((e) => e.box), [wide]);
      globalThis.fetch = (async () => {
        throw new Error("offline");
      }) as typeof fetch;
      const notes: string[] = [];
      const got = await closeRiversFor(paths, { bounds: { west: 12.0, east: 12.18, south: 43.15, north: 43.25 } }, (s) => notes.push(s));
      assert.equal(got?.lakes.length, 1, "the lake is drawn");
      assert.deepEqual(got?.rivers.map((r) => [r.line[0]![0], r.line[r.line.length - 1]![0]]), [[12.0, 12.18]], "the river clipped to the box");
      assert.ok(notes.some((n) => n.includes("onu kaplayan daha geniş kutunun nehir ve gölleri")), notes.join(" | "));
      // Not covered: Natural Earth as before.
      assert.equal(await closeRiversFor(paths, { bounds: { west: 12.2, east: 12.4, south: 43.15, north: 43.25 } }), undefined);
    } finally {
      globalThis.fetch = prevFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  await scenario("T7 a Short's opening changes its picture at least every 3 s (owner, 23 Nov 2026: 7 s, then 3 s after Knowledgia's Shorts): a 12 s single opening shot gets camera cuts, a long video's plan stays as it was", () => {
    const ep = sampleEpisode();
    // One stage scene: Mehmed's line, then 10 s of narration over the two of them — no cut after the narrator's wide shot.
    const scene: EpisodeScene = { ...ep.sahneler[0]!, sahne_duzeni: [{ karakter: "mehmed", x: 0.35 }, { karakter: "halil", x: 0.65 }], satirlar: [ep.sahneler[0]!.satirlar[1]!, { karakter: "anlatici", metin: "Yıl 1452. Genç padişah surları ölçüyor, topçular dökümhanede çalışıyor.", duygu: "notr", kaynak: ["tdv-rumeli"] }] };
    const one: Episode = { ...ep, sahneler: [scene] };
    const tl = buildTimeline(one, [[fakeAudio(2), fakeAudio(10)]]);
    assert.ok(tl.duration > 12 && tl.duration < 14, `a 12–14 s opening shot (${tl.duration.toFixed(1)} s)`);
    const input = { episode: one, timeline: tl, cast: toRenderCast(one.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/a.png", kind: "set" as const }], fps: 30, ...STAGE_SIZE, showCaptions: false, endCard: false };
    const long = buildRenderPlan(input);
    const short = buildRenderPlan({ ...input, short: true });
    assert.equal(OPENING_CHANGE_S, 3);
    // Without the change: a stretch of > 3 s with nothing new on screen.
    const gaps = openingTempoGaps(long);
    assert.ok(gaps.length >= 1 && gaps.some((g) => g.to - g.from > OPENING_CHANGE_S), JSON.stringify(gaps));
    // With it: every stretch of the first 15 s is ≤ 3 s, by hard cuts (what ffmpeg's scene filter counts), none under 1.5 s.
    assert.deepEqual(openingTempoGaps(short), []);
    const cam = short.shots[0]!.camera;
    const added = cam.filter((k) => k.ease === "cut" && !long.shots[0]!.camera.some((x) => x.frame === k.frame && x.ease === "cut"));
    assert.ok(added.length >= 2, JSON.stringify(cam));
    for (const cut of added) {
      const before = cam[cam.indexOf(cut) - 1]!;
      assert.equal(before.frame, cut.frame - 1, "the picture holds up to the cut");
      assert.ok(Math.abs(cut.zoom - before.zoom) >= 0.12 || Math.abs(cut.cx - before.cx) >= 0.08, `a visibly different framing: ${JSON.stringify([before, cut])}`);
    }
    assert.deepEqual(shortShots(short), [], "no shot under 1.5 s");
    const changes = pictureChangeFrames(short.shots[0]!);
    for (let i = 1; i < changes.length; i++) assert.ok(changes[i]! - changes[i - 1]! >= 45, `${changes}`);
    // Everything else of the shot is the long video's: only camera keys were added.
    assert.deepEqual({ ...short.shots[0]!, camera: [] }, { ...long.shots[0]!, camera: [] });
    assert.deepEqual(cam.filter((k) => k.frame < added[0]!.frame - 1), long.shots[0]!.camera.filter((k) => k.frame < added[0]!.frame - 1), "the camera up to the first beat is the long video's");
    // A long video (no `short`) is laid out exactly as before the rule: the same plan with the flag off.
    assert.deepEqual(buildRenderPlan({ ...input, short: false }), long);
    // The placement: 2.5 s after the last change, or halfway when the next shot would be shorter than 1.5 s; nothing past 15 s.
    assert.deepEqual(openingBeats([0], 600, 450, 30), [75, 150, 225, 300, 375]);
    assert.deepEqual(openingBeats([0], 220, 450, 30), [75, 150]);
    assert.deepEqual(openingBeats([0, 90, 180, 270, 360, 450], 600, 450, 30), [], "changes 3 s apart up to the 15th second: within the rule");
    assert.deepEqual(openingBeats([0], 600, 0, 30), [], "a shot after the opening");
    assert.equal(OPENING_TEMPO_S, 15);
  });

  await scenario("T8 a native vertical Short (owner, 23 Nov 2026, after Knowledgia's Shorts: the rotated Shorts played sideways in the feed): maps on their own tall stage, every other shot whole with the question, a cut into the first picture, the map moving every 3 s", () => {
    const ep = sampleEpisode();
    const narrate = (metin: string) => ({ karakter: "anlatici", metin, duygu: "notr" as const });
    const map: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "m1", gecis: "murekkep", mekan: "Map: the Balkans", harita: { merkez: [22, 43], genislik_km: 1600, kamera: [{ satir: 1, merkez: [20.45, 44.82], genislik_km: 900 }] }, satirlar: [narrate("Why did Belgrade hold in 1456?"), narrate("At Belgrade the walls wait."), narrate("The siege begins.")] };
    const stage: Episode["sahneler"][number] = { ...ep.sahneler[0]!, id: "c1", ortam: { zaman: "gun", manzara: "ordugah", uslup: "osmanli" } };
    const episode: Episode = { ...ep, soru: "Why did Belgrade hold in 1456?", sahneler: [map, stage] };
    const square = [[[[15, 38], [30, 38], [30, 48], [15, 48], [15, 38]]]];
    const tl = buildTimeline(episode, [[fakeAudio(3), fakeAudio(4), fakeAudio(3)], [fakeAudio(2), fakeAudio(1.5), fakeAudio(2), fakeAudio(1.8)]]);
    const input = { episode, timeline: tl, cast: toRenderCast(ep.oyuncu_kadrosu, "kukla"), accessories: [], backgrounds: [{ src: "bg/harita-zemin.png", kind: "archival" as const }, { src: "", kind: "drawn" as const, drawn: { zaman: "gun" as const, manzara: "ordugah" as const, uslup: "osmanli" as const, tohum: 1 } }], mapData: { land: square, lakes: [], rivers: [], countries: new Map() } as never, fps: 30, ...STAGE_SIZE, showCaptions: false, endCard: false, short: true };
    const native = buildRenderPlan({ ...input, output: outputFrame(true, "dogal")!, mapStage: mapStageFor(true, "dogal"), question: episode.soru! });
    assert.deepEqual([native.width, native.height, native.stage], [1080, 1920, { width: 1920, height: 1080 }]);
    assert.equal(native.shortsView, "butun");
    assert.equal(native.question, "Why did Belgrade hold in 1456?");
    const m = native.shots.find((x) => x.id === "m1")!;
    const c = native.shots.find((x) => x.id === "c1")!;
    assert.deepEqual(m.stage, MAP_STAGE_TALL, "the map is laid out on its tall stage");
    assert.equal(c.stage, undefined, "a stage shot keeps the 16:9 stage");
    // The map's world is the tall stage's: the writer's width across 607.5 px, far more land north and south.
    const longMap = buildRenderPlan({ ...input, short: false }).shots.find((x) => x.id === 'm1')!.geoMap!;
    const aspect = (g: NonNullable<typeof m.geoMap>) => g.world!.height / g.world!.width;
    assert.ok(aspect(m.geoMap!) > 2 * aspect(longMap), JSON.stringify([m.geoMap!.world, longMap.world]));
    // A Short never comes into its first picture through a transition, even when the writer asked for one.
    assert.equal(m.transitionIn, "kes");
    assert.equal(blankOpening(native), undefined);
    assert.match(blankOpening({ shots: [{ ...m, transitionIn: "murekkep" }] })!, /geçişle \(murekkep\)/);
    // The map moves in and back every MAP_PULSE_S, each a picture change the opening rule counts.
    const pulses = cameraChangeFrames(m);
    assert.ok(pulses.length >= Math.floor(m.duration / (MAP_PULSE_S * 30)) - 1, `${pulses} over ${m.duration} frames`);
    for (let i = 1; i < pulses.length; i++) assert.ok(pulses[i]! - pulses[i - 1]! <= MAP_PULSE_S * 30 + 1, `${pulses}`);
    assert.ok(m.camera.every((k) => k.zoom >= 1 && k.zoom <= 2.2));
    // The old layouts are as they were: the window (no mapStage) has no shot stage and no "butun"; a long video neither.
    const windowed = buildRenderPlan({ ...input, output: outputFrame(true, "dikey")! });
    assert.equal(windowed.shortsView, undefined);
    assert.ok(windowed.shots.every((x) => x.stage === undefined));
    const longVideo = buildRenderPlan({ ...input, short: false });
    assert.equal(longVideo.shortsView, undefined);
    assert.ok(longVideo.shots.every((x) => x.stage === undefined));
    assert.equal(longVideo.shots.find((x) => x.id === "m1")!.transitionIn, "murekkep", "a long video keeps the writer's transition");
    // The map pulse on its own: hold, glide in over 0.8 s, hold, glide back.
    const pulsed = mapPulse([{ frame: 0, zoom: 1, cx: 0.5, cy: 0.5, ease: "smooth" }], 400, 30);
    const at = (fr: number) => pulsed.find((k) => k.frame === fr)?.zoom;
    assert.deepEqual([at(0), at(66), at(90), at(156), at(180)], [1, 1, MAP_PULSE_ZOOM, MAP_PULSE_ZOOM, 1]);
  });

  await scenario("a wide map's camera dives at most MAX_WORLD_DIVE closer than its first view (Cajamarca Short, 26 Nov 2026: 1,200 km → 60 km was flat yellow, then blur)", () => {
    const wide = { merkez: [-78.5, -7.2] as [number, number], genislik_km: 1200, kamera: [{ satir: 4, merkez: [-78.5, -7.2] as [number, number], genislik_km: 60 }] } as unknown as Parameters<typeof mapWorld>[0];
    assert.equal(worldDiveFloorKm(wide), 1200 / MAX_WORLD_DIVE);
    const dived = mapWorld(wide, 1080, 1920, false);
    const floored = mapWorld({ ...wide, kamera: [{ satir: 4, merkez: [-78.5, -7.2], genislik_km: 1200 / MAX_WORLD_DIVE }] } as typeof wide, 1080, 1920, false);
    assert.ok(Math.abs(dived.keys[1]!.view.spanLon - floored.keys[1]!.view.spanLon) < 1e-9, "the 60 km stop is drawn as the 240 km floor");
    // A close map (≤ CLOSE_MAP_MAX_KM) keeps the writer's stop.
    const close = { ...wide, genislik_km: 40, kamera: [{ satir: 1, merkez: [-78.5, -7.2], genislik_km: 3 }] } as typeof wide;
    assert.equal(worldDiveFloorKm(close), 0);
  });

  await scenario("a tall frame's camera stop keeps its own line's badges and rings in the picture (Gaugamela Short, 27 Nov 2026: the opening stop at 39.6° E left the badges and the ring at the right edge, the map pulse cut them off)", () => {
    const map = {
      merkez: [43.25, 36.36], genislik_km: 1800,
      rozetler: [{ karakter: "alexander", konum: [43.1, 36.3], satir: 0 }, { karakter: "darius", konum: [43.38, 36.42], satir: 0 }],
      vurgular: [{ satir: 0, konum: [43.25, 36.36] }],
      oklar: [{ noktalar: [[35.4, 33.4], [42.95, 36.42]], satir: 1 }],
      kamera: [{ satir: 0, merkez: [39.6, 35.6], genislik_km: 1800 }, { satir: 3, merkez: [43.25, 36.36], genislik_km: 120 }],
    } as unknown as Parameters<typeof mapWorld>[0];
    const tall = mapWorld(map, 1080, 1920);
    const stop = tall.keys[1]!.view;
    const x = (lon: number) => (lon - stop.lon0) / stop.spanLon + 0.5;
    assert.ok(stop.lon0 > 41 && stop.lon0 < 43.25, `moved east toward the badges, not onto them: ${stop.lon0}`);
    assert.ok(Math.abs(x(43.38) - 0.5) * 1.25 <= 0.5 - 0.24 + 1e-9, `Darius' plate stays inside the pulsed frame: x=${x(43.38)}`);
    assert.ok(Math.abs(stop.spanLon - mapView([39.6, 35.6], 1800 * 9 / 16, 1080, 1920).spanLon) < 1e-9, "shifted, never zoomed");
    assert.equal(tall.keys[2]!.view.lon0, 43.25, "a stop already on its marks stays");
    // A 16:9 frame keeps the writer's stop; marks too far apart for the stop keep it too.
    assert.equal(mapWorld(map, 1920, 1080).keys[1]!.view.lon0, 39.6);
    const apart = { ...map, rozetler: [{ karakter: "a", konum: [30, 36], satir: 0 }, { karakter: "b", konum: [50, 36], satir: 0 }] } as typeof map;
    assert.equal(mapWorld(apart, 1080, 1920).keys[1]!.view.lon0, 39.6);
  });

  await scenario("narrated ship and plane groups (owner, 27 Nov 2026: \"gemilerin sıralanması anlatıldığı şekilde gitmesi ve hareket etmesi\", \"aynı anda değil, anlatılana göre hareket edip konumlanacak\"): a group sets off on the word that names it, the named groups one after the other in the order told, a group a line does not tell holds, a group nobody named follows the named ones; old groups are built exactly as before", () => {
    const data = { land: [], lakes: [], rivers: [], countries: new Map() } as never;
    const lines = ["The fleets close in.", "The German cruisers turn south while the British destroyers dash ahead.", "Later the Italian transports wait.", "The British destroyers turn north."];
    const at = (l: number, i: number) => l * 100 + 10 + i * 10;
    // The frame a word is told: the first word of line `l` the regex matches (map events land on the word that tells them).
    const toldAt = (l: number | undefined, w: RegExp) => {
      const words = (lines[l ?? 0] ?? "").split(/[^\p{L}\p{N}’']+/u).filter(Boolean);
      const i = words.findIndex((x) => w.test(x));
      return i < 0 ? undefined : at(l ?? 0, i);
    };
    const opts = { fps: 30, toldAt, lineEnd: (l: number) => l * 100 + 90 };
    const start = (i: number | undefined, order: number) => (i !== undefined ? i * 100 : 1000 + order);
    const german = { tur: "gemi" as const, renk: "#444444", sayi: 3, konum: [159.9, -9.2] as [number, number], satir: 0, ad: "German cruisers", yol: [[159.9, -9.2], [159.9, -9.25]] as [number, number][], yol_satir: 1 };
    const british = { tur: "gemi" as const, renk: "#2e4a7d", sayi: 4, konum: [160.1, -9.2] as [number, number], satir: 0, ad: "British destroyers", dizilis: "kol" as const, yol: [[160.1, -9.2], [160.0, -9.2]] as [number, number][], yol_satir: 1, yerler: [{ satir: 3, yol: [[160.0, -9.25]] as [number, number][], dizilis: "hat" as const }] };
    const italian = { tur: "gemi" as const, renk: "#8a6", sayi: 2, konum: [160.0, -9.1] as [number, number], satir: 0, ad: "Italian transports" };
    const map = (araclar: SceneMap["araclar"]): SceneMap => ({ merkez: [160, -9.2], genislik_km: 20, araclar });
    const built = buildGeoMap(map([german, british, italian]), data, 1920, 1080, start, opts);
    const [g, b, it] = built.vehicles!;
    // The named groups set off on their words, in the order told: the Germans on "German" (word 1), the British on "British" (word 7).
    assert.equal(g!.moveStart, at(1, 1), "the German cruisers on the word that names them");
    assert.ok(b!.moveStart! >= at(1, 7), "the British destroyers on their own word...");
    assert.ok(b!.moveStart! >= g!.moveStart! + Math.round(NEXT_MOVE_S * 30), "...after the Germans are well under way (told order, never together)");
    assert.equal(b!.formation, "kol");
    assert.equal(b!.legs!.length, 1);
    assert.equal(b!.legs![0]!.formation, "hat");
    assert.equal(b!.legs![0]!.start, at(3, 1), "the later step on the word that names the group in its line (British, word 1 of line 3)");
    assert.ok(b!.legs![0]!.start > b!.moveStart!, "steps stay in order");
    assert.deepEqual(b!.legs![0]!.path[0], b!.path[b!.path.length - 1], "a step goes on from where the group was to stand");
    assert.equal(it!.moveStart, undefined, "a group with nothing told on a line holds: no route, no step");
    assert.equal(it!.legs, undefined);
    // The same story told the other way round: the order follows the narration, not the data.
    lines[1] = "The British destroyers dash ahead while the German cruisers turn south.";
    const flipped = buildGeoMap(map([german, british, italian]), data, 1920, 1080, start, opts).vehicles!;
    assert.equal(flipped[1]!.moveStart, at(1, 1), "now the British first");
    assert.ok(flipped[0]!.moveStart! >= flipped[1]!.moveStart! + Math.round(NEXT_MOVE_S * 30), "and the Germans after them");
    lines[1] = "The ranks move out.";
    // A named group the line does not name follows the named ones: here neither is named by its own words.
    const quiet = buildGeoMap(map([{ ...german, ad: "Odd squadron" }, { ...british, ad: "Other flotilla", yerler: undefined }]), data, 1920, 1080, start, opts).vehicles!;
    assert.ok(quiet[0]!.moveStart! >= 100 && quiet[1]!.moveStart! >= quiet[0]!.moveStart! + Math.round(NEXT_MOVE_S * 30) - 1, `unnamed groups move one after the other: ${quiet.map((v) => v.moveStart)}`);
    lines[1] = "The German cruisers turn south while the British destroyers dash ahead.";
    // An untold group holds even when others move on its line: its position is its first point, nothing drifts.
    const grouped = buildGeoMap(map([german, italian]), data, 1920, 1080, start, opts).vehicles!;
    assert.deepEqual(grouped[1]!.path.length, 1);
    assert.equal(grouped[1]!.moveStart, undefined);
    // Old groups (no ad, no dizilis, no yerler) are built exactly as before, alone or beside narrated ones: the move on their line's first frame.
    const oldGroup = { tur: "gemi" as const, renk: "#c0392b", sayi: 3, konum: [159.8, -9.15] as [number, number], satir: 0, yol: [[159.8, -9.15], [159.85, -9.15]] as [number, number][], yol_satir: 1 };
    const alone = buildGeoMap(map([oldGroup]), data, 1920, 1080, start, opts).vehicles![0]!;
    const beside = buildGeoMap(map([german, oldGroup, british]), data, 1920, 1080, start, opts).vehicles![1]!;
    assert.deepEqual(beside, alone, "an old group is the same with narrated groups beside it");
    assert.deepEqual(Object.keys(alone).sort(), ["color", "count", "kind", "moveStart", "path", "start"], "no new field on an old group");
    assert.equal(alone.moveStart, 100, "the first frame of its line, as before");
    // A group with only an arrangement is not retimed.
    const formed = buildGeoMap(map([{ ...oldGroup, dizilis: "hat" as const }]), data, 1920, 1080, start, opts).vehicles![0]!;
    assert.equal(formed.formation, "hat");
    assert.equal(formed.moveStart, 100);
    // A step that only fires or changes the arrangement still counts; one that changes nothing is dropped.
    const fire = buildGeoMap(map([{ ...british, yerler: [{ satir: 3, hedef: [159.9, -9.2] as [number, number], ates_satir: 3 }, { satir: 2 }] }]), data, 1920, 1080, start, opts).vehicles![0]!;
    assert.equal(fire.legs!.length, 1);
    assert.ok(fire.legs![0]!.target && fire.legs![0]!.fireStart! >= fire.legs![0]!.start);
    assert.equal(fire.legs![0]!.path.length, 1, "no new route: it only turns and fires");
    // Framing and labels see the later steps' places.
    assert.ok(vehiclePoints(built.vehicles![1]!).length > built.vehicles![1]!.path.length);
    assert.deepEqual(vehicleMoveFrames(built.vehicles![1]!), [b!.moveStart, b!.legs![0]!.start]);
    assert.ok(actionFrames(built).includes(b!.legs![0]!.start), "the camera can act on a later step");
    // A later step's line is an acting line (mapActionLines → toldNotShown does not ask for what the step already shows);
    // a step's own fire line too. An old group's lines are as before.
    assert.deepEqual(mapActionLines(map([british])), [1, 3]);
    assert.deepEqual(mapActionLines(map([{ ...british, yerler: [{ satir: 2, hedef: [159.9, -9.2] as [number, number], ates_satir: 3 }] }])), [1, 3]);
    assert.deepEqual(mapActionLines(map([oldGroup, italian])), [1]);
    // The episode validator accepts the new fields and refuses a wrong arrangement.
    const ok = validateEpisode({ ...sampleEpisode(), sahneler: [{ ...sampleEpisode().sahneler[0]!, harita: map([british]) }] } as never);
    assert.ok(ok.ok || !ok.errors.some((e) => /dizilis|yerler|araclar\[0\]\.ad/.test(e.path)), ok.ok ? "" : ok.errors.map((e) => `${e.path}: ${e.message}`).join(" | "));
    const bad = validateEpisode({ ...sampleEpisode(), sahneler: [{ ...sampleEpisode().sahneler[0]!, harita: map([{ ...british, dizilis: "daire" as never }]) }] } as never);
    assert.ok(!bad.ok && bad.errors.some((e) => e.path.includes("dizilis")), "an unknown arrangement is refused");
  });

  await scenario("half-frame lip-sync lead, airbrushed ancient borders, character archetypes, Envelope Test endings and series running-gag timeline (8 Dec 2026)", async () => {
    // 1. Half-frame lip-sync offset (ses-204): t=0 stays at the line start, in-line syllables lead by half a frame.
    assert.equal(LIP_SYNC_LEAD_FRAMES, 0.5);
    assert.equal(visemeFrame(90, 0, 30), 90, "cue at t=0 never precedes the line start");
    assert.equal(visemeFrame(90, 0.2, 30), 96, "0.2s * 30 - 0.5 = 5.5 → 6 frames");
    assert.equal(visemeFrame(90, 0.14, 30), 94, "0.14s * 30 = 4.2 (round 4); with -0.5 = 3.7 → 4, while 0.18s * 30 = 5.4 - 0.5 = 4.9 → 5 instead of 5");
    assert.equal(visemeFrame(90, 0.11, 30), 93, "3.3 - 0.5 = 2.8 → 3");
    assert.equal(visemeFrame(90, 0.01, 30), 90, "clamped at lineStartFrame");

    // 2. Airbrushed early-history borders (ortam-191): wide ancient maps feather borders and mute hard strokes; close and later maps keep crisp borders.
    assert.equal(airbrushBorderStd({ era: "antik" }, 1.5), AIRBRUSH_BORDER_PX * 1.5);
    assert.equal(airbrushBorderStd({ era: "antik", close: { unit: 10, ground: [] } as never }, 1.5), 0, "close battle map keeps crisp tactical shapes");
    for (const era of ["orta", "erken-modern", "modern"] as const) {
      assert.equal(airbrushBorderStd({ era }, 1), 0);
      assert.equal(territoryBorderOpacity({ era }, 0.95), 0.95);
    }
    assert.ok(territoryBorderOpacity({ era: "antik" }, 0.95) < 0.2, "hard border stroke muted on ancient overview maps");

    // 3. Character archetypes (mizah-210): intellectual vs detective trait cues drive distinct default speaking & silent gestures, while plain characters keep defaults.
    assert.equal(archetypeOf({ arketip: "entelektuel" }), "entelektuel");
    assert.equal(archetypeOf({ konusma_tarzi: "calm scholarly philosopher", rol: "Court astronomer" }), "entelektuel");
    assert.equal(archetypeOf({ konusma_tarzi: "probing skeptical investigator", rol: "Chief detective" }), "dedektif");
    assert.equal(archetypeOf({ konusma_tarzi: "test", rol: "Ottoman Sultan" }), undefined, "generic cast keeps legacy staging");
    const base = sampleEpisode();
    const cast: Episode["oyuncu_kadrosu"] = [
      base.oyuncu_kadrosu[0]!,
      { ...base.oyuncu_kadrosu[1]!, id: "scholar", ad: "Ali Qushji", rol: "Court scholar", konusma_tarzi: "erudite analytical", arketip: "entelektuel" },
      { ...base.oyuncu_kadrosu[1]!, id: "inspector", ad: "Inspector", rol: "Palace detective", konusma_tarzi: "skeptical investigator", arketip: "dedektif" },
    ];
    const archEp: Episode = {
      ...base,
      oyuncu_kadrosu: cast,
      sahneler: [
        {
          ...base.sahneler[0]!,
          sahne_duzeni: [{ karakter: "scholar", x: 0.3 }, { karakter: "inspector", x: 0.7 }],
          satirlar: [
            { karakter: "scholar", metin: "The eclipse begins at midnight according to my tables.", duygu: "notr", kurgu: true },
            { karakter: "inspector", metin: "Where were you when the seal was broken?", duygu: "kararli", kurgu: true },
          ],
        },
      ],
    };
    const archPlan = buildRenderPlan({
      episode: archEp,
      timeline: buildTimeline(archEp, [[fakeAudio(2.4), fakeAudio(2.4)]]),
      cast: toRenderCast(cast, "kukla"),
      accessories: [],
      backgrounds: [{ src: "bg/a.png", kind: "set" }],
      fps: 30,
      width: 1920,
      height: 1080,
      showCaptions: false,
      endCard: false,
    });
    const scholarP = archPlan.shots[0]!.performers.find((p) => p.castId === "scholar")!;
    const inspectorP = archPlan.shots[0]!.performers.find((p) => p.castId === "inspector")!;
    assert.equal(scholarP.gestures[0]!.gesture, "dusun");
    assert.equal(inspectorP.gestures[0]!.gesture, "isaret_et");

    // 4. Envelope Test & Running-Gag Timeline across series episodes (kurgu-180, mizah-209).
    const gagEp: Episode = {
      ...base,
      ton: "mizahi",
      sahneler: [
        {
          ...base.sahneler[0]!,
          duygu: "komik",
          satirlar: [
            { karakter: "mehmed", metin: "Bring more cannons!", duygu: "kararli", balon: "More cannons!", kurgu: true },
            { karakter: "mehmed", metin: "If you enjoyed this, subscribe to Crowns & Doodles!", duygu: "mutlu", balon: "Subscribe!", kurgu: true },
          ],
        },
      ],
    };
    const gags = episodeRunningGags(gagEp);
    assert.equal(gags.length, 1, "subscribe bubble excluded, comic punchline kept");
    assert.match(gags[0]!, /"More cannons!"/);
    assert.deepEqual(episodeRunningGags({ ...gagEp, ton: "ciddi" }), [], "serious episodes record no gags");
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "v3-dizi-gag-"));
    try {
      await recordEpisode(root, "Siege", { no: 1, konu: "Walls", baslik: "The Big Gun", ozet: "Orban casts the cannon", sakalar: gags });
      await recordEpisode(root, "Siege", { no: 3, konu: "Harbour", baslik: "Ships Over Land", ozet: "Galleys cross the hill" });
      const rec = await loadSeries(root, "Siege");
      assert.equal(runningGagTimeline(rec.bolumler).length, 1);
      const b2 = seriesBrief(rec, 2);
      assert.equal(b2.sonraki?.baslik, "Ships Over Land", "Envelope Test sees the pre-recorded next episode");
      const textComic = seriesText(b2, "mizahi");
      assert.ok(textComic.includes("ENVELOPE TEST FOR THE ENDING") && textComic.includes('Episode 3 ("Ships Over Land"'), textComic);
      assert.ok(textComic.includes("RUNNING GAGS TIMELINE") && textComic.includes("Ep 1 —") && textComic.includes("More cannons!"), textComic);
      const textSerious = seriesText(b2, "ciddi");
      assert.ok(textSerious.includes("ENVELOPE TEST FOR THE ENDING") && !textSerious.includes("RUNNING GAGS TIMELINE"), "serious series never gets the gag timeline");
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }

    // 5. Beat sync in shot planning (ses-213): mood beat grids, PCM beat detection, and safe beat snapping in openingBeats & fillTempo.
    assert.equal(sceneBeatGrid({ duygu: "zafer" }).bpm, MOOD_BPM.epic); // 120 BPM → 15 frames/beat at 30 fps
    assert.equal(sceneBeatGrid({ duygu: "komik", muzik_ruh_hali: "calm reflective" }).bpm, MOOD_BPM.calm); // free-text mood wins
    assert.equal(snapFrameToBeat(64, 30, { bpm: 120 }, { min: 45, max: 90 }), 60, "snaps to 60 (4th beat at 120 BPM)");
    assert.equal(snapFrameToBeat(52, 30, { bpm: 120 }, { min: 50, max: 55 }), 52, "window with no beat inside keeps ideal frame");
    const syncedOpening = openingBeats([0], 270, 270, 30, 0, { bpm: 100 }); // 100 BPM = 18 frames/beat (72, 144, 216)
    assert.deepEqual(syncedOpening, [72, 144, 216], `beats land on 100-BPM grid: ${syncedOpening.join(",")}`);
    const tightOpening = openingBeats([0], 240, 240, 30, 0, { bpm: 100 }); // 3rd window [189..195] holds no multiple of 18 → keeps safe 192
    assert.deepEqual(tightOpening, [72, 144, 192]);
    const syncedTempo = fillTempo([{ frame: 0, zoom: 1, cx: 0.5, cy: 0.5 }], [0], 360, 30, 5, { bpm: 120 });
    assert.ok(syncedTempo.slice(1).every((k) => k.frame % 15 === 0), `tempo pushes land on 120-BPM grid: ${syncedTempo.map((k) => k.frame).join(",")}`);
    for (let i = 1; i < syncedTempo.length; i++) assert.ok(syncedTempo[i]!.frame - syncedTempo[i - 1]!.frame <= 150, "maxGapS (5 s) still respected");
    // PCM autocorrelation beat detector on a synthetic 120 BPM drum pulse (every 0.5 s at 8 kHz).
    const sr = 8000;
    const pulse = new Float32Array(sr * 6);
    for (let beat = 0; beat < 12; beat++) {
      const at = Math.round((0.1 + beat * 0.5) * sr);
      for (let j = 0; j < 200 && at + j < pulse.length; j++) pulse[at + j] = Math.exp(-j / 40) * Math.sin(j * 0.4);
    }
    const detected = detectBeatGrid(pulse, sr);
    assert.ok(Math.abs(detected.bpm - 120) <= 2, `detected BPM ${detected.bpm} (expected ~120)`);

    // 6. Slope-angle shading curve (ortam-226): flat plains stay unshaded, steeper ridges/gorges darken monotonically up to 0.24.
    assert.equal(slopeAngleShade(0), 0);
    assert.equal(slopeAngleShade(0.03), 0);
    assert.ok(slopeAngleShade(0.25) > 0 && slopeAngleShade(0.6) > slopeAngleShade(0.25));
    assert.equal(slopeAngleShade(Math.PI / 2), 0.24);

    // 7. Micro-edit timing rules (kurgu-229): meaningful reaction silence after dramatic listener reactions + smooth camera reaction highlight.
    const reactEp: Episode = {
      ...sampleEpisode(),
      sahneler: [
        {
          ...sampleEpisode().sahneler[0]!,
          sahne_duzeni: [
            { karakter: "mehmed", x: 0.35 },
            { karakter: "halil", x: 0.65 },
          ],
          satirlar: [
            { karakter: "anlatici", metin: "The messenger drops the sealed decree.", duygu: "notr", oyun: [{ karakter: "halil", duygu: "saskin", efekt: "unlem", jest: "sasir" }] },
            { karakter: "mehmed", metin: "Read it aloud.", duygu: "kararli" },
          ],
        },
      ],
    };
    assert.equal(hasReactionAct(reactEp.sahneler[0]!.satirlar[0]!), true);
    assert.equal(hasReactionAct(reactEp.sahneler[0]!.satirlar[1]!), false);
    const tightWordTake = (d: number): LineAudio => ({ ...fakeAudio(d), words: [{ text: "a", start: 0.02, end: d - 0.02 }] });
    const reactTl = buildTimeline(reactEp, [[tightWordTake(2.4), tightWordTake(1.8)]]);
    assert.ok(Math.abs(reactTl.lines[1]!.start - reactTl.lines[0]!.end - (0.44 - 0.04)) < 1e-6, `reaction silence gap=${reactTl.lines[1]!.start - reactTl.lines[0]!.end}`);
    const reactPlan = buildRenderPlan({
      episode: reactEp,
      timeline: reactTl,
      cast: toRenderCast(reactEp.oyuncu_kadrosu, "kukla"),
      accessories: [],
      backgrounds: [{ src: "bg/a.png", kind: "set" }],
      fps: 30,
      width: 1920,
      height: 1080,
      showCaptions: false,
    });
    assert.ok(
      reactPlan.shots[0]!.camera.some((k) => k.ease === "smooth" && k.zoom >= 1.3 && k.cx > 0.55),
      `smooth micro-edit camera push highlights reacting listener: ${JSON.stringify(reactPlan.shots[0]!.camera)}`,
    );

    // 8. Sumptuary / clothing laws (kostum-234): pre-1856 commoners and artisans cannot wear crowns, escoffions, imperial purple or fur collars; nobles and post-1856 cast are untouched.
    const sumptuaryEp: Episode = {
      ...sampleEpisode(),
      donem: "1390",
      oyuncu_kadrosu: [
        sampleEpisode().oyuncu_kadrosu[0]!,
        {
          ...sampleEpisode().oyuncu_kadrosu[1]!,
          id: "peasant",
          ad: "Jacques",
          rol: "peasant farmer",
          sinif: "halk",
          kostum: { giysi: "bizans", renkler: { ana: "#7a3eb8", ikincil: "#c9ad82", ic: "#efe3c8", sus: "#6e5842" }, yaka: "kurk", pelerin: "#6b2fb3", bas: "yeni:golden medieval escoffion headdress", ayakkabi: "kahve-mest" },
        },
        {
          ...sampleEpisode().oyuncu_kadrosu[2]!,
          id: "duke",
          ad: "Duke",
          rol: "duke",
          sinif: "asil",
          kostum: { giysi: "kaftan", renkler: { ana: "#7a3eb8", ikincil: "#e8b23a", ic: "#f3d27a", sus: "#e8b23a" }, yaka: "kurk", bas: "yeni:duke's gold coronet crown", ayakkabi: "sari-mest" },
        },
      ],
      sahneler: [
        {
          ...sampleEpisode().sahneler[0]!,
          satirlar: [
            { karakter: "peasant", metin: "My turnips!", duygu: "korkmus" },
            { karakter: "duke", metin: "Pay the tax.", duygu: "kararli" },
          ],
        },
      ],
    };
    const violations = sumptuaryViolations(sumptuaryEp);
    assert.ok(violations.length >= 4 && violations.every((v) => v.kim === "peasant"), JSON.stringify(violations));
    const fixedLaw = enforceSumptuaryLaws(sumptuaryEp);
    assert.equal(fixedLaw.fixes.length, 1);
    const peasantFixed = fixedLaw.episode.oyuncu_kadrosu.find((c) => c.id === "peasant")!.kostum!;
    const dukeFixed = fixedLaw.episode.oyuncu_kadrosu.find((c) => c.id === "duke")!.kostum!;
    assert.equal(peasantFixed.giysi, "tunik");
    assert.equal(peasantFixed.yaka, "yok");
    assert.equal(peasantFixed.bas, undefined);
    assert.ok(peasantFixed.sac, "bareheaded peasant gets hair when illegal aristocratic headdress is removed");
    assert.ok(!colourName(peasantFixed.renkler.ana).includes("purple"));
    assert.equal(peasantFixed.pelerin, undefined);
    assert.equal(dukeFixed.yaka, "kurk", "noble keeps fur, purple and coronet");
    assert.ok(colourName(dukeFixed.renkler.ana).includes("purple"));
    assert.equal(validateEpisode(fixedLaw.episode).ok, true);
    assert.deepEqual(sumptuaryViolations({ ...sumptuaryEp, donem: "1920" }), [], "post-1856 synthetic-dye era has no medieval sumptuary ban");
  });

  console.log(`V3 episode/director smoke: PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
