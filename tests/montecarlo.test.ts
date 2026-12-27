import { describe, expect, it } from "vitest";
import { project } from "../src/engine/index.ts";
import { runSimulation, simulateRuns, summarize } from "../src/engine/montecarlo.ts";
import { fixedReturns } from "../src/engine/returns/fixed.ts";
import { normals, randomReturns } from "../src/engine/returns/random.ts";
import { VOLATILITY_ASSUMPTIONS, type Plan } from "../src/schema.ts";
import { outOf100 } from "../src/ui/model.ts";
import { account, example, expense, flatPlan, own } from "./helpers.ts";

const few = { seed: 1, runs: 100 };
const calm = (plan: Plan): Plan => ({
  ...plan,
  assumptions: [
    ...plan.assumptions.filter((a) => !a.id.startsWith("volatility-")),
    ...VOLATILITY_ASSUMPTIONS.map((id) => ({ id, value: 0, basis: "nominal" as const, asOf: "2026-12-01", source: "Test" })),
  ],
});

describe("random returns", () => {
  const plan = example();
  const years = { first: 2027, last: 2086 };

  it("draws standard normal numbers that depend on seed and run only", () => {
    const list = Array.from({ length: 200 }, (_, run) => { const n = normals(7, run); return Array.from({ length: 100 }, n); }).flat();
    const mean = list.reduce((s, x) => s + x, 0) / list.length;
    const variance = list.reduce((s, x) => s + (x - mean) ** 2, 0) / list.length;
    expect(Math.abs(mean)).toBeLessThan(0.03);
    expect(Math.abs(variance - 1)).toBeLessThan(0.04);
    expect(normals(7, 3)()).toBe(normals(7, 3)());
    expect(normals(7, 3)()).not.toBe(normals(7, 4)());
    expect(normals(7, 3)()).not.toBe(normals(8, 3)());
  });

  it("equals the fixed returns without volatility, including an inflation shock", () => {
    const shocked = calm({ ...plan, events: [{ type: "inflationShock", id: "s", fromYear: 2030, years: 2, rate: 0.07 }] });
    const random = randomReturns(shocked, years, 1, 0);
    for (const year of [2027, 2030, 2031, 2032, 2086]) {
      const fixed = fixedReturns(shocked)(year);
      expect(random(year).inflation).toBeCloseTo(fixed.inflation, 12);
      expect(random(year).assets.equity).toBeCloseTo(fixed.assets.equity, 12);
    }
  });

  it("matches the assumed median, volatility and persistence of inflation", () => {
    const real: number[] = [];
    const surprise: [number, number][] = [];
    for (let run = 0; run < 300; run++) {
      const series = randomReturns(plan, years, 1, run);
      for (let y = 2027; y < 2086; y++) {
        real.push(Math.log((1 + series(y).assets.equity) / (1 + series(y).inflation)));
        surprise.push([series(y).inflation - 0.02, series(y + 1).inflation - 0.02]);
      }
    }
    const mean = real.reduce((s, x) => s + x, 0) / real.length;
    expect(mean).toBeCloseTo(Math.log(1.04), 2);
    expect(Math.sqrt(real.reduce((s, x) => s + (x - mean) ** 2, 0) / real.length)).toBeCloseTo(0.195, 2);
    expect(surprise.reduce((s, [a, b]) => s + a * b, 0) / surprise.reduce((s, [a]) => s + a * a, 0)).toBeCloseTo(0.77, 1);
  });
});

describe("simulation", () => {
  it("gives the same result for the same seed", () => {
    expect(runSimulation(example(), undefined, few)).toEqual(runSimulation(example(), undefined, few));
    expect(runSimulation(example(), undefined, { ...few, seed: 2 })).not.toEqual(runSimulation(example(), undefined, few));
  });

  it("gives the same result in parts, and for all persons at once", () => {
    const plan = example();
    const views = [{ type: "household" } as const, ...plan.persons.map((p) => ({ type: "person" as const, id: p.id }))];
    const parts = [[0, 30], [30, 100]].map(([from, to]) => simulateRuns(plan, views, { seed: 1, from: from!, to: to! }));
    views.forEach((view, i) => expect(summarize(plan, parts.map((p) => p[i]!))).toEqual(runSimulation(plan, view, few)));
  });

  it("collapses to the fixed projection without volatility", () => {
    const plan = calm(example());
    for (const view of [{ type: "household" }, { type: "person", id: "robin" }] as const) {
      const rows = project(plan, view);
      const { years } = runSimulation(plan, view, few);
      expect(years).toHaveLength(rows.length);
      for (const [i, y] of years.entries()) {
        expect(y[10]).toBeCloseTo(rows[i]!.liquid, 4);
        expect(y[90]).toBeCloseTo(rows[i]!.liquid, 4);
      }
    }
  });

  it("counts runs without a shortfall and reports how long bad runs last", () => {
    // 50,000 covers 1,000 a month for four years and part of the fifth.
    const parts = { b: null, positions: [account("cash", own("a"), 50_000)], cashflows: [expense("x", 1_000)] };
    expect(runSimulation(calm(flatPlan(parts)), undefined, few)).toMatchObject({ successes: 0, lowLastsUntil: 2030 });
    const rich = { ...parts, positions: [account("cash", own("a"), 5_000_000)] };
    expect(runSimulation(calm(flatPlan(rich)), undefined, few)).toMatchObject({ successes: 100, lowLastsUntil: null });
  });

  it("orders percentiles and gets riskier with more volatility", () => {
    const plan = example();
    const wild = { ...plan, assumptions: plan.assumptions.map((a) => (a.id === "volatility-equity" ? { ...a, value: 0.3 } : a)) };
    const normal = runSimulation(plan, undefined, few);
    for (const y of normal.years) expect([y[10], y[25], y[50], y[75], y[90]]).toEqual([y[10], y[25], y[50], y[75], y[90]].sort((a, b) => a - b));
    const at = (s: typeof normal) => s.years.find((y) => y.year === 2050)!;
    expect(at(runSimulation(wild, undefined, few))[10]).toBeLessThan(at(normal)[10]);
  });
});

it("never rounds almost certain to certain", () => {
  expect(outOf100({ successes: 999, runs: 1000 })).toBe(99);
  expect(outOf100({ successes: 1, runs: 1000 })).toBe(1);
  expect(outOf100({ successes: 1000, runs: 1000 })).toBe(100);
});
