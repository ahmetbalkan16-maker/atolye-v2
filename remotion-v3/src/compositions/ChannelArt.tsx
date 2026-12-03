import React, { useMemo } from "react";
import { AbsoluteFill } from "remotion";
import type { V3Accessory } from "../../../src/lib/v3/render/RenderPlanTypes";
import { Character } from "../character/Character";
import { HairBack, HairTop, Head } from "../character/Face";
import type { PerformerState } from "../character/motion";
import { INK, seededRandom } from "../character/rig";
import { CHANNEL_CAST, codeAccessories, CROWN_MARKUP } from "../scene/channelArtCast";
import { BAND, BANNER_H, BANNER_W, bannerLayout, type Doodle, type DoodleKind, doodlePlan, ICON_SIZE, SCHEDULE_LINE, TAGLINE_LINES, TITLE_LINES } from "../scene/channelArtLayout";
import { BUBBLE_FONT } from "../scene/fonts";

/**
 * Channel art for Crowns & Doodles (owner, 3 Dec 2026): the YouTube banner (2560x1440) and the profile picture (800x800),
 * drawn with our own puppets and house palette. Still compositions: the script `scripts/v3/kanal-gorselleri.ts` renders
 * each as one PNG. Props carry the costume-pack accessories (read from disk by the script); the hats and props that no pack
 * has are drawn in code (`scene/channelArtCast.ts`).
 */
export interface ChannelArtProps {
  readonly accessories: readonly V3Accessory[];
  [key: string]: unknown;
}

const NAVY = "#0d1b30";
const NAVY_LIGHT = "#1c2b4d";
const PARCHMENT = "#f1e0b5";
const SEPIA = "#2a1f14";
const BROWN = "#6b4a24";
const RED = "#b8283a";
const TITLE_FONT = "Georgia, 'Palatino Linotype', serif";
const LABEL_FONT = "'Segoe UI Black', 'Arial Black', 'Segoe UI', sans-serif";

/** One doodle in a 100x100 box centred on the origin, outline only (the parent sets stroke, width and opacity). */
function DoodleShape({ kind }: { kind: DoodleKind }) {
  switch (kind) {
    case "crown":
      return (
        <g>
          <path d="M-34 22 L-40 -26 L-18 -4 L0 -34 L18 -4 L40 -26 L34 22 Z" />
          <path d="M-35 32 L35 32" />
          <circle cx="-40" cy="-32" r="4" />
          <circle cx="0" cy="-40" r="4" />
          <circle cx="40" cy="-32" r="4" />
        </g>
      );
    case "map":
      return (
        <g>
          <path d="M-44 -28 L-16 -36 L16 -28 L44 -36 L44 28 L16 36 L-16 28 L-44 36 Z" />
          <path d="M-16 -36 L-16 28 M16 -28 L16 36" />
          <path d="M-34 12 C-22 -12 -2 14 22 -10" strokeDasharray="6 7" />
          <path d="M20 -20 L32 -8 M32 -20 L20 -8" />
        </g>
      );
    case "chart":
      return (
        <g>
          <rect x="-42" y="-34" width="84" height="68" rx="6" />
          <path d="M-30 -22 L-30 22 L32 22" />
          <path d="M-26 -16 L-12 -4 L-2 -12 L14 8 L26 14" />
          <path d="M26 14 L16 14 M26 14 L24 4" />
        </g>
      );
    case "rocket":
      return (
        <g>
          <path d="M0 -46 C18 -30 20 4 12 24 L-12 24 C-20 4 -18 -30 0 -46 Z" />
          <circle cx="0" cy="-10" r="7" />
          <path d="M-12 8 L-28 30 L-12 24 M12 8 L28 30 L12 24" />
          <path d="M-6 30 Q0 50 6 30" />
        </g>
      );
    case "flask":
      return (
        <g>
          <path d="M-10 -42 L-10 -14 L-34 28 Q-38 40 -26 40 L26 40 Q38 40 34 28 L10 -14 L10 -42 M-16 -42 L16 -42" />
          <circle cx="-4" cy="16" r="5" />
          <circle cx="12" cy="6" r="3.5" />
        </g>
      );
    case "coin":
      return (
        <g>
          <circle cx="0" cy="0" r="32" />
          <circle cx="0" cy="0" r="22" />
          <path d="M-8 -12 L-8 12 M0 -14 L0 14 M8 -12 L8 12" />
        </g>
      );
    case "arrow":
      return (
        <g>
          <path d="M-46 22 C-24 -34 6 34 40 -14" />
          <path d="M40 -14 L20 -14 M40 -14 L34 6" />
        </g>
      );
    case "tophat":
      return (
        <g>
          <path d="M-24 20 L-24 -28 Q0 -36 24 -28 L24 20" />
          <ellipse cx="0" cy="22" rx="44" ry="9" />
          <path d="M-24 -4 Q0 4 24 -4" />
        </g>
      );
    case "planet":
      return (
        <g>
          <circle cx="0" cy="0" r="22" />
          <ellipse cx="0" cy="0" rx="46" ry="12" transform="rotate(-18)" />
          <path d="M-10 -10 Q0 -16 10 -10" />
        </g>
      );
    case "star":
      return <path d="M0 -34 L9 -11 L34 -10 L14 6 L21 30 L0 16 L-21 30 L-14 6 L-34 -10 L-9 -11 Z" />;
    case "castle":
      return (
        <g>
          <path d="M-34 30 L-34 -12 L-40 -12 L-40 -30 L-28 -30 L-28 -22 L-18 -22 L-18 -30 L-6 -30 L-6 -12 L6 -12 L6 -30 L18 -30 L18 -22 L28 -22 L28 -30 L40 -30 L40 -12 L34 -12 L34 30 Z" />
          <path d="M-8 30 L-8 8 Q0 -2 8 8 L8 30" />
        </g>
      );
    case "scroll":
      return (
        <g>
          <path d="M-34 -28 L34 -28 L34 24 L-34 24 Z" />
          <path d="M-40 -34 Q-44 -28 -34 -28 M40 -34 Q44 -28 34 -28 M-40 30 Q-44 24 -34 24 M40 30 Q44 24 34 24" />
          <path d="M-20 -14 L20 -14 M-20 -2 L20 -2 M-20 10 L8 10" />
        </g>
      );
  }
}

