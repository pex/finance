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
  height: number;
}

export const MARGIN_LEFT = 72;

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
    const plot = Plot.plot({
      width,
      height: options.height,
      marginLeft: MARGIN_LEFT,
      marginRight: 0,
      marginTop: 12,
      marginBottom: 28,
      style: { background: "transparent", color: "#34485F", fontSize: "15px", fontFamily: "inherit", overflow: "visible" },
      x: { domain: [years[0]!, years.at(-1)!], ticks: width < 500 ? 4 : 7, tickFormat: (y: number) => String(y), tickSize: 0, label: null },
      y: { domain: [0, top], nice: true, ticks: 5, tickFormat: compact, tickSize: 0, label: null },
      marks: [
        Plot.gridY({ stroke: "#7FA6CC", strokeOpacity: 0.45, ticks: 5 }),
        ...(options.bands ?? []).map((b) => Plot.areaY(b.points, { x: "year", y1: "low", y2: "high", fill: b.fill })),
        Plot.lineY(options.line, { x: "year", y: "value", stroke: "#1558B0", strokeWidth: 3.5, strokeLinejoin: "round" }),
        options.variant && Plot.lineY(options.variant, { x: "year", y: "value", stroke: "#A63F0C", strokeWidth: 3.5, strokeDasharray: "9 5" }),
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
