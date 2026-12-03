import React from "react";
import { Easing, interpolate } from "remotion";
import type { V3InfoCard } from "../../../src/lib/v3/render/RenderPlanTypes";
import { useCardPalette } from "./CardBackdrop";
import { chartPlan, fitLabel, formatChartValue, orbitPlan, pointAlong, scalePlan, wobblyPath } from "./cardLayout";
import { yer } from "./LayoutProbe";

/**
 * The category info cards (plan 13, owner decisions 30 Nov 2026): `chart` (a line or bars: economy prices, inflation),
 * `scale` (proportional circles: space distances and sizes, micro against macro) and `orbit` (a drawn orbit or transfer
 * arc). Same house style as the other cards in InfoCard.tsx: parchment strokes with a sepia outline, white lettering on a
 * dark halo, a red accent, pen strokes that wobble a little (a seeded wobble, never per frame). Every card's enter
 * animation is at most ENTER_S; what moves afterwards (the craft on its path) is a pure function of the frame.
 */

const TEXT_FONT = "'Bahnschrift', 'Segoe UI', sans-serif";
const PARCHMENT = "#f1e0b5";
const SEPIA = "#2a1f14";
const RED = "#b8283a";
const BLUE = "#3f6fb5";
/** The longest any of these cards takes to come in (the brief: enter animation at most 0.6 s). */
export const ENTER_S = 0.6;

/** 0..1 progress of an enter animation that starts `delayS` after the card and takes `lengthS`; ends by ENTER_S. */
function enter(frame: number, card: V3InfoCard, fps: number, delayS: number, lengthS: number): number {
  const from = card.start + Math.round(fps * delayS);
  return interpolate(frame, [from, from + Math.max(1, Math.round(fps * lengthS))], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
}

interface CardProps {
  readonly card: V3InfoCard;
  readonly frame: number;
  readonly fps: number;
  readonly W: number;
  readonly H: number;
}

/** Lettering on a halo (the other cards' text): light on dark over the scene, ink on a light halo over a paper ground. */
function Text({ x, y, size, weight = 700, anchor = "middle", fill = "#ffffff", children, u, probe = true }: { x: number; y: number; size: number; weight?: number; anchor?: "start" | "middle" | "end"; fill?: string; children: string; u: number; probe?: boolean }) {
  const pal = useCardPalette();
  // On a paper ground the light lettering turns to ink: the secondary parchment to the lighter ink, every other fill to the main one.
  const ink = pal.light ? (fill === PARCHMENT ? pal.soft : pal.ink) : fill;
  return (
    <text {...(probe ? yer("kart", children) : {})} x={x} y={y} textAnchor={anchor} style={{ font: `${weight} ${size * u}px ${TEXT_FONT}`, fontStretch: "condensed", fontVariantNumeric: "tabular-nums" }} fill={ink} stroke={pal.halo} strokeWidth={size * u * 0.12} paintOrder="stroke fill">
      {children}
    </text>
  );
}

/**
 * A value's lettering beside its mark, off the line: above a peak or a bar, below a valley, up and to the left of a rising
 * stretch, up and to the right of a falling one (so the label never sits on the stroke that runs through its point).
 */
function ValueLabel({ mark, prev, next, style, unit, u }: { mark: { x: number; y: number; value: number }; prev: { value: number } | undefined; next: { value: number } | undefined; style: "line" | "bar"; unit: string | undefined; u: number }) {
  const text = formatChartValue(mark.value, unit);
  const v = mark.value;
  if (style === "bar") return <Text x={mark.x} y={mark.y + (v < 0 ? 48 : -22) * u} size={32} weight={800} u={u}>{text}</Text>;
  const above = (prev === undefined || v >= prev.value) && (next === undefined || v >= next.value);
  const valley = prev !== undefined && next !== undefined && v < prev.value && v < next.value;
  if (above) return <Text x={mark.x} y={mark.y - 24 * u} size={32} weight={800} u={u}>{text}</Text>;
  if (valley) return <Text x={mark.x} y={mark.y + 52 * u} size={32} weight={800} u={u}>{text}</Text>;
  const rising = prev !== undefined && prev.value < v;
  return (
    <Text x={mark.x + (rising ? -18 : 18) * u} y={mark.y - 22 * u} size={32} weight={800} anchor={rising ? "end" : "start"} u={u}>
      {text}
    </Text>
  );
}

/** A series as a hand-drawn line or bars with a few round ticks, the unit on the values, the source note under it. */
export function ChartCard({ card, frame, fps, W, H }: CardProps) {
  const pal = useCardPalette();
  const points = card.points ?? [];
  if (points.length < 2) return null;
  const u = Math.min(W, H) / 1080;
  const style = card.chartStyle ?? "line";
  const box = { x: W * 0.14, y: 280 * u, w: W * 0.74, h: Math.min(H * 0.5, 520 * u) };
  const plan = chartPlan(points, style, box);
  const label = Math.min(30, Math.max(20, (box.w / points.length / u) * 0.28));
  const slot = box.w / points.length;
  const seed = points.length * 7 + Math.round(points[0]!.value);
  const axisIn = enter(frame, card, fps, 0, 0.3);
  const line = plan.marks.map((m) => ({ x: m.x, y: m.y }));
  const drawn = enter(frame, card, fps, 0.1, ENTER_S - 0.1);
  return (
    <g>
      <g opacity={axisIn}>
        {plan.ticks.map((t, i) => (
          <g key={i}>
            <path d={wobblyPath([{ x: box.x, y: t.y }, { x: box.x + box.w, y: t.y }], seed + i, 1.2 * u)} fill="none" stroke={pal.line} strokeOpacity={pal.light ? 0.3 : 0.28} strokeWidth={2 * u} strokeDasharray={`${10 * u} ${9 * u}`} />
            <Text x={box.x - 16 * u} y={t.y + 8 * u} size={24} weight={600} anchor="end" fill={PARCHMENT} u={u} probe={false}>
              {formatChartValue(t.value)}
            </Text>
          </g>
        ))}
        <path d={wobblyPath([{ x: box.x, y: box.y }, { x: box.x, y: plan.floorY }, { x: box.x + box.w, y: plan.floorY }], seed + 40, 1.4 * u)} fill="none" stroke={pal.line} strokeWidth={5 * u} strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {style === "bar"
        ? plan.marks.map((m, i) => {
            const t = enter(frame, card, fps, (i / Math.max(1, points.length - 1)) * 0.25, 0.35);
            const top = m.baseY + (m.y - m.baseY) * t;
            const y = Math.min(top, m.baseY);
            const h = Math.max(2 * u, Math.abs(top - m.baseY));
            const fill = m.value < 0 ? RED : i === plan.marks.length - 1 ? RED : BLUE;
            return <rect key={i} x={m.barX} y={y} width={m.barW} height={h} rx={6 * u} fill={fill} stroke={SEPIA} strokeWidth={4 * u} />;
          })
        : (
          <g>
            <path d={wobblyPath(line, seed, 1.1 * u)} fill="none" stroke={pal.line} strokeWidth={7 * u} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - drawn} />
            {plan.marks.map((m, i) => {
              const reached = drawn >= i / Math.max(1, points.length - 1) - 1e-6;
              return reached ? <circle key={i} cx={m.x} cy={m.y} r={11 * u} fill={i === plan.marks.length - 1 ? RED : pal.light ? pal.line : PARCHMENT} stroke={SEPIA} strokeWidth={4 * u} /> : null;
            })}
          </g>
        )}
      {plan.marks.map((m, i) => (
        <g key={`l${i}`} opacity={enter(frame, card, fps, 0.25, 0.35)}>
          <Text x={m.x} y={plan.floorY + 38 * u} size={label} weight={600} fill={PARCHMENT} u={u}>
            {fitLabel(m.label, slot - 6 * u, label * u)}
          </Text>
          {plan.lettered.includes(i) ? <ValueLabel mark={m} prev={plan.marks[i - 1]} next={plan.marks[i + 1]} style={style} unit={card.unit} u={u} /> : null}
        </g>
      ))}
      {card.source ? (
        <g opacity={enter(frame, card, fps, 0.3, 0.3)}>
          <Text x={box.x} y={plan.floorY + 96 * u} size={24} weight={500} anchor="start" fill={PARCHMENT} u={u}>
            {`Source: ${card.source}`}
          </Text>
        </g>
      ) : null}
    </g>
  );
}