/** A wobbly band edge: the same seeded noise on every render. */
function bandPath(): string {
  const rand = seededRandom("band-edge");
  const step = 64;
  const top: string[] = [];
  const bottom: string[] = [];
  for (let x = -40; x <= BANNER_W + 40; x += step) {
    top.push(`${x} ${BAND.top + (rand() - 0.5) * 16}`);
    bottom.push(`${x} ${BAND.bottom + (rand() - 0.5) * 16}`);
  }
  const line = (pts: string[]) => pts.map((p, i) => `${i ? "L" : "M"}${p}`).join(" ");
  return `${line(top)} L${bottom[bottom.length - 1]} ${line(bottom.reverse()).replace(/^M/, "L")} Z`;
}

function Doodles({ plan }: { plan: readonly Doodle[] }) {
  return (
    <g>
      {plan.map((d, i) => (
        <g key={i} transform={`translate(${d.x} ${d.y}) rotate(${d.rotate}) scale(${d.scale})`} fill="none" stroke={d.ground === "parchment" ? BROWN : PARCHMENT} strokeOpacity={d.ground === "parchment" ? 0.26 : 0.2} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
          <DoodleShape kind={d.kind} />
        </g>
      ))}
    </g>
  );
}

/** A small spark: four pen strokes round a point. */
function Sparkle({ x, y, size, color = "#fff6dc", opacity = 1 }: { x: number; y: number; size: number; color?: string; opacity?: number }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={color} strokeWidth={size * 0.16} strokeLinecap="round" opacity={opacity}>
      <path d={`M0 ${-size} L0 ${size} M${-size} 0 L${size} 0`} />
      <path d={`M${-size * 0.5} ${-size * 0.5} L${size * 0.5} ${size * 0.5} M${size * 0.5} ${-size * 0.5} L${-size * 0.5} ${size * 0.5}`} strokeWidth={size * 0.1} />
    </g>
  );
}

