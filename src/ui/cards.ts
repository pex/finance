import { BLUE, GREEN, GREY, INK, LIGHT, PURPLE, RED, YELLOW } from "./colors.ts";
import { euro, thousands } from "./format.ts";
import { SURPLUS_LABELS } from "./labels.ts";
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
    title: `Gesamtvermögen Ende ${row.year}`,
    amount: thousands(row.netWorth),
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

/** Before retirement, where the income goes. Afterwards, what covers the expenses. */
export function monthCard(plan: Plan, who: string, row: M.Row, retired: boolean): CardData {
  const m = (yearly: number) => yearly / 12;
  const name = M.personName(plan, who);
  const tax = row.incomeTax + row.capitalTax + row.socialInsurance + row.health + row.inheritanceTax;
  const uses = row.expenses + row.debtService + tax + row.pensionContributions;
  if (retired)
    return {
      title: who === "all" ? "So wird euer Bedarf gedeckt" : `So wird der Bedarf von ${name} gedeckt`,
      amount: euro(m(uses)),
      unit: `im Monat, ${row.year}`,
      format: euro,
      parts: [
        { name: "Gesetzliche Rente", value: m(row.statutoryPension), color: BLUE },
        { name: "Rentenverträge", value: m(row.privatePension), color: GREEN },
        { name: "Andere Einnahmen", value: m(row.otherIncome + row.employment + row.disabilityBenefit), color: LIGHT },
        { name: "Aus Vermögen", value: m(row.withdrawals + row.withdrawalTax - (who === "all" ? 0 : row.supportGiven)), color: YELLOW },
        { name: "Nicht gedeckt", value: m(row.shortfall), color: RED },
      ],
      notes: notes(
        "Einschließlich Steuern und Krankenversicherung.",
        who === "all" && row.supportGiven >= 12 && `Davon springt eine Person mit ${euro(m(row.supportGiven))} im Monat für die andere ein.`,
      ),
    };
  const income = M.incomeOf(row);
  const rest = income - uses - row.savings;
  return {
    title: who === "all" ? "So verteilt sich euer Einkommen" : `So verteilt sich das Einkommen von ${name}`,
    amount: euro(m(income)),
    unit: `im Monat vor Steuern, ${row.year}`,
    format: euro,
    parts: [
      { name: "Alltag", value: m(row.expenses), color: LIGHT },
      { name: "Kreditraten", value: m(row.debtService), color: RED },
      { name: "Steuern und Versicherung", value: m(tax), color: GREY },
      { name: "Rentenverträge", value: m(row.pensionContributions), color: GREEN },
      { name: "Sparen für die Kinder", value: m(row.childSavings), color: PURPLE },
      { name: "Eigenes Sparen", value: m(row.savings - row.childSavings), color: BLUE },
      rest >= 0 ? { name: SURPLUS_LABELS[plan.household.surplusTo], value: m(rest), color: INK } : { name: "Aus Vermögen", value: m(-rest), color: YELLOW },
    ],
    notes: notes(row.plannedSavings - row.savings >= 12 &&
      `Im Plan stehen ${euro(m(row.plannedSavings))} Sparraten. Jede Person spart aber nur, was nach ihren eigenen Ausgaben übrig bleibt.`),
  };
}

export function childCards(plan: Plan, who: string, row: M.Row): CardData[] {
  const depots = plan.positions.filter((p) => p.kind === "depot").filter((p) => p.owners[0]!.person === who);
  const value = M.curveValue(row, true);
  return [
    {
      title: `Vermögen Ende ${row.year}`,
      amount: thousands(value),
      format: thousands,
      parts: depots.length ? [{ name: "Depot und Konto", value, color: BLUE }] : [],
      notes: [],
    },
    {
      title: "Sparrate der Eltern im Monat",
      amount: euro(depots.reduce((s, d) => s + d.monthlyContribution, 0)),
      format: euro,
      separate: true,
      parts: plan.cashflows.filter((c) => c.concerns === who).map((c) => ({ name: c.name, value: c.monthlyAmount, color: c.direction === "income" ? GREEN : YELLOW })),
      notes: ["Beträge aus dem Plan. Wann sie gelten, steht unter Annahmen."],
    },
  ];
}
