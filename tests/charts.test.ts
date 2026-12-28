import { expect, it } from "vitest";
import { between, type Frame } from "../src/ui/charts/glide.ts";
import { areaPath, bandPath, isCut, linePath, MARGIN_BOTTOM, MARGIN_LEFT, MARGIN_TOP, niceTop, scalesOf, ticksOf, topOf, yearsOf, yearTicks } from "../src/ui/charts/scales.ts";

const points = (...values: number[]) => values.map((value, i) => ({ year: 2030 + i, value }));
const band = (...values: [number, number][]) => ({ fill: "blue", points: values.map(([low, high], i) => ({ year: 2030 + i, low, high })) });

it("rounds the scale up and keeps few round ticks", () => {
  expect([1, 14_200, 990_000, 1_820_000, 6_350_000].map(niceTop)).toEqual([1, 16_000, 1_000_000, 2_000_000, 6_500_000]);
  expect(ticksOf(2_000_000)).toEqual([0, 500_000, 1_000_000, 1_500_000, 2_000_000]);
  expect(ticksOf(6_500_000).at(-1)).toBe(6_000_000);
  expect(yearTicks(2027, 2083, 7)).toEqual([2030, 2040, 2050, 2060, 2070, 2080]);
  expect(yearTicks(2027, 2083, 3)).toEqual([2040, 2060, 2080]);
  // Whole years only, also in a very short plan.
  expect(yearTicks(2027, 2029, 7)).toEqual([2027, 2028, 2029]);
  expect(yearTicks(2027, 2027, 7)).toEqual([2027]);
});

it("leaves room for everything except cut bands", () => {
  const line = points(10, 20);
  expect(topOf({ line })).toBe(20);
  expect(topOf({ line, variant: points(10, 30, 60), reserve: 50 })).toBe(60);
  expect(yearsOf({ line, variant: points(10, 30, 60) })).toEqual([2030, 2032]);
  const cut = { ...band([0, 90], [0, 90]), cut: true };
  expect([topOf({ line, bands: [cut] }), isCut({ line, bands: [cut] })]).toEqual([20, true]);
  expect([topOf({ line, bands: [band([0, 90], [0, 90])] }), isCut({ line, bands: [band([0, 90], [0, 90])] })]).toEqual([90, false]);
});

it("places years and values in the chart", () => {
  const scales = scalesOf([2030, 2032], 572, 300, 100);
  expect([scales.x(2030), scales.x(2032)]).toEqual([MARGIN_LEFT, 572]);
  expect([scales.y(100), scales.y(0)]).toEqual([MARGIN_TOP, 300 - MARGIN_BOTTOM]);
  // While the scale grows to 200, it already has the labels of 200, as far as they fit.
  expect(scalesOf([2030, 2032], 572, 300, 100, 200).values).toEqual([0, 50, 100]);
});

it("draws curves, areas and bands", () => {
  const scales = { ...scalesOf([2030, 2032], 572, 300, 100), x: (year: number) => year - 2030, y: (value: number) => value };
  expect(linePath(points(1, 2), scales)).toBe("M0.00 1.00L1.00 2.00");
  expect(areaPath(points(1, 2, 3), points(4, 5), scales)).toBe("M0.00 1.00L1.00 2.00L1.00 5.00L0.00 4.00Z");
  expect(bandPath(band([1, 5], [2, 6]), scales)).toBe("M0.00 5.00L1.00 6.00L1.00 2.00L0.00 1.00Z");
});

it("moves curve, bands and scale together", () => {
  const from: Frame = { top: 100, second: points(10, 20), bands: [band([5, 15], [10, 30])] };
  const to: Frame = { top: 200, second: points(30, 40, 50), bands: [band([15, 55], [20, 70], [30, 90])] };
  expect(between(from, to, 0.5)).toEqual({ top: 150, second: points(20, 30, 50), bands: [band([10, 35], [15, 50], [30, 90])] });
  expect(between(from, to, 1)).toBe(to);
});

it("lets bands grow out of the curve and shrink back into it", () => {
  const without: Frame = { top: 100, second: points(10, 20), bands: [] };
  const withBand: Frame = { ...without, bands: [band([0, 30], [0, 60])] };
  expect(between(without, withBand, 0.5).bands).toEqual([band([5, 20], [10, 40])]);
  expect(between(withBand, without, 0.5).bands).toEqual([band([5, 20], [10, 40])]);
});
