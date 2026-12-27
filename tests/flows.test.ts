import { expect, it } from "vitest";
import { project, type Row } from "../src/engine/index.ts";
import { categories } from "../src/ui/categories.ts";
import { moneyFlows } from "../src/ui/flows.ts";
import { applyScenarios } from "../src/scenario.ts";
import { example } from "./helpers.ts";

const views = [{ type: "household" }, { type: "person", id: "kim" }, { type: "person", id: "robin" }] as const;
const everyScenario = () => {
  const plan = example();
  return [plan, ...plan.scenarios.map((s) => applyScenarios(plan, [s.id]))];
};
const income = (r: Row) => r.employment + r.otherIncome + r.statutoryPension + r.privatePension + r.disabilityBenefit;

it("splits the expenses completely by category", () => {
  for (const plan of everyScenario())
    for (const view of views)
      for (const row of project(plan, view)) expect(Object.values(row.spending).reduce((s, x) => s + x, 0)).toBeCloseTo(row.expenses, 4);
});

it("has the same total on both sides in every year", () => {
  for (const plan of everyScenario())
    for (const view of views)
      for (const row of project(plan, view)) {
        const { uses, total } = moneyFlows(row, plan.household.surplusTo);
        const used = uses.reduce((s, g) => s + g.value, 0);
        // Amounts below one euro are left out on either side.
        expect(Math.abs(used - total)).toBeLessThan(10);
        expect(total * 12).toBeGreaterThan(income(row) - 60);
      }
});

it("links every flow to a group that exists", () => {
  const plan = example();
  const groups = new Set(categories(plan, "all").flatMap((c) => c.groups.map((g) => g.id)));
  for (const row of project(plan)) {
    const { sources, uses } = moneyFlows(row, plan.household.surplusTo);
    for (const x of [...sources, ...uses.flatMap((g) => g.items)]) expect(groups).toContain(x.target);
  }
});

it("separates savings for the children and reports what the plan intended", () => {
  const { childSavings, savings, plannedSavings } = project(example())[0]!;
  // €50 for each child and €900 for the parents. One parent has nothing left to save.
  expect(plannedSavings).toBeCloseTo(1_000 * 12, 4);
  expect(childSavings).toBeCloseTo(50 * 12, 4);
  expect(savings).toBeCloseTo(550 * 12, 4);
});
