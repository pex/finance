import type { AssumptionId, Growth, Plan } from "../../schema.ts";
import type { ReturnSeries, YearReturns } from "../types.ts";

export const toNominalRate = (growth: Growth, inflation: number): number =>
  growth.basis === "nominal" ? growth.value : (1 + growth.value) * (1 + inflation) - 1;

export function assumption(plan: Plan, id: AssumptionId): Growth {
  const found = plan.assumptions.find((a) => a.id === id);
  if (!found) throw new Error(`Missing assumption "${id}"`);
  return found;
}

/** Inflation assumed for a year. An inflation shock replaces it during its years. */
export function plannedInflation(plan: Plan, year: number): number {
  for (const e of plan.events) if (e.type === "inflationShock" && year >= e.fromYear && year < e.fromYear + e.years) return e.rate;
  return assumption(plan, "inflation").value;
}

/** Nominal assumptions do not move with inflation: that is the actual damage done by inflation. */
export function nominalReturns(plan: Plan, inflation: number): YearReturns {
  const of = (id: AssumptionId) => toNominalRate(assumption(plan, id), inflation);
  return {
    inflation,
    assets: {
      equity: of("return-equity"),
      bonds: of("return-bonds"),
      cash: of("return-cash"),
      property: of("return-property"),
      business: of("return-business"),
    },
  };
}

/** The same return every year. */
export const fixedReturns = (plan: Plan): ReturnSeries => (year) => nominalReturns(plan, plannedInflation(plan, year));
