import * as Plot from "@observablehq/plot";
import { compact } from "./format.ts";
import { niceTop, ticksOf } from "./glide.ts";
import { createWidth } from "./parts.tsx";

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

/** Pixels in the drawn chart, for marks on top of it. */
export function chartScales(options: ChartProps, width: number): { x: (year: number) => number; y: (value: number) => number } {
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

function draw(options: ChartProps, width: number): Element {
  const { top, end } = options.scale ?? { top: topOf(options), end: topOf(options) };
  const ticks = ticksOf(end).filter((v) => v <= top * 1.001);
  const plot = Plot.plot({
    width,
    height: options.height,
    marginLeft: MARGIN_LEFT,
    marginRight: 0,
    marginTop: MARGIN_TOP,
    marginBottom: MARGIN_BOTTOM,
    style: { background: "transparent", color: "#34485F", fontSize: "15px", fontFamily: "inherit", overflow: "visible" },
    x: { domain: yearsOf(options), ticks: width < 330 ? 3 : width < 500 ? 4 : 7, tickFormat: (y: number) => String(y), tickSize: 0, label: null },
    y: { domain: [0, top], ticks, tickFormat: compact, tickSize: 0, label: null },
    marks: [
      Plot.gridY({ stroke: "#7FA6CC", strokeOpacity: 0.45, ticks }),
      ...(options.bands ?? []).map((b) => Plot.areaY(b.points, { x: "year", y1: "low", y2: "high", fill: b.fill, clip: b.cut || options.scale !== undefined })),
      Plot.lineY(options.line, { x: "year", y: "value", stroke: "#1558B0", strokeWidth: 3.5, strokeLinejoin: "round" }),
    ],
  });
  plot.setAttribute("role", "img");
  plot.setAttribute("aria-label", options.label);
  return plot;
}

/** Drawn at the width of its element, and again when the width or a value changes. */
export function Chart(props: ChartProps) {
  const [width, measure] = createWidth();
  return <div class="chart" ref={measure} style={{ "min-height": `${props.height}px` }}>{width() > 0 && draw(props, width())}</div>;
}