/** The politician's lectern: wood, a gold band and a microphone; drawn over the character's legs. Character units. */
function Podium() {
  return (
    <g transform="translate(36 0)">
      <path d="M-96 -226 L96 -226 L82 0 L-82 0 Z" fill="#8a5a2b" stroke={INK} strokeWidth={6} strokeLinejoin="round" />
      <path d="M-96 -226 L96 -226 L100 -206 L-100 -206 Z" fill="#a8723a" stroke={INK} strokeWidth={6} strokeLinejoin="round" />
      <path d="M-60 -170 L60 -170 L54 -40 L-54 -40 Z" fill="#6b4523" stroke={INK} strokeWidth={4.5} strokeLinejoin="round" />
      <path d="M-60 -150 L60 -150 M-58 -62 L58 -62" stroke="#e1ad3e" strokeWidth={7} strokeLinecap="round" />
      <path d="M-30 -130 L-30 -84 M0 -130 L0 -84 M30 -130 L30 -84" stroke="#4a3018" strokeWidth={5} strokeLinecap="round" />
      <path d="M20 -226 Q26 -280 8 -312" fill="none" stroke={INK} strokeWidth={8} strokeLinecap="round" />
      <ellipse cx="4" cy="-320" rx="17" ry="20" fill="#3b3644" stroke={INK} strokeWidth={5} />
      <path d="M-6 -330 L-6 -310 M2 -332 L2 -308 M10 -330 L10 -310" stroke="#8a8a96" strokeWidth={3} strokeLinecap="round" />
    </g>
  );
}

/** A little stack of coins at the banker's feet. Character units. */
function CoinStacks() {
  const stack = (x: number, n: number) => (
    <g transform={`translate(${x} 0)`}>
      {Array.from({ length: n }, (_, i) => (
        <g key={i}>
          <ellipse cx="0" cy={-12 - i * 17} rx="30" ry="10" fill="#e1ad3e" stroke={INK} strokeWidth={4.5} />
          <path d={`M-30 ${-12 - i * 17} L-30 ${-2 - i * 17} A30 10 0 0 0 30 ${-2 - i * 17} L30 ${-12 - i * 17}`} fill="#b9842a" stroke={INK} strokeWidth={4.5} strokeLinejoin="round" />
        </g>
      ))}
    </g>
  );
  return (
    <g transform="translate(-128 0)">
      {stack(0, 5)}
      {stack(-52, 3)}
    </g>
  );
}

const stateOf = (p: (typeof CHANNEL_CAST)[number], facing: "left" | "right"): PerformerState => ({
  visible: true,
  x: 0,
  facing,
  mirror: facing === "right" ? 1 : -1,
  pose: p.pose,
  emotion: p.emotion,
  brows: { from: p.emotion, to: p.emotion, mix: 1 },
  viseme: p.viseme,
  eyesClosed: 0,
  effects: [],
  seated: false,
});

function useAccessoryIndex(packAccessories: readonly V3Accessory[]): ReadonlyMap<string, V3Accessory> {
  return useMemo(() => new Map([...packAccessories, ...codeAccessories()].map((a) => [a.id, a])), [packAccessories]);
}

/** Title lettering: a hard red shadow, a cream outline and navy letters, like the videos' cover text. */
function TitleText({ x, y, size, children }: { x: number; y: number; size: number; children: string }) {
  const common = { x, y, textAnchor: "middle" as const, fontFamily: TITLE_FONT, fontStyle: "italic", fontWeight: 700, fontSize: size, strokeLinejoin: "round" as const };
  return (
    <g>
      <text {...common} transform="translate(7 8)" fill={RED} stroke={SEPIA} strokeWidth={size * 0.16} paintOrder="stroke fill">
        {children}
      </text>
      <text {...common} fill="#1c2b4d" stroke="#fff6dc" strokeWidth={size * 0.12} paintOrder="stroke fill">
        {children}
      </text>
    </g>
  );
}

