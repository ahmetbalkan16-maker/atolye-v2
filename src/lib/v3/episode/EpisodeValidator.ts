import {
  AGES,
  ARCH_STYLES,
  BUILDING_KINDS,
  CASTLE_STYLES,
  CHART_STYLES,
  CLOSE_MAP_MAX_KM,
  CROWD_MOVES,
  EFFECTS,
  EMOTIONS,
  EPISODE_TONES,
  EYE_STYLES,
  FACE_SHAPES,
  GARMENTS,
  HAIR_STYLES,
  LANDSCAPES,
  MAP_LOOKS,
  NOSES,
  GESTURES,
  GROUND_KINDS,
  INFO_CARD_KINDS,
  MAX_EPISODE_S,
  MOVES,
  ORBIT_PATHS,
  PROP_KINDS,
  SCENE_MOODS,
  SET_LIGHTS,
  SETTLEMENT_KINDS,
  SFX_IDS,
  TIMES_OF_DAY,
  UNIT_EMBLEM_FROM,
  UNIT_EMBLEMS,
  UNIT_KINDS,
  UNIT_MOVES,
  UNIT_WINGS,
  TRANSITIONS,
  VEHICLE_FORMATIONS,
  VEHICLE_KINDS,
  VEHICLES,
  WEATHERS,
  type Episode,
} from "./EpisodeTypes";
import { scaleBases } from "./CardUnits";
import { periodEndYear } from "./Period";

export interface EpisodeIssue {
  readonly level: "hata" | "uyari";
  readonly code: string;
  readonly path: string;
  readonly message: string;
}

export interface EpisodeValidation {
  readonly ok: boolean;
  readonly errors: readonly EpisodeIssue[];
  readonly warnings: readonly EpisodeIssue[];
  readonly metrics: {
    readonly sceneCount: number;
    readonly lineCount: number;
    readonly dialogueSceneRatio: number;
    readonly averageWordsPerLine: number;
    readonly narratorClaimsWithoutSource: number;
  };
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
/** A costume part: "item" or "pack/item" from the catalog, or "yeni:<description>" for the part designer to draw. */
const ITEM_REF = /^(([a-z0-9-]+\/)?[a-z0-9-]+|yeni:.{3,80})$/;
/** Costume fields that hold a part reference. */
export const PART_FIELDS = ["bas", "sakal", "biyik", "el_on", "el_arka", "sirt", "sac_parca", "gogus"] as const;
const HEX = /^#[0-9a-fA-F]{6}$/;
/** Slang/insults the house style forbids (the reference channel's "lan/ulan" included). Whole words only. */
const FORBIDDEN_WORDS = ["lan", "ulan", "amk", "siktir", "piç", "yavşak", "gavur", "salak", "gerizekalı"];
const RIVAYET_MARKERS = /rivayet|anlatılır|söylenir|denir ki|iddiaya göre|bazı kaynaklar/i;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function validateEpisode(input: unknown): EpisodeValidation {
  const errors: EpisodeIssue[] = [];
  const warnings: EpisodeIssue[] = [];
  const err = (code: string, path: string, message: string) => errors.push({ level: "hata", code, path, message });
  const warn = (code: string, path: string, message: string) => warnings.push({ level: "uyari", code, path, message });
  const str = (o: Obj, key: string, path: string, opts: { optional?: boolean; max?: number; pattern?: RegExp } = {}): string | undefined => {
    const v = o[key];
    if (v === undefined && opts.optional) return undefined;
    if (typeof v !== "string" || !v.trim()) return void err("ALAN_METIN", `${path}.${key}`, "boş olmayan metin bekleniyor");
    if (opts.max && v.length > opts.max) err("ALAN_UZUN", `${path}.${key}`, `en fazla ${opts.max} karakter`);
    if (opts.pattern && !opts.pattern.test(v)) err("ALAN_BICIM", `${path}.${key}`, `biçim uygun değil: ${v}`);
    return v;
  };
  const num = (o: Obj, key: string, path: string, min: number, max: number, optional = false): number | undefined => {
    const v = o[key];
    if (v === undefined && optional) return undefined;
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) return void err("ALAN_SAYI", `${path}.${key}`, `${min}..${max} arası sayı bekleniyor`);
    return v;
  };
  const oneOf = <T extends string>(o: Obj, key: string, path: string, values: readonly T[], optional = false): T | undefined => {
    const v = o[key];
    if (v === undefined && optional) return undefined;
    if (typeof v !== "string" || !values.includes(v as T)) return void err("ALAN_SECENEK", `${path}.${key}`, `şunlardan biri olmalı: ${values.join(", ")}`);
    return v as T;
  };
  const arr = (o: Obj, key: string, path: string, optional = false): unknown[] | undefined => {
    const v = o[key];
    if (v === undefined && optional) return undefined;
    if (!Array.isArray(v)) return void err("ALAN_LISTE", `${path}.${key}`, "liste bekleniyor");
    return v;
  };

  const empty = { sceneCount: 0, lineCount: 0, dialogueSceneRatio: 0, averageWordsPerLine: 0, narratorClaimsWithoutSource: 0 };
  if (!isObj(input)) {
    err("KOK", "$", "episode bir nesne olmalı");
    return { ok: false, errors, warnings, metrics: empty };
  }
  const ep = input;
  str(ep, "id", "$", { pattern: SLUG });
  str(ep, "baslik", "$", { max: 120 });
  // A Short's visible question title (optional; QuestionTitle checks its shape and prevents an exact spoken repeat).
  if (ep.soru !== undefined) str(ep, "soru", "$", { max: 100 });
  str(ep, "konu", "$", { max: 300 });
  str(ep, "donem", "$", { max: 120 });
  num(ep, "hedef_sure_sn", "$", 20, MAX_EPISODE_S);
  oneOf(ep, "ton", "$", EPISODE_TONES);
  if (ep.dizi !== undefined) {
    if (!isObj(ep.dizi)) err("DIZI", "$.dizi", "{ad, no} bekleniyor");
    else {
      str(ep.dizi, "ad", "$.dizi", { max: 40 });
      if (typeof ep.dizi.no !== "number" || !Number.isInteger(ep.dizi.no) || ep.dizi.no < 1 || ep.dizi.no > 99) err("DIZI", "$.dizi.no", "1..99 arası bölüm numarası bekleniyor");
    }
  }

