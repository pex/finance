import { expect, it } from "vitest";
import { flowSummary, keyFigures, savingsCard, wealthCard } from "../src/ui/cards.ts";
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
