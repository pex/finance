import { expect, it } from "vitest";
import { childCards, monthCard, wealthCard } from "../src/ui/cards.ts";
import { metrics, project, viewOf } from "../src/ui/model.ts";
import { example } from "./helpers.ts";

const plan = example();
const sum = (parts: { value: number }[]) => parts.reduce((s, p) => s + p.value, 0);
const digits = (text: string) => Number(text.replace(/\D/g, ""));

it("splits the income before retirement and covers the expenses afterwards", () => {
  const { retirementYear } = metrics(plan);
  for (const row of project(plan)) {
    const retired = row.year >= retirementYear!;
    const card = monthCard(plan, "all", row, retired);
    expect(card.title).toBe(retired ? "So wird euer Bedarf gedeckt" : "So verteilt sich euer Einkommen");
    // More may come in than needed after retirement, and savings drawn on before it are listed on top.
    if (!retired && !card.parts.some((p) => p.name === "Aus Vermögen")) expect(Math.abs(sum(card.parts) - digits(card.amount))).toBeLessThan(1);
    if (retired) expect(sum(card.parts)).toBeGreaterThan(digits(card.amount) - 1);
  }
});

it("adds up the net worth", () => {
  for (const row of project(plan)) expect(sum(wealthCard(plan, "all", row).parts)).toBeCloseTo(row.netWorth, 5);
});

it("shows the savings of a child without adding them up", () => {
  const child = plan.persons.find((p) => p.role === "child")!.id;
  const [wealth, savings] = childCards(plan, child, project(plan, viewOf(child))[0]!);
  expect(wealth!.title).toMatch(/^Vermögen Ende/);
  expect(savings!.separate).toBe(true);
});
