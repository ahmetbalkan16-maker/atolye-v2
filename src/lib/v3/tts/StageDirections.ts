/**
 * Stage directions the script writer puts in a line — "(steps up to the river, dramatic pause) If I cross…" — are for
 * the actor, never for the listener. Kokoro read them aloud in every video until 21 Oct 2026 (11 of the 20 Rubicon
 * lines; Whisper heard "Steps up to the river, dramatic pause if I cross…"). The spoken text drops them; VoxCPM gets
 * them as its acting instruction instead.
 *
 * SSML tags (`<speak>`, `<break>`, `<prosody>`, `<emphasis>`, `<sub alias>`, `<say-as>`, `<p>`, `<s>`) are also parsed
 * here (Ses brain proposal, owner-approved 9 Dec 2026): none of our four local neural engines (VoxCPM2, Kokoro,
 * Chatterbox, Piper) reads raw XML SSML directly — raw tags would be spoken aloud. Translating SSML into natural pause
 * punctuation, bounded tempo multipliers (`speed`) and VoxCPM acting cues gives delivery control while keeping plain
 * lines 100% cache-identical.
 */

const SSML_TAG_DETECT = /<\/?(?:speak|break|prosody|emphasis|sub|say-as|phoneme|p|s)\b[^>]*>/i;

function attrOf(attrs: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const m = re.exec(attrs);
  const v = (m?.[1] ?? m?.[2])?.trim();
  return v || undefined;
}

function breakSeconds(attrs: string): number {
  const time = attrOf(attrs, "time")?.toLowerCase();
  if (time) {
    const ms = /^(\d+(?:\.\d+)?)\s*ms$/.exec(time);
    if (ms) return Number(ms[1]) / 1000;
    const s = /^(\d+(?:\.\d+)?)\s*s$/.exec(time);
    if (s) return Number(s[1]);
  }
  const strength = attrOf(attrs, "strength")?.toLowerCase();
  if (strength === "none" || strength === "x-weak") return 0;
  if (strength === "weak") return 0.2;
  if (strength === "strong" || strength === "x-strong") return 0.6;
  return 0.35;
}

function prosodyRate(rate: string | undefined): { readonly speed?: number; readonly cue?: string } {
  if (!rate) return {};
  const r = rate.toLowerCase();
  if (r === "x-slow") return { speed: 0.85, cue: "slow, deliberate pace" };
  if (r === "slow") return { speed: 0.92, cue: "slower pace" };
  if (r === "medium" || r === "default") return {};
  if (r === "fast") return { speed: 1.08, cue: "faster pace" };
  if (r === "x-fast") return { speed: 1.15, cue: "rapid, urgent pace" };
  const pct = /^([+-]?\d+(?:\.\d+)?)%$/.exec(r);
  if (pct) {
    const raw = Number(pct[1]);
    const factor = r.startsWith("+") || r.startsWith("-") ? 1 + raw / 100 : raw / 100;
    if (Number.isFinite(factor) && factor > 0) {
      const clamped = Math.round(Math.min(1.18, Math.max(0.82, factor)) * 100) / 100;
      const cue = clamped <= 0.94 ? "slower pace" : clamped >= 1.06 ? "faster pace" : undefined;
      return { ...(Math.abs(clamped - 1) >= 0.01 ? { speed: clamped } : {}), ...(cue ? { cue } : {}) };
    }
  }
  return {};
}

function prosodyCues(attrs: string): { readonly cues: string[]; readonly speed?: number } {
  const cues: string[] = [];
  const { speed, cue } = prosodyRate(attrOf(attrs, "rate"));
  if (cue) cues.push(cue);
  const pitch = attrOf(attrs, "pitch")?.toLowerCase();
  if (pitch) {
    if (pitch === "low" || pitch === "x-low" || pitch.startsWith("-")) cues.push("lower, deeper voice");
    else if (pitch === "high" || pitch === "x-high" || pitch.startsWith("+")) cues.push("higher pitch");
  }
  const volume = attrOf(attrs, "volume")?.toLowerCase();
  if (volume) {
    if (volume === "soft" || volume === "x-soft" || volume === "silent" || volume.startsWith("-")) cues.push("softer, hushed voice");
    else if (volume === "loud" || volume === "x-loud" || volume.startsWith("+")) cues.push("louder, projected voice");
  }
  return { cues, ...(speed !== undefined ? { speed } : {}) };
}

