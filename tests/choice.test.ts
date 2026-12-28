import { expect, it } from "vitest";
import { applyScenario } from "../src/ui/scenarios/variant.ts";
import { isUnchanged, NOTHING, reachableYear, scenarioOf, slidersOf, withMove, type Choice } from "../src/ui/scenarios/choice.ts";
import { example } from "./helpers.ts";

const plan = example();
const sliders = slidersOf(plan, false);
const variant = (choice: Partial<Choice>) => applyScenario(plan, scenarioOf(plan, sliders, { ...NOTHING, ...choice }, "household"));

it("applies templates, sliders and the rule on top of the plan", () => {
  expect(variant({})).toEqual({ ...variant({}), persons: plan.persons, cashflows: plan.cashflows, assumptions: plan.assumptions });
  const changed = variant({ active: ["retire-63"], adjusted: { "retire-kim": 60, spending: 0.5 }, rule: "dynamic" });
  expect(changed.persons.map((p) => "retirementAge" in p && p.retirementAge).slice(0, 2)).toEqual([60, 63]);
  expect(changed.household.withdrawal.rule).toBe("dynamic");
  const share = (p: typeof plan, category: string) => p.cashflows.filter((c) => c.direction === "expense" && c.category === category).map((c) => "retirementShare" in c && c.retirementShare);
  expect(share(changed, "food")).toEqual(share(plan, "food").map((s) => Number(s) / 2));
  expect(share(changed, "children")).toEqual(share(plan, "children"));
});

it("offers children only what concerns their depot", () => {
  expect(slidersOf(plan, true).map((s) => s.key)).toEqual(["return-equity", "inflation"]);
});

it("moves retirement with its slider and forgets events that are back in place", () => {
  const year = reachableYear(plan, "persons.kim", 2049);
  expect(withMove(plan, NOTHING, "persons.kim", year).adjusted).toEqual({ "retire-kim": 63 });
  expect(reachableYear(plan, "persons.kim", 1990)).toBe(reachableYear(plan, "persons.kim", 2000));
  const active = { ...NOTHING, active: ["sell-house"] };
  const moved = withMove(plan, active, "events.sale-house", 2040);
  expect(moved.moves).toEqual({ "sale-house": 2040 });
  expect(withMove(plan, moved, "events.sale-house", 2056).moves).toEqual({});
  expect([isUnchanged(NOTHING), isUnchanged(moved)]).toEqual([true, false]);
});
