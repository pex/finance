import type { Adult, Plan } from "../schema.ts";
import { fixedReturns } from "./returns/fixed.ts";
import { simulate, type Flows, type Spending, type Stocks, type YearResult } from "./simulate.ts";
import { ageAtYearEnd, monthAfterAge } from "./time.ts";
import type { RealEuro, ReturnSeries } from "./types.ts";

type Real<T> = { [K in keyof T]: RealEuro };

/** One output row, all amounts in today's euros. */
export interface Row extends Real<Flows>, Real<Stocks> {
  year: number;
  /** Age of every person at year end. */
  ages: Record<string, number>;
  netWorth: RealEuro;
  /** The expenses by category. */
  spending: Real<Spending>;
  /** Price level at year end, to convert stocks into prices of that year. */
  priceEnd: number;
  /** Assets of the children, never included in the other stocks. */
  children: RealEuro;
}

export type View = { type: "household" } | { type: "person"; id: string };
export const HOUSEHOLD: View = { type: "household" };

const adultsOf = (plan: Plan) => plan.persons.filter((p): p is Adult => p.role === "adult");

/** The plan already includes the scenarios, see applyScenarios. */
export function project(plan: Plan, view: View = HOUSEHOLD, returns: ReturnSeries = fixedReturns(plan)): Row[] {
  if (view.type === "person" && !plan.persons.some((p) => p.id === view.id)) throw new Error(`Unknown person "${view.id}"`);
  const years = simulate(plan, returns, { household: view.type === "household" });
  return years.flatMap((y) => {
    const ids = view.type === "household" ? adultsOf(plan).map((p) => p.id) : [view.id];
    if (view.type === "person" && !y.persons[view.id]!.alive) return [];
    return [toRow(plan, y, ids)];
  });
}

function toRow(plan: Plan, y: YearResult, ids: string[]): Row {
  const selected = ids.map((id) => y.persons[id]!);
  const sum = <T extends object>(items: T[], factor: number): Real<T> => {
    const total: Record<string, number> = {};
    for (const item of items) for (const [k, v] of Object.entries(item)) total[k] = (total[k] ?? 0) + (v as number) / factor;
    return total as Real<T>;
  };
  // Flows in prices at the start of the year, stocks in prices at year end.
  const flows = sum(selected.map((p) => p.flows), y.priceStart);
  const spending = sum(selected.map((p) => p.spending), y.priceStart);
  const stocks = sum(selected.map((p) => p.stocks), y.priceEnd);
  const kids = plan.persons.filter((p) => p.role === "child").map((p) => y.persons[p.id]!.stocks);
  return {
    year: y.year,
    ages: Object.fromEntries(plan.persons.map((p) => [p.id, ageAtYearEnd(p, y.year)])),
    priceEnd: y.priceEnd,
    ...flows,
    ...stocks,
    spending,
    netWorth: stocks.liquid + stocks.reserved + stocks.pensionContracts + stocks.property + stocks.business - stocks.debt,
    children: kids.reduce((s, k) => s + (k.liquid + k.reserved) / y.priceEnd, 0),
  };
}

export interface Metrics {
  /** Accounts and depots at the end of the year before the first full year of retirement. */
  assetsAtRetirement: RealEuro | null;
  /** Expenses, instalments, taxes and insurance minus pensions, per month in the first full year of retirement. */
  monthlyGap: RealEuro | null;
  retirementYear: number | null;
  /** Last year without a shortfall. null means the money lasts until the end of the projection. */
  lastsUntil: number | null;
  endYear: number;
  /**
   * Median monthly shortfall after the year in which the money runs out. Inheritance tax and one-off
   * expenses do not count. null unless every one of those years has a shortfall.
   */
  laterShortfall: RealEuro | null;
  /** Pensions are paid in the last year without a shortfall and in every year after it. */
  pensionsContinue: boolean;
  /** First year in retirement whose assets cover fewer than TIGHT_YEARS further years like it. */
  tightFrom: number | null;
  /** Year in full retirement with the smallest share of the planned expenses, and the amount covered per month. */
  leanest: { year: number; share: number; monthly: RealEuro } | null;
}

/** Money counts as tight below this many years of withdrawals. */
export const TIGHT_YEARS = 3;

/** What everyday life takes from the assets in a year. Inheritance tax and one-off expenses do not recur. */
const recurringNeed = (r: Row): RealEuro =>
  Math.max(0, r.withdrawals + r.withdrawalTax + r.shortfall - r.inheritanceTax - r.spending.oneOff);

