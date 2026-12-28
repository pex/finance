import type { Band, Point } from "./chart.tsx";

/** Everything in a chart that moves when a value or the scale changes. */
export interface Frame {
  /** Value at the top of the scale. */
  top: number;
  second: Point[];
  bands: Band[];
}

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

/** A picture between two frames. New bands grow out of the curve, and bands that are gone shrink back into it. */
export function between(from: Frame, to: Frame, share: number): Frame {
  if (share >= 1) return to;
  const mix = (a: number, b: number) => a + (b - a) * share;
  const second = to.second.map((p, i) => ({ year: p.year, value: mix(from.second[i]?.value ?? p.value, p.value) }));
  const at = (points: Point[], i: number) => (points[i] ?? points.at(-1)!).value;
  const bands = Array.from({ length: Math.max(from.bands.length, to.bands.length) }, (_, k): Band => {
    const [a, b] = [from.bands[k], to.bands[k]];
    return {
      ...(b ?? a)!,
      points: (b ?? a)!.points.map(({ year }, i) => {
        const start = a ? (a.points[i] ?? b?.points[i]) : null;
        const end = b?.points[i];
        return {
          year,
          low: mix(start?.low ?? at(from.second, i), end?.low ?? at(to.second, i)),
          high: mix(start?.high ?? at(from.second, i), end?.high ?? at(to.second, i)),
        };
      }),
    };
  });
  return { top: mix(from.top, to.top), second, bands };
}
