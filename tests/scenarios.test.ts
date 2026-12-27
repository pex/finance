import { expect, it } from "vitest";
import { applyScenario, mergeScenario, metrics, project, viewOf, type Overrides } from "../src/ui/model.ts";
import { byTopic, effectText, oddsText, topicOf } from "../src/ui/scenarios.ts";
import type { Plan } from "../src/schema.ts";
import { example } from "./helpers.ts";

const plan = example();
const outcome = (p: Plan, who: string) => ({ plan: p, metrics: metrics(p, viewOf(who)), rows: project(p, viewOf(who)) });
const effect = (id: string, who = "all") => effectText(who, outcome(plan, who), outcome(applyScenario(plan, plan.scenarios.find((s) => s.id === id)!), who)).replace(/\s/g, " ");
const changed = (...overrides: Overrides) => mergeScenario(plan, [], overrides, "x", "X", "household");

it("groups scenarios by what they change", () => {
  const groups = byTopic(plan, plan.scenarios);
  expect(groups.flatMap((g) => g.scenarios)).toHaveLength(plan.scenarios.length);
  const topic = (id: string) => groups.find((g) => g.scenarios.some((s) => s.id === id))?.topic;
  expect(["retire-63", "withdraw-fixed", "inflation-shock", "income-loss-kim", "sell-house", "marriage"].map(topic))
    .toEqual(["Rente", "Rente", "Rendite und Inflation", "Einkommen und Ausgaben", "Vermögen", "Familie"]);
  expect(topicOf(plan, changed({ target: "household.asOf", value: "2027-01-01" }))).toBe("Weiteres");
  expect(topicOf(plan, changed())).toBe("Weiteres");
});

it("puts the effect of every scenario into words", () => {
  expect(effect("return-low")).toMatch(/^Reicht 8 Jahre kürzer\. [\d.]+ € weniger zum Rentenbeginn\.$/);
  expect(effect("return-high")).toMatch(/^[\d.]+ € mehr zum Rentenbeginn\.$/);
  for (const s of plan.scenarios) for (const who of ["all", ...plan.persons.map((p) => p.id)]) expect(effect(s.id, who)).toMatch(/\.$/);
  expect(effectText("all", outcome(plan, "all"), outcome(plan, "all"))).toBe("Am Ersparten ändert sich nichts.");
});

it("compares the simulations of plan and variant", () => {
  const simulation = (successes: number) => ({ runs: 1000, successes, lowLastsUntil: null, leanest: null, years: [] });
  expect(oddsText(simulation(762), simulation(549))).toBe("Reicht in 55 statt 76 von 100 Simulationen.");
  expect(oddsText(simulation(762), simulation(758))).toBe("Reicht wie im Basisplan in 76 von 100 Simulationen.");
});
