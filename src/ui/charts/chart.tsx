import { createMemo, createUniqueId, For, Show } from "solid-js";
import { BLUE } from "../colors.ts";
import { compact } from "../format.ts";
import { niceTop, ticksOf, yearTicks } from "./glide.ts";
import { createWidth } from "../parts.tsx";

export interface Point {
  year: number;
  value: number;
}
export interface Band {
  fill: string;
  points: { year: number; low: number; high: number }[];
  /** The scale ignores this band, so its top may be cut off. */
  cut?: boolean;
}
export interface ChartProps {
  label: string;
  line: Point[];
  /** Drawn from back to front. */
  bands?: Band[];
  /** Leaves room for a second curve, which YearChart draws. It can end in another year. */
  variant?: Point[];
  /** A value the scale leaves room for, for bands that are not there yet. */
  reserve?: number;
  /** The current top of the scale while it glides, and the one it ends at. */
  scale?: { top: number; end: number };
  height: number;
}

export const MARGIN_LEFT = 72;
const MARGIN_TOP = 12;
export const MARGIN_BOTTOM = 28;

/** Top of the scale if nothing else moves it. */
export const topOf = (o: ChartProps): number =>
  niceTop(Math.max(1, o.reserve ?? 0, ...o.line.map((p) => p.value), ...(o.variant ?? []).map((p) => p.value), ...(o.bands ?? []).filter((b) => !b.cut).flatMap((b) => b.points.map((p) => p.high))));

export const yearsOf = (o: Pick<ChartProps, "line" | "variant">): [first: number, last: number] =>
  [o.line[0]!.year, Math.max(o.line.at(-1)!.year, o.variant?.at(-1)?.year ?? 0)];

/** Pixels in the drawn chart. */
export interface Scales {
  x: (year: number) => number;
  y: (value: number) => number;
}
export function chartScales(options: ChartProps, width: number): Scales {
  const [first, last] = yearsOf(options);
  const top = options.scale?.top ?? topOf(options);
  return {
    x: (year) => MARGIN_LEFT + ((year - first) / Math.max(1, last - first)) * (width - MARGIN_LEFT),
    y: (value) => MARGIN_TOP + (1 - value / top) * (options.height - MARGIN_BOTTOM - MARGIN_TOP),
  };
}

/** Whether a band goes on above the chart. */
export const isCut = (o: ChartProps): boolean => {
  const top = topOf(o);
  return (o.bands ?? []).some((b) => b.points.some((p) => p.high > top));
};

/** The years below the axis, fewer on narrow screens. */
const yearsBelow = (o: ChartProps, width: number) => yearTicks(...yearsOf(o), width < 330 ? 3 : width < 500 ? 4 : 7);

export const pathOf = (points: Point[], { x, y }: Scales): string => points.map((p) => `${x(p.year).toFixed(2)} ${y(p.value).toFixed(2)}`).join("L");

const areaOf = (points: Band["points"], scales: Scales): string =>
  `M${pathOf(points.map((p) => ({ year: p.year, value: p.high })), scales)}L${pathOf(points.map((p) => ({ year: p.year, value: p.low })).reverse(), scales)}Z`;

/** Drawn at the width of its element, and again when the width or a value changes. */
export function Chart(props: ChartProps) {
  const [width, measure] = createWidth();
  const clip = createUniqueId();
  const scales = createMemo(() => chartScales(props, width()));
  const values = () => {
    const { top, end } = props.scale ?? { top: topOf(props), end: topOf(props) };
    return ticksOf(end).filter((v) => v <= top * 1.001);
  };
  const bottom = () => props.height - MARGIN_BOTTOM;
  return (
    <div class="chart" ref={measure} style={{ "min-height": `${props.height}px` }}>
      <Show when={width() > 0}>
        <svg role="img" aria-label={props.label} width={width()} height={props.height}>
          <clipPath id={clip}><rect x={MARGIN_LEFT} y={MARGIN_TOP} width={width() - MARGIN_LEFT} height={bottom() - MARGIN_TOP} /></clipPath>
          <For each={values()}>
            {(v) => (
              <>
                <line x1={MARGIN_LEFT} x2={width()} y1={scales().y(v) + 0.5} y2={scales().y(v) + 0.5} stroke="#7FA6CC" stroke-opacity="0.45" />
                <text x={MARGIN_LEFT - 8.5} y={scales().y(v) + 0.5} dy="0.32em" text-anchor="end">{compact(v)}</text>
              </>
            )}
          </For>
          <For each={yearsBelow(props, width())}>{(year) => <text x={scales().x(year)} y={bottom() + 9.5} dy="0.71em" text-anchor="middle">{year}</text>}</For>
          <For each={props.bands} keyed={false}>
            {(b) => <path d={areaOf(b().points, scales())} fill={b().fill} clip-path={b().cut || props.scale ? `url(#${clip})` : undefined} />}
          </For>
          <path d={`M${pathOf(props.line, scales())}`} fill="none" stroke={BLUE} stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round" />
        </svg>
      </Show>
    </div>
  );
}
