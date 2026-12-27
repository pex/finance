import { expect, it } from "vitest";
import { monthlyNet, project } from "../src/engine/index.ts";
import { incomeTax } from "../src/engine/tax/income.ts";
import { taxValues } from "../src/engine/tax/values.ts";
import { planSchema } from "../src/schema.ts";
import { example, flatPlan, own } from "./helpers.ts";

const v = taxValues(2027);
const A = { type: "person", id: "a" } as const;
const salary = (person: string, yearly: number) =>
  ({ direction: "income", category: "employment", id: `salary-${person}`, name: "Gehalt", monthlyAmount: yearly / 12, split: own(person), socialInsurance: "none" });
const relief = (type: string, annualAmount: number, extra = {}) => ({ id: type.toLowerCase(), name: type, type, annualAmount, ...extra });
const child = (extra = {}) => ({ id: "c", name: "C", role: "child", birthMonth: "2010-06", ...extra });
const taxOf = (plan: ReturnType<typeof flatPlan>, year = 2027, who = A) => project(plan, who).find((r) => r.year === year)!.incomeTax;
/** Salary minus lump sums for work expenses and special expenses. */
const taxable = 75_000 - 1_230 - 36;

const family = (extra = {}, household = {}) => {
  const plan = flatPlan({ household, b: { planningAge: 60 }, cashflows: [salary("a", 75_000)] });
  return planSchema.parse({ ...plan, persons: [...plan.persons, child(extra)] });
};

it("uses work and special expenses instead of the lump sums, if higher", () => {
  const plan = (...taxRelief: object[]) => flatPlan({ b: null, a: { taxRelief }, cashflows: [salary("a", 75_000)] });
  expect(taxOf(plan())).toBe(incomeTax(taxable, v));
  expect(taxOf(plan(relief("workExpenses", 1_000), relief("specialExpenses", 30)))).toBe(incomeTax(taxable, v));
  expect(taxOf(plan(relief("workExpenses", 3_000), relief("specialExpenses", 500)))).toBe(incomeTax(71_500, v));
  expect(taxOf(plan(relief("taxCredit", 400)))).toBe(incomeTax(taxable, v) - 400);
});

it("ends relief in the given month", () => {
  const plan = flatPlan({ b: null, a: { taxRelief: [relief("taxCredit", 1_200, { end: "2028-07" })] }, cashflows: [salary("a", 75_000)] });
  const full = incomeTax(taxable, v);
  expect([2027, 2028, 2029].map((year) => taxOf(plan, year))).toEqual([full - 1_200, full - 600, full]);
});

it("gives each parent half of the allowance until the Kindergeld ends", () => {
  const full = incomeTax(taxable, v);
  const withChild = incomeTax(taxable - 4_878, v) + 1_554;
  expect(withChild).toBeLessThan(full);
  expect(taxOf(family(), 2027)).toBe(withChild);
  expect(taxOf(family(), 2034)).toBe(full); // 23 in June 2033
  // Six months until the age of 17, so half of both amounts
  expect(taxOf(family({ childBenefitUntilAge: 17 }), 2027)).toBe(incomeTax(taxable - 2_439, v) + 777);
});

it("gives the survivor both halves", () => {
  const plan = family({ birthMonth: "2030-01" }); // b dies at the end of 2040
  expect(taxOf(plan, 2040)).toBe(incomeTax(taxable - 4_878, v) + 1_554);
  expect(taxOf(plan, 2041)).toBe(incomeTax(taxable - 9_756, v) + 3_108);
});

it("compares the stated net salary without refunds", () => {
  const plan = example();
  const bare = planSchema.parse({ ...plan, persons: plan.persons.map((p) => (p.role === "adult" ? { ...p, taxRelief: [] } : { ...p, childBenefitUntilAge: 0 })) });
  expect(monthlyNet(plan, "robin")).toBe(monthlyNet(bare, "robin"));
});
