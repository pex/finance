import { expect, it } from "vitest";
import { categories, marksOf, simulationBasis } from "../src/ui/categories.ts";
import { example } from "./helpers.ts";

const lines = (who = "all", plan = example()) => categories(plan, who).flatMap((c) => c.groups.flatMap((g) => g.lines.map((l) => ({ ...l, category: c.id }))));

it("shows every assumption, position and cashflow exactly once", () => {
  const plan = example();
  const ids = lines().flatMap((l) => l.id ?? []);
  const relief = plan.persons.flatMap((p) => (p.role === "adult" ? p.taxRelief : []));
  const expected = [...plan.persons, ...relief, ...plan.assumptions, ...plan.positions, ...plan.cashflows].map((x) => x.id);
  expect(ids.sort()).toEqual(expected.sort());
});

it("reads marks from names and notes", () => {
  expect(marksOf("Privat (fehlt, Annahme)")).toEqual(["missing"]);
  expect(marksOf("Karte", "Inhalt unbekannt")).toEqual(["missing"]);
  expect(marksOf("Haus", "Wert geschätzt")).toEqual(["estimated"]);
  expect(marksOf("Kita (Ende angenommen)")).toEqual(["estimated"]);
  expect(marksOf("Miete", undefined)).toEqual([]);
});

it("sums only what is paid today, by share of the view", () => {
  const plan = example();
  plan.cashflows = plan.cashflows.filter((c) => c.direction === "expense").slice(0, 2);
  Object.assign(plan.cashflows[0]!, { monthlyAmount: 1000, start: undefined, end: undefined, split: [{ person: "kim", share: 0.25 }, { person: "robin", share: 0.75 }] });
  Object.assign(plan.cashflows[1]!, { monthlyAmount: 500, start: "2040-01", end: undefined });
  const fact = (who: string) => categories(plan, who).find((c) => c.id === "expenses")!.facts[0]!.value.replace(/\s/g, " ");
  expect(fact("all")).toBe("1.000 €");
  expect(fact("kim")).toBe("250 €");
});

it("shows a child only what concerns the child", () => {
  const juno = lines("juno");
  expect(juno.map((l) => l.id)).toContain("juno");
  expect(juno.map((l) => l.id)).not.toContain("kim");
  expect(juno.some((l) => l.category === "contracts")).toBe(false);
});

it("marks which inputs of the simulation are measured, also without values in the plan", () => {
  const plan = example();
  const origins = (p = plan) => Object.fromEntries(lines("all", p).filter((l) => l.origin).map((l) => [l.name, `${l.origin} ${l.value.replace(/\s/g, " ")}`]));
  const bare = { ...plan, assumptions: plan.assumptions.filter((a) => !a.id.startsWith("volatility-")) };
  expect(origins(bare)).toEqual(origins());
  expect(origins(bare)).toMatchObject({
    "Schwankung Aktien": "measured 20,0 %",
    "Schwankung Immobilie": "assumed 10,0 %",
    "Nachwirken der Inflation": "measured 77,0 %",
    "Aktien und Inflation": "assumed −0,2",
  });
  expect(simulationBasis(bare).map((b) => b.title)).toEqual(["Gemessen", "Angenommen"]);

  const own = { ...plan, assumptions: plan.assumptions.map((a) => (a.id === "volatility-equity" ? { ...a, value: 0.15, source: "Datenblatt des ETF" } : a)) };
  expect(simulationBasis(own)[1]).toEqual({ title: "Aus der Plandatei", text: expect.stringMatching(/^Schwankung Aktien 15,0\s%\s\(Datenblatt des ETF\)\.$/) });
});
