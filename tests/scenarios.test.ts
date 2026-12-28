import { expect, it } from "vitest";
import { metrics, project, viewOf } from "../src/ui/model.ts";
import { byTopic, compare, topicOf } from "../src/ui/scenarios/compare.ts";
import type { Plan } from "../src/schema.ts";
import { example } from "./helpers.ts";
import { applyScenario, mergeScenario, type Overrides } from "../src/ui/scenarios/variant.ts";

const plan = example();
const outcome = (p: Plan, who: string) => ({ plan: p, metrics: metrics(p, viewOf(who)), rows: project(p, viewOf(who)) });
const scenario = (id: string) => applyScenario(plan, plan.scenarios.find((s) => s.id === id)!);
const simulation = (outOf100: number, leanest = 1) => ({ runs: 1000, successes: outOf100 * 10, lowLastsUntil: null, leanest: { median: leanest, low: leanest }, years: [] });
const same = { base: simulation(56), variant: simulation(56) };
const result = (variant: Plan, odds: Parameters<typeof compare>[3] = same, who = "all", base = plan) =>
  JSON.parse(JSON.stringify(compare(who, outcome(base, who), outcome(variant, who), odds)).replace(/[\u00a0\u202f]/g, " ")) as ReturnType<typeof compare>;
const changes = (r: ReturnType<typeof compare>) => r.figures.map((f) => f.change && `${f.change.tone}: ${f.change.text}`);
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

it("leads with how long the money lasts", () => {
  const shorter = result(scenario("return-low"), { base: simulation(56), variant: simulation(25) });
  expect(shorter).toMatchObject({ headline: "Reicht 8 Jahre kürzer", tone: "worse" });
  expect(shorter.figures.map((f) => f.value)).toEqual(["2075", "25 von 100", expect.stringMatching(/€$/)]);
  expect(changes(shorter)).toEqual(["worse: 8 Jahre kürzer", "worse: 31 weniger", expect.stringMatching(/^worse: [\d.]+ € weniger$/)]);
  expect(result(plan, same, "all", scenario("return-low"))).toMatchObject({ headline: "Reicht jetzt bis zum Ende", tone: "better" });
});

it("leads with the simulation if the money lasts as long as before", () => {
  const odds = (variant: number) => ({ base: simulation(56), variant: simulation(variant) });
  expect(result(scenario("marriage"), odds(65))).toMatchObject({ headline: "Das ist sicherer", tone: "better" });
  expect(result(scenario("live-to-100"), odds(51))).toMatchObject({ headline: "Das ist riskanter", tone: "worse" });
  expect(result(scenario("live-to-100"), odds(56))).toMatchObject({ headline: "Wird knapper", tone: "worse" });
  expect(result(scenario("live-to-100"), odds(51)).figures.at(-1)).toMatchObject({ name: "Zum Rentenbeginn", change: { text: "unverändert" } });
  // Nothing is claimed before the simulation is done.
  expect(result(scenario("marriage"), null)).toMatchObject({ headline: "Reicht wie im Basisplan", tone: null });
});

it("plays down small differences", () => {
  expect(result(plan)).toMatchObject({ headline: "Kaum ein Unterschied", tone: "same" });
  const small = result(plan, { base: simulation(56), variant: simulation(54) });
  expect(small.headline).toBe("Kaum ein Unterschied");
  expect(changes(small)).toEqual(["same: unverändert", "same: kaum Unterschied (−2)", "same: unverändert"]);
  expect(result(plan, { base: simulation(56), variant: simulation(53) }).headline).toBe("Das ist riskanter");
  expect(result(scenario("return-high")).headline).toBe("Gleich sicher, mehr Geld");
});

it("says when a withdrawal rule gets its safety from cuts", () => {
  const cut = { base: simulation(56), variant: simulation(69, 0.73) };
  const rule = result(scenario("withdraw-percentage"), cut);
  expect(rule).toMatchObject({ headline: "Das ist sicherer, aber sparsamer", tone: "mixed" });
  expect(rule.figures.find((f) => f.name === "Gedeckte Ausgaben")).toMatchObject({ value: "73 %", change: { tone: "worse", text: "27 Punkte weniger" } });
  expect(result(plan, cut).figures.map((f) => f.name)).not.toContain("Gedeckte Ausgaben");
});

it("compares the depot of a child, and every scenario for every person", () => {
  const child = plan.persons.find((p) => p.role === "child")!.id;
  expect(result(scenario("return-high"), null, child)).toMatchObject({ headline: "Mehr Geld mit 18", tone: "better", figures: [{ name: "Depot mit 18" }] });
  for (const s of plan.scenarios) for (const p of plan.persons) expect(result(scenario(s.id), same, p.id).figures.every((f) => f.change)).toBe(true);
});