  const sourceIds = new Set<string>();
  (arr(ep, "kaynaklar", "$") ?? []).forEach((s, i) => {
    const p = `$.kaynaklar[${i}]`;
    if (!isObj(s)) return err("KAYNAK", p, "nesne bekleniyor");
    const id = str(s, "id", p, { pattern: SLUG });
    str(s, "kunye", p, { max: 400 });
    str(s, "url", p, { optional: true, pattern: /^https:\/\// });
    if (id && sourceIds.has(id)) err("KAYNAK_TEKRAR", p, `yinelenen kaynak id: ${id}`);
    if (id) sourceIds.add(id);
  });

  const castIds = new Set<string>();
  const visible = new Set<string>();
  (arr(ep, "oyuncu_kadrosu", "$") ?? []).forEach((c, i) => {
    const p = `$.oyuncu_kadrosu[${i}]`;
    if (!isObj(c)) return err("KADRO", p, "nesne bekleniyor");
    const id = str(c, "id", p, { pattern: SLUG });
    str(c, "ad", p, { max: 80 });
    str(c, "rol", p, { max: 120 });
    str(c, "renk", p, { pattern: HEX });
    str(c, "ses_id", p, { pattern: SLUG });
    str(c, "konusma_tarzi", p, { max: 300 });
    num(c, "olcek", p, 0.5, 1.5, true);
    if (typeof c.gorunur !== "boolean") err("ALAN_MANTIK", `${p}.gorunur`, "true/false bekleniyor");
    if (c.portre !== undefined) {
      if (!isObj(c.portre) || c.gorunur !== true) err("PORTRE", `${p}.portre`, "portre yalnız görünür karakterde ve {wiki} nesnesi olarak");
      else str(c.portre, "wiki", `${p}.portre`, { max: 120 });
    }
    if (id && castIds.has(id)) err("KADRO_TEKRAR", p, `yinelenen oyuncu id: ${id}`);
    if (id) castIds.add(id);
    if (c.gorunur === true) {
      if (id) visible.add(id);
      str(c, "kostum_paketi", p, { pattern: SLUG });
      const k = c.kostum;
      if (!isObj(k)) return err("KOSTUM", `${p}.kostum`, "görünür oyuncunun kostümü olmalı");
      oneOf(k, "giysi", `${p}.kostum`, GARMENTS);
      str(k, "ayakkabi", `${p}.kostum`);
      if (!isObj(k.renkler)) err("KOSTUM_RENK", `${p}.kostum.renkler`, "ana/ikincil/ic/sus renkleri gerekli");
      else for (const key of ["ana", "ikincil", "ic", "sus"]) str(k.renkler, key, `${p}.kostum.renkler`, { pattern: HEX });
      for (const key of PART_FIELDS) str(k, key, `${p}.kostum`, { optional: true, pattern: ITEM_REF });
      str(k, "pelerin", `${p}.kostum`, { optional: true, pattern: HEX });
      if (k.sac !== undefined) {
        if (!isObj(k.sac)) err("KOSTUM_SAC", `${p}.kostum.sac`, "stil ve renk gerekli");
        else {
          oneOf(k.sac, "stil", `${p}.kostum.sac`, HAIR_STYLES);
          str(k.sac, "renk", `${p}.kostum.sac`, { pattern: HEX });
        }
      }
      if (k.yuz !== undefined) {
        const y = k.yuz;
        const yp = `${p}.kostum.yuz`;
        if (!isObj(y)) err("KOSTUM_YUZ", yp, "nesne bekleniyor");
        else {
          oneOf(y, "sekil", yp, FACE_SHAPES, true);
          oneOf(y, "burun", yp, NOSES, true);
          oneOf(y, "goz", yp, EYE_STYLES, true);
          oneOf(y, "yas", yp, AGES, true);
          str(y, "ten", yp, { optional: true, pattern: HEX });
          str(y, "kas_renk", yp, { optional: true, pattern: HEX });
        }
      }
    }
  });

  let lineCount = 0, words = 0, dialogueScenes = 0, unsourced = 0;
  const scenes = arr(ep, "sahneler", "$") ?? [];
  if (scenes.length === 0) err("SAHNE_YOK", "$.sahneler", "en az bir sahne gerekli");
  const sceneIds = new Set<string>();
  scenes.forEach((s, si) => {
    const p = `$.sahneler[${si}]`;
    if (!isObj(s)) return err("SAHNE", p, "nesne bekleniyor");
    const id = str(s, "id", p, { pattern: SLUG });
    if (id && sceneIds.has(id)) err("SAHNE_TEKRAR", p, `yinelenen sahne id: ${id}`);
    if (id) sceneIds.add(id);
    num(s, "sure_hedef", p, 2, 600);
    str(s, "mekan", p, { max: 160 });
    oneOf(s, "duygu", p, SCENE_MOODS);
    str(s, "muzik_ruh_hali", p, { max: 40 });
    oneOf(s, "gecis", p, TRANSITIONS, true);
    if (!isObj(s.arka_plan_sorgusu)) err("ARKA_PLAN", `${p}.arka_plan_sorgusu`, "tr/en sorgusu gerekli");
    else {
      str(s.arka_plan_sorgusu, "tr", `${p}.arka_plan_sorgusu`);
      str(s.arka_plan_sorgusu, "en", `${p}.arka_plan_sorgusu`);
      str(s.arka_plan_sorgusu, "wiki", `${p}.arka_plan_sorgusu`, { optional: true, max: 120 });
      const extra = s.arka_plan_sorgusu.ara;
      if (extra !== undefined && (!Array.isArray(extra) || extra.length > 3 || extra.some((x) => typeof x !== "string" || !x.trim() || x.length > 80))) err("ARKA_PLAN_ARA", `${p}.arka_plan_sorgusu.ara`, "en fazla 3 arama metni (her biri ≤ 80 karakter)");
      str(s.arka_plan_sorgusu, "tasarim", `${p}.arka_plan_sorgusu`, { optional: true, max: 700 });
      str(s.arka_plan_sorgusu, "an", `${p}.arka_plan_sorgusu`, { optional: true, max: 600 });
      for (const k of ["lisans", "yazar", "kaynak_url"] as const) str(s.arka_plan_sorgusu, k, `${p}.arka_plan_sorgusu`, { optional: true, max: 300 });
      oneOf(s.arka_plan_sorgusu, "tur", `${p}.arka_plan_sorgusu`, ["set", "archival"] as const, true);
    }
    if (s.ortam !== undefined) {
      const op = `${p}.ortam`;
      if (!isObj(s.ortam)) err("ORTAM", op, "nesne bekleniyor");
      else {
        oneOf(s.ortam, "zaman", op, TIMES_OF_DAY);
        oneOf(s.ortam, "manzara", op, LANDSCAPES);
        oneOf(s.ortam, "uslup", op, ARCH_STYLES);
        oneOf(s.ortam, "hava", op, WEATHERS, true);
        oneOf(s.ortam, "isik", op, SET_LIGHTS, true);
        const banks = s.ortam.nehir;
        if (banks !== undefined && (!Array.isArray(banks) || banks.length !== 2 || banks.some((x) => typeof x !== "number" || x < 0 || x > 1) || (banks[0] as number) >= (banks[1] as number) - 0.1)) err("ORTAM_NEHIR", `${op}.nehir`, "[sol kıyı, sağ kıyı] 0..1, en az 0.1 aralıklı");
      }
    }
    (arr(s, "sahne_duzeni", p, true) ?? []).forEach((b, bi) => {
      const bp = `${p}.sahne_duzeni[${bi}]`;
      if (!isObj(b)) return err("DUZEN", bp, "nesne bekleniyor");
      const who = str(b, "karakter", bp);
      if (who && !visible.has(who)) err("DUZEN_KARAKTER", bp, `görünür kadroda yok: ${who}`);
      num(b, "x", bp, 0, 1);
      num(b, "derinlik", bp, 0, 1, true);
      oneOf(b, "binek", bp, ["at"] as const, true);
      if (b.binek && b.oturuyor) err("DUZEN_BINEK", bp, "atlı karakter aynı anda oturamaz");
    });
    (arr(s, "dekor", p, true) ?? []).forEach((d, di) => {
      const dp = `${p}.dekor[${di}]`;
      if (!isObj(d)) return err("DEKOR", dp, "nesne bekleniyor");
      oneOf(d, "tur", dp, PROP_KINDS);
      num(d, "x", dp, -0.2, 1.2);
    });
    const sceneLines = Array.isArray(s.satirlar) ? s.satirlar.length : 0;
    const cardLine = (o: Obj, key: string, where: string, required = false) => {
      if (o[key] === undefined) return required ? void err("BILGI_KARTI", where, `${key} gerekli`) : undefined;
      if (typeof o[key] !== "number" || !Number.isInteger(o[key]) || (o[key] as number) < 0 || (o[key] as number) >= Math.max(1, sceneLines)) return void err("BILGI_KARTI_SATIR", `${where}.${key}`, `0..${Math.max(0, sceneLines - 1)} arası satır numarası bekleniyor`);
      return o[key] as number;
    };
    (arr(s, "gorseller", p, true) ?? []).forEach((g, gi) => {
      const gp = `${p}.gorseller[${gi}]`;
      if (!isObj(g)) return err("GORSEL", gp, "nesne bekleniyor");
      cardLine(g, "satir", gp, true);
      str(g, "en", gp, { max: 120 });
      str(g, "wiki", gp, { optional: true, max: 120 });
      str(g, "an", gp, { optional: true, max: 600 });
      const extra = g.ara;
      if (extra !== undefined && (!Array.isArray(extra) || extra.length > 3 || extra.some((x) => typeof x !== "string" || !x.trim() || x.length > 80))) err("GORSEL_ARA", `${gp}.ara`, "en fazla 3 arama metni (her biri ≤ 80 karakter)");
      if (g.film !== undefined && typeof g.film !== "boolean") err("GORSEL", `${gp}.film`, "true/false bekleniyor");
    });
    if ((arr(s, "gorseller", p, true) ?? []).length > 8) err("GORSEL", `${p}.gorseller`, "bir sahnede en fazla 8 görsel");
    if (s.kip !== undefined) {
      oneOf(s, "kip", p, ["fotograf"] as const);
      if (isObj(s.harita) && s.harita.merkez !== undefined) err("KIP", `${p}.kip`, "fotoğraf kipi harita sahnesinde olmaz");
      const acted = (Array.isArray(s.satirlar) ? s.satirlar : []).some((l) => isObj(l) && typeof l.karakter === "string" && visible.has(l.karakter));
      if (acted) err("KIP", `${p}.kip`, "fotoğraf kipinde sahne yok: satırlar anlatıcının (görünür karakter konuşmaz)");
    }
    (arr(s, "bilgi_kartlari", p, true) ?? []).forEach((c, ci) => {
      const cp = `${p}.bilgi_kartlari[${ci}]`;
      if (!isObj(c)) return err("BILGI_KARTI", cp, "nesne bekleniyor");
      const kind = oneOf(c, "tur", cp, INFO_CARD_KINDS);
      const from = cardLine(c, "satir", cp, true);
      cardLine(c, "bitis_satir", cp);
      str(c, "baslik", cp, { optional: kind !== "liste", max: 50 });
      const later = (o: Obj, where: string) => {
        const at = cardLine(o, "satir", where);
        if (at !== undefined && from !== undefined && at < from) err("BILGI_KARTI_SATIR", `${where}.satir`, "kartın kendi satırından önce olamaz");
      };
      if (kind === "sema") {
        const nodes = arr(c, "dugumler", cp) ?? [];
        if (nodes.length < 2 || nodes.length > 8) err("BILGI_KARTI", `${cp}.dugumler`, "2–8 kutu");
        nodes.forEach((d, di) => {
          const dp = `${cp}.dugumler[${di}]`;
          if (!isObj(d)) return err("BILGI_KARTI", dp, "nesne bekleniyor");
          str(d, "ad", dp, { max: 30 });
          str(d, "renk", dp, { optional: true, pattern: HEX });
          if (d.ust !== undefined && (typeof d.ust !== "number" || !Number.isInteger(d.ust) || d.ust < 0 || d.ust >= di)) err("BILGI_KARTI", `${dp}.ust`, "kendinden önceki bir kutunun sırası (0'dan)");
          const who = Array.isArray(d.karakterler) ? d.karakterler : d.karakterler === undefined ? [] : null;
          if (who === null || who.length > 4) err("BILGI_KARTI", `${dp}.karakterler`, "en fazla 4 görünür karakter id'si");
          for (const id of who ?? []) if (typeof id !== "string" || !visible.has(id)) err("BILGI_KARTI", `${dp}.karakterler`, `görünür kadroda yok: ${String(id)}`);
          later(d, dp);
        });
      } else if (kind === "liste") {
        const items = arr(c, "maddeler", cp) ?? [];
        if (items.length < 2 || items.length > 6) err("BILGI_KARTI", `${cp}.maddeler`, "2–6 madde");
        items.forEach((m, mi) => {
          const mp = `${cp}.maddeler[${mi}]`;
          if (!isObj(m)) return err("BILGI_KARTI", mp, "nesne bekleniyor");
          str(m, "metin", mp, { max: 60 });
          later(m, mp);
        });
      } else if (kind === "sayac") {
        num(c, "deger", cp, 1, 1e13);
        num(c, "baslangic", cp, 0, 1e13, true);
        str(c, "etiket", cp, { max: 60 });
      } else if (kind === "guc") {
        // The map's strength bar as a card (the same sides' shape), for numbers told off the map.
        const sides = Array.isArray(c.taraflar) ? c.taraflar : [];
        if (sides.length !== 2) err("BILGI_KARTI", `${cp}.taraflar`, "tam iki taraf: [{ad, renk, sayi}, {ad, renk, sayi}]");
        sides.forEach((t, ti) => {
          const tp = `${cp}.taraflar[${ti}]`;
          if (!isObj(t)) return err("BILGI_KARTI", tp, "nesne bekleniyor");
          str(t, "ad", tp, { max: 30 });
          str(t, "renk", tp, { pattern: HEX });
          const n = str(t, "sayi", tp, { max: 24 });
          if (n !== undefined && !/\d/.test(n)) err("BILGI_KARTI", `${tp}.sayi`, "rakamla bir sayı bekleniyor (\"86,000\", \"15,000–25,000\")");
        });
      } else if (kind === "chart") {
        // Economy prices, inflation, polls: a series drawn as a line or bars (plan 13). Strict: finite numbers, 2..12 points.
        oneOf(c, "style", cp, CHART_STYLES, true);
        str(c, "unit", cp, { optional: true, max: 16 });
        str(c, "source", cp, { optional: true, max: 60 });
        const points = arr(c, "points", cp) ?? [];
        if (points.length < 2 || points.length > 12) err("BILGI_KARTI", `${cp}.points`, "2–12 nokta");
        points.forEach((q, qi) => {
          const qp = `${cp}.points[${qi}]`;
          if (!isObj(q)) return err("BILGI_KARTI", qp, "nesne bekleniyor");
          str(q, "label", qp, { max: 40 });
          num(q, "value", qp, -1e15, 1e15);
        });
      } else if (kind === "scale") {
        // Space distances and sizes, micro against macro: 2..4 items drawn in proportion, so their units must be comparable.
        const items = arr(c, "items", cp) ?? [];
        if (items.length < 2 || items.length > 4) err("BILGI_KARTI", `${cp}.items`, "2–4 öğe");
        const sized: { size: number; unit: string }[] = [];
        items.forEach((m, mi) => {
          const mp = `${cp}.items[${mi}]`;
          if (!isObj(m)) return err("BILGI_KARTI", mp, "nesne bekleniyor");
          str(m, "label", mp, { max: 40 });
          const size = num(m, "size", mp, 1e-15, 1e15);
          const unit = str(m, "unit", mp, { max: 12 });
          if (size !== undefined && unit !== undefined) sized.push({ size, unit });
        });
        if (sized.length === items.length && sized.length >= 2) {
          const bases = scaleBases(sized);
          if ("problem" in bases) err("BILGI_KARTI", `${cp}.items`, bases.problem);
        }
      } else if (kind === "orbit") {
        // A drawn path: an ellipse round the centre, or a transfer arc from the first body's orbit to the second's.
        const path = oneOf(c, "path", cp, ORBIT_PATHS);
        if (!isObj(c.center)) err("BILGI_KARTI", `${cp}.center`, "{label} bekleniyor");
        else str(c.center, "label", `${cp}.center`, { max: 40 });
        str(c, "craft", cp, { optional: true, max: 40 });
        const ecc = num(c, "eccentricity", cp, 0, 0.9, true);
        if (path === "transfer" && ecc !== undefined) err("BILGI_KARTI", `${cp}.eccentricity`, "yalnız elips yolunda olur");
        const bodies = arr(c, "bodies", cp) ?? [];
        if (bodies.length < 1 || bodies.length > 3) err("BILGI_KARTI", `${cp}.bodies`, "1–3 gök cismi");
        if (path === "transfer" && bodies.length !== 2) err("BILGI_KARTI", `${cp}.bodies`, "aktarma yolu tam iki cisim ister (kalkış ve varış yörüngesi)");
        const radii: number[] = [];
        bodies.forEach((b, bi) => {
          const bp = `${cp}.bodies[${bi}]`;
          if (!isObj(b)) return err("BILGI_KARTI", bp, "nesne bekleniyor");
          str(b, "label", bp, { max: 40 });
          const r = num(b, "radius", bp, 1e-6, 1e9);
          if (r !== undefined) radii.push(r);
        });
        if (path === "transfer" && radii.length === 2 && Math.max(...radii) / Math.min(...radii) < 1.1) err("BILGI_KARTI", `${cp}.bodies`, "iki yörünge yarıçapı en az %10 farklı olmalı");
      }
    });
    if (isObj(s.harita) && s.harita.merkez !== undefined) {
      const h = s.harita;
      const hp = `${p}.harita`;
      const lonLat = (v: unknown, where: string) => {
        if (!Array.isArray(v) || v.length !== 2 || typeof v[0] !== "number" || typeof v[1] !== "number" || Math.abs(v[0]) > 180 || Math.abs(v[1]) > 85) err("HARITA_KONUM", where, "[boylam, enlem] bekleniyor (-180..180, -85..85)");
      };
      lonLat(h.merkez, `${hp}.merkez`);
      num(h, "genislik_km", hp, 3, 40_000);
      (arr(h, "bolgeler", hp, true) ?? []).forEach((b, bi) => {
        const bp = `${hp}.bolgeler[${bi}]`;
        if (!isObj(b)) return err("HARITA_BOLGE", bp, "nesne bekleniyor");
        str(b, "ad", bp, { max: 60 });
        str(b, "renk", bp, { pattern: HEX });
        const iso = Array.isArray(b.ulkeler) ? b.ulkeler : [];
        if (iso.some((c) => typeof c !== "string" || !/^[A-Za-z]{3}$/.test(c))) err("HARITA_ULKE", `${bp}.ulkeler`, "ISO 3166 alfa-3 kodları bekleniyor (ITA, FRA…)");
        const pts = Array.isArray(b.noktalar) ? b.noktalar : [];
        pts.forEach((pt, k) => lonLat(pt, `${bp}.noktalar[${k}]`));
        const tarihi = b.tarihi;
        if (tarihi !== undefined) {
          if (!isObj(tarihi)) err("HARITA_TARIHI", `${bp}.tarihi`, "{ad, yil} bekleniyor");
          else {
            str(tarihi, "ad", `${bp}.tarihi`, { max: 80 });
            num(tarihi, "yil", `${bp}.tarihi`, -123_000, 2_100);
          }
        }
        if (!iso.length && pts.length < 3 && tarihi === undefined) err("HARITA_BOLGE", bp, "tarihi, ulkeler ya da en az 3 noktalı noktalar gerekli");
      });
      (arr(h, "sehirler", hp, true) ?? []).forEach((c, ci) => (isObj(c) ? (str(c, "ad", `${hp}.sehirler[${ci}]`, { max: 40 }), lonLat(c.konum, `${hp}.sehirler[${ci}].konum`)) : err("HARITA", `${hp}.sehirler[${ci}]`, "nesne bekleniyor")));
      (arr(h, "ordular", hp, true) ?? []).forEach((o, oi) => (isObj(o) ? (str(o, "ad", `${hp}.ordular[${oi}]`, { max: 40 }), str(o, "renk", `${hp}.ordular[${oi}]`, { pattern: HEX }), lonLat(o.konum, `${hp}.ordular[${oi}].konum`)) : err("HARITA", `${hp}.ordular[${oi}]`, "nesne bekleniyor")));
      const lines = Array.isArray(s.satirlar) ? s.satirlar.length : 0;
      const lineIndex = (o: Record<string, unknown>, key: string, where: string) => {
        if (o[key] === undefined) return;
        if (typeof o[key] !== "number" || !Number.isInteger(o[key]) || (o[key] as number) < 0 || (o[key] as number) >= Math.max(1, lines)) err("HARITA_SATIR", `${where}.${key}`, `0..${Math.max(0, lines - 1)} arası satır numarası bekleniyor`);
      };
      (arr(h, "oklar", hp, true) ?? []).forEach((o, oi) => {
        const pts = isObj(o) && Array.isArray(o.noktalar) ? o.noktalar : [];
        if (pts.length < 2) err("HARITA_OK", `${hp}.oklar[${oi}]`, "en az 2 nokta");
        pts.forEach((pt, k) => lonLat(pt, `${hp}.oklar[${oi}].noktalar[${k}]`));
        if (!isObj(o)) return;
        oneOf(o, "stil", `${hp}.oklar[${oi}]`, ["plan"] as const, true);
        lineIndex(o, "bitis_satir", `${hp}.oklar[${oi}]`);
      });
      (arr(h, "kusatma_hatlari", hp, true) ?? []).forEach((k, ki) => {
        const kp = `${hp}.kusatma_hatlari[${ki}]`;
        if (!isObj(k)) return err("HARITA_KUSATMA_HATTI", kp, "nesne bekleniyor");
        const pts = Array.isArray(k.noktalar) ? k.noktalar : [];
        if (pts.length < 2) err("HARITA_KUSATMA_HATTI", `${kp}.noktalar`, "en az 2 nokta");
        pts.forEach((pt, j) => lonLat(pt, `${kp}.noktalar[${j}]`));
        if (k.satir === undefined) err("HARITA_KUSATMA_HATTI", kp, "satir gerekli");
        lineIndex(k, "satir", kp);
        num(k, "sure_sn", kp, 1, 30, true);
        str(k, "renk", kp, { optional: true, pattern: HEX });
        str(k, "ad", kp, { optional: true, max: 40 });
      });
      lineIndex(s, "ara_goruntu_satir", p);
      (arr(h, "bolgeler", hp, true) ?? []).forEach((b, bi) => {
        if (!isObj(b)) return;
        lineIndex(b, "bitis_satir", `${hp}.bolgeler[${bi}]`);
        if (b.yayilma === undefined) return;
        const yp = `${hp}.bolgeler[${bi}].yayilma`;
        if (!isObj(b.yayilma)) return err("HARITA_YAYILMA", yp, "{satir, kaynak} bekleniyor");
        if (b.yayilma.satir === undefined) err("HARITA_YAYILMA", yp, "satir gerekli");
        lineIndex(b.yayilma, "satir", yp);
        lonLat(b.yayilma.kaynak, `${yp}.kaynak`);
      });
      (arr(h, "ordular", hp, true) ?? []).forEach((o, oi) => {
        if (!isObj(o)) return;
        const op = `${hp}.ordular[${oi}]`;
        lineIndex(o, "satir", op);
        lineIndex(o, "yol_satir", op);
        (Array.isArray(o.yol) ? o.yol : []).forEach((pt, k) => lonLat(pt, `${op}.yol[${k}]`));
      });
      (arr(h, "birlikler", hp, true) ?? []).forEach((u, ui) => {
        const up = `${hp}.birlikler[${ui}]`;
        if (!isObj(u)) return err("HARITA_BIRLIK", up, "nesne bekleniyor");
        str(u, "taraf", up, { max: 40 });
        str(u, "renk", up, { pattern: HEX });
        const emblem = oneOf(u, "amblem", up, UNIT_EMBLEMS);
        // A cross at Cannae is no history, like a tank at Constantinople.
        const from = emblem ? UNIT_EMBLEM_FROM[emblem] : undefined;
        const year = typeof ep.donem === "string" ? periodEndYear(ep.donem) : undefined;
        if (from !== undefined && year !== undefined && year < from) err("HARITA_AMBLEM_DONEM", `${up}.amblem`, `${emblem} ${year} yılına uymuyor (en erken ${from}): tarafın o yıl taşıdığı bir amblem (kartal, kalkan, kilic, gunes, harf…)`);
        if (u.amblem === "harf") str(u, "harf", up, { max: 3 });
        num(u, "sayi", up, 1, 24);
        oneOf(u, "tur", up, UNIT_KINDS, true);
        str(u, "ad", up, { optional: true, max: 40 });
        oneOf(u, "kanat", up, UNIT_WINGS, true);
        str(u, "etiket", up, { optional: true, max: 40 });
        const marked = u.vurgu === undefined ? [] : Array.isArray(u.vurgu) ? u.vurgu : null;
        if (marked === null) err("HARITA_BIRLIK", `${up}.vurgu`, "satır numaraları listesi bekleniyor");
        (marked ?? []).forEach((l, li) => lineIndex({ v: l }, "v", `${up}.vurgu[${li}]`));
        const steps = arr(u, "yerler", up) ?? [];
        if (!steps.length) err("HARITA_BIRLIK", `${up}.yerler`, "en az bir yerleşim gerekli");
        steps.forEach((y, yi) => {
          const yp = `${up}.yerler[${yi}]`;
          if (!isObj(y)) return err("HARITA_BIRLIK", yp, "nesne bekleniyor");
          if (y.satir === undefined) err("HARITA_BIRLIK", yp, "satir gerekli");
          lineIndex(y, "satir", yp);
          num(y, "kayip", yp, 0, 24, true);
          num(y, "hatlar", yp, 1, 4, true);
          if (y.hatlar !== undefined && y.cephe === undefined) err("HARITA_BIRLIK", `${yp}.hatlar`, "hatlar yalnız cephe ile");
          if (y.bozgun !== undefined && typeof y.bozgun !== "boolean") err("HARITA_BIRLIK", `${yp}.bozgun`, "true/false bekleniyor");
          if (y.bozgun === true && yi === 0) err("HARITA_BIRLIK", `${yp}.bozgun`, "bozgun ilk yerleşimde olamaz: önce durdukları yer, sonra kaçtıkları yer");
          str(y, "etiket", yp, { optional: true, max: 40 });
          oneOf(y, "hareket", yp, UNIT_MOVES, true);
          str(y, "hedef", yp, { optional: true, max: 60 });
          if (y.uzerinden !== undefined) lonLat(y.uzerinden, `${yp}.uzerinden`);
          // Into the water (drowning): a move, never where a unit first stands.
          if (y.suya !== undefined && typeof y.suya !== "boolean") err("HARITA_BIRLIK", `${yp}.suya`, "true/false bekleniyor");
          if (y.suya === true && yi === 0) err("HARITA_BIRLIK", `${yp}.suya`, "suya ilk yerleşimde olamaz: önce durdukları kıyı, sonra sürüldükleri su");
          const kinds = ["cephe", "kume", "kusatma"].filter((key) => y[key] !== undefined);
          // A unit placed by its wing or its move got its front in the draft normalizer; without one here its side had no
          // center to stand by.
          if (kinds.length !== 1) return err("HARITA_BIRLIK", yp, "tam olarak biri: cephe (çizgi), kume (nokta) ya da kusatma (nokta) — ya da kanat/hareket ile tarafın merkez birliğine (konumu yazılmış) göre yerleşir");
          if (y.cephe !== undefined) {
            const pts = Array.isArray(y.cephe) ? y.cephe : [];
            if (!pts.length) err("HARITA_BIRLIK", `${yp}.cephe`, "en az 1 nokta");
            pts.forEach((pt, k) => lonLat(pt, `${yp}.cephe[${k}]`));
          } else {
            lonLat(y.kume ?? y.kusatma, `${yp}.${kinds[0]}`);
            num(y, "km", yp, 0.3, 1000, true);
          }
        });
      });
      (arr(h, "araclar", hp, true) ?? []).forEach((a, ai) => {
        const ap = `${hp}.araclar[${ai}]`;
        if (!isObj(a)) return err("HARITA_ARAC", ap, "nesne bekleniyor");
        const kind = oneOf(a, "tur", ap, VEHICLE_KINDS);
        str(a, "renk", ap, { pattern: HEX });
        num(a, "sayi", ap, 1, 6, true);
        lonLat(a.konum, `${ap}.konum`);
        if (a.satir === undefined) err("HARITA_ARAC", ap, "satir gerekli");
        for (const key of ["satir", "bitis_satir", "yol_satir", "ates_satir", "kayip_satir"]) lineIndex(a, key, ap);
        num(a, "kayip", ap, 1, 6, true);
        if ((a.kayip === undefined) !== (a.kayip_satir === undefined)) err("HARITA_ARAC", ap, "kayip ile kayip_satir birlikte verilir");
        (Array.isArray(a.yol) ? a.yol : []).forEach((pt, k) => lonLat(pt, `${ap}.yol[${k}]`));
        if (a.hedef !== undefined) lonLat(a.hedef, `${ap}.hedef`);
        str(a, "ad", ap, { max: 60, optional: true });
        oneOf(a, "dizilis", ap, VEHICLE_FORMATIONS, true);
        (arr(a, "yerler", ap, true) ?? []).forEach((y, yi) => {
          const yp = `${ap}.yerler[${yi}]`;
          if (!isObj(y)) return err("HARITA_ARAC", yp, "nesne bekleniyor");
          if (y.satir === undefined) err("HARITA_ARAC", yp, "satir gerekli");
          for (const key of ["satir", "ates_satir"]) lineIndex(y, key, yp);
          if (y.konum !== undefined) lonLat(y.konum, `${yp}.konum`);
          (Array.isArray(y.yol) ? y.yol : []).forEach((pt, k) => lonLat(pt, `${yp}.yol[${k}]`));
          if (y.hedef !== undefined) lonLat(y.hedef, `${yp}.hedef`);
          oneOf(y, "dizilis", yp, VEHICLE_FORMATIONS, true);
        });
        // A tank at Constantinople is no history (owner: nothing meaningless on screen).
        const year = typeof ep.donem === "string" ? periodEndYear(ep.donem) : undefined;
        if (kind && year !== undefined && (year < VEHICLES[kind][0] || year > VEHICLES[kind][1])) err("HARITA_ARAC_DONEM", `${ap}.tur`, `${kind} ${year} yılına uymuyor (${VEHICLES[kind][0]}–${VEHICLES[kind][1]})`);
      });
      // The close battle map's ground: only on a close map, where a wall or a house can be seen.
      const close = typeof h.genislik_km === "number" && h.genislik_km <= CLOSE_MAP_MAX_KM;
      for (const key of ["surlar", "yapilar", "yerlesimler", "yollar", "arazi", "sis"])
        if (h[key] !== undefined && !close) err("HARITA_YAKIN", `${hp}.${key}`, `yalnızca yakın haritada (genislik_km ≤ ${CLOSE_MAP_MAX_KM})`);
      (arr(h, "surlar", hp, true) ?? []).forEach((w, wi) => {
        const wp = `${hp}.surlar[${wi}]`;
        if (!isObj(w)) return err("HARITA_SUR", wp, "nesne bekleniyor");
        const pts = Array.isArray(w.noktalar) ? w.noktalar : [];
        // A wall line, or a castle ring round a centre.
        if (w.kale !== undefined) {
          if (!isObj(w.kale)) return err("HARITA_SUR", `${wp}.kale`, "{merkez, km, bicim?} bekleniyor");
          lonLat(w.kale.merkez, `${wp}.kale.merkez`);
          num(w.kale, "km", `${wp}.kale`, 0.05, 8);
          if (w.kale.bicim !== undefined) oneOf(w.kale, "bicim", `${wp}.kale`, CASTLE_STYLES);
        } else if (pts.length < 2) err("HARITA_SUR", `${wp}.noktalar`, "en az 2 nokta (ya da kale: {merkez, km})");
        pts.forEach((pt, k) => lonLat(pt, `${wp}.noktalar[${k}]`));
        str(w, "osm_ad", wp, { max: 60, optional: true });
        (Array.isArray(w.kapilar) ? w.kapilar : []).forEach((pt, k) => lonLat(pt, `${wp}.kapilar[${k}]`));
        if (w.gedik !== undefined) {
          if (!isObj(w.gedik)) return err("HARITA_SUR", `${wp}.gedik`, "{konum, satir} bekleniyor");
          lonLat(w.gedik.konum, `${wp}.gedik.konum`);
          if (w.gedik.satir === undefined) err("HARITA_SUR", `${wp}.gedik`, "satir gerekli");
          lineIndex(w.gedik, "satir", `${wp}.gedik`);
        }
      });
      (arr(h, "yapilar", hp, true) ?? []).forEach((y, yi) => {
        const yp = `${hp}.yapilar[${yi}]`;
        if (!isObj(y)) return err("HARITA_YAPI", yp, "nesne bekleniyor");
        oneOf(y, "tur", yp, BUILDING_KINDS);
        lonLat(y.konum, `${yp}.konum`);
        str(y, "ad", yp, { max: 40, optional: true });
        lineIndex(y, "satir", yp);
      });
      (arr(h, "yerlesimler", hp, true) ?? []).forEach((y, yi) => {
        const yp = `${hp}.yerlesimler[${yi}]`;
        if (!isObj(y)) return err("HARITA_YERLESIM", yp, "nesne bekleniyor");
        oneOf(y, "tur", yp, SETTLEMENT_KINDS);
        str(y, "ad", yp, { max: 40, optional: true });
        const pts = Array.isArray(y.noktalar) ? y.noktalar : [];
        if (y.konum === undefined && pts.length < 3) err("HARITA_YERLESIM", yp, "konum ya da en az 3 noktalı noktalar gerekli");
        if (y.konum !== undefined) lonLat(y.konum, `${yp}.konum`);
        pts.forEach((pt, k) => lonLat(pt, `${yp}.noktalar[${k}]`));
        num(y, "km", yp, 0.2, 30, true);
        lineIndex(y, "satir", yp);
        lineIndex(y, "yanma_satir", yp);
        if (y.sur_ici !== undefined && typeof y.sur_ici !== "boolean") err("HARITA_YERLESIM", `${yp}.sur_ici`, "true/false bekleniyor");
      });
      (arr(h, "yollar", hp, true) ?? []).forEach((y, yi) => {
        const pts = isObj(y) && Array.isArray(y.noktalar) ? y.noktalar : [];
        if (pts.length < 2) err("HARITA_YOL", `${hp}.yollar[${yi}]`, "en az 2 nokta");
        pts.forEach((pt, k) => lonLat(pt, `${hp}.yollar[${yi}].noktalar[${k}]`));
        if (isObj(y)) str(y, "ad", `${hp}.yollar[${yi}]`, { max: 40, optional: true });
      });
      // Fog over the close map: from a line, thinning out from a later one, over an outline or the whole view.
      if (h.sis !== undefined) {
        const fp = `${hp}.sis`;
        if (!isObj(h.sis)) err("HARITA_SIS", fp, "{satir?, bitis_satir?, alan?} bekleniyor");
        else {
          lineIndex(h.sis, "satir", fp);
          lineIndex(h.sis, "bitis_satir", fp);
          if (typeof h.sis.bitis_satir === "number" && h.sis.bitis_satir <= (typeof h.sis.satir === "number" ? h.sis.satir : 0)) err("HARITA_SIS", `${fp}.bitis_satir`, "sisin geldiği satırdan sonra olmalı");
          if (h.sis.alan !== undefined) {
            const pts = Array.isArray(h.sis.alan) ? h.sis.alan : [];
            if (pts.length < 3) err("HARITA_SIS", `${fp}.alan`, "en az 3 noktalı [boylam, enlem] çevresi (vadi, kıyı) — ya da hiç (bütün görünüm)");
            pts.forEach((pt, k) => lonLat(pt, `${fp}.alan[${k}]`));
          }
        }
      }
      (arr(h, "arazi", hp, true) ?? []).forEach((g, gi) => {
        const gp = `${hp}.arazi[${gi}]`;
        if (!isObj(g)) return err("HARITA_ARAZI", gp, "nesne bekleniyor");
        oneOf(g, "tur", gp, GROUND_KINDS);
        lonLat(g.konum, `${gp}.konum`);
        num(g, "km", gp, 0.2, 40, true);
      });
      (arr(h, "cizgiler", hp, true) ?? []).forEach((c, ci) => {
        const cp = `${hp}.cizgiler[${ci}]`;
        if (!isObj(c)) return err("HARITA_CIZGI", cp, "nesne bekleniyor");
        str(c, "ad", cp, { max: 40 });
        oneOf(c, "stil", cp, ["zincir"] as const, true);
        str(c, "renk", cp, { optional: true, pattern: HEX });
        const pts = Array.isArray(c.noktalar) ? c.noktalar : [];
        if (pts.length < 2) err("HARITA_CIZGI", cp, "en az 2 nokta");
        pts.forEach((pt, k) => lonLat(pt, `${cp}.noktalar[${k}]`));
        lineIndex(c, "satir", cp);
      });
      (arr(h, "kamera", hp, true) ?? []).forEach((c, ci) => {
        const cp = `${hp}.kamera[${ci}]`;
        if (!isObj(c)) return err("HARITA_KAMERA", cp, "nesne bekleniyor");
        if (c.satir === undefined) err("HARITA_KAMERA", cp, "satir gerekli");
        lineIndex(c, "satir", cp);
        lonLat(c.merkez, `${cp}.merkez`);
        num(c, "genislik_km", cp, 3, 40_000);
      });
      (arr(h, "rozetler", hp, true) ?? []).forEach((r, ri) => {
        const rp = `${hp}.rozetler[${ri}]`;
        if (!isObj(r)) return err("HARITA_ROZET", rp, "nesne bekleniyor");
        const who = typeof r.karakter === "string" ? r.karakter : "";
        if (!castIds.has(who)) err("HARITA_ROZET", `${rp}.karakter`, `kadroda yok: ${who}`);
        lonLat(r.konum, `${rp}.konum`);
        lineIndex(r, "satir", rp);
        lineIndex(r, "bitis_satir", rp);
        lineIndex(r, "yol_satir", rp);
        lineIndex(r, "x_satir", rp);
        (Array.isArray(r.yol) ? r.yol : []).forEach((pt, k) => lonLat(pt, `${rp}.yol[${k}]`));
      });
      // Marks over the map (DFT Tarih): strength bar, white flags, flames, glows, the date stamp.
      (arr(h, "guc", hp, true) ?? []).forEach((g, gi) => {
        const gp = `${hp}.guc[${gi}]`;
        if (!isObj(g)) return err("HARITA_GUC", gp, "nesne bekleniyor");
        if (g.satir === undefined) err("HARITA_GUC", gp, "satir gerekli");
        lineIndex(g, "satir", gp);
        lineIndex(g, "bitis_satir", gp);
        const sides = Array.isArray(g.taraflar) ? g.taraflar : [];
        if (sides.length !== 2) return err("HARITA_GUC", `${gp}.taraflar`, "tam iki taraf: [{ad, renk, sayi}, {ad, renk, sayi}]");
        sides.forEach((t, ti) => {
          const tp = `${gp}.taraflar[${ti}]`;
          if (!isObj(t)) return err("HARITA_GUC", tp, "nesne bekleniyor");
          str(t, "ad", tp, { max: 30 });
          str(t, "renk", tp, { pattern: HEX });
          const n = str(t, "sayi", tp, { max: 24 });
          if (n !== undefined && !/\d/.test(n)) err("HARITA_GUC", `${tp}.sayi`, "rakamla bir sayı bekleniyor (\"80,000\", \"15,000–25,000\")");
        });
      });
      (arr(h, "teslim", hp, true) ?? []).forEach((t, ti) => {
        const tp = `${hp}.teslim[${ti}]`;
        if (!isObj(t)) return err("HARITA_TESLIM", tp, "nesne bekleniyor");
        lonLat(t.konum, `${tp}.konum`);
        if (t.satir === undefined) err("HARITA_TESLIM", tp, "satir gerekli");
        lineIndex(t, "satir", tp);
        str(t, "ad", tp, { optional: true, max: 40 });
      });
      (arr(h, "yanginlar", hp, true) ?? []).forEach((y, yi) => {
        const yp = `${hp}.yanginlar[${yi}]`;
        if (!isObj(y)) return err("HARITA_YANGIN", yp, "nesne bekleniyor");
        lonLat(y.konum, `${yp}.konum`);
        if (y.satir === undefined) err("HARITA_YANGIN", yp, "satir gerekli");
        lineIndex(y, "satir", yp);
        lineIndex(y, "bitis_satir", yp);
        num(y, "km", yp, 0.05, 500, true);
      });
      const regionNames = new Set((Array.isArray(h.bolgeler) ? h.bolgeler : []).flatMap((b) => (isObj(b) && typeof b.ad === "string" ? [b.ad.trim().toLowerCase()] : [])));
      (arr(h, "vurgular", hp, true) ?? []).forEach((v, vi) => {
        const vp = `${hp}.vurgular[${vi}]`;
        if (!isObj(v)) return err("HARITA_VURGU", vp, "nesne bekleniyor");
        if (v.satir === undefined) err("HARITA_VURGU", vp, "satir gerekli");
        lineIndex(v, "satir", vp);
        lineIndex(v, "bitis_satir", vp);
        if ((v.bolge === undefined) === (v.konum === undefined)) return err("HARITA_VURGU", vp, "tam olarak biri: bolge (bolgeler'deki bir ad) ya da konum");
        if (v.bolge !== undefined && (typeof v.bolge !== "string" || !regionNames.has(v.bolge.trim().toLowerCase()))) err("HARITA_VURGU", `${vp}.bolge`, `bu haritanın bolgeler listesinde yok: ${String(v.bolge)}`);
        if (v.konum !== undefined) lonLat(v.konum, `${vp}.konum`);
        num(v, "km", vp, 0.1, 5000, true);
      });
      // When the map's events happen (a night raid on a dark map), as a set's time of day.
      oneOf(h, "zaman", hp, TIMES_OF_DAY, true);
      // How the map is seen: straight down, tilted 2.5D, or both (opening straight down, tilting with the action).
      oneOf(h, "gorunus", hp, MAP_LOOKS, true);
      (arr(h, "tarih", hp, true) ?? []).forEach((d, di) => {
        const dp = `${hp}.tarih[${di}]`;
        if (!isObj(d)) return err("HARITA_TARIH", dp, "nesne bekleniyor");
        if (d.satir === undefined) err("HARITA_TARIH", dp, "satir gerekli");
        lineIndex(d, "satir", dp);
        str(d, "metin", dp, { max: 30 });
      });
      (arr(h, "savaslar", hp, true) ?? []).forEach((w, wi) => {
        const wp = `${hp}.savaslar[${wi}]`;
        if (!isObj(w)) return err("HARITA_SAVAS", wp, "nesne bekleniyor");
        str(w, "ad", wp, { max: 50 });
        lonLat(w.konum, `${wp}.konum`);
        lineIndex(w, "satir", wp);
      });
    }
    (arr(s, "kalabalik", p, true) ?? []).forEach((c, ci) => {
      const cp = `${p}.kalabalik[${ci}]`;
      if (!isObj(c)) return err("KALABALIK", cp, "nesne bekleniyor");
      str(c, "ad", cp, { max: 80 });
      str(c, "kostum_paketi", cp, { pattern: SLUG });
      num(c, "sayi", cp, 2, 40);
      oneOf(c, "duzen", cp, ["sira", "meclis", "ordu"] as const);
      oneOf(c, "taraf", cp, ["sol", "sag", "tum"] as const, true);
      oneOf(c, "ruh_hali", cp, ["notr", "coskulu", "korkmus"] as const, true);
      if (c.hareket !== undefined) {
        const mp = `${cp}.hareket`;
        const lineCount = Array.isArray(s.satirlar) ? s.satirlar.length : 0;
        if (!isObj(c.hareket)) err("KALABALIK_HAREKET", mp, "nesne bekleniyor");
        else {
          oneOf(c.hareket, "tur", mp, CROWD_MOVES);
          const at = c.hareket.satir;
          if (typeof at !== "number" || !Number.isInteger(at) || at < 0 || at >= Math.max(1, lineCount)) err("KALABALIK_HAREKET", `${mp}.satir`, `0..${Math.max(0, lineCount - 1)} arası satır numarası bekleniyor`);
          num(c.hareket, "hedef", mp, -0.5, 1.5, true);
        }
      }
      const k = c.kostum;
      if (!isObj(k)) return err("KOSTUM", `${cp}.kostum`, "kalabalığın kostümü olmalı");
      oneOf(k, "giysi", `${cp}.kostum`, GARMENTS);
      str(k, "ayakkabi", `${cp}.kostum`);
      if (!isObj(k.renkler)) err("KOSTUM_RENK", `${cp}.kostum.renkler`, "ana/ikincil/ic/sus renkleri gerekli");
      else for (const key of ["ana", "ikincil", "ic", "sus"]) str(k.renkler, key, `${cp}.kostum.renkler`, { pattern: HEX });
      for (const key of PART_FIELDS) str(k, key, `${cp}.kostum`, { optional: true, pattern: ITEM_REF });
    });
    const speakers = new Set<string>();
    const lines = arr(s, "satirlar", p) ?? [];
    if (lines.length === 0) err("SATIR_YOK", `${p}.satirlar`, "en az bir satır gerekli");
    lines.forEach((l, li) => {
      const lp = `${p}.satirlar[${li}]`;
      if (!isObj(l)) return err("SATIR", lp, "nesne bekleniyor");
      const who = str(l, "karakter", lp);
      const text = str(l, "metin", lp, { max: 240 });
      oneOf(l, "duygu", lp, EMOTIONS);
      oneOf(l, "jest", lp, GESTURES, true);
      oneOf(l, "hareket", lp, MOVES, true);
      oneOf(l, "sfx", lp, SFX_IDS, true);
      oneOf(l, "efekt", lp, EFFECTS, true);
      str(l, "serit", lp, { optional: true, max: 70 });
      if (l.oyun !== undefined) {
        if (!Array.isArray(l.oyun)) err("SATIR_OYUN", `${lp}.oyun`, "dizi bekleniyor");
        else
          (l.oyun as unknown[]).forEach((a, ai) => {
            const ap = `${lp}.oyun[${ai}]`;
            if (!isObj(a)) return err("SATIR_OYUN", ap, "nesne bekleniyor");
            const id = str(a, "karakter", ap);
            if (id && !visible.has(id)) err("SATIR_OYUN", `${ap}.karakter`, `görünür karakter değil: ${id}`);
            oneOf(a, "jest", ap, GESTURES, true);
            oneOf(a, "duygu", ap, EMOTIONS, true);
            oneOf(a, "efekt", ap, EFFECTS, true);
          });
      }
      const bubble = str(l, "balon", lp, { optional: true, max: 70 });
      if (bubble !== undefined && who && !visible.has(who)) err("BALON_ANLATICI", `${lp}.balon`, "konuşma balonu yalnız görünür karakterin satırında olur");
      if (bubble !== undefined && countWords(bubble) > 8) warn("BALON_UZUN", `${lp}.balon`, `${countWords(bubble)} kelime; balon en fazla 8 kelime`);
      if (who && !castIds.has(who)) err("SATIR_KARAKTER", lp, `kadroda yok: ${who}`);
      if (who && visible.has(who)) speakers.add(who);
      const target = l.hedef;
      if (typeof target === "string" && !castIds.has(target)) err("SATIR_HEDEF", `${lp}.hedef`, `kadroda yok: ${target}`);
      if (typeof target === "number" && (target < 0 || target > 1)) err("SATIR_HEDEF", `${lp}.hedef`, "0..1 arası olmalı");
      for (const ref of (Array.isArray(l.kaynak) ? l.kaynak : []) as unknown[]) {
        if (typeof ref !== "string" || !sourceIds.has(ref)) err("SATIR_KAYNAK", `${lp}.kaynak`, `bilinmeyen kaynak: ${String(ref)}`);
      }
      if (!text) return;
      lineCount++;
      const w = countWords(text);
      words += w;
      if (w > 22) warn("SATIR_UZUN", lp, `${w} kelime; hedef ortalama ≤14, satır başı ≤22`);
      const lower = text.toLocaleLowerCase("tr-TR");
      for (const bad of FORBIDDEN_WORDS) {
        if (new RegExp(`(^|[^\\p{L}])${bad}([^\\p{L}]|$)`, "u").test(lower)) err("USLUP_ARGO", lp, `ev üslubu dışı kelime: ${bad}`);
      }
      if (l.rivayet === true && !RIVAYET_MARKERS.test(text)) warn("RIVAYET_IFADESI", lp, "tartışmalı bilgi metinde 'rivayete göre' vb. ile belirtilmeli");
      const narrator = who !== undefined && !visible.has(who);
      const hasSource = Array.isArray(l.kaynak) && l.kaynak.length > 0;
      if (narrator && l.kurgu !== true && !hasSource) {
        unsourced++;
        warn("KAYNAK_YOK", lp, "anlatıcı iddiası için kaynak notu yok");
      }
    });
    if (speakers.size >= 1 && lines.length >= 2) dialogueScenes++;
  });

  const metrics = {
    sceneCount: scenes.length,
    lineCount,
    dialogueSceneRatio: scenes.length ? dialogueScenes / scenes.length : 0,
    averageWordsPerLine: lineCount ? words / lineCount : 0,
    narratorClaimsWithoutSource: unsourced,
  };
  if (scenes.length && metrics.dialogueSceneRatio < 0.3) warn("DIYALOG_AZ", "$.sahneler", `diyaloglu sahne oranı %${Math.round(metrics.dialogueSceneRatio * 100)} (hedef ≥%30)`);
  if (lineCount && metrics.averageWordsPerLine > 14) warn("CUMLE_UZUN", "$.sahneler", `ortalama ${metrics.averageWordsPerLine.toFixed(1)} kelime/satır (hedef ≤14)`);
  for (const opening of openingLines(scenes)) {
    const hit = throatClearingOpening(opening.text);
    if (hit) warn("ACILIS_SELAM", opening.path, `video selam/giriş cümlesiyle açılıyor ("${hit}"): soğuk açılış — ilk satır doğrudan olayın içinden başlar`);
  }
  return { ok: errors.length === 0, errors, warnings, metrics };
}

/**
 * Openings that clear the throat instead of hooking (owner, 19 Nov 2026: "content skills — bize yarıyorsa sisteme entegre
 * et"). Retention beats paraphrased from github.com/sergebulaev/youtube-skills (MIT, f422cea3,
 * skills/yt-hook-scripter/references/retention-beats.md): the first seconds decide who stays, and a greeting, a "welcome"
 * or an "in this video" spends them on nothing. Matched at the start of folded text (ı→i, marks dropped, lower case), so
 * "Hoş geldiniz" and "Welcome back" both count; a bare "Hey!" or "Today, Constantinople fell" does not.
 */
const THROAT_CLEARING: readonly RegExp[] = [
  /^hello\b/,
  /^(hi|hey|greetings|what'?s up)\b[\s,!.]*(every ?one|everybody|there|guys|folks|friends|y'?all|all)\b/,
  /^welcome\b/,
  /^(in|on) (this|today'?s) (video|episode)\b/,
  /^today,? (we|i)\b/,
  /^let'?s (talk|dive|get started|begin|start|take a look)\b/,
  /^before we (begin|start|get started|dive in)\b/,
  /^(don'?t|do not) forget to (like|subscribe|hit)\b/,
  /^(herkese )?(merhaba|selam(lar)?)\b/,
  /^(tekrar |kanalimiza )?hos ?geldin(iz)?\b/,
  /^(bu|bugunku) (videoda|bolumde)\b/,
  /^bugun (sizlere|size|sizinle|bu videoda)\b/,
  /^baslamadan (once|evvel)\b/,
  /^abone olmayi unutma/,
  /^(sevgili )?(arkadaslar|izleyiciler)\b/,
  /^(haydi|hadi) (baslayalim|konusalim)\b/,
];

/** The greeting or throat-clearing phrase a line opens with, or undefined when it opens on the story itself. */
export function throatClearingOpening(text: string): string | undefined {
  const folded = text
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/^[^\p{L}]+/u, "");
  for (const re of THROAT_CLEARING) {
    const m = re.exec(folded);
    if (m) return m[0];
  }
  return undefined;
}

/** The episode's first two spoken lines (a Short's character hook and the narrator after it), with their paths. */
function openingLines(scenes: readonly unknown[]): { text: string; path: string }[] {
  const out: { text: string; path: string }[] = [];
  scenes.forEach((s, si) => {
    if (!isObj(s) || !Array.isArray(s.satirlar)) return;
    s.satirlar.forEach((l, li) => {
      if (out.length < 2 && isObj(l) && typeof l.metin === "string" && l.metin.trim()) out.push({ text: l.metin, path: `$.sahneler[${si}].satirlar[${li}]` });
    });
  });
  return out;
}

export function assertEpisode(input: unknown): Episode {
  const v = validateEpisode(input);
  if (!v.ok) throw new Error(`EPISODE_INVALID: ${v.errors.map((e) => `${e.path} ${e.code} ${e.message}`).join("; ")}`);
  return input as Episode;
}
