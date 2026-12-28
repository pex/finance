import { BLUE, GREEN, LIGHT, RED, YELLOW } from "./colors.ts";
import { moneyFlows } from "./flows.ts";
import { difference, euro, short, thousands } from "./format.ts";
import * as M from "./model.ts";
import type { Plan } from "../schema.ts";
import { earliestText, genitive, retirementText } from "./wording.ts";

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
    ...adults.map((p) => ({ name: adults.length > 1 ? `${p.name} frühestens` : "Rente frühestens", value: earliestText(plan, p), detail: `geplant ${retirementText(p)}` })),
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

// --- The selected year -----------------------------------------------------------------------

/** Speaks to the household, and about a single person. */
export const yearTitle = (plan: Plan, who: string, year: number) =>
  `${who !== "all" ? genitive(M.personName(plan, who)) : M.adultsOf(plan).length > 1 ? "Euer" : "Dein"} Jahr ${year}`;

/** What the sign above the curve says about a year. */
export interface Sign {
  when: string;
  values: { kind: "only" | "base" | "variant" | "delta" | "range"; name?: string; text: string }[];
}

/** Names the unit once if both amounts share it. */
function rangeText({ low, high }: { low: number; high: number }): string {
  const [a, b] = [short(low), short(high)];
  const unit = /\s(Mio|Tsd)\. €$/;
  return `${unit.exec(a)?.[0] === unit.exec(b)?.[0] ? a.replace(unit, "") : a.replace(/\s€$/, "")} bis ${b}`;
}

/** With a comparison, a plan that ends before this year has no amount. */
export function yearSign(plan: Plan, who: string, base: M.Row | undefined, comparison?: { variant: M.Row | undefined }, spread?: { low: number; high: number }): Sign {
  const child = M.isChild(plan, who);
  const row = (base ?? comparison?.variant)!;
  const ages = plan.persons
    .filter((p) => (who === "all" ? p.role === "adult" : p.id === who))
    .filter((p) => p.role === "child" || row.ages[p.id]! <= p.planningAge)
    .map((p) => row.ages[p.id]!);
  const when = [String(row.year), ages.length > 0 && `${ages.join(" und ")} ${ages.at(-1) === 1 ? "Jahr" : "Jahre"}`].filter(Boolean).join(" · ");
  const value = (r: M.Row | undefined) => (r ? short(M.curveValue(r, child)) : "–");
  const range = spread ? [{ kind: "range" as const, name: "mittlere Hälfte", text: rangeText(spread) }] : [];
  if (!comparison) return { when, values: [{ kind: "only", text: value(base) }, ...range] };
  const { variant } = comparison;
  return {
    when,
    values: [
      { kind: "base", name: "Basisplan", text: value(base) },
      { kind: "variant", name: "Variante", text: value(variant) },
      ...(base && variant ? [{ kind: "delta" as const, text: difference(M.curveValue(variant, child) - M.curveValue(base, child), short) }] : []),
      ...range,
    ],
  };
}

export interface ComparedAmount {
  name: string;
  detail?: string;
  base: string;
  variant: string;
  /** Null if both are the same. */
  difference: string | null;
}

/** One year in the plan and in the variant. The amounts per month add up as in the diagram of the money flows. */
export function compareYear(plan: Plan, who: string, base: M.Row, variant: M.Row): ComparedAmount[] {
  const child = M.isChild(plan, who);
  const amounts = (row: M.Row) => {
    const { uses } = moneyFlows(row, plan.household.surplusTo);
    const to = (...names: string[]) => uses.filter((g) => names.includes(g.name)).reduce((s, g) => s + g.value, 0);
    return {
      income: M.incomeOf(row) / 12, drawn: (row.withdrawals + row.withdrawalTax) / 12, missing: row.shortfall / 12,
      spent: to("Wohnen und Kredite", "Alltag", "Kinder"), taxes: to("Steuern und Abgaben"), saved: to("Vorsorge und Sparen"),
      stock: M.curveValue(row, child),
    };
  };
  const [a, b] = [amounts(base), amounts(variant)];
  const line = (name: string, key: keyof typeof a, detail?: string, unit = 1): ComparedAmount => {
    const [x, y] = [Math.round(a[key] / unit) * unit, Math.round(b[key] / unit) * unit];
    return { name, detail, base: euro(x), variant: euro(y), difference: x === y ? null : difference(y - x, euro) };
  };
  if (child) return [line("Depot am Jahresende", "stock", undefined, 1_000)];
  return [
    line("Einnahmen", "income", "im Monat"),
    line("Aus dem Ersparten", "drawn", "im Monat"),
    ...(a.missing + b.missing >= 1 ? [line("Nicht gedeckt", "missing", "im Monat")] : []),
    line("Ausgaben und Kredite", "spent", "im Monat"),
    line("Steuern und Abgaben", "taxes", "im Monat"),
    line("Vorsorge und Sparen", "saved", "im Monat"),
    line("Erspartes am Jahresende", "stock", undefined, 1_000),
  ];
}