export const ChannelBanner: React.FC<ChannelArtProps> = ({ accessories }) => {
  const index = useAccessoryIndex(accessories);
  const layout = useMemo(() => bannerLayout(), []);
  const doodles = useMemo(() => doodlePlan(), []);
  const band = useMemo(() => bandPath(), []);
  const cx = layout.title.x + layout.title.w / 2;
  const stars = useMemo(() => {
    const rand = seededRandom("night-stars");
    return Array.from({ length: 46 }, () => ({ x: rand() * BANNER_W, y: rand() < 0.5 ? rand() * (BAND.top - 30) : BAND.bottom + 30 + rand() * (BANNER_H - BAND.bottom - 30), r: 2 + rand() * 4, o: 0.25 + rand() * 0.5 }));
  }, []);
  return (
    <AbsoluteFill style={{ backgroundColor: NAVY }}>
      <svg width={BANNER_W} height={BANNER_H} viewBox={`0 0 ${BANNER_W} ${BANNER_H}`} style={{ position: "absolute", left: 0, top: 0 }}>
        <defs>
          <radialGradient id="night" cx="50%" cy="50%" r="75%">
            <stop offset="0%" stopColor={NAVY_LIGHT} />
            <stop offset="100%" stopColor={NAVY} />
          </radialGradient>
          <linearGradient id="paper" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e9d3a2" />
            <stop offset="50%" stopColor="#f6e8c4" />
            <stop offset="100%" stopColor="#dcc08a" />
          </linearGradient>
          <radialGradient id="age" cx="50%" cy="50%" r="75%">
            <stop offset="55%" stopColor="#8a5a2b" stopOpacity={0} />
            <stop offset="100%" stopColor="#8a5a2b" stopOpacity={0.4} />
          </radialGradient>
          <filter id="band-shadow" x="-5%" y="-20%" width="110%" height="140%">
            <feGaussianBlur stdDeviation="14" />
          </filter>
        </defs>
        <rect width={BANNER_W} height={BANNER_H} fill="url(#night)" />
        {stars.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} fill={PARCHMENT} opacity={s.o} />
        ))}
        <Doodles plan={doodles.filter((d) => d.ground === "night")} />
        {/* The parchment band that carries the cast. */}
        <path d={band} transform="translate(0 14)" fill="#05080f" opacity={0.55} filter="url(#band-shadow)" />
        <path d={band} fill="url(#paper)" stroke={BROWN} strokeWidth={5} strokeLinejoin="round" />
        <path d={band} fill="url(#age)" />
        <Doodles plan={doodles.filter((d) => d.ground === "parchment")} />
        {/* Dotted routes across the sheet outside the safe area: the same pen line as our maps, an X on one end. */}
        <path d={`M 110 ${BAND.bottom - 50} C 220 ${BAND.bottom - 120} 300 ${BAND.top + 150} 430 ${BAND.top + 96}`} fill="none" stroke={RED} strokeOpacity={0.4} strokeWidth={6} strokeLinecap="round" strokeDasharray="2 16" />
        <path d={`M414 ${BAND.top + 80} l32 32 m0 -32 l-32 32`} stroke={RED} strokeOpacity={0.5} strokeWidth={7} strokeLinecap="round" />
        <path d={`M 2450 ${BAND.top + 70} C 2340 ${BAND.top + 130} 2260 ${BAND.bottom - 150} 2130 ${BAND.bottom - 90}`} fill="none" stroke={RED} strokeOpacity={0.4} strokeWidth={6} strokeLinecap="round" strokeDasharray="2 16" />
        <path d={`M2130 ${BAND.bottom - 90} l22 -4 m-22 4 l8 -20`} stroke={RED} strokeOpacity={0.5} strokeWidth={7} strokeLinecap="round" />

        {/* The cast, three looking right and three looking left, at the title between them. */}
        {layout.slots.map((slot) => {
          const performer = CHANNEL_CAST.find((p) => p.category === slot.category)!;
          const dir = slot.facing === "right" ? 1 : -1;
          return (
            <g key={slot.category} transform={`translate(${slot.x} ${slot.y}) scale(${slot.scale * dir} ${slot.scale})`}>
              {slot.category === "economy" ? <CoinStacks /> : null}
              <Character member={performer.member} state={stateOf(performer, slot.facing)} accessories={index} cheap />
              {slot.category === "politics" ? <Podium /> : null}
            </g>
          );
        })}

        {/* A little crown doodle floating over the king, and a few sparks. */}
        {(() => {
          const king = layout.slots[0]!;
          return (
            <g transform={`translate(${king.x - 96} ${king.box.y + 46}) rotate(-16) scale(0.24)`}>
              <g transform="translate(0 110)" dangerouslySetInnerHTML={{ __html: CROWN_MARKUP }} />
            </g>
          );
        })()}
        <Sparkle x={layout.slots[0]!.x - 52} y={layout.slots[0]!.box.y + 14} size={13} />
        <Sparkle x={layout.slots[5]!.x - 118} y={layout.slots[5]!.box.y + 36} size={13} />
        <Sparkle x={layout.slots[3]!.x + 40} y={layout.slots[3]!.box.y + 18} size={11} />

        {/* Title, promise and schedule. */}
        <TitleText x={cx} y={layout.title.y + 88} size={104}>
          {TITLE_LINES[0]}
        </TitleText>
        <TitleText x={cx} y={layout.title.y + 190} size={104}>
          {TITLE_LINES[1]}
        </TitleText>
        {TAGLINE_LINES.map((line, i) => (
          <text key={line} x={cx} y={layout.tagline.y + 28 + i * 40} textAnchor="middle" fontFamily={BUBBLE_FONT} fontWeight={700} fontSize={34} fill={SEPIA}>
            {line}
          </text>
        ))}
        <g>
          <rect x={layout.schedule.x + 4} y={layout.schedule.y + 4} width={layout.schedule.w} height={layout.schedule.h} rx={layout.schedule.h / 2} fill={SEPIA} opacity={0.85} />
          <rect x={layout.schedule.x} y={layout.schedule.y} width={layout.schedule.w} height={layout.schedule.h} rx={layout.schedule.h / 2} fill={RED} stroke={INK} strokeWidth={5} />
          <text x={cx} y={layout.schedule.y + layout.schedule.h / 2 + 10} textAnchor="middle" fontFamily={LABEL_FONT} fontWeight={900} fontSize={27} fill="#fff6dc" stroke={INK} strokeWidth={4} paintOrder="stroke fill" strokeLinejoin="round">
            {SCHEDULE_LINE}
          </text>
        </g>
      </svg>
    </AbsoluteFill>
  );
};

