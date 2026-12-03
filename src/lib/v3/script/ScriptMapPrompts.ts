/**
 * The map and scene-scale blocks of the writer prompt (ScriptPrompts.writingPrompt), kept in one place so a category
 * recipe can switch them (owner, 30 Nov 2026, after the Eiffel Short: "at least one map per episode" and "75–80% of the
 * running time on the map" were written for war videos and ran on a hotel-room swindle). The war text is the studio's
 * original, byte for byte; geo and none are the recipe's `harita.kullan` "cografya-gerekirse" and "hayir"
 * (research/CategoryRecipe.mapModeOf).
 */
import type { MapMode } from "../research/CategoryRecipe";

/** SCENE KIND BY SCALE up to the two ways of telling; war and geo share it. */
const SCALE_HEAD = `SCENE KIND BY SCALE — choose each scene's kind by the scale of what it tells (the studio's two ways of telling, combined):
  - In ONE place (a city, a palace, a camp, a council, a street, a battle seen up close, a conversation): a CHARACTER
    scene — the cast on a set, speaking and acting.
  - BETWEEN places (cities, countries, regions, continents: campaigns, marches, alliances, conquests, borders, trade
    routes, migrations, who rules where): a MAP scene — the narrator over the living map; a character may speak from
    his badge on it for a quip.`;

/** The rest of SCENE KIND BY SCALE for war: "a topic about states and wars needs map scenes all through it" and the 75–80% share. */
const SCALE_WAR_TAIL = `  Alternate them as the story moves: zoom out to the map when it travels or the balance of power changes, cut into a
  character scene when it arrives somewhere. A topic about states and wars needs map scenes all through it; a topic in
  one city needs a map only to show where that city is and what surrounds it. Every voyage, crossing, march or invasion
  between places is shown on a map with its route drawn (oklar, or a rozet with "yol" + "yol_satir") before the scene
  where it lands — never only on a beach or a ship. A scene whose "mekan" is a map has a "harita".
  SHARES OF A LONG VIDEO (the owner's, for 20–30 minutes, like the history-with-maps documentaries): about 75–80% of the
  running time on the map — wide and close, campaigns and battles told at length, step by step; about 15% character
  scenes — councils, quarrels, reactions, the stick figures exaggerated, angry, emotional; 6–10% period pictures cut in
  over the map ("ara_goruntu_satir", PERIOD IMAGES below).`;

/** The same two paragraphs for a category whose maps are optional (geo): characters carry the story, a map only travels or draws a border. */
const SCALE_GEO_TAIL = `  Alternate them as the story moves — mostly character scenes. A map scene is OPTIONAL in this category: only where the story
  really travels between places or a border is the point (a journey, a changed frontier); a story told in one place, a
  deal, a document, a speech or a trial needs none. A journey the story depends on gets ONE short map scene with its route
  drawn (oklar, or a rozet with "yol" + "yol_satir") before the scene where it lands; never a map in place of the scene
  where it happens. A scene whose "mekan" is a map has a "harita".
  SHARES OF A LONG VIDEO (this category's, not the war videos'): about 65–70% character scenes — the cast on a set, acting
  the story; 15–20% real pictures — period photographs, documents, headlines, banknotes ("gorseller", PERIOD IMAGES below);
  about 10% info cards; a map scene, if the story needs one, stays under 15% of the running time in all.`;

/** The whole of SCENE KIND BY SCALE for a category with no map at all (none). */
const SCALE_NONE = `SCENE KIND BY SCALE — this category uses NO map scenes. Tell the whole story in CHARACTER scenes — the cast on a
set, speaking and acting — with real pictures, documents and info cards cut in over the narration. A journey or a change of
place is one narrator line and a new set or picture, never a map: write no "harita" in any scene and no scene whose "mekan"
is a map.
  SHARES OF A LONG VIDEO (this category's, not the war videos'): about 70–75% character scenes — the cast on a set, acting
  the story, the jokes landing on screen; 15–20% real pictures — period photographs, documents, headlines, banknotes
  ("gorseller", PERIOD IMAGES below; a "kip": "fotograf" scene for a modern story told in photographs); about 10% info cards
  (below).`;

