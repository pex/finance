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
/** What a chart shows. The scale has room for all of it. */
export interface ChartData {
  line: Point[];
  /** Drawn from back to front. */
  bands?: Band[];
  /** A second curve. It can end in another year. */
  variant?: Point[];
  /** A value the scale leaves room for, for bands that are not there yet. */
  reserve?: number;
}
export interface Scales {
  /** Pixels in the chart. */
  x: (year: number) => number;
  y: (value: number) => number;
  /** Labels on the axes. */
  years: number[];
  values: number[];
}

export const MARGIN_LEFT = 72;
export const MARGIN_TOP = 12;
export const MARGIN_BOTTOM = 28;

/** Steps of 1, 2 or 5 times a power of ten, about `count` of them. */
function stepOf(top: number, count: number): number {
  const rough = top / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const error = rough / power;
  return power * (error >= Math.sqrt(50) ? 10 : error >= Math.sqrt(10) ? 5 : error >= Math.SQRT2 ? 2 : 1);
}
export const niceTop = (highest: number): number => {
  const step = stepOf(highest, 10);
  return Math.ceil(highest / step - 1e-9) * step;
};
export const ticksOf = (top: number): number[] => {
  const step = stepOf(top, 5);
  return Array.from({ length: Math.floor(top / step + 1e-9) + 1 }, (_, i) => i * step);
};
export const yearTicks = (first: number, last: number, count: number): number[] => {
  const step = Math.max(1, stepOf(Math.max(1, last - first), count));
  const start = Math.ceil(first / step) * step;
  return Array.from({ length: Math.max(0, Math.floor((last - start) / step) + 1) }, (_, i) => start + i * step);
};

/** Top of the scale if nothing else moves it. */
export const topOf = ({ line, bands = [], variant = [], reserve = 0 }: ChartData): number =>
  niceTop(Math.max(1, reserve, ...[...line, ...variant].map((p) => p.value), ...bands.filter((b) => !b.cut).flatMap((b) => b.points.map((p) => p.high))));

/** Whether a band goes on above the chart. */
export const isCut = (data: ChartData): boolean => {
  const top = topOf(data);
  return (data.bands ?? []).some((b) => b.points.some((p) => p.high > top));
};

export const yearsOf = ({ line, variant }: ChartData): [first: number, last: number] =>
  [line[0]!.year, Math.max(line.at(-1)!.year, variant?.at(-1)?.year ?? 0)];

/** While the scale glides, `top` is where it is now and `end` where it stops, so that the labels stay the same. */
export function scalesOf([first, last]: [first: number, last: number], width: number, height: number, top: number, end = top): Scales {
  return {
    x: (year) => MARGIN_LEFT + ((year - first) / Math.max(1, last - first)) * (width - MARGIN_LEFT),
    y: (value) => MARGIN_TOP + (1 - value / top) * (height - MARGIN_BOTTOM - MARGIN_TOP),
    years: yearTicks(first, last, width < 330 ? 3 : width < 500 ? 4 : 7),
    values: ticksOf(end).filter((v) => v <= top * 1.001),
  };
}

const along = (points: Point[], { x, y }: Scales) => points.map((p) => `${x(p.year).toFixed(2)} ${y(p.value).toFixed(2)}`).join("L");
export const linePath = (points: Point[], scales: Scales): string => `M${along(points, scales)}`;

/** The area between two curves, in the years that both have. */
export function areaPath(a: Point[], b: Point[], scales: Scales): string {
  const shared = Math.min(a.length, b.length);
  return `M${along(a.slice(0, shared), scales)}L${along(b.slice(0, shared).reverse(), scales)}Z`;
}
export const bandPath = ({ points }: Band, scales: Scales): string =>
  areaPath(points.map((p) => ({ year: p.year, value: p.high })), points.map((p) => ({ year: p.year, value: p.low })), scales);
