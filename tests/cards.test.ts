import { expect, it } from "vitest";
import { compareYear, flowSummary, keyFigures, savingsCard, wealthCard, yearSign, yearTitle } from "../src/ui/cards.ts";
import { metrics, project, viewOf } from "../src/ui/model.ts";
import { example } from "./helpers.ts";

const plan = example();
const sum = (parts: { value: number }[]) => parts.reduce((s, p) => s + p.value, 0);

it("sums up the money flows of a year", () => {
  const rows = project(plan);
  const { retirementYear } = metrics(plan);
  const text = (year: number) => flowSummary("all", rows.find((r) => r.year === year)!, 5_000).replace(/\s/g, " ");
  expect(flowSummary("all", { ...rows[0]!, withdrawals: 0, withdrawalTax: 0 }, 5_000)).toMatch(/^5\.000\s€ im Monat\. /);
  expect(text(retirementYear!)).toMatch(/^5\.000 € im Monat, davon [\d.]+ € aus dem Vermögen\. /);
  expect(flowSummary("all", { ...rows[0]!, shortfall: 1_200 }, 0)).toMatch(/100\s€ fehlen/);
});

it("shows only key figures that apply to the view", () => {
  const names = (who: string) => keyFigures(plan, who, metrics(plan, viewOf(who))).map((f) => f.name);
  expect(names("all")).toEqual(["Zum Rentenbeginn", "Davon im Monat", "Kim frühestens", "Robin frühestens"]);
  expect(names("kim")).toEqual(["Zum Rentenbeginn", "Davon im Monat", "Rente frühestens"]);
  expect(keyFigures(plan, "all", { ...metrics(plan), monthlyGap: -50 })[1]!.value).toMatch(/^0/);
});

it("adds up the net worth", () => {
  for (const row of project(plan)) expect(sum(wealthCard(plan, "all", row).parts)).toBeCloseTo(row.netWorth, 5);
});

it("shows the savings of a child without adding them up", () => {
  const child = plan.persons.find((p) => p.role === "child")!.id;
  expect(savingsCard(plan, child).separate).toBe(true);
});

it("names the selected year with everyone alive", () => {
  const rows = project(plan);
  expect(yearTitle(plan, "all", 2054)).toBe("Euer Jahr 2054");
  expect(yearTitle(plan, "kim", 2054)).toBe("Kims Jahr 2054");
  expect(yearSign(plan, "all", rows[0]!).when).toMatch(/^\d{4} · \d+ und \d+ Jahre$/);
  const last = rows.at(-1)!;
  expect(yearSign(plan, "all", last).when.split(" und ")).toHaveLength(plan.persons.filter((p) => p.role === "adult" && last.ages[p.id]! <= p.planningAge).length || 1);
  expect(yearSign(plan, "all", { ...rows[0]!, liquid: 1_400_000 }, { variant: { ...rows[0]!, liquid: 1_150_400 } }).values.map((v) => v.text)).toEqual(["1,40 Mio. €", "1,15 Mio. €", "-250 Tsd. €"]);
  const range = (low: number, high: number) => yearSign(plan, "all", rows[0]!, undefined, { low, high }).values[1]!.text;
  expect(range(966_000, 2_600_000)).toBe("966 Tsd. bis 2,60 Mio. €");
  expect(range(1_200_000, 2_600_000)).toBe("1,20 bis 2,60 Mio. €");
  expect(range(0, 300_000)).toBe("0 bis 300 Tsd. €");
});

it("compares a year of plan and variant", () => {
  const amount = (text: string) => Number(text.replace(/[^\d-]/g, ""));
  for (const row of project(plan)) {
    const lines = compareYear(plan, "all", row, { ...row, liquid: row.liquid + 5_000 });
    expect(lines.filter((l) => l.difference).map((l) => l.difference!.replace(/\s/g, " "))).toEqual(["+5.000 €"]);
    // What comes in pays for what goes out. Amounts are rounded, and tiny ones left out.
    const of = (name: string) => amount(lines.find((l) => l.name === name)?.base ?? "0");
    const uses = of("Ausgaben und Kredite") + of("Steuern und Abgaben") + of("Vorsorge und Sparen");
    expect(Math.abs(of("Einnahmen") + of("Aus dem Ersparten") + of("Nicht gedeckt") - uses)).toBeLessThan(10);
  }
});