/** The profile picture: the crowned king's face on a navy disc, thick lines so it reads at 98 px. */
export const ChannelIcon: React.FC<ChannelArtProps> = ({ accessories }) => {
  const king = CHANNEL_CAST[0]!;
  const index = useAccessoryIndex(accessories);
  const c = king.member.costume;
  const beard = index.get(`${c.pack}/${c.beard}`);
  const S = ICON_SIZE;
  const headScale = 1.8;
  return (
    <AbsoluteFill style={{ backgroundColor: NAVY }}>
      <svg width={S} height={S} viewBox={`0 0 ${S} ${S}`} style={{ position: "absolute", left: 0, top: 0 }}>
        <defs>
          <radialGradient id="icon-night" cx="50%" cy="42%" r="70%">
            <stop offset="0%" stopColor="#2c4274" />
            <stop offset="100%" stopColor={NAVY} />
          </radialGradient>
          <clipPath id="icon-disc">
            <circle cx={S / 2} cy={S / 2} r={S / 2} />
          </clipPath>
        </defs>
        <g clipPath="url(#icon-disc)">
          <rect width={S} height={S} fill="url(#icon-night)" />
          <g stroke={PARCHMENT} strokeOpacity={0.16} fill="none" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round">
            <g transform="translate(110 190) rotate(-14) scale(1.5)">
              <DoodleShape kind="star" />
            </g>
            <g transform="translate(690 230) rotate(12) scale(1.4)">
              <DoodleShape kind="planet" />
            </g>
            <g transform="translate(90 640) rotate(10) scale(1.5)">
              <DoodleShape kind="coin" />
            </g>
          </g>
          {/* Shoulders: red cape and an ermine collar, cut by the disc. */}
          <path d={`M60 ${S} C70 700 200 668 400 668 C600 668 730 700 740 ${S} Z`} fill="#b8283a" stroke={INK} strokeWidth={14} strokeLinejoin="round" />
          <path d={`M170 ${S} C190 760 280 722 400 722 C520 722 610 760 630 ${S} Z`} fill="#7a1f2b" />
          <path d="M150 700 C220 640 580 640 650 700 C640 760 560 774 400 774 C240 774 160 760 150 700 Z" fill="#fffdf6" stroke={INK} strokeWidth={13} strokeLinejoin="round" />
          {[210, 290, 370, 450, 530, 600].map((x, i) => (
            <path key={x} d={`M${x} ${724 + (i % 2) * 24} l0 18`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
          ))}
          {/* The face. */}
          <g transform={`translate(${S / 2 - 8} 478) scale(${headScale})`}>
            {king.member.costume.hair ? <HairBack hair={king.member.costume.hair} /> : null}
            <Head emotion="mutlu" viseme="X" eyesClosed={0} {...(beard ? { beard: beard.markup } : {})} />
            {king.member.costume.hair ? <HairTop hair={king.member.costume.hair} /> : null}
            <g dangerouslySetInnerHTML={{ __html: CROWN_MARKUP }} />
          </g>
          <Sparkle x={612} y={190} size={30} />
          <Sparkle x={668} y={262} size={16} opacity={0.8} />
        </g>
        <circle cx={S / 2} cy={S / 2} r={S / 2 - 9} fill="none" stroke="#e1ad3e" strokeWidth={14} />
        <circle cx={S / 2} cy={S / 2} r={S / 2 - 22} fill="none" stroke={INK} strokeWidth={4} opacity={0.5} />
      </svg>
    </AbsoluteFill>
  );
};
