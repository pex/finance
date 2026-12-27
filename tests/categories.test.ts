import { expect, it } from "vitest";
import { categories, marksOf } from "../src/ui/categories.ts";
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
