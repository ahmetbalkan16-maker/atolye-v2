/**
 * What a topic category's recipe (content/v3/kategoriler/<id>.json) adds to the writer prompt, in the language of the
 * prompt and nothing else (owner, 30 Nov 2026: Turkish recipe text had been pasted into English prompts under mixed
 * labels). A war recipe, and a brief with no recipe, add nothing here: the studio's war text stays as ScriptPrompts has it.
 * Pure: text in, text out; the recipe's data decides, no code forks on a category's name.
 */
import type { KategoriTarifi } from "../research/CategorySelector";
import { mapModeOf, pickStructure, recipeDocumentary, recipeExtras, type MapMode } from "../research/CategoryRecipe";
import type { ScriptBrief } from "./ScriptPrompts";

type Lang = ScriptBrief["dil"];

/** The recipe a brief's OPENING reads: the one in `kategoriTarifi`, unless it belongs to another category than `kategori`. */
export function openingRecipeOf(brief: Pick<ScriptBrief, "kategori" | "kategoriTarifi">): KategoriTarifi | undefined {
  const r = brief.kategoriTarifi;
  return r && (!brief.kategori || r.id === brief.kategori) ? r : undefined;
}

/** The recipe a brief's STYLE reads (tone, cards, pictures): the opening recipe, else the one a later chapter carries. */
export function styleRecipeOf(brief: Pick<ScriptBrief, "kategori" | "kategoriTarifi" | "categoryContinuation">): KategoriTarifi | undefined {
  const r = openingRecipeOf(brief) ?? brief.categoryContinuation;
  return r && (!brief.kategori || r.id === brief.kategori) ? r : undefined;
}

/**
 * The map mode of a brief: the chapter's carried mode, else the recipe's, else war (no recipe = the old behaviour).
 * Every map ask of the script step — prompt, repair rounds, shares — reads this one function.
 */
export function briefMapMode(brief: Pick<ScriptBrief, "kategori" | "kategoriTarifi" | "categoryContinuation" | "mapMode">): MapMode {
  return brief.mapMode ?? mapModeOf(styleRecipeOf(brief));
}

/** The opening texts the recipe offers in the prompt's language: English prompts read the English twin, never the Turkish prose. */
export function openingTexts(recipe: KategoriTarifi, lang: Lang): { readonly summary: string; readonly video: string; readonly shorts: string } {
  const en = recipeExtras(recipe).en?.opening;
  if (lang === "en" && en) return en;
  return { summary: recipe.acilis.aciklama ?? "", video: recipe.acilis.video ?? "", shorts: recipe.acilis.shorts ?? "" };
}

/** The sentence that bounds the opening block to the opening scene (same words as the war block, kept in one place). */
export const OPENING_SCOPE: Readonly<Record<Lang, string>> = {
  tr: "Bu yönerge yalnızca açılış sahnesini belirler. Shorts'ta ilk anlatıcı satırı soru olarak kalır ve ilk hamle mevcut erken hamle kuralına uyar. Uzun videoda kanca ve tehlike/sonuç, tarih ve arka plan bilgisinden önce gelir; başlık ilk cümlede tekrar edilmez.",
  en: "This governs the opening scene only. In a Short, keep the question as the first spoken line and keep the existing early-action rule. In a long video, put the hook and stakes or outcome before dates and background; do not repeat the title as the first line.",
};

const MAP_RULE: Readonly<Record<Lang, Readonly<Record<"geo" | "none", string>>>> = {
  tr: {
    geo: "Açılış türü harita değildir; ilk sahneyi kategori görüntüsüyle aç, haritayı yalnız hikâye gerektiğinde kullan.",
    none: "Bu kategoride harita sahnesi yoktur; ilk sahneyi kategori görüntüsüyle aç ve hiçbir sahneye harita koyma.",
  },
  en: {
    geo: "This opener is not a map; use the category image first and bring in a map only where the story needs one.",
    none: "This category has no map scenes; open on the category image and put no map in any scene.",
  },
};

