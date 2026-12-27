import { readFileSync } from "node:fs";
import { planSchema, REQUIRED_ASSUMPTIONS, type Plan } from "../src/schema.ts";

export const examplePath = new URL("../examples/plan.json", import.meta.url);
export const example = (): Plan => planSchema.parse(JSON.parse(readFileSync(examplePath, "utf8")));

type Input = Record<string, unknown>;

/** Plan without inflation, returns and growth, so that everything can be checked by hand. */
export function flatPlan(parts: { a?: Input; b?: Input | null; household?: Input; assumptions?: Record<string, number> } & Input = {}): Plan {
  const { a, b, household, assumptions, ...rest } = parts;
  const adult = (id: string, extra: Input = {}) => ({
    id, name: id.toUpperCase(), role: "adult", birthMonth: "1980-01", retirementAge: 67, planningAge: 80,
    healthInsurance: { type: "private", monthlyAmount: 0, annualIncrease: { value: 0, basis: "real" } }, ...extra,
  });
  return planSchema.parse({
    version: 1,
    household: {
      asOf: "2026-12-31", firstYear: 2027, maritalStatus: "unmarried",
      defaultSplit: b === null ? [{ person: "a", share: 1 }] : [{ person: "a", share: 0.5 }, { person: "b", share: 0.5 }],
      ...household,
    },
    persons: b === null ? [adult("a", a)] : [adult("a", a), adult("b", b)],
    assumptions: REQUIRED_ASSUMPTIONS.map((id) => ({ id, value: assumptions?.[id] ?? 0, basis: "nominal", asOf: "2026-12-01", source: "Test" })),
    positions: [], cashflows: [], events: [], snapshots: [], scenarios: [], ...rest,
  });
}

export const own = (person: string) => [{ person, share: 1 }];
export const half = [{ person: "a", share: 0.5 }, { person: "b", share: 0.5 }];
export const account = (id: string, owners: unknown, value: number) => ({ kind: "account", id, name: id, owners, value, coversRetirement: true });
export const expense = (id: string, monthlyAmount: number, extra: Input = {}) => ({ direction: "expense", category: "other", id, name: id, monthlyAmount, ...extra });
