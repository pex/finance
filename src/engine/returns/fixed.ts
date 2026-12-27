import type { AssumptionId, Growth, Plan } from "../../schema.ts";
import type { ReturnSeries } from "../types.ts";

export const toNominalRate = (growth: Growth, inflation: number): number =>
  growth.basis === "nominal" ? growth.value : (1 + growth.value) * (1 + inflation) - 1;

export function assumption(plan: Plan, id: AssumptionId): Growth {
  const found = plan.assumptions.find((a) => a.id === id);
  if (!found) throw new Error(`Missing assumption "${id}"`);
  return found;
}

/** The same return every year. An inflation shock replaces inflation during its years. */
export function fixedReturns(plan: Plan): ReturnSeries {
  const base = assumption(plan, "inflation").value;
  const shocks = plan.events.filter((e) => e.type === "inflationShock");
  return (year) => {
    const inflation = shocks.find((s) => year >= s.fromYear && year < s.fromYear + s.years)?.rate ?? base;
    const of = (id: AssumptionId) => {
      const a = assumption(plan, id);
      // Nominal assumptions do not move during a shock: that is the actual damage done by inflation.
      return toNominalRate(a, inflation);
    };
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
  };
}
