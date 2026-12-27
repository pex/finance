import { describe, expect, it } from "vitest";
import { metrics, project } from "../src/engine/index.ts";
import { runSimulation } from "../src/engine/montecarlo.ts";
import { adjustExpenses, withdrawalBudget, type WithdrawalPlan } from "../src/engine/withdrawal/rules.ts";
import { applyScenarios } from "../src/scenario.ts";
import { account, example, expense, flatPlan, half, own } from "./helpers.ts";

const rule = (parts: Partial<WithdrawalPlan>): WithdrawalPlan => ({ rule: "fixed", rate: 0.04, maxIncrease: 0.05, maxDecrease: 0.025, minimumShare: 0.7, ...parts });
/** Withdrawals for a series of asset values, with 2 % inflation. */
const series = (plan: WithdrawalPlan, assets: number[]) => {
  const state = { previous: null };
  return assets.map((a, i) => withdrawalBudget(plan, a * 1.02 ** i, 1.02 ** i, state) / 1.02 ** i);
};

describe("budget", () => {
  it("keeps a fixed withdrawal constant in real terms until the money runs out", () => {
    const [a, b, c] = series(rule({}), [100_000, 50_000, 1_000]);
    expect(a).toBeCloseTo(4_000);
    expect(b).toBeCloseTo(4_000);
    expect(c).toBeCloseTo(1_000);
  });
  it("follows the current assets with a percentage", () => {
    const [a, b] = series(rule({ rule: "percentage" }), [100_000, 50_000]);
    expect(a).toBeCloseTo(4_000);
    expect(b).toBeCloseTo(2_000);
  });
  it("limits yearly changes with the dynamic rule", () => {
    const [a, up, down, free] = series(rule({ rule: "dynamic" }), [100_000, 200_000, 10_000, 102_000]);
    expect(a).toBeCloseTo(4_000);
    expect(up).toBeCloseTo(4_200);
    expect(down).toBeCloseTo(4_095);
    expect(free).toBeCloseTo(4_080);
  });
  it("cuts expenses at most to the minimum and raises them without a limit", () => {
    expect(adjustExpenses(1_000, 1_000, 800, 0.7)).toBeCloseTo(-200);
    expect(adjustExpenses(1_000, 1_000, 100, 0.7)).toBeCloseTo(-300);
    expect(adjustExpenses(1_000, 1_000, 1_500, 0.7)).toBeCloseTo(500);
  });
});

describe("in the projection", () => {
  // Born 01/1980: retired from 02/2027 at 47, so 2028 is the first full year.
  const retired = { retirementAge: 47 };
  const alone = (withdrawal: Partial<WithdrawalPlan>, monthly = 1_000) =>
    project(flatPlan({ b: null, a: retired, household: { withdrawal }, positions: [account("cash", own("a"), 312_000)], cashflows: [expense("x", monthly)] }));

  it("starts with the first full year of retirement", () => {
    const rows = alone({ rule: "percentage", rate: 0.05 });
    expect(rows[0]).toMatchObject({ expenses: 12_000, liquid: 300_000 });
    expect(rows[1]!.withdrawals).toBeCloseTo(15_000);
    expect(rows[1]!.expenses).toBeCloseTo(15_000);
    expect(rows[1]!.plannedExpenses).toBeCloseTo(12_000);
    expect(rows[2]!.withdrawals).toBeCloseTo(0.05 * 285_000);
  });

  it("covers the minimum even if the rule allows less", () => {
    const rows = alone({ rule: "percentage", rate: 0.01 });
    expect(rows[1]!.expenses).toBeCloseTo(8_400);
    expect(rows[1]!.shortfall).toBe(0);
  });

  it("matches the plan by need when nothing is set", () => {
    expect(alone({})).toEqual(alone({ rule: "need", rate: 0.09 }));
    expect(alone({})[5]!.expenses).toBeCloseTo(12_000);
  });

  it("shares one budget between partners who support each other", () => {
    const parts = { a: retired, b: retired, positions: [account("cash", own("a"), 314_400)], cashflows: [expense("x", 1_200, { split: half })] };
    const withdrawal = { rule: "percentage", rate: 0.05 };
    const row = project(flatPlan({ ...parts, household: { withdrawal } }))[1]!;
    expect(row.withdrawals).toBeCloseTo(0.05 * 300_000);
    expect(row.shortfall).toBeCloseTo(0);
    expect(project(flatPlan({ ...parts, household: { withdrawal, mutualSupport: false } }))[1]!.shortfall).toBeCloseTo(0.7 * 7_200);
  });

  it("pays one-off expenses on top of the budget", () => {
    const event = { type: "oneOff", id: "roof", name: "Dach", direction: "expense", amount: 20_000, when: "2028-05" };
    const plan = flatPlan({
      b: null, a: retired, household: { withdrawal: { rule: "percentage", rate: 0.05 } },
      positions: [account("cash", own("a"), 312_000)], cashflows: [expense("x", 1_000)], events: [event],
    });
    expect(project(plan)[1]!.withdrawals).toBeCloseTo(35_000);
  });

  it("reports the leanest year against the planned expenses", () => {
    const plan = flatPlan({ b: null, a: { ...retired, planningAge: 60 }, household: { withdrawal: { rule: "percentage", rate: 0.04 } }, positions: [account("cash", own("a"), 262_000)], cashflows: [expense("x", 1_000)] });
    expect(metrics(plan).leanest).toMatchObject({ year: 2033, share: expect.closeTo(0.7, 6), monthly: expect.closeTo(700, 6) });
  });
});

it("works with scenarios and simulations, and a flexible rule lasts longer", () => {
  const plan = example();
  const few = { seed: 1, runs: 200 };
  const flexible = runSimulation(applyScenarios(plan, ["withdraw-percentage"]), undefined, few);
  expect(flexible.successes).toBeGreaterThan(runSimulation(plan, undefined, few).successes);
  expect(flexible.leanest!.low).toBeLessThanOrEqual(flexible.leanest!.median);
  expect(() => applyScenarios(plan, ["withdraw-percentage", "withdraw-fixed"])).toThrow(/ändern beide/);
});
