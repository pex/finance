import { expect, it } from "vitest";
import { between, niceTop, ticksOf, yearTicks, type Frame } from "../src/ui/charts/glide.ts";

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