/** The CATEGORY-SPECIFIC OPENING block of a recipe that is not war, in one language. */
export function nonWarOpeningBlock(brief: ScriptBrief, recipe: KategoriTarifi): string {
  const mode = mapModeOf(recipe);
  if (mode === "war") return "";
  const short = brief.butunSureSn === undefined ? brief.hedefSureSn <= 180 : brief.butunSureSn <= 180;
  const texts = openingTexts(recipe, brief.dil);
  const rule = MAP_RULE[brief.dil][mode];
  const turn = short ? firstTurnLine(recipe, brief.dil) : "";
  if (brief.dil === "tr") {
    return `\n\nKATEGORİYE ÖZGÜ AÇILIŞ — ${brief.kategori ?? recipe.id}\n- İlk kare: ${recipe.acilis.tur}; ${texts.summary}\n- ${short ? "Shorts" : "Uzun video"}: ${short ? texts.shorts : texts.video}${turn}\n- ${OPENING_SCOPE.tr} ${rule}`;
  }
  return `\n\nCATEGORY-SPECIFIC OPENING — ${brief.kategori ?? recipe.id}\n- First frame: ${recipe.acilis.tur}; ${texts.summary}\n- ${short ? "Short" : "Long video"}: ${short ? texts.shorts : texts.video}${turn}\n- ${OPENING_SCOPE.en} ${rule}`;
}

/**
 * A Short's first-turn line (4 Dec 2026, after the tulip Short scored its hook 7.0/10: the gate measured the category's
 * first turn — `kaliteOlcutleri.firstTurn` — that the writer had never been told). Empty without one.
 */
function firstTurnLine(recipe: KategoriTarifi, lang: Lang): string {
  const t = recipe.kaliteOlcutleri?.firstTurn;
  if (!t) return "";
  const cues = t.cues.slice(0, 6).join(", ");
  const cards = t.cardKinds.join("/");
  return lang === "tr"
    ? `\n- İLK DÖNÜŞ (bitmiş videoda ölçülür): bu kategorinin ilk dönüşü (${recipe.kaliteOlcutleri?.ilkDonus ?? t.kind}) ilk ${t.maxSeconds} sn içinde, sorudan hemen sonraki satırda ekranda: onu açıkça söyleyen bir anlatıcı satırı (ör. ${cues})${cards ? `, ya da o satırda bir ${cards} kartı` : ""}${t.pictureCounts ? ", ya da o satırda onun gerçek resmi (\"gorseller\")" : ""}. Arka plan ondan sonra gelir.`
    : `\n- FIRST TURN (measured on the finished video): this category's first turn (${t.kind}) is on screen within the first ${t.maxSeconds} s, on the line right after the question: a narrator line that says it plainly (e.g. ${cues})${cards ? `, or a ${cards} card on that line` : ""}${t.pictureCounts ? ", or a real picture of it on that line (\"gorseller\")" : ""}. Background comes after it.`;
}

const CARD_NOTES: Readonly<Record<Lang, Readonly<Record<string, string>>>> = {
  tr: {
    sayac: "sayac (tek büyük sayı sayarak yükselir)",
    guc: "guc (iki miktar yan yana: önce/sonra, büyük/küçük)",
    sema: "sema (kim kime bağlı ya da bir süreç adım adım)",
    liste: "liste (satır satır dolan başlıklı liste)",
    chart: "chart (bir değer serisi çizgi ya da çubuk grafik olarak çizilir: fiyat, enflasyon)",
    scale: "scale (2–4 büyüklük orantılı daireler olarak yan yana: mesafe, boyut)",
    orbit: "orbit (bir merkez, yörüngeler ve çizilmiş yol: elips ya da aktarma yayı)",
  },
  en: {
    sayac: "sayac (one big number counting up)",
    guc: "guc (two amounts side by side: before and after, big against small)",
    sema: "sema (who belongs to whom, or a process step by step)",
    liste: "liste (a titled list that fills in line by line)",
    chart: "chart (a series of values drawn as a line or bars: prices, inflation)",
    scale: "scale (2–4 sizes drawn side by side as proportional circles: distances, sizes)",
    orbit: "orbit (a centre, orbits and a drawn path: an ellipse or a transfer arc)",
  },
};