/** SCENE KIND BY SCALE for the map mode: war = the original text. */
export function sceneKindText(mode: MapMode): string {
  if (mode === "none") return SCALE_NONE;
  return `${SCALE_HEAD}\n${mode === "geo" ? SCALE_GEO_TAIL : SCALE_WAR_TAIL}`;
}

/** The first line of MAPS, by mode (none has no MAPS block at all). */
const MAPS_LEAD_WAR = "MAPS — wherever the story moves (campaigns, borders, empires, routes) show a drawn map scene, at least one per episode:";
const MAPS_LEAD_GEO = "MAPS — only where the story really travels between places or a border is the point; a drawn map scene is allowed there and never required (most scenes of this category are character scenes with pictures). The shape of a map scene:";

function mapSchema(lead: string, borders: string): string {
  return `${lead}
  "harita": {"merkez": [lon, lat], "genislik_km": 150–30000,
    "bolgeler": [{"ad": "Ottoman Empire", "renk": "#3fae3a", "tarihi": {"ad": "Ottoman Empire", "yil": 1400}, "satir": 0},
                 {"ad": "France", "renk": "#2f6fb0", "ulkeler": ["FRA"]}],   // modern countries by ISO alpha-3 code${borders}
    "sehirler": [{"ad": "Rome", "konum": [12.5, 41.9]}],
    "ordular": [{"ad": "Caesar", "konum": [lon, lat], "renk": "#…", "satir": 1}],
    "oklar": [{"noktalar": [[lon, lat], [lon, lat], …], "renk": "#…", "etiket": "Caesar", "satir": 2}]}
  Real coordinates. States come from the atlas ("tarihi") whenever it has them: the map then colours every other state
  of that year by itself, so name only the states the story needs, with the name the viewer knows ("ad" is the label;
  "tarihi.ad" the atlas's exact name, which may differ). A rough "noktalar" outline (clipped to the coast) only for a
  small region the atlas lacks — hand-drawn outlines look crude next to real borders. An atlas year AFTER your story's
  moment may already show its outcome (the 1400 atlas paints Serbia Ottoman; before Kosovo 1389 it was not): then give
  the other side's state as it was then as its own region with "noktalar" — it takes its provinces over the atlas. Strong, distinct colours
  (e.g. #3fae3a green, #3a9e9a teal, #e07b24 orange, #9a6a34 brown, #7a64b8 purple). "satir" = the line of the scene
  that mentions it, so it appears then. A map scene is mostly narrator lines; a character may speak on it for a quip —
  from his portrait badge ("rozetler", below), never standing over the map.
  MAP NARRATION (drawn on a terrain relief map, like the history-with-maps channels): tell geography, politics and war on
  ONE map that follows the story instead of cutting away —
    "kamera": [{"satir": 2, "merkez": [lon, lat], "genislik_km": 900–6000}]   // the camera glides there with that line
    "rozetler": [{"karakter": "<visible cast id>", "konum": [lon, lat], "satir": 1, "yol": [[lon, lat], …], "yol_satir": 3}]
        // a ruler's portrait badge at his capital or army from line "satir"; with "yol_satir" he sets off on that line
        // and the badge travels "yol" (a campaign: real waypoints — passes, river crossings, towns — 3–8 points),
        // leaving a dotted trail. A ruler shown only on the map is still a visible cast member with "portre", so the
        // costume team draws his likeness and the badge shows it. End a route just beside a battle (~70 km), not on
        // it, so the battle's name stays readable. A character who SPEAKS on a map speaks from his badge: the
        // portrait talks and his line's "balon" rises from it, the map stays in view — give every character who
        // speaks in a map scene a rozet there (where he stands from his first line) and a "balon" on each line.
    "savaslar": [{"ad": "Battle of Bapheus", "konum": [lon, lat], "satir": 3}]   // crossed swords where a battle happens
    "bitis_satir" on a territory: the line it disappears with — give the new, larger or smaller outline from that same line,
        so a border visibly grows or shrinks (a state that appears during the scene spreads out over the map).
    "ordular": [{"ad": "Caesar", "konum": [lon, lat], "renk": "#…", "satir": 0, "yol": [[lon, lat], …], "yol_satir": 2}]
        // an army that MARCHES its route (3–8 real waypoints) from line "yol_satir", leaving a dotted trail; the camera
        // follows it by itself
    "bolgeler": [… {"ad": "Caesar", "renk": "#…", "noktalar": […] or "tarihi": {…}, "yayilma": {"satir": 2, "kaynak": [lon, lat]}}]
        // a CONQUEST: from that line the conqueror's colour sweeps over the land province by province from "kaynak" (where
        // the army came from), at the pace of an army marching on the same line; the old owner's name fades as the
        // front passes. Use the conqueror's own "ad" again (a second region under the same name shows no second label).
    "cizgiler": [{"ad": "Rubicon", "noktalar": [[lon, lat], …], "renk": "#ffd166", "satir": 0}]
        // a line the story is about (a border river, a wall, a frontier): it glows with its name
  MARKS OVER THE MAP (the documentary map channels' marks):
    "tarih": [{"satir": 0, "metin": "Spring 1453"}, {"satir": 4, "metin": "29 May 1453"}]
        // the date stamp in the corner — on EVERY map scene, a new entry when the story's date moves on
    "guc": [{"satir": 1, "taraflar": [{"ad": "Ottomans", "renk": "#…", "sayi": "80,000"}, {"ad": "Byzantines", "renk": "#…", "sayi": "7,000"}]}]
        // the two sides' strength bar at the top of the screen when the narrator gives the numbers ("sayi": the number or
        // range only, "15,000–25,000"); a later entry with the same two sides updates it after the losses
    "vurgular": [{"bolge": "<a name in this map's bolgeler>", "satir": 2}, {"konum": [lon, lat], "km": 60, "satir": 3}]
        // while that line is told, the state the narrator names glows along its border, or a white ring circles the place
    "yanginlar": [{"konum": [lon, lat], "satir": 3, "km": 20}]   // flames over a raided, sacked or burning place
    "teslim": [{"konum": [lon, lat], "satir": 5, "ad": "Belgrade surrenders"}]   // a white flag raised where a side gives up
    "rozetler": [… "x_satir": 6]   // a red X struck over a ruler's badge from that line: beaten, captured or dead
    "zaman": "gece"   // on the "harita" itself, when the map's events happen at night (a night raid, a night crossing,
        // an attack in the dark): the map darkens, searchlights sweep it and an air raid drops flares. Leave it out
        // for a daytime map — a night attack told on a daylight map looks wrong.
    "gorunus": "dikey" | "egik" | "ikisi"   // usually leave it out: the studio opens a map straight down and tilts it into
        // 2.5D when armies, ships or battles start moving. "dikey" keeps it straight down (a map that only reads borders or
        // a whole region); "egik" tilted from the start; "ikisi" straight down first, then tilted.`;
}

