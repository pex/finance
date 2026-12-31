import type { Plan } from "../../schema.ts";

/** Draft: the example plan as it might look at the beginning, with estimates that the documents replace. */
const ESTIMATES: Record<string, object> = {
  "drv-robin": { expectedMonthlyAmount: 1500, earnedMonthlyAmount: 550, disabilityMonthlyAmount: 950 },
  "salary-robin": { monthlyAmount: 4100 },
  "loan-house": { balance: 300000, rate: 0.025, fixedUntil: "2032-06" },
  "depot-kim": { value: 60000, costBasis: 50000 },
  company: {}, "education-mika": {}, "education-juno": {},
};
export function draftPlan(plan: Plan): Plan {
  const estimate = <T extends { id: string }>(x: T): T => (x.id in ESTIMATES ? { ...x, ...ESTIMATES[x.id], note: "Geschätzt" } : x);
  return { ...plan, positions: plan.positions.map(estimate), cashflows: plan.cashflows.map(estimate), snapshots: [] };
}