/**
 * The JSON shape of the category cards (chart, scale, orbit), given to the writer only for the kinds a recipe lists in its
 * `kartlar` — a war prompt and a category without them stay as they were. English in both languages: the fields are English.
 */
const CARD_FORMATS: Readonly<Record<string, string>> = {
  chart: `{"tur": "chart", "satir": 2, "baslik": "Wheat price", "style": "line" | "bar", "unit": "USD", "source": "USDA, 1929–1933", "points": [{"label": "1929", "value": 1.04}, {"label": "1931", "value": 0.39}]}   // 2–12 points of real, sourced numbers, labels at most 40 characters`,
  scale: `{"tur": "scale", "satir": 1, "baslik": "How far is the Moon", "items": [{"label": "Earth", "size": 12742, "unit": "km"}, {"label": "Moon", "size": 3474, "unit": "km"}]}   // 2–4 items in one comparable unit (nm, µm, mm, cm, m, km, AU, ly, or one shared unit); a huge ratio is drawn on a log scale`,
  orbit: `{"tur": "orbit", "satir": 1, "baslik": "Trans-lunar coast", "center": {"label": "Earth"}, "bodies": [{"label": "Low Earth orbit", "radius": 1}, {"label": "Moon", "radius": 6}], "path": "transfer" | "ellipse", "craft": "Apollo 13", "eccentricity": 0.5}   // transfer: exactly two bodies, an arc from the first's orbit to the second's; ellipse: the first body on an ellipse (eccentricity 0–0.9, only here)`,
};

const SOURCE_NAMES: Readonly<Record<Lang, Readonly<Record<string, string>>>> = {
  tr: { "donem-foto": "dönem fotoğrafı", "arsiv-foto": "arşiv fotoğrafı", nasa: "NASA görüntüsü", esa: "ESA görüntüsü", gazete: "gazete/manşet", banknot: "banknot", "tasarlanan-an": "tasarlanmış an", cizim: "çizim/şema" },
  en: { "donem-foto": "period photograph", "arsiv-foto": "archive photograph", nasa: "NASA image", esa: "ESA image", gazete: "newspaper or headline", banknot: "banknote", "tasarlanan-an": "designed moment", cizim: "drawing or diagram" },
};

const DOSE: Readonly<Record<Lang, Readonly<Record<"high" | "medium", string>>>> = {
  tr: {
    high: "TON — mizah dozu: YÜKSEK. Her 10–15 saniyede bir espri: anlatıcının kuru yan cümleleri, modern insanlar gibi konuşan (hırslı, kibirli, çekişen) karakterler, absürt kıyaslar ve geri dönen şakalar. Espri insanlardan ve durumdan gelir; olgular tam kalır.",
    medium: "TON — mizah dozu: ORTA. Merak ve hayranlık öne çıkar; \"vay be\" anı şakadan önce gelir. Sonra hafif bir dokunuş: karakterin bir huyu, kuru bir hafife alma, 20–30 saniyede bir espri; riski küçülten espri yok.",
  },
  en: {
    high: "TONE — humour dose: HIGH. A punchline every 10–15 seconds: the narrator's dry asides, characters who talk like modern people (petty, overconfident, bickering), absurd comparisons and callbacks. The jokes come from the people and the situation; the facts stay exact.",
    medium: "TONE — humour dose: MEDIUM. Curiosity and wonder lead, and the \"wow\" moment lands before any joke. Then a light touch: a character's quirk, a deadpan understatement, about one gag every 20–30 seconds; never a joke that shrinks the stakes.",
  },
};

/** The red line of every category's tone (plan 13, owner decision 3): victims are never the joke, facts are never bent for one. */
export const RED_LINE: Readonly<Record<Lang, string>> = {
  tr: "KIRMIZI ÇİZGİ: gerçek kurbanlarla (ölenler, felaket mağdurları, soykırım ve zulüm görenler) asla şaka yapılmaz; mizah failin kibrine ya da durumun absürtlüğüne yönelir. Olgular, rakamlar ve tarihler şaka uğruna asla eğilmez.",
  en: "RED LINE: never joke about real victims — the dead, the victims of a disaster, genocide or an atrocity. The joke aims at the perpetrator's arrogance or at the absurdity of the situation. Facts, numbers and dates are never bent for a joke.",
};