/** INFO CARDS: the one part of the map block every category keeps (a number, a list, a chart, two amounts). */
const INFO_CARDS = `  INFO CARDS — while the narrator explains politics, reasons or a striking number, the picture dims and a card comes up
  ("bilgi_kartlari" on the scene, map or character scene; one or two per chapter of a long video, one at a time):
    {"tur": "sema", "baslik": "Rome's two camps", "satir": 1, "dugumler": [{"ad": "Roman Senate"},
      {"ad": "Optimates", "ust": 0, "renk": "#3f6fb5", "karakterler": ["pompey"]}, {"ad": "Populares", "ust": 0, "renk": "#c0392b", "karakterler": ["caesar"], "satir": 2}]}
        // a political chart: who belongs to whom (2–8 boxes; "ust" = the earlier box it hangs from; portraits of visible cast)
    {"tur": "liste", "baslik": "Caesar's advantages", "satir": 3, "maddeler": [{"metin": "Veteran legions", "satir": 3}, {"metin": "Speed", "satir": 4}]}
        // a titled list, each item coming in with the line that says it (2–6 items, at most 6 words each)
    {"tur": "sayac", "satir": 2, "deger": 1000000, "etiket": "Gauls killed in eight years"}   // a number counting up
    {"tur": "guc", "satir": 1, "taraflar": [{"ad": "Romans", "renk": "#c0392b", "sayi": "86,000"}, {"ad": "Carthaginians", "renk": "#2c3e50", "sayi": "50,000"}]}
        // the two sides' armies, each bar growing to its number: whenever the narrator of a scene without a map gives
        // both sides' numbers ("Rome fields 86,000 men. Hannibal? Only 50,000.") — numbers over standing puppets show nothing;
        // the same two bars compare two amounts ("They need 750 tons a day; the Luftwaffe brings 105." → {"ad": "They need",
        // "sayi": "750 tons"}, {"ad": "Luftwaffe brings", "sayi": "105 tons"}), a "sayac" shows one ("48 kilometres")`;