type Coverage = Record<"expenses" | "plannedExpenses" | "shortfall" | "inheritanceTax", number>;
/** Expenses that are paid for. A shortfall caused by inheritance tax does not count as missing everyday money. */
const covered = (f: Coverage): number => Math.max(0, f.expenses - Math.max(0, f.shortfall - f.inheritanceTax));
export const coveredShare = (f: Coverage): number => (f.plannedExpenses > 0 ? covered(f) / f.plannedExpenses : 1);

export function metrics(plan: Plan, view: View = HOUSEHOLD, returns?: ReturnSeries): Metrics {
  const rows = project(plan, view, returns);
  const people = adultsOf(plan).filter((p) => view.type === "household" || p.id === view.id);
  const endYear = rows.at(-1)?.year ?? plan.household.firstYear;
  const short = rows.find((r) => r.shortfall > 1);
  const lastsUntil = short ? short.year - 1 : null;
  const later = afterMoneyRunsOut(rows, lastsUntil);
  if (people.length === 0) return { assetsAtRetirement: null, monthlyGap: null, retirementYear: null, lastsUntil, endYear, ...later, tightFrom: null, leanest: null };

  // First year in which everyone in the view is retired all year.
  const retirementYear = fullRetirementYear(people);
  const row = rows.find((r) => r.year === retirementYear);
  const before = rows.find((r) => r.year === retirementYear - 1);
  return {
    assetsAtRetirement: before?.liquid ?? null,
    monthlyGap: row
      ? (row.expenses + row.debtService + row.health + row.socialInsurance + row.incomeTax + row.capitalTax -
          row.statutoryPension - row.privatePension - row.disabilityBenefit - row.otherIncome) / 12
      : null,
    retirementYear,
    lastsUntil,
    endYear,
    ...later,
    tightFrom: rows.find((r) => r.year >= retirementYear && recurringNeed(r) > 1 && r.liquid < TIGHT_YEARS * recurringNeed(r))?.year ?? null,
    leanest: rows
      .filter((r) => r.year >= retirementYear)
      .map((r) => ({ year: r.year, share: coveredShare(r), monthly: covered(r) / 12 }))
      .reduce<Metrics["leanest"]>((low, r) => (low === null || r.share < low.share - 1e-9 ? r : low), null),
  };
}

function afterMoneyRunsOut(rows: Row[], lastsUntil: number | null): Pick<Metrics, "laterShortfall" | "pensionsContinue"> {
  if (lastsUntil === null) return { laterShortfall: null, pensionsContinue: false };
  // The first year with a shortfall is still partly paid from the assets, so it would understate the amount.
  const years = rows.filter((r) => r.year > lastsUntil + 1);
  const missing = years.map((r) => Math.max(0, r.shortfall - r.inheritanceTax - r.spending.oneOff) / 12).sort((a, b) => a - b);
  const middle = missing.length / 2;
  return {
    laterShortfall: years.length > 0 && years.every((r) => r.shortfall > 1)
      ? (missing[Math.ceil(middle) - 1]! + missing[Math.floor(middle)]!) / 2
      : null,
    pensionsContinue: rows.filter((r) => r.year >= lastsUntil).every((r) => r.statutoryPension + r.privatePension > 1),
  };
}

export const fullRetirementYear = (people: readonly Adult[]): number =>
  Math.max(...people.map((p) => Math.ceil(monthAfterAge(p, p.retirementAge) / 12)));

/** Earliest retirement age in whole years at which the household's money lasts. The other person stays unchanged. */
export function earliestRetirementAge(plan: Plan, personId: string, maximum = 75): number | null {
  const person = adultsOf(plan).find((p) => p.id === personId);
  if (!person) throw new Error(`Unknown person "${personId}"`);
  for (let age = Math.max(40, ageAtYearEnd(person, plan.household.firstYear)); age <= maximum; age++) {
    const variant: Plan = { ...plan, persons: plan.persons.map((p) => (p.id === personId ? { ...person, retirementAge: age } : p)) };
    if (project(variant).every((r) => r.shortfall <= 1)) return age;
  }
  return null;
}

/**
 * Monthly net salary in the first year: after tax, social insurance and health insurance.
 * Leaves out child allowances, further deductions and tax credits, because they arrive as a refund and not on the payslip.
 */
export function monthlyNet(plan: Plan, personId: string): RealEuro {
  const persons = plan.persons.map((p) => (p.role === "adult" ? { ...p, taxRelief: [] } : { ...p, childBenefitUntilAge: 0 }));
  const row = project({ ...plan, persons }, { type: "person", id: personId })[0]!;
  return (row.employment - row.incomeTax - row.socialInsurance - row.health) / 12;
}