/**
 * The documentary paragraph of a category that is not war (owner, 3 Dec 2026: "her kategori videosu belgesel gibi olsun ama
 * bizim sisteme uygun"): the order of the video, how real evidence carries the proof lines, what the drawn cast re-enacts, and
 * the fixed rule that staged speech is never passed off as a quote. The recipe supplies the category's own words in the
 * prompt's language; the frame around them is here, in both languages. Empty when the recipe has no documentary block.
 */
function documentaryLines(brief: ScriptBrief, recipe: KategoriTarifi): string[] {
  const doc = recipeDocumentary(recipe);
  if (!doc) return [];
  const en = brief.dil === "en";
  const text = en ? doc.en : doc;
  const short = brief.butunSureSn === undefined ? brief.hedefSureSn <= 180 : brief.butunSureSn <= 180;
  const order = text.structure.map((b, i) => `${i + 1}) ${b}`).join(" ");
  if (en) {
    return [
      `- DOCUMENTARY TELLING: tell this video like a documentary, in the studio's own way — a narrator who explains, names the sources he quotes and dates every turning point; the drawn cast re-enacts the human moments; maps only where geography matters; real archive pictures and cards carry the evidence. Order of the video: ${order}${short ? " A Short compresses this: the cold open on the real moment, one or two dated turning points, the consequence and the closing question." : " In a chapter-by-chapter video each chapter takes its own part of this order."}`,
      `  Evidence lines: ${text.evidenceLines}`,
      `  Re-enactment: ${text.reenactment} A line put in a character's mouth that no source records is staged: never present invented dialogue as a real quote.`,
    ];
  }
  return [
    `- BELGESEL ANLATIMI: bu videoyu stüdyonun kendi biçiminde belgesel gibi anlat — açıklayan, alıntı yaptığı kaynakları adıyla söyleyen ve her dönüm noktasını tarihleyen bir anlatıcı; çizilmiş kadro insani anları yeniden oynar; harita yalnız coğrafya önemliyse; gerçek arşiv görselleri ve kartlar kanıtı taşır. Videonun sırası: ${order}${short ? " Short bunu sıkıştırır: gerçek ana soğuk açılış, bir iki tarihli dönüm noktası, sonuç ve kapanış sorusu." : " Bölüm bölüm yazılan videoda her bölüm bu sıranın kendi payını alır."}`,
    `  Kanıt satırları: ${text.evidenceLines}`,
    `  Yeniden canlandırma: ${text.reenactment} Bir karakterin ağzına konan ve hiçbir kaynakta kayıtlı olmayan söz sahnelenmiştir: uydurma diyaloğu asla gerçek alıntı gibi sunma.`,
  ];
}

/**
 * How the recipe shapes the rest of the writer prompt: the scene mix and, on the opening chapter, the structure picked for
 * this topic; the picture sources; the info cards, transitions and music mood to lean on; the humour dose and the red
 * line. Empty for war and for a brief with no recipe (their prompt stays as it was).
 */