/** 2–4 circles on one baseline in proportion to their sizes (log scale for a huge ratio, said on the card), each with its size under its name. */
export function ScaleCard({ card, frame, fps, W, H }: CardProps) {
  const items = card.scaleItems ?? [];
  if (items.length < 2) return null;
  const u = Math.min(W, H) / 1080;
  const plan = scalePlan(items, { x: W * 0.08, y: 270 * u, w: W * 0.84, h: Math.min(H * 0.4, 440 * u) }, 22 * u);
  return (
    <g>
      {plan.marks.map((m, i) => {
        const t = enter(frame, card, fps, i * 0.1, 0.4);
        const fill = [BLUE, RED, "#6b8f3a", "#c98a2b"][i % 4]!;
        const name = fitLabel(m.label, Math.max(m.r * 2, W * 0.16), 34 * u);
        return (
          <g key={i} opacity={Math.min(1, t * 1.6)}>
            <g transform={`translate(${m.cx} ${m.cy}) scale(${0.3 + 0.7 * t})`}>
              <circle r={m.r} fill={fill} fillOpacity={0.85} stroke={SEPIA} strokeWidth={5 * u} />
              <path d={wobblyPath(Array.from({ length: 25 }, (_, k) => ({ x: Math.cos((k / 24) * Math.PI * 2) * (m.r - 8 * u), y: Math.sin((k / 24) * Math.PI * 2) * (m.r - 8 * u) })), i + 3, 1.3 * u)} fill="none" stroke={PARCHMENT} strokeOpacity={0.55} strokeWidth={2.5 * u} />
              <ellipse cx={-m.r * 0.3} cy={-m.r * 0.38} rx={m.r * 0.36} ry={m.r * 0.2} fill="#ffffff" opacity={0.16} />
            </g>
            <Text x={m.cx} y={m.cy + m.r + 46 * u} size={34} weight={800} u={u}>
              {name}
            </Text>
            <Text x={m.cx} y={m.cy + m.r + 88 * u} size={30} weight={600} fill={PARCHMENT} u={u}>
              {m.text}
            </Text>
          </g>
        );
      })}
      {plan.log ? (
        <g opacity={enter(frame, card, fps, 0.3, 0.3)}>
          <Text x={W / 2} y={Math.min(H - 60 * u, 270 * u + Math.min(H * 0.4, 440 * u) + 190 * u)} size={26} weight={600} fill={PARCHMENT} u={u}>
            Log scale: the real sizes differ far more than the circles do
          </Text>
        </g>
      ) : null}
    </g>
  );
}

