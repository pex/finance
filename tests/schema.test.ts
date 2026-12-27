import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { applyScenarios } from "../src/scenario.ts";
import { formatPlan, planJsonSchema, planSchema } from "../src/schema.ts";
import { example, examplePath } from "./helpers.ts";

const broken = (change: (plan: any) => void) => {
  const plan = structuredClone(example()) as any;
  change(plan);
  return planSchema.safeParse(plan).error?.issues.map((i) => i.message).join("\n") ?? "valid";
};

it("keeps the example plan formatted", () => {
  expect(formatPlan(example())).toBe(readFileSync(examplePath, "utf8"));
});
it("keeps plan.schema.json up to date", () => {
  expect(JSON.parse(readFileSync(new URL("../plan.schema.json", import.meta.url), "utf8"))).toEqual(JSON.parse(JSON.stringify(planJsonSchema())));
});
it("checks shares and references", () => {
  expect(broken((p) => (p.household.defaultSplit[0].share = 0.6))).toMatch(/nicht 1/);
  expect(broken((p) => (p.positions[0].owners[0].person = "nobody"))).toMatch(/nobody/);
  expect(broken((p) => (p.positions.find((x: any) => x.id === "loan-house").securedBy = "nothing"))).toMatch(/nothing/);
  expect(broken((p) => (p.cashflows[0].id = p.cashflows[1].id))).toMatch(/doppelt/);
  expect(broken((p) => p.assumptions.shift())).toMatch(/inflation/);
});
it("rejects unknown fields and impossible contracts", () => {
  expect(broken((p) => (p.positions[0].iban = "x"))).not.toBe("valid");
  expect(broken((p) => (p.positions.find((x: any) => x.id === "ruerup-kim").payout = "lumpSum"))).toMatch(/Kapitalauszahlung/);
});
it("reports typos in scenarios", () => {
  const plan = example();
  const using = (target: string) => {
    plan.scenarios[0]!.overrides = [{ target, value: 1 }];
    return () => applyScenarios(plan, [plan.scenarios[0]!.id]);
  };
  expect(using("persons.nobody.retirementAge")).toThrow(/gibt es nicht/);
  expect(using("household.typo")).toThrow();
  expect(using("__proto__.x")).toThrow(/gibt es nicht/);
});