/** Battle maps, units and vehicles, the close battle map and the ambush's close map (war and geo only). */
const MAP_TACTICS = `  On a close battle map a card darkens the battle: give it before the first unit moves or after the last one, never
  on the lines where units move, fight or flee.
  Tell events ON the map as they happen, line by line, the way the history-with-maps channels do: an army marches, a
  conquest sweeps over the land behind it, the old border fades, a battle flashes, a ruler flees, the camera follows.
  Never show a whole war's result at once — let the viewer watch it happen. Prefer this living map narration to a still
  map with everything shown at once.
  Keep "genislik_km" at 800 or more on a wide map (1500–4000 suits a country or a war) — the CLOSE BATTLE MAP below is
  the one exception.
  UNITS AND VEHICLES on any map (like the WW2-on-maps channels):
    "birlikler": [{"taraf": "Ottomans", "renk": "#c0392b", "amblem": "hilal" | "kartal" | "hac" | "yildiz" | "aslan" | "tac" |
        "kalkan" | "kilic" | "gunes" | "orak_cekic" | "harf" (then "harf": 1–3 letters), "sayi": 4–12,
        "yerler": [{"satir": 0, "cephe": [[lon, lat], …]}, {"satir": 2, "kume": [lon, lat], "km": 1.5},
                   {"satir": 4, "kusatma": [lon, lat], "km": 2, "kayip": 2}]}]
        // an emblem the side really bore in that year: no "hac" (cross) before 312 AD, when Constantine's army first
        // marched under a Christian sign, and no "orak_cekic" before 1917.
        // each side's round emblem tokens along a front, in a cluster or ringing a besieged place, sliding to the next
        // formation with its line. "kayip": tokens lost on that line — the sides rush at each other and the losses fall
        // one by one, swords heard. On a fight line give BOTH sides a formation, side by side (on a close map a few
        // hundred metres apart; across a wall: attackers just outside, defenders just inside), never far apart.
        // On a battlefield SPLIT EACH SIDE INTO ITS BODIES OF TROOPS, ONE KIND EACH, as its real order of battle was —
        // the viewer must see who is who and how the battle was fought: "tur": "piyade" (any foot) | "kilicli"
        // (swordsmen) | "mizrakci" (spearmen, pikemen) | "okcu" (archers) | "tufekci" (musketeers, riflemen) | "suvari"
        // (cavalry) | "topcu" (guns); never two kinds in one entry. A side's units share its "taraf", colour and emblem.
        // Each unit has "ad" (its own name: "Janissaries", "Bayezid's right wing") and "kanat": "merkez" | "sol" | "sag" |
        // "on" | "arka" (as the side faces the enemy: its left/right wing, "on" the screen in front, "arka" the reserve).
        // Give ONLY each side's "merkez" unit a formation on its first line; the studio sets the others round it. On a
        // later line a unit does what the narration tells, with NO coordinates: "hareket": "ilerle" (advance) | "hucum"
        // (charge into "hedef": the enemy unit's "ad"; a wing faces the enemy's opposite wing — your left wing meets
        // their right wing) | "kusat" (sweep round "hedef"'s flank) | "geri" (fall back) |
        // "tut" (hold); "kayip" on the fight lines, "bozgun": true where a unit breaks and runs. "etiket" (the side's
        // strength, "11 legions – 47,000 men") on its merkez unit only; a front "hatlar": 2–3 lines deep (Caesar's
        // triplex acies); "vurgu": [line indexes] — while the narrator speaks of the unit it is framed in light.
        // Land armies stand on LAND: never a formation in a lake or the sea (ships are "araclar"). Only a step the
        // sources tell as the unit driven or fleeing into the water and drowning lies on it, marked "suya": true
        // (the Romans pushed into Lake Trasimene: {"satir": 6, "kume": [a point just off the shore], "suya": true, "kayip": 3}).
    "oklar": [… {"noktalar": [[lon, lat], …], "stil": "plan", "renk": "#3fae3a", "etiket": "Cavalry", "satir": 2, "bitis_satir": 3}]
        // a battle plan's dashed arrow BEFORE the move it announces (the cavalry's sweep round the flank), gone when it starts
    "kusatma_hatlari": [{"ad": "Caesar's siege line", "noktalar": [[lon, lat], …], "satir": 1, "sure_sn": 6}]
        // a palisade and ditch drawn step by step, its length in km written by itself; later entries build it stage by stage
    "araclar": [{"tur": "gemi" | "kadirga" | "yelkenli" | "suvari" | "fil" | "top" | "tank" | "ucak" | "denizalti",
        "renk": "#…", "sayi": 1–6, "konum": [lon, lat], "satir": 1, "yol": [[lon, lat], …], "yol_satir": 2,
        "hedef": [lon, lat], "ates_satir": 3, "kayip": 2, "kayip_satir": 4,
        "ad": "British destroyers", "dizilis": "hat" | "kol" | "kademe" | "v",
        "yerler": [{"satir": 3, "konum": [lon, lat], "yol": [[lon, lat], …], "dizilis": "kol", "hedef": [lon, lat], "ates_satir": 3}]}]
        // ships, cavalry, guns, tanks, planes travel their route and fire at "hedef" — only what the period had ("gemi"
        // is drawn as the period's ship). A ship whose route crosses land is HAULED over it on rollers by its crew (the
        // 1453 fleet over the hill behind Galata): give the real land route and the camera follows. "kayip" of them are
        // lost on line "kayip_satir", one by one: ships sink, guns and riders are blown up — a fleet battle is told with
        // both fleets sailing at each other, firing, and the beaten side's ships lost (not with land tokens). Planes
        // ("sayi" 3–6) fly abreast in a V and bank in turns; planes with "hedef" ON a ship torpedo it from a short way off
        // (the group holds off the ship, flak bursts round it), and that ship's "kayip" is on the line it is hit. Warships
        // with no "hedef" fire at the nearest enemy ship by themselves; the guns' flash, smoke and the shells' splashes,
        // a hit ship's fire, listing and sinking, its smoke and oil slick are drawn — never ask for them in words.
        // SHIPS AND PLANES MOVE AS THE NARRATION TELLS IT: name each group ("ad": "British destroyers", "the second wave") with the
        // words the narrator uses for it, and give it a "yerler" step on EVERY later line that tells it moving, turning,
        // forming up or attacking ("konum"/"yol": where it goes from where it is; "dizilis": "hat" a line abreast that turns
        // together, "kol" a column with each ship on the leader's path, "kademe" an echelon, "v" planes in a V; "hedef": what it
        // fires at). A group sets off on the WORD that names it, one group after the other in the order told; a group the
        // line does not tell stays where it is. Example: line 1 "The British destroyers dash ahead in column." line 2 "The
        // cruiser line turns north." → destroyers {"ad": "British destroyers", "dizilis": "kol", "yol": […], "yol_satir": 1}
        // and cruisers {"ad": "British cruisers", "dizilis": "hat", "konum": …, "satir": 0, "yerler": [{"satir": 2, "yol": [… north …]}]}.
CLOSE BATTLE MAP — when the story arrives at ONE battlefield, siege or city's fall, cut from the wide map to a close map of
  that place: "genislik_km" 4–60, "kamera" keys 3–30 km (the painted battle maps of the history channels). The usual flow:
  wide map (the march there) → close map (the field or the walls, the armies, the guns, the ships) → a character scene
  (the war council in the commander's tent, "ortam" "ordugah") → the close map again (the assault, the breach, the fall).
  The battle's CLIMAX is seen ON the close map, line by line: the assault (attackers' tokens at the walls or the enemy
  front, "kayip" on that line so the losses fall one by one), the breach ("gedik" on its line), the counter-attack or the
  rout (the beaten side's tokens fall back, more "kayip"), the fleet battle (ships at each other, firing). A character
  scene may come before it (the council) or after it (the leaders' reaction), never instead of it. On the close map the
  leaders speak from their badges (a "rozet" at their army, their tent or the walls), so the fight stays in view. Each
  commander's badge stands with his own troops — a wing commander at the end of his wing (facing the enemy, a side's
  right wing is on its right hand), the leader behind his center — and appears with the line that first names him; a
  leader killed or captured in the fight keeps his badge there with "x_satir" on that line.
  A SIEGE OR BATTLE STORY has these scenes in this order: (1) wide map: the march there; (2) close map: the armies
  arrive, the guns pound the walls, the fleets close the river or the sea; (3) character scene: the council in the tent
  or inside the walls; (4) THE ASSAULT, a second close map of the same place (same "merkez" and "genislik_km", with the
  walls), every line of the fight moving the tokens; (5) character scene: the leaders' reaction; then the wide map for
  what it changed. Each fight of the story (a fleet battle, the assault on the walls, a sortie) is its own close-map
  scene or lines. The storming of the walls, the breach and the rout are never told only in a character scene.
  A SIEGE'S CLOSE MAP IS THE REAL SIEGE, as the sources tell it: the besiegers' camp ("yerlesimler" "ordugah") where it
  really stood, behind their lines opposite the main gate or the breach; on the first close map of the place the
  besiegers' main unit's "cephe" just outside the wall along its whole length (the siege line, 3–6 points) and the
  defenders' just inside it, on the wall; the guns OUTSIDE the wall, 0.3–0.6 km before the stretch they pound (never
  inside the walls, never a mile off), with "hedef" on the breach and "ates_satir" on the line that tells the
  bombardment; the breach ("gedik") ON the named wall where it really broke, on that line or after it (the wall breaks
  under the guns, so never before they fire), and the assault's tokens through it; a town that burns when it falls gets
  "yanma_satir" on the line of its fall (the fire starts at the breach and the smoke rises over the town); the fleet
  where it really lay and, when the
  sources tell ships hauled over land, their "yol" over that land; a leader's "x_satir" on the line that tells his death
  or capture, after his own last words — never for one only wounded.
  The assault scene, in short:
    {"id": "s6-assault", "mekan": "Close map: the walls of <city>", "harita": {"merkez": [lon, lat], "genislik_km": 10,
      "surlar": [{"ad": "<the walls' name>", "noktalar": [[lon, lat], …], "gedik": {"konum": [lon, lat], "satir": 1}}],
      "araclar": [{"tur": "top", "renk": "#…", "sayi": 3, "konum": [lon, lat], "satir": 0, "hedef": [a point on the wall], "ates_satir": 0}],
      "birlikler": [
        {"taraf": "<attackers>", …, "yerler": [{"satir": 0, "cephe": [[their lines], …]}, {"satir": 1, "cephe": [[just outside the wall], …], "kayip": 3},
                                               {"satir": 3, "kume": [back at their camp], "kayip": 2}]},
        {"taraf": "<defenders>", …, "yerler": [{"satir": 0, "kume": [inside the walls]}, {"satir": 1, "cephe": [[just inside the wall], …], "kayip": 2},
                                               {"satir": 3, "cephe": [[out through the breach], …]}]}],
      "rozetler": [{"karakter": "<the attacking leader>", "konum": [his camp], "satir": 2}]},
     "satirlar": [narrator: the attackers storm the walls; narrator: the wall breaks, they pour in; the attacking leader
      from his badge (a quip, with "balon"); narrator: the counter-attack throws them back]}
  The close map draws the place's real coast and hills by itself; on it give what the story needs, anywhere on Earth:
    "surlar": [{"ad": "Theodosian Walls", "noktalar": [[lon, lat], … 3–10 points along the wall], "osm_ad": "Walls of
               Constantinople", "kapilar": [[lon, lat]], "gedik": {"konum": [lon, lat], "satir": 4}}]
        // a city wall: the studio takes its real trace from OpenStreetMap ("osm_ad": the name OSM or Wikipedia gives it);
        // your line must follow it all the same. A CASTLE or a walled town as a ring instead: {"ad": "Belgrade Fortress",
        // "kale": {"merkez": [lon, lat], "km": 0.3–3, "bicim": "halka" | "kare" | "yildiz"}} — its real outline where it
        // is mapped, else drawn as a medieval ring (before 1500) or a bastioned star fort (1500–1870). "gedik": where the
        // wall breaks open on that line; the attackers' tokens then pour in through it.
    "yerlesimler": [{"tur": "sehir" | "koy" | "ordugah", "ad": "…", "konum": [lon, lat], "km": 0.5–6, "sur_ici": true,
                     "satir": 0, "yanma_satir": 5}]
        // a town's roofs ("sur_ici": only inside its walls), a village, an army camp's tents; with "yanma_satir" it
        // burns from that line, the fire spreading from the breach
    "yapilar": [{"tur": "kale" | "saray" | "kilise" | "cami" | "kule" | "otag", "ad": "Hagia Sophia", "konum": [lon, lat]}]
        // the story's single buildings (the commander's tent "otag", a great church, a tower), by their real names —
        // the studio checks each on Wikipedia
    "yollar": [{"ad": "Road to Edirne", "noktalar": [[lon, lat], …]}]   // the roads to the gates, named along their way
    "arazi": [{"tur": "tepe" | "orman" | "tarla", "konum": [lon, lat], "km": 1}]   // a hill, a wood or fields of the story
    "cizgiler": [… {"ad": "The chain", "noktalar": [[lon, lat], [lon, lat]], "stil": "zincir", "satir": 2}]   // a boom chain
    "sis": {"satir": 0, "bitis_satir": 4, "alan": [[lon, lat], … the low ground it lies on]}
        // fog ONLY where the sources tell fog or mist (Trasimene's morning fog, Lützen's, Tewkesbury's): soft banks over
        // "alan" (the valley, the lake shore; absent: the whole view) from "satir", lifting from "bitis_satir"; say it
        // in a narrator line too. Never fog for mood alone.
  with "birlikler" (both sides), "araclar" (guns before the gate firing at it, ships, a haul over land) and "savaslar"
  (the fight's name at its place). A field battle has no walls: the armies' fronts, the river, the hills, the camps — told
  step by step like the battle documentaries: the two orders of battle in blocks by kind with their strength (infantry
  in lines, cavalry on the wings), the commander's plan as dashed arrows, the unit the narrator names framed, the clash
  with losses, the flank turned, the beaten side's blocks breaking ("bozgun") and the camp taken. TELL THE BATTLE STEP
  BY STEP: each tactical step is its own NARRATOR line (the charge; the hold; the sweep round the flank; the rout), and
  that unit's "hareket" is on that very line — never the whole battle in one sentence, never a move carried by a
  character's quip (a quip may follow a step). Guns ("topcu") before 1900 stand in FRONT of the infantry they cover
  ("kanat": "on"; the Ottoman guns chained before the Janissaries at Chaldiran and Mohács). A field battle, in short
  (3–5 units a side, coordinates only for each side's merkez):
    "birlikler": [
      {"taraf": "Normans", "ad": "Norman archers", "tur": "okcu", "kanat": "on", "renk": "#2e6fd1", "amblem": "aslan", "sayi": 3,
       "yerler": [{"satir": 0}, {"satir": 1, "hareket": "ilerle"}, {"satir": 2, "hareket": "geri"}]},
      {"taraf": "Normans", "ad": "Norman foot", "tur": "mizrakci", "kanat": "merkez", "renk": "#2e6fd1", "amblem": "aslan", "sayi": 4,
       "etiket": "7,000 men", "yerler": [{"satir": 0, "cephe": [[lon, lat], [lon, lat]]}, {"satir": 2, "hareket": "hucum", "hedef": "Shield wall", "kayip": 1}]},
      {"taraf": "Normans", "ad": "Breton horse", "tur": "suvari", "kanat": "sol", …, "yerler": [{"satir": 0}, {"satir": 3, "hareket": "geri"}, {"satir": 4, "hareket": "hucum", "hedef": "Fyrd", "kayip": 1}]},
      {"taraf": "Normans", "ad": "Norman knights", "tur": "suvari", "kanat": "sag", …, "yerler": [{"satir": 0}, {"satir": 4, "hareket": "kusat", "hedef": "Shield wall"}]},
      {"taraf": "English", "ad": "Shield wall", "tur": "kilicli", "kanat": "merkez", "renk": "#c0392b", "amblem": "kartal", "sayi": 5,
       "etiket": "7,000 men", "yerler": [{"satir": 0, "cephe": [[lon, lat], [lon, lat]], "hatlar": 2}, {"satir": 2, "kayip": 1}, {"satir": 5, "bozgun": true, "kayip": 2}]},
      {"taraf": "English", "ad": "Fyrd", "tur": "piyade", "kanat": "sag", …, "yerler": [{"satir": 0}, {"satir": 3, "hareket": "hucum", "hedef": "Breton horse"}, {"satir": 4, "kayip": 2}]}]
    "satirlar": [{"karakter": "anlatici", "metin": "<the two armies face each other on the hill>"},
                 {"karakter": "anlatici", "metin": "<the Norman archers loose their arrows; the shield wall holds>"},
                 {"karakter": "anlatici", "metin": "<the Norman foot charges up into the wall>"},
                 {"karakter": "anlatici", "metin": "<the Bretons break; the fyrd chases them down the hill>"},
                 {"karakter": "anlatici", "metin": "<the knights cut the fyrd down and sweep round the wall's flank>"},
                 {"karakter": "anlatici", "metin": "<the wall breaks>"},
                 {"karakter": "<the winning commander>", "metin": "<a quip, after the steps>"}]
    — each move on the narrator line that tells it, seen as it is told, with its arrow; a gunpowder battle the same way
    with "tufekci" lines and "topcu" batteries in front. One move per line, the line naming the unit by the words of its
    "ad" ("the Gauls and Spaniards bulge forward"): the unit sets off on that word, and a unit the line does not tell of
    stands still — while the narrator tells one move, nothing else moves on the map.
    Every battle, anywhere on Earth, is drawn from what you give: each unit's real kind ("okcu" archers loose volleys
    and "topcu"/"tufekci" fire while the fight is on — no other kind shoots), each side's strength with its number of
    men in "etiket" ("50,000 men": the blocks are drawn as dense regiments by it), and the field as it was — "arazi"
    woods, fields and hills at their places, the river by its course. Losses fall on their narrator line and need the
    seconds after it: put at least one more line after a fight's losses, never the losses on a scene's last line.
  AN AMBUSH'S CLOSE MAP (Lake Trasimene, the Teutoburg Forest, Roncevaux Pass, Myriokephalon): ONE close
  map held through the ambush, read at a glance like the battle documentaries' — "yollar": the road the victims march
  on, by its real course between the obstacle and the high ground; the ambushers as their NAMED units ("ad", "tur") hidden
  on the high ground beside the road, each a "cephe" along the slope above it ("arazi" "tepe"/"orman" there); "sis" only
  if the sources tell fog; the victims as ONE LONG THIN COLUMN strung along the road ("cephe" with 3–6 points following
  "yollar" from the column's head to its rear, or its vanguard, main body and rear one after another on it). Then the
  moves, each on its own narrator line: the column marches in ("ilerle" or a "cephe" further along the road); its HEAD
  BLOCKED by a unit across the road at the far end; the ATTACK DOWN THE SLOPE along the whole length (every ambushing unit
  "hucum" with "hedef" the part of the column below it, "kayip" on the victims); the REAR CLOSED (cavalry across the road
  behind the column); the victims PUSHED AGAINST the water or the obstacle (their next "cephe" or "kume" on the shore,
  more "kayip"; those driven into the water a step with "suya": true); the losses on the strength bar ("guc", a later
  entry with what was left).`;

/**
 * MAPS … INFO CARDS … battle maps for the map mode. `borders` is ScriptPrompts.bordersText for the brief. War: the
 * original, byte for byte. Geo: the same with an optional-map lead. None: the info cards only, no map schema at all.
 */
export function mapBlocksText(mode: MapMode, borders: string): string {
  if (mode === "none") return INFO_CARDS;
  return [mapSchema(mode === "geo" ? MAPS_LEAD_GEO : MAPS_LEAD_WAR, borders), INFO_CARDS, MAP_TACTICS].join("\n");
}