export function categoryStyleRules(brief: ScriptBrief): string {
  const recipe = styleRecipeOf(brief);
  if (!recipe || mapModeOf(recipe) === "war") return "";
  const x = recipeExtras(recipe);
  const lang = brief.dil;
  const en = lang === "en";
  const twin = x.en;
  const lines: string[] = [];
  const mix = en ? twin?.sceneRecipe : recipe.sahneTarifi;
  if (mix) lines.push(`- ${mix}`);
  const opening = openingRecipeOf(brief);
  const picked = opening ? pickStructure(opening, brief.konu) : undefined;
  if (picked) {
    const s = picked.structure;
    lines.push(
      en
        ? `- Structure for THIS video: "${s.name}" (${picked.index + 1} of ${picked.total}; another video of this category is built on another structure, so follow this one's order and do not fall back on a generic pattern): ${s.en}\n  Scene skeleton (compact JSON of real scene fields; keep the order and the kinds of scene, write the content for this topic; the durations are relative — merge neighbouring scenes to fit the target length, a Short has only a few scenes): ${JSON.stringify(s.example)}`
        : `- BU videonun yapısı: "${s.name}" (${picked.total} yapıdan ${picked.index + 1}.; bu kategorinin başka bir videosu başka yapıyla kurulur — bu yapının sırasını izle, genel bir kalıba dönme): ${s.tr}\n  Sahne iskeleti (gerçek sahne alanlarıyla kompakt JSON; sırayı ve sahne türlerini koru, içeriği bu konu için yaz; süreler göreli — hedef süreye sığmak için komşu sahneleri birleştir, Short'ta sahne sayısı azdır): ${JSON.stringify(s.example)}`,
    );
  }
  lines.push(...documentaryLines(brief, recipe));
  const sourceNote = en ? twin?.imageSourceNote : recipe.gorsel?.gorselKaynakNotu;
  const order = (recipe.gorsel?.kaynakOnceligi ?? []).map((k) => SOURCE_NAMES[lang][k] ?? k).join(" > ");
  if (sourceNote) lines.push(en ? `- Image sources: ${sourceNote}${order ? ` (search order: ${order})` : ""}` : `- Görsel kaynakları: ${sourceNote}${order ? ` (arama sırası: ${order})` : ""}`);
  const cards = (recipe.kartlar ?? []).filter((k) => CARD_NOTES[lang][k]).map((k) => CARD_NOTES[lang][k]!);
  if (cards.length) lines.push(en ? `- Info cards to prefer in this category (one or two per chapter, never over a line that needs the picture): ${cards.join("; ")}.` : `- Bu kategoride öne çıkan bilgi kartları (bölüm başına bir iki tane, görüntünün gerektiği satırın üstüne değil): ${cards.join("; ")}.`);
  const formats = (recipe.kartlar ?? []).filter((k) => CARD_FORMATS[k]).map((k) => `    ${CARD_FORMATS[k]}`);
  const formatBlock = formats.join("\n");
  if (formats.length) lines.push(en ? `- Card formats for this category ("bilgi_kartlari" entries; every number real and sourced, never invented to fill a chart):\n${formatBlock}` : `- Bu kategorinin kart biçimleri ("bilgi_kartlari" girdileri; her sayı gerçek ve kaynaklı, grafiği doldurmak için uydurma yok):\n${formatBlock}`);
  const transitions = (recipe.gecisler ?? []).join(", ");
  if (transitions || recipe.muzikRuhHali) {
    lines.push(
      en
        ? `- ${transitions ? `Scene "gecis": lean on ${transitions}. ` : ""}${recipe.muzikRuhHali ? `Scene "muzik_ruh_hali" leans toward "${recipe.muzikRuhHali}".` : ""}`.trimEnd()
        : `- ${transitions ? `Sahne "gecis": ${transitions} ağırlıklı. ` : ""}${recipe.muzikRuhHali ? `Sahne "muzik_ruh_hali" "${recipe.muzikRuhHali}" yönünde.` : ""}`.trimEnd(),
    );
  }
  // The recipe's humour dose is a "mizahi" brief's; a serious or epic one writes under ScriptPrompts' own tone rule (owner, 4 Dec 2026).
  const dose = brief.ton === "mizahi" && (x.humorDose === "high" || x.humorDose === "medium") ? DOSE[lang][x.humorDose] : undefined;
  const toneNote = en ? twin?.toneNote : undefined;
  const heading = en ? `\n\nSCENE MIX AND TONE — ${recipe.id}` : `\n\nSAHNE KARIŞIMI VE TON — ${recipe.id}`;
  return `${heading}\n${lines.join("\n")}${dose ? `\n- ${dose}` : ""}${toneNote ? `\n- ${toneNote}` : ""}\n- ${RED_LINE[lang]}`;
}