/** A label set away from the centre of an orbit drawing, beside its mark, so it never lies across the orbit's own lines. */
function OutwardText({ from, at, gap, size, fill, u, children }: { from: { x: number; y: number }; at: { x: number; y: number }; gap: number; size: number; fill?: string; u: number; children: string }) {
  const dx = at.x - from.x;
  const dy = at.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = dx / len;
  const ny = dy / len;
  const anchor = nx < -0.5 ? "end" : nx > 0.5 ? "start" : "middle";
  return (
    <Text x={at.x + nx * gap} y={at.y + ny * gap + 10 * u} size={size} weight={800} anchor={anchor} {...(fill ? { fill } : {})} u={u}>
      {children}
    </Text>
  );
}

/** A drawn orbit: rings for the bodies' orbits, the path (an ellipse or a transfer arc) drawn on, the craft riding it. */
export function OrbitCard({ card, frame, fps, W, H }: CardProps) {
  const pal = useCardPalette();
  const spec = card.orbit;
  if (!spec) return null;
  const u = Math.min(W, H) / 1080;
  const centre = { x: W / 2, y: H * 0.56 };
  const plan = orbitPlan(spec, centre, Math.min(W * 0.4, H * 0.3));
  const ringIn = enter(frame, card, fps, 0, 0.3);
  const drawn = enter(frame, card, fps, 0.1, ENTER_S - 0.1);
  const d = wobblyPath(plan.path, spec.bodies.length + 5, 0.9 * u);
  // The craft starts when the path is drawn and rides it once, slowly, for the rest of the card.
  const ride = interpolate(frame, [card.start + Math.round(fps * ENTER_S), card.end - Math.round(fps * 0.6)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad) });
  const travellerName = spec.craft ?? (spec.path === "ellipse" ? spec.bodies[0]?.label : undefined);
  const craft = pointAlong(plan.path, spec.path === "ellipse" ? ride * 0.999 : ride);
  return (
    <g>
      <g opacity={ringIn}>
        {plan.rings.map((r, i) => (
          <circle key={i} cx={centre.x} cy={centre.y} r={r.r} fill="none" stroke={pal.line} strokeOpacity={pal.light ? 0.5 : 0.45} strokeWidth={3 * u} strokeDasharray={`${12 * u} ${10 * u}`} />
        ))}
        <circle cx={centre.x} cy={centre.y} r={30 * u} fill={BLUE} stroke={SEPIA} strokeWidth={5 * u} />
        <ellipse cx={centre.x - 9 * u} cy={centre.y - 10 * u} rx={11 * u} ry={7 * u} fill="#ffffff" opacity={0.22} />
        <Text x={centre.x} y={centre.y + 66 * u} size={30} weight={800} u={u}>
          {spec.center}
        </Text>
      </g>
      <path d={d} fill="none" stroke={RED} strokeWidth={7 * u} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - drawn} />
      <g opacity={ringIn}>
        {plan.bodies.map((b, i) => (
          <g key={i}>
            <circle cx={b.x} cy={b.y} r={(i === 0 && spec.path === "transfer" ? 15 : 22) * u} fill={i === 0 && spec.path === "transfer" ? PARCHMENT : "#c9c5bd"} stroke={SEPIA} strokeWidth={4 * u} />
            <OutwardText from={plan.centre} at={b} gap={(i === 0 && spec.path === "transfer" ? 34 : 40) * u} size={30} u={u}>
              {b.label}
            </OutwardText>
          </g>
        ))}
      </g>
      {drawn >= 1 && travellerName ? (
        <OutwardText from={centre} at={craft} gap={42 * u} size={28} fill="#fff3d6" u={u}>
          {travellerName}
        </OutwardText>
      ) : null}
      {drawn >= 1 ? (
        <g transform={`translate(${craft.x} ${craft.y})`}>
          <path d={`M0 ${-17 * u} L${12 * u} ${12 * u} L0 ${5 * u} L${-12 * u} ${12 * u} Z`} fill="#ffffff" stroke={SEPIA} strokeWidth={4 * u} strokeLinejoin="round" />
        </g>
      ) : null}
    </g>
  );
}
