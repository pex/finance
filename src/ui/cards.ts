import { BLUE, GREEN, LIGHT, RED, YELLOW } from "./colors.ts";
import { euro, thousands } from "./format.ts";
import * as M from "./model.ts";
import type { Plan } from "../schema.ts";

export interface Part {
  name: string;
  value: number;
  color: string;
}

/** An amount and what it consists of. */
export interface CardData {
  title: string;
  amount: string;
  unit?: string;
  parts: Part[];
  /** The parts do not add up to the amount, so they get no bar. */
  separate?: boolean;
  format: (value: number) => string;
  notes: string[];
}

const notes = (...list: (string | false)[]) => list.filter((n) => n !== false);

export function wealthCard(plan: Plan, who: string, row: M.Row): CardData {
  return {
    title: "Gesamtvermögen",
    amount: thousands(row.netWorth),
    unit: `Ende ${row.year}`,
    format: thousands,
    parts: [
      { name: "Konten und Depots", value: row.liquid + row.reserved, color: BLUE },
      { name: "Rentenverträge", value: row.pensionContracts, color: GREEN },
      { name: "Immobilie", value: row.property, color: LIGHT },
      { name: "Firma", value: row.business, color: YELLOW },
      { name: "Schulden", value: -row.debt, color: RED },
    ],
    notes: notes(who !== "all" && Math.abs(row.equalization) >= 100 &&
      `${M.personName(plan, who)} hat bis dahin ${thousands(Math.abs(row.equalization))} ${row.equalization > 0 ? "mehr" : "weniger"} für Kredite und Instandhaltung gezahlt, als dem Eigentum entspricht.`),
  };
}

/** What the diagram of the money flows leaves open. */
export function flowSummary(who: string, row: M.Row, total: number): string {
  const drawn = (row.withdrawals + row.withdrawalTax) / 12;
  const support = row.supportGiven / 12;
  return notes(
    `${euro(total)} im Monat${drawn >= 1 ? `, davon ${euro(drawn)} aus dem Vermögen` : ""}.`,
    row.shortfall >= 12 && `${euro(row.shortfall / 12)} fehlen.`,
    who === "all" && support >= 1 && `Eine Person springt mit ${euro(support)} für die andere ein.`,
    row.plannedSavings - row.savings >= 12 &&
      `Im Plan stehen ${euro(row.plannedSavings / 12)} Sparraten. Jede Person spart aber nur, was nach ihren eigenen Ausgaben übrig bleibt.`,
    "Ein Klick auf einen Posten zeigt die Annahmen dahinter.",
  ).join(" ");
}

export interface KeyFigure {
  name: string;
  value: string;
  detail: string;
}

/** The figures that do not depend on the selected year. */
export function keyFigures(plan: Plan, who: string, m: M.Metrics): KeyFigure[] {
  const adults = M.adultsOf(plan).filter((p) => who === "all" || p.id === who);
  return [
    ...(m.assetsAtRetirement === null ? [] : [{ name: "Zum Rentenbeginn", value: thousands(m.assetsAtRetirement), detail: `Ende ${m.retirementYear! - 1}` }]),
    ...(m.monthlyGap === null ? [] : [{ name: "Davon im Monat", value: euro(M.fromSavings(m)!), detail: "im ersten Rentenjahr" }]),
    ...adults.map((p) => ({ name: adults.length > 1 ? `${p.name} frühestens` : "Rente frühestens", value: M.earliestText(plan, p), detail: `geplant ${M.retirementText(p)}` })),
  ];
}

export function savingsCard(plan: Plan, who: string): CardData {
  const depots = plan.positions.filter((p) => p.kind === "depot").filter((p) => p.owners[0]!.person === who);
  return {
    title: "Sparrate der Eltern",
    amount: euro(depots.reduce((s, d) => s + d.monthlyContribution, 0)),
    unit: "im Monat",
    format: euro,
    separate: true,
    parts: plan.cashflows.filter((c) => c.concerns === who).map((c) => ({ name: c.name, value: c.monthlyAmount, color: c.direction === "income" ? GREEN : YELLOW })),
    notes: ["Beträge aus dem Plan. Wann sie gelten, steht unter Annahmen."],
  };
}
