import React, { createContext, useContext } from "react";
import type { V3CardBackdrop } from "../../../src/lib/v3/render/RenderPlanTypes";

/**
 * The ground an info card is drawn on when its category gives it one (owner, 3 Dec 2026, a wheat-price chart over an Ottoman
 * sultan's camp: "arkadaki resim de konuya uygun olması lazım, bu fotodaki gibi saçma bir şey olmasın"). Code-drawn, no image
 * files, opaque so the set behind is hidden, in the house palette (parchment, sepia, one red accent). Everything is a pure
 * function of the frame size and a fixed seed: Remotion renders frames in any order, in parallel.
 */

const SEPIA = "#2a1f14";
const PARCHMENT = "#f1e0b5";

/** The lettering and line colours a card uses on its ground: light lettering on the dark scene dim and the star field, dark ink on paper. */
export interface CardPalette {
  readonly light: boolean;
  /** Main lettering (white on the dark grounds, sepia ink on the paper ones). */
  readonly ink: string;
  /** Secondary lettering (parchment on the dark grounds, a lighter sepia on paper). */
  readonly soft: string;
  /** Strokes of axes, lines, arrows and rings (parchment on the dark grounds, dark sepia on paper). */
  readonly line: string;
  /** The halo under lettering that keeps it readable over lines. */
  readonly halo: string;
  /** The same halo, a little lighter, under the list and counter labels (as they were drawn before backdrops existed). */
  readonly haloSoft: string;
}

const DARK_PALETTE: CardPalette = { light: false, ink: "#ffffff", soft: PARCHMENT, line: PARCHMENT, halo: "rgba(10,8,14,0.85)", haloSoft: "rgba(10,8,14,0.8)" };
const PAPER_PALETTE: CardPalette = { light: true, ink: SEPIA, soft: "#5b4630", line: "#3a2c1c", halo: "rgba(248,242,226,0.92)", haloSoft: "rgba(248,242,226,0.92)" };

/** The palette of a backdrop: only the three paper grounds are light. */
export function cardPalette(backdrop: V3CardBackdrop | undefined): CardPalette {
  return backdrop === "paper" || backdrop === "notebook" || backdrop === "newsprint" ? PAPER_PALETTE : DARK_PALETTE;
}

const PaletteContext = createContext<CardPalette>(DARK_PALETTE);
export const CardPaletteProvider = PaletteContext.Provider;
/** The palette of the card being drawn (the dark one outside a provider, so a card with no backdrop looks as it always did). */
export const useCardPalette = (): CardPalette => useContext(PaletteContext);

/**
 * How much the scene's own dim hides the picture under an info card. The tulip Short (4 Dec 2026) dimmed it to 72 % at the
 * middle: the Short's persistent question, both characters and a name tag showed through the card ("muddy"). Both stops
 * stay at or over CARD_DIM_MIN_ALPHA, so lettering and figures behind a card are not readable; the smoke test reads
 * these numbers back out of the very gradient InfoCard draws.
 */
export const SCENE_DIM = { centre: 0.95, edge: 0.985 } as const;
/** No stop of the scene dim may be lighter than this (smoke-v3-render pins it). */
export const CARD_DIM_MIN_ALPHA = 0.93;

/** The scene dim's CSS gradient: dark, a little lighter at the middle, over the whole frame. */
export function sceneDimGround(): string {
  return `radial-gradient(ellipse at 50% 50%, rgba(11,9,18,${SCENE_DIM.centre}) 0%, rgba(5,4,10,${SCENE_DIM.edge}) 100%)`;
}

/** A seeded generator (mulberry32): the same ground every frame. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface GroundProps {
  readonly W: number;
  readonly H: number;
  readonly u: number;
}

/** A newspaper page: warm off-white, column rules, a masthead rule and the faint grey of set type. */
function Newsprint({ W, H, u }: GroundProps) {
  const rand = rng(1929);
  const left = W * 0.06;
  const right = W * 0.94;
  const columns = 5;
  const colW = (right - left) / columns;
  const lines: React.ReactElement[] = [];
  for (let c = 0; c < columns; c++) {
    let y = 108 * u;
    let k = 0;
    while (y < H - 70 * u) {
      // A paragraph ends short; a gap follows every few lines.
      const len = rand() < 0.16 ? 0.35 + rand() * 0.3 : 0.88 + rand() * 0.12;
      lines.push(<rect key={`t${c}-${k}`} x={left + c * colW + 14 * u} y={y} width={(colW - 28 * u) * len} height={6 * u} rx={3 * u} fill="rgba(52,40,28,0.075)" />);
      k++;
      y += 22 * u + (k % 9 === 0 ? 20 * u : 0);
    }
  }
  return (
    <>
      <defs>
        <radialGradient id="cb-news-shade" cx="50%" cy="50%" r="75%">
          <stop offset="0%" stopColor="#f1e9d4" />
          <stop offset="100%" stopColor="#e1d6bb" />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill="url(#cb-news-shade)" />
      {lines}
      {Array.from({ length: columns - 1 }, (_, i) => (
        <line key={`g${i}`} x1={left + (i + 1) * colW} y1={96 * u} x2={left + (i + 1) * colW} y2={H - 56 * u} stroke="rgba(52,40,28,0.2)" strokeWidth={2 * u} />
      ))}
      <line x1={left} y1={58 * u} x2={right} y2={58 * u} stroke="rgba(52,40,28,0.55)" strokeWidth={5 * u} />
      <line x1={left} y1={70 * u} x2={right} y2={70 * u} stroke="rgba(52,40,28,0.4)" strokeWidth={2 * u} />
      <line x1={left} y1={H - 44 * u} x2={right} y2={H - 44 * u} stroke="rgba(52,40,28,0.4)" strokeWidth={2 * u} />
    </>
  );
}

