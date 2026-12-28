import { HOUSEHOLD, metrics, project, type Metrics, type Row, type View } from "../engine/index.ts";
import { ageAtYearEnd, monthAfterAge } from "../engine/time.ts";
import type { Adult, Plan } from "../schema.ts";

export const adultsOf = (plan: Plan) => plan.persons.filter((p): p is Adult => p.role === "adult");
export const childrenOf = (plan: Plan) => plan.persons.filter((p) => p.role === "child");
export const personName = (plan: Plan, id: string) => plan.persons.find((p) => p.id === id)?.name ?? id;

/** "all" or the id of a person. */
export const viewOf = (who: string): View => (who === "all" ? HOUSEHOLD : { type: "person", id: who });

export const isChild = (plan: Plan, who: string) => childrenOf(plan).some((c) => c.id === who);

/** The stock shown by the curve: a child's own depot, otherwise what may cover retirement. */
export const curveValue = (row: Row, child: boolean) => (child ? row.liquid + row.reserved : row.liquid);

/** Ages of the person, or of every adult still alive then. */
export const agesIn = (plan: Plan, who: string, year: number): number[] =>
  adultsOf(plan).filter((p) => (adultsOf(plan).some((a) => a.id === who) ? p.id === who : ageAtYearEnd(p, year) <= p.planningAge)).map((p) => ageAtYearEnd(p, year));

export type Status = "lasts" | "tight" | "runsOut";

export const statusOf = (m: Metrics): Status => (m.lastsUntil !== null ? "runsOut" : m.tightFrom !== null ? "tight" : "lasts");

export const incomeOf = (r: Row) => r.employment + r.otherIncome + r.statutoryPension + r.privatePension + r.disabilityBenefit;

export function withEquityReturn(plan: Plan, delta: number): Plan {
  return { ...plan, assumptions: plan.assumptions.map((a) => (a.id === "return-equity" ? { ...a, value: a.value + delta } : a)) };
}

export const retirementYear = (p: Adult, age = p.retirementAge) => Math.floor(monthAfterAge(p, age) / 12);

export function childAt18(plan: Plan, id: string): { year: number; value: number } | null {
  const birth = Number(plan.persons.find((p) => p.id === id)!.birthMonth.slice(0, 4));
  const row = project(plan, viewOf(id)).find((r) => r.year === birth + 18);
  return row ? { year: row.year, value: curveValue(row, true) } : null;
}

/** The year to look at first: the start of retirement, for children the year they turn 18. */
export const startYear = (plan: Plan, who: string): number =>
  (isChild(plan, who) ? childAt18(plan, who)?.year : metrics(plan, viewOf(who)).retirementYear) ?? plan.household.firstYear;

export const isStale = (asOf: string, today = new Date()) => {
  const limit = new Date(today);
  limit.setFullYear(limit.getFullYear() - 1);
  return new Date(asOf) < limit;
};

/** Per month in the first full year of retirement. Pensions can exceed the expenses, then nothing comes from the savings. */
export const fromSavings = (m: Metrics) => (m.monthlyGap === null ? null : Math.max(0, m.monthlyGap));

/** Success rate as cases out of 100. Rounding never turns "almost" into "always" or "never". */
export function outOf100({ successes, runs }: { successes: number; runs: number }): number {
  const rounded = Math.round((successes / runs) * 100);
  if (successes < runs && rounded === 100) return 99;
  return successes > 0 && rounded === 0 ? 1 : rounded;
}

export { metrics, project, type Metrics, type Row };
