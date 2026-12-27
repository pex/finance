import * as Plot from "@observablehq/plot";
import { compact } from "./format.ts";

export interface Point {
  year: number;
  value: number;
}
interface Options {
  label: string;
  line: Point[];
  /** Drawn from back to front. */
  bands?: { fill: string; points: { year: number; low: number; high: number }[] }[];
  variant?: Point[];
  marker?: Point;
  /** Marked on the variant if there is one, otherwise on the line. With their names if there is room. */
  events?: { name: string; year: number }[];
  height: number;
}

export const MARGIN_LEFT = 72;
const MARGIN_TOP = 12;
const MARGIN_BOTTOM = 28;
const LABEL_HEIGHT = 20;

interface EventLabel extends Point {
  name: string;
  anchor: "start" | "end";
  /** Pixels from the point, negative is above. */
  dy: number;
}

/** Puts names clear of the line and of each other. */
function placeEvents(options: Options, top: number, width: number): EventLabel[] {
  const first = options.line[0]!.year;
  const perYear = (width - MARGIN_LEFT) / Math.max(1, options.line.at(-1)!.year - first);
  const height = options.height - MARGIN_TOP - MARGIN_BOTTOM;
  const scale = Plot.scale({ y: { domain: [0, top], nice: true, range: [height, 0] } })!;
  const marked = options.variant ?? options.line;
  const lines = [...options.line, ...(options.variant ?? [])].map((p) => ({ x: (p.year - first) * perYear, y: scale.apply(p.value) as number }));
  const years = [...Map.groupBy(options.events ?? [], (e) => e.year)].sort(([a], [b]) => b - a);
  // From right to left: a name turns around at the edge, or if its neighbor has turned around and would be crossed.
  let limit = width - MARGIN_LEFT;
  const labels = years.flatMap(([year, events]) => {
    const point = marked.find((p) => p.year === year);
    if (!point) return [];
    const name = events.map((e) => e.name).join(", ");
    const x = (year - first) * perYear;
    const length = name.length * 8.5;
    const anchor: EventLabel["anchor"] = x + length > limit ? "end" : "start";
    if (anchor === "end") limit = x;
    return [{ ...point, name, anchor, x, y: scale.apply(point.value) as number, from: anchor === "start" ? x : x - length, to: anchor === "start" ? x + length : x }];
  });
  // Names reach away from their point. Starting with the one that reaches furthest out, no connecting line crosses a name.
  labels.sort((a, b) => (a.anchor !== b.anchor ? (a.anchor === "start" ? -1 : 1) : a.anchor === "start" ? b.x - a.x : a.x - b.x));
  const placed: { from: number; to: number; y: number; up: boolean }[] = [];
  return labels.map(({ from, to, y, year, value, name, anchor }) => {
    // High points have no room above, so their names go below the line.
    const up = y >= 3 * LABEL_HEIGHT;
    const near = [
      ...lines.filter((p) => p.x >= from - perYear && p.x <= to + perYear),
      ...placed.filter((o) => o.up === up && from < o.to + 12 && to > o.from - 12),
    ].map((o) => o.y);
    const labelY = up ? Math.min(...near) - LABEL_HEIGHT : Math.max(...near) + LABEL_HEIGHT;
    placed.push({ from, to, y: labelY, up });
    return { year, value, name, anchor, dy: labelY - y };
  });
}

/** Draws at the width of the element and redraws when it changes. */
export function chart(options: Options): { element: HTMLElement; update: (marker?: Point) => void } {
  const element = document.createElement("div");
  element.className = "chart";
  let marker = options.marker;
  let width = 0;
  const draw = () => {
    if (width === 0) return;
    const years = options.line.map((p) => p.year);
    const top = Math.max(1, ...options.line.map((p) => p.value), ...(options.variant ?? []).map((p) => p.value), ...(options.bands ?? []).flatMap((b) => b.points.map((p) => p.high)));
    const events = placeEvents(options, top, width);
    const plot = Plot.plot({
      width,
      height: options.height,
      marginLeft: MARGIN_LEFT,
      marginRight: 0,
      marginTop: MARGIN_TOP,
      marginBottom: MARGIN_BOTTOM,
      style: { background: "transparent", color: "#34485F", fontSize: "15px", fontFamily: "inherit", overflow: "visible" },
      x: { domain: [years[0]!, years.at(-1)!], ticks: width < 500 ? 4 : 7, tickFormat: (y: number) => String(y), tickSize: 0, label: null },
      y: { domain: [0, top], nice: true, ticks: 5, tickFormat: compact, tickSize: 0, label: null },
      marks: [
        Plot.gridY({ stroke: "#7FA6CC", strokeOpacity: 0.45, ticks: 5 }),
        ...(options.bands ?? []).map((b) => Plot.areaY(b.points, { x: "year", y1: "low", y2: "high", fill: b.fill })),
        Plot.lineY(options.line, { x: "year", y: "value", stroke: "#1558B0", strokeWidth: 3.5, strokeLinejoin: "round" }),
        options.variant && Plot.lineY(options.variant, { x: "year", y: "value", stroke: "#A63F0C", strokeWidth: 3.5, strokeDasharray: "9 5" }),
        // Lines of a fixed length in pixels from the point to its name.
        ...(width < 500 ? [] : [Plot.vector(events, { x: "year", y: "value", length: { value: (e: EventLabel) => Math.abs(e.dy) - 9, scale: null }, rotate: (e: EventLabel) => (e.dy < 0 ? 0 : 180), anchor: "start", shape: { draw: (context, length) => { context.moveTo(0, 0); context.lineTo(0, -length); } }, stroke: "#34485F", strokeWidth: 1 })]),
        Plot.dot(events, { x: "year", y: "value", r: 5, fill: "#FFFFFF", stroke: options.variant ? "#A63F0C" : "#1558B0", strokeWidth: 2.5 }),
        ...(width < 500 ? [] : events.map((e) =>
          Plot.text([e], { x: "year", y: "value", text: "name", textAnchor: e.anchor, dy: e.dy, fill: "#17263A", fontWeight: 500 }))),
        marker && Plot.ruleX([marker], { x: "year", stroke: "#17263A", strokeWidth: 1.5 }),
        marker && Plot.dot([marker], { x: "year", y: "value", r: 8, fill: "#FFC83D", stroke: "#17263A", strokeWidth: 3 }),
      ],
    });
    plot.setAttribute("role", "img");
    plot.setAttribute("aria-label", options.label);
    element.replaceChildren(plot);
  };
  new ResizeObserver(([entry]) => {
    const next = Math.floor(entry!.contentRect.width);
    if (next !== width) {
      width = next;
      draw();
    }
  }).observe(element);
  element.style.minHeight = `${options.height}px`;
  return {
    element,
    update: (next) => {
      marker = next;
      draw();
    },
  };
}