/** A Short's pictures when its category has no map or only an optional one (the war text asks every map scene to mark one). */
const PICTURES_NO_WAR: Readonly<Record<Lang, string>> = {
  tr: `- GERÇEK GÖRSELLER: sürenin yaklaşık %20'sinde ekranda o anın gerçek fotoğrafı, tablosu, banknotu, manşeti ya da belgesi. Sahnelerin 1–3 önemli ANLATICI satırına "gorseller" ekle (20. yüzyılda "film": true, önce arşiv filmi aranır); sahnenin "arka_plan_sorgusu" o anın resmini arar. 60 saniyelik Short dahil her Short EN AZ 3 gerçek resim anı ister. Resim hiçbir zaman bir karakterin kendi satırının üstüne gelmez.
`,
  en: `- REAL PICTURES: about 20% of the running time shows the moment's real photograph, painting, banknote, headline or document. Give 1–3 key NARRATOR lines of the scenes "gorseller" ("film": true in the 20th century, archive film is looked for first); the scene's "arka_plan_sorgusu" searches for the picture of that moment. Every Short, the 60 s one too, asks AT LEAST 3 real picture moments. A picture never covers a character's own line.
`,
};

/**
 * A Short's SHARES paragraph for a category that is not war (the war one is ScriptPrompts.SHORT_SHARES: ~90% of a Short on
 * the map). Geo keeps one short map scene possible; none has none.
 */
export function nonWarShortShares(mode: Exclude<MapMode, "war">, lang: Lang): string {
  if (lang === "tr") {
    return `- SHORT PAYLARI (bu kategoride harita ${mode === "geo" ? "isteğe bağlı" : "yok"}): sürenin yaklaşık %70'i karakterli sahneler — set, an oynanarak anlatılır, espriler ekranda oturur; yaklaşık %20'si anlatıcı satırlarının üstüne giren gerçek resimler; bir büyük sayıda tek bir bilgi kartı.${mode === "geo" ? " Hikâye gerçekten yer değiştiriyorsa en fazla bir kısa (yaklaşık 8 sn) harita sahnesi." : ""} Yeni bir resim, jest ya da kesme olmadan ~8 sn'den fazla geçmez; soru ilk kareden başlık olarak ekranda kalır.\n${PICTURES_NO_WAR.tr}`;
  }
  return `- SHARES OF A SHORT (this category: map ${mode === "geo" ? "optional" : "none"}): about 70% character scenes — the set, the moment acted out, the jokes landing on screen; about 20% real pictures cut in over narrator lines; one info card on the one big number.${mode === "geo" ? " At most one short map scene (about 8 s), and only if the story really changes place." : ""} Never more than ~8 s without a new picture, gesture or cut; the question stays on screen as the title from frame one.\n${PICTURES_NO_WAR.en}`;
}

/** A long episode's chapter map ask (LongForm.chapterPrompt), by mode: war keeps its original two paragraphs there. */
export function chapterMapAsk(mode: Exclude<MapMode, "war">, chapterS: number, lang: Lang): string {
  const stage = Math.round(chapterS * 0.7);
  const pictures = Math.max(10, Math.round(chapterS * 0.15));
  if (lang === "tr") {
    return `Bu bölümü karakterli sahnelerde anlat (SCENE KIND BY SCALE); ${mode === "geo" ? "harita yalnız hikâye gerçekten yer değiştiriyorsa ve en fazla kısa bir sahne" : "harita sahnesi yok"}.\nPAYLAR: bu bölümün ${chapterS} saniyesinin yaklaşık ${stage}'i karakterli sahnelerde, yaklaşık ${pictures}'i gerçek resimlerde ("gorseller"); bir iki bilgi kartı.`;
  }
  return `Tell this chapter in character scenes (SCENE KIND BY SCALE); ${mode === "geo" ? "a map only if the story really changes place, and then one short scene" : "no map scene"}.\nSHARES: of this chapter's ${chapterS} seconds about ${stage} in character scenes and about ${pictures} in real pictures ("gorseller"); one or two info cards.`;
}
