import { expect, it } from "vitest";
import { planSchema, type Plan } from "../src/schema.ts";
import { ageInYear, eventYear, moveEvents, plannedYear } from "../src/ui/scenarios/moves.ts";
import { example } from "./helpers.ts";
import { applyScenario, mergeScenario } from "../src/ui/scenarios/variant.ts";
import { timelineEvents } from "../src/ui/milestones.ts";

const variant = (plan: Plan, active: string[], moves: Record<string, number>) =>
  moveEvents(plan, mergeScenario(plan, active, [], "variante", "Variante", "household"), moves);
const roof = (when: unknown): Plan =>
  planSchema.parse({ ...example(), events: [{ type: "oneOff", id: "roof", name: "Dach", direction: "expense", amount: 40_000, when }] });
const yearOf = (plan: Plan, id: string) => eventYear(plan.events.find((e) => e.id === id)!, plan.persons);

it("moves events of the plan without changing the plan", () => {
  const plan = roof("2030-05");
  const before = structuredClone(plan);
  const s = variant(plan, [], { roof: 2034 });
  expect(s.overrides).toEqual([{ target: "events.roof.when", value: "2034-05" }]);
  expect(yearOf(applyScenario(plan, s), "roof")).toBe(2034);
  expect(plan).toEqual(before);
  expect(planSchema.safeParse({ ...plan, scenarios: [...plan.scenarios, s] }).success).toBe(true);
});

it("shifts the age of an event that depends on a birthday", () => {
  const plan = roof({ person: "kim", age: 60.5 });
  const planned = yearOf(plan, "roof");
  expect(yearOf(applyScenario(plan, variant(plan, [], { roof: planned - 3 })), "roof")).toBe(planned - 3);
});

it("moves every kind of event that a scenario adds", () => {
  const plan = example();
  for (const s of plan.scenarios) {
    for (const e of s.events) {
      const planned = plannedYear(plan, [s.id], `events.${e.id}`)!;
      const result = applyScenario(plan, variant(plan, [s.id], { [e.id]: planned + 2 }));
      expect(yearOf(result, e.id), e.id).toBe(planned + 2);
    }
  }
  expect(plannedYear(plan, [], "events.sale-house")).toBeUndefined();
  const start = applyScenario(plan, variant(plan, ["income-loss-kim"], { "loss-kim": 2035 })).events[0];
  expect(start).toMatchObject({ start: "2035-01", months: 24 });
});

it("names the events of scenarios on the timeline", () => {
  const plan = example();
  const names = (who: string) =>
    timelineEvents(applyScenario(plan, variant(plan, ["income-loss-kim", "marriage", "inflation-shock"], {})), who, 2080, 1_000_000).filter((e) => e.id?.startsWith("events.")).map((e) => e.name);
  expect(names("all")).toEqual(["Heirat", "Hohe Inflation", "Ausfall Kim"]);
  expect(names("robin")).toEqual(["Heirat", "Hohe Inflation"]);
});

it("finds the age for a year of retirement within the limits", () => {
  const kim = example().persons.find((p) => p.id === "kim")!;
  const planned = plannedYear(example(), [], "persons.kim")!;
  const age = ageInYear(kim, planned, 50, 75);
  expect(ageInYear(kim, planned + 1, 50, 75)).toBe(age + 1);
  expect(ageInYear(kim, 1990, 50, 75)).toBe(50);
  expect(ageInYear(kim, 2200, 50, 75)).toBe(75);
});