/** A parchment sheet like the existing chapter cards: warm centre, darker edges, a double border, faint fibres. */
function Paper({ W, H, u }: GroundProps) {
  const rand = rng(1066);
  const fibres = Array.from({ length: 110 }, (_, i) => {
    const x = rand() * W;
    const y = rand() * H;
    const len = (24 + rand() * 70) * u;
    const bend = (rand() - 0.5) * 22 * u;
    return <path key={i} d={`M${x} ${y} q${len / 2} ${bend} ${len} ${(rand() - 0.5) * 8 * u}`} fill="none" stroke="rgba(110,80,40,0.08)" strokeWidth={1.6 * u} strokeLinecap="round" />;
  });
  return (
    <>
      <defs>
        <radialGradient id="cb-paper-shade" cx="50%" cy="48%" r="78%">
          <stop offset="0%" stopColor="#f5e8c4" />
          <stop offset="70%" stopColor="#e8d4a2" />
          <stop offset="100%" stopColor="#d3b87d" />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill="url(#cb-paper-shade)" />
      {fibres}
      <rect x={34 * u} y={34 * u} width={W - 68 * u} height={H - 68 * u} rx={10 * u} fill="none" stroke="rgba(42,31,20,0.45)" strokeWidth={4 * u} />
      <rect x={46 * u} y={46 * u} width={W - 92 * u} height={H - 92 * u} rx={6 * u} fill="none" stroke="rgba(42,31,20,0.25)" strokeWidth={2 * u} />
    </>
  );
}

/** A squared notebook page: pale paper, blue grid, a red margin line and binding holes. */
function Notebook({ W, H, u }: GroundProps) {
  const step = 44 * u;
  const cols = Math.ceil(W / step);
  const rows = Math.ceil(H / step);
  const margin = W * 0.085;
  const holes = Math.max(3, Math.round(H / (150 * u)));
  return (
    <>
      <rect width={W} height={H} fill="#f6f3e8" />
      {Array.from({ length: cols + 1 }, (_, i) => (
        <line key={`v${i}`} x1={i * step} y1={0} x2={i * step} y2={H} stroke="rgba(86,128,176,0.26)" strokeWidth={1.6 * u} />
      ))}
      {Array.from({ length: rows + 1 }, (_, i) => (
        <line key={`h${i}`} x1={0} y1={i * step} x2={W} y2={i * step} stroke="rgba(86,128,176,0.26)" strokeWidth={1.6 * u} />
      ))}
      <line x1={margin} y1={0} x2={margin} y2={H} stroke="rgba(190,60,70,0.5)" strokeWidth={3 * u} />
      {Array.from({ length: holes }, (_, i) => (
        <circle key={`o${i}`} cx={margin * 0.42} cy={((i + 0.5) / holes) * H} r={13 * u} fill="#e3dfce" stroke="rgba(120,110,90,0.55)" strokeWidth={2.5 * u} />
      ))}
    </>
  );
}

/** A night sky: deep navy, a faint glow, small seeded stars and a few with a glint. */
function Stars({ W, H, u }: GroundProps) {
  const rand = rng(1969);
  const stars = Array.from({ length: 190 }, (_, i) => {
    const x = rand() * W;
    const y = rand() * H;
    const r = (0.7 + rand() * rand() * 2.2) * u;
    return <circle key={i} cx={x} cy={y} r={r} fill="#ffffff" opacity={0.3 + rand() * 0.7} />;
  });
  const glints = Array.from({ length: 9 }, (_, i) => {
    const x = rand() * W;
    const y = rand() * H;
    const g = (7 + rand() * 8) * u;
    return (
      <g key={`g${i}`} stroke="#dbe6ff" strokeWidth={1.6 * u} strokeLinecap="round" opacity={0.75}>
        <line x1={x - g} y1={y} x2={x + g} y2={y} />
        <line x1={x} y1={y - g} x2={x} y2={y + g} />
      </g>
    );
  });
  return (
    <>
      <defs>
        <linearGradient id="cb-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#050a1c" />
          <stop offset="100%" stopColor="#0f1a3e" />
        </linearGradient>
        <radialGradient id="cb-glow" cx="72%" cy="30%" r="55%">
          <stop offset="0%" stopColor="rgba(92,120,210,0.28)" />
          <stop offset="100%" stopColor="rgba(92,120,210,0)" />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill="url(#cb-sky)" />
      <rect width={W} height={H} fill="url(#cb-glow)" />
      {stars}
      {glints}
    </>
  );
}

/** The full-frame ground of a card; nothing for the scene itself (the card's own dim then stays as it always was). */
export function CardBackdropView({ backdrop, W, H, opacity }: { backdrop: V3CardBackdrop | undefined; W: number; H: number; opacity: number }) {
  if (!backdrop || backdrop === "scene") return null;
  const u = Math.min(W, H) / 1080;
  return (
    <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0, opacity }}>
      {backdrop === "newsprint" ? <Newsprint W={W} H={H} u={u} /> : null}
      {backdrop === "paper" ? <Paper W={W} H={H} u={u} /> : null}
      {backdrop === "notebook" ? <Notebook W={W} H={H} u={u} /> : null}
      {backdrop === "stars" ? <Stars W={W} H={H} u={u} /> : null}
    </svg>
  );
}
