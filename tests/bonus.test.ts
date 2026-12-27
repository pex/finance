import { expect, it } from "vitest";
import { project } from "../src/engine/index.ts";
import { planSchema } from "../src/schema.ts";
import { account, example, expense, flatPlan, own } from "./helpers.ts";

const salary = (monthlyAmount: number, socialInsurance = "none") => ({ direction: "income", category: "employment", id: "salary", name: "Gehalt", monthlyAmount, split: own("a"), socialInsurance });
const bonus = (extra = {}) => ({ type: "oneOff", id: "bonus", name: "Tantieme", direction: "income", amount: 15_000, when: "2027-06", split: own("a"), taxedAs: "employment", ...extra });
const first = (parts: object) => project(flatPlan({ b: null, ...parts }))[0]!;

it("taxes a bonus exactly like a higher salary in that year", () => {
  for (const insurance of ["none", "full"]) {
    const withBonus = first({ cashflows: [salary(5_000, insurance)], events: [bonus()] });
    const raised = first({ cashflows: [salary(6_250, insurance)] });
    for (const key of ["employment", "incomeTax", "socialInsurance", "health", "liquid"] as const) expect(withBonus[key]).toBeCloseTo(raised[key], 6);
  }
});

it("affects one year only and stays tax-free without the flag", () => {
  const cashflows = [salary(5_000)];
  const plain = project(flatPlan({ b: null, cashflows }));
  expect(project(flatPlan({ b: null, cashflows, events: [bonus()] }))[1]!.incomeTax).toBeCloseTo(plain[1]!.incomeTax, 6);
  const free = first({ cashflows, events: [bonus({ taxedAs: "none" })] });
  expect(free.incomeTax).toBeCloseTo(plain[0]!.incomeTax, 6);
  expect(free.liquid - plain[0]!.liquid).toBeCloseTo(15_000, 6);
});

it("does not raise the budget of a withdrawal rule", () => {
  const parts = {
    a: { retirementAge: 47 }, household: { withdrawal: { rule: "percentage", rate: 0.05 } },
    positions: [account("cash", own("a"), 312_000)], cashflows: [expense("x", 1_000)],
  };
  const row = project(flatPlan({ b: null, ...parts, events: [bonus({ when: "2028-05", amount: 60_000 })] }))[1]!;
  expect(row.expenses).toBeCloseTo(15_000, 4);
  expect(row.incomeTax).toBeGreaterThan(5_000);
});

it("accepts notes and rejects bonuses that are shared or paid out", () => {
  const plan = example();
  const messages = (event: object) => planSchema.safeParse({ ...plan, events: [event] }).error?.issues.map((i) => i.message).join() ?? "valid";
  const kim = { split: own("kim") };
  expect(messages(bonus(kim))).toBe("valid");
  expect(messages(bonus({ split: undefined }))).toMatch(/genau einer Person/);
  expect(messages(bonus({ ...kim, direction: "expense" }))).toMatch(/Nur Einnahmen/);
  const noted = { ...plan, persons: plan.persons.map((p) => ({ ...p, note: "x" })), cashflows: plan.cashflows.map((c) => ({ ...c, note: "x" })) };
  expect(planSchema.safeParse(noted).success).toBe(true);
});
