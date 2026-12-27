import * as Plot from "@observablehq/plot";
import { compact } from "./format.ts";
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
  height: number;
}

export const MARGIN_LEFT = 72;
const MARGIN_TOP = 12;
export const MARGIN_BOTTOM = 28;

const highest = (o: ChartProps) =>
  Math.max(1, ...o.line.map((p) => p.value), ...(o.variant ?? []).map((p) => p.value), ...(o.bands ?? []).filter((b) => !b.cut).flatMap((b) => b.points.map((p) => p.high)));

export const yearsOf = (o: Pick<ChartProps, "line" | "variant">): [first: number, last: number] =>
  [o.line[0]!.year, Math.max(o.line.at(-1)!.year, o.variant?.at(-1)?.year ?? 0)];

/** Pixels in the drawn chart, for marks on top of it. */
export function chartScales(options: ChartProps, width: number): { x: (year: number) => number; y: (value: number) => number } {
  const [first, last] = yearsOf(options);
  const scale = Plot.scale({ y: { domain: [0, highest(options)], nice: true, range: [options.height - MARGIN_BOTTOM, MARGIN_TOP] } })!;
  return {
    x: (year) => MARGIN_LEFT + ((year - first) / Math.max(1, last - first)) * (width - MARGIN_LEFT),
    y: (value) => scale.apply(value) as number,
  };
}

/** Whether a band goes on above the chart. */
export const isCut = (o: ChartProps): boolean => {
  const { y } = chartScales(o, 0);
  return (o.bands ?? []).some((b) => b.points.some((p) => y(p.high) < MARGIN_TOP));
};

function draw(options: ChartProps, width: number): Element {
  const top = highest(options);
  const plot = Plot.plot({
    width,
    height: options.height,
    marginLeft: MARGIN_LEFT,
    marginRight: 0,
    marginTop: MARGIN_TOP,
    marginBottom: MARGIN_BOTTOM,
    style: { background: "transparent", color: "#34485F", fontSize: "15px", fontFamily: "inherit", overflow: "visible" },
    x: { domain: yearsOf(options), ticks: width < 330 ? 3 : width < 500 ? 4 : 7, tickFormat: (y: number) => String(y), tickSize: 0, label: null },
    y: { domain: [0, top], nice: true, ticks: 5, tickFormat: compact, tickSize: 0, label: null },
    marks: [
      Plot.gridY({ stroke: "#7FA6CC", strokeOpacity: 0.45, ticks: 5 }),
      ...(options.bands ?? []).map((b) => Plot.areaY(b.points, { x: "year", y1: "low", y2: "high", fill: b.fill, clip: b.cut })),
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