export interface SsmlParsed {
  readonly text: string;
  readonly directions: readonly string[];
  readonly speed?: number;
}

/** Parses SSML narration tags into spoken text, pause punctuation, acting cues and an optional tempo multiplier. */
export function parseSsmlNarration(input: string): SsmlParsed {
  if (!SSML_TAG_DETECT.test(input)) return { text: input, directions: [] };
  const directions: string[] = [];
  const speeds: number[] = [];
  const addCue = (cue: string) => {
    if (cue && !directions.includes(cue)) directions.push(cue);
  };
  let text = input
    // <sub alias="replacement">original</sub> -> replacement
    .replace(/<sub\b([^>]*)>([\s\S]*?)<\/sub>/gi, (_m, attrs: string, inner: string) => attrOf(attrs, "alias") ?? inner)
    // <phoneme ph="...">word</phoneme> and <say-as ...>word</say-as> -> inner text (normalisers handle numbers/dates)
    .replace(/<(?:phoneme|say-as)\b[^>]*>([\s\S]*?)<\/(?:phoneme|say-as)>/gi, "$1")
    // <break .../> or <break ...></break> -> pause punctuation + acting hint
    .replace(/<break\b([^>]*?)(?:\/>|><\/break>|>)/gi, (_m, attrs: string) => {
      const sec = breakSeconds(attrs);
      if (sec <= 0) return " ";
      if (sec >= 0.45) {
        addCue("dramatic pause");
        return " … ";
      }
      return ", ";
    });

  // Nested/paired <prosody> and <emphasis> tags (peeled inside-out up to 6 levels).
  for (let pass = 0; pass < 6 && /<(?:prosody|emphasis)\b/i.test(text); pass++) {
    text = text
      .replace(/<prosody\b([^>]*)>([\s\S]*?)<\/prosody>/gi, (_m, attrs: string, inner: string) => {
        const p = prosodyCues(attrs);
        for (const c of p.cues) addCue(c);
        if (p.speed !== undefined) speeds.push(p.speed);
        return ` ${inner} `;
      })
      .replace(/<emphasis\b([^>]*)>([\s\S]*?)<\/emphasis>/gi, (_m, attrs: string, inner: string) => {
        const level = attrOf(attrs, "level")?.toLowerCase() ?? "moderate";
        if (level === "reduced") addCue("understated delivery");
        else if (level !== "none") addCue("emphasized delivery");
        return ` ${inner} `;
      });
  }

  // Paragraph / sentence boundaries and outer <speak> or stray SSML tags.
  text = text
    .replace(/<\/(?:p|s)>/gi, " ")
    .replace(/<\/?(?:speak|prosody|emphasis|sub|say-as|phoneme|p|s)\b[^>]*>/gi, " ");

  const speed = speeds.length
    ? Math.round((speeds.reduce((a, b) => a + b, 0) / speeds.length) * 100) / 100
    : undefined;
  return { text, directions, ...(speed !== undefined && Math.abs(speed - 1) >= 0.01 ? { speed } : {}) };
}

export function splitDirections(text: string): { readonly speech: string; readonly directions: string[]; readonly speed?: number } {
  const ssml = parseSsmlNarration(text);
  const directions: string[] = [...ssml.directions];
  const speech = ssml.text
    .replace(/\(([^()]*)\)|\[([^[\]]*)\]/g, (_m, a: string | undefined, b: string | undefined) => {
      const d = (a ?? b ?? "").trim();
      if (d) directions.push(d);
      return " ";
    })
    .replace(/\s+([,.!?;:…])/g, "$1")
    .replace(/,\s*,+/g, ",")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.;:—…-]+/, "")
    .trim();
  return { speech, directions, ...(ssml.speed !== undefined ? { speed: ssml.speed } : {}) };
}
