import type { Adult, Cashflow, ExpenseCategory, Moment, Person, Plan, PlanEvent, PositionOf, Shares } from "../schema.ts";
import { pensionSubsidy, statutoryHealth } from "./health/contributions.ts";
import { loanYear } from "./loans/schedule.ts";
import { assumption, toNominalRate } from "./returns/fixed.ts";
import { advanceLumpSum, capitalTax, sellForNet } from "./tax/capital.ts";
import { assessedTax, businessSaleTaxable, jointTaxShares } from "./tax/income.ts";
import { inheritanceTax } from "./tax/inheritance.ts";
import { annuityTaxableShare, pensionTaxableShare, socialValues, taxValues } from "./tax/values.ts";
import { ageAtYearEnd, monthAfterAge, monthsInYear, parseMonth, resolveMoment } from "./time.ts";
import type { NominalEuro, ReturnSeries } from "./types.ts";
import { adjustExpenses, withdrawalBudget, type WithdrawalState } from "./withdrawal/rules.ts";

/** Yearly values of a person. Flows in prices of the year, stocks at year end. */
export interface Flows {
  employment: NominalEuro;
  otherIncome: NominalEuro;
  statutoryPension: NominalEuro;
  privatePension: NominalEuro;
  disabilityBenefit: NominalEuro;
  /** Proceeds from sales and contracts, after paying off loans. */
  proceeds: NominalEuro;
  incomeTax: NominalEuro;
  capitalTax: NominalEuro;
  inheritanceTax: NominalEuro;
  socialInsurance: NominalEuro;
  health: NominalEuro;
  expenses: NominalEuro;
  /** Expenses before a withdrawal rule raised or cut them. */
  plannedExpenses: NominalEuro;
  debtService: NominalEuro;
  pensionContributions: NominalEuro;
  savings: NominalEuro;
  /** Savings in the plan. Each person only saves what is left after their own expenses. */
  plannedSavings: NominalEuro;
  /** The part of the savings that goes into the depots of the children. */
  childSavings: NominalEuro;
  /** Net withdrawals from accounts and depots, including support for the other person. */
  withdrawals: NominalEuro;
  /** Tax on the sales behind the withdrawals, included in capitalTax and paid from the same sales. */
  withdrawalTax: NominalEuro;
  supportReceived: NominalEuro;
  supportGiven: NominalEuro;
  /** Need that no assets cover any more. */
  shortfall: NominalEuro;
}

export interface Stocks {
  /** Accounts and depots that cover retirement. */
  liquid: NominalEuro;
  reserved: NominalEuro;
  pensionContracts: NominalEuro;
  property: NominalEuro;
  business: NominalEuro;
  debt: NominalEuro;
  /** Accumulated amount paid above (+) or below (-) the share owned. */
  equalization: NominalEuro;
}

/** The expenses by category. Maintenance and rent count as housing. */
export type Spending = Record<ExpenseCategory | "oneOff", NominalEuro>;

export interface PersonYear {
  flows: Flows;
  spending: Spending;
  stocks: Stocks;
  alive: boolean;
  retiredMonths: number;
}

export interface YearResult {
  year: number;
  /** Price level at the start and end of the year, start of the first year = 1. */
  priceStart: number;
  priceEnd: number;
  persons: Record<string, PersonYear>;
}

export interface SimulationOptions {
  /** Household view: partners step in for and inherit from each other. */
  household: boolean;
}

const zeroFlows = (): Flows => ({
  employment: 0,
  otherIncome: 0,
  statutoryPension: 0,
  privatePension: 0,
  disabilityBenefit: 0,
  proceeds: 0,
  incomeTax: 0,
  capitalTax: 0,
  inheritanceTax: 0,
  socialInsurance: 0,
  health: 0,
  expenses: 0,
  plannedExpenses: 0,
  debtService: 0,
  pensionContributions: 0,
  savings: 0,
  plannedSavings: 0,
  childSavings: 0,
  withdrawals: 0,
  withdrawalTax: 0,
  supportReceived: 0,
  supportGiven: 0,
  shortfall: 0,
});

const zeroSpending = (): Spending => ({ housing: 0, food: 0, children: 0, mobility: 0, insurance: 0, leisure: 0, other: 0, oneOff: 0 });

interface Holding {
  source: PositionOf<"depot"> | PositionOf<"account">;
  owner: string;
  value: NominalEuro;
  costBasis: NominalEuro;
}

interface Contract {
  source: PositionOf<"pensionContract">;
  value: NominalEuro;
  paid: NominalEuro;
  annuityMonthly: NominalEuro;
  exemptMonthly: NominalEuro;
  taxableShare: number;
  started: boolean;
}

type ShareMap = Map<string, number>;
const toMap = (shares: Shares): ShareMap => new Map(shares.map((s) => [s.person, s.share]));

/** Survivor's pension (Witwenrente) and the allowance before own income is deducted (§ 97 SGB VI). */
const WIDOW_SHARE = 0.55;
const WIDOW_ALLOWANCE_POINTS = 26.4;

export function simulate(plan: Plan, returns: ReturnSeries, options: SimulationOptions): YearResult[] {
  const { household, persons } = plan;
  const adults = persons.filter((p): p is Adult => p.role === "adult");
  const children = persons.filter((p) => p.role === "child");
  const first = household.firstYear;
  const firstMonth = first * 12;
  const last = lastYear(plan);

  const retirement = new Map(adults.map((p) => [p.id, monthAfterAge(p, p.retirementAge)]));
  const alive = (p: Adult, year: number) => ageAtYearEnd(p, year) <= p.planningAge;
  const at = (m: Moment) => resolveMoment(m, persons);
  const eventsOf = <T extends PlanEvent["type"]>(type: T) =>
    plan.events.filter((e): e is Extract<PlanEvent, { type: T }> => e.type === type);
  const sales = eventsOf("sale");
  const losses = eventsOf("incomeLoss");
  const oneOffs = eventsOf("oneOff");
  const marriageYear =
    household.maritalStatus === "married" ? -Infinity : Math.min(Infinity, ...eventsOf("marriage").map((e) => e.year));

  // --- State ---------------------------------------------------------------------
  const holdings: Holding[] = plan.positions.flatMap((source) =>
    source.kind === "depot" || source.kind === "account"
      ? source.owners.map((o) => ({
          source,
          owner: o.person,
          value: source.value * o.share,
          costBasis: source.kind === "depot" ? source.costBasis * o.share : 0,
        }))
      : [],
  );
  const loans = plan.positions
    .filter((p) => p.kind === "loan")
    .map((source) => ({
      source,
      balance: source.balance,
      accruedInterest: source.accruedInterest,
      owners: toMap(source.owners),
      split: toMap(source.split ?? household.defaultSplit),
    }));
  const properties = plan.positions
    .filter((p) => p.kind === "property")
    .map((source) => ({ source, value: source.value, owners: toMap(source.owners), split: toMap(source.split ?? household.defaultSplit) }));
  const businesses = plan.positions
    .filter((p) => p.kind === "business")
    .map((source) => ({ source, value: source.value, owners: toMap(source.owners) }));
  const contracts: Contract[] = plan.positions
    .filter((p) => p.kind === "pensionContract")
    .map((source) => ({
      source,
      value: source.value,
      paid: source.paidContributions,
      annuityMonthly: 0,
      exemptMonthly: 0,
      taxableShare: 1,
      started: false,
    }));
  const statutoryExempt = new Map<string, { monthly: NominalEuro }>();
  const equalization = new Map(adults.map((p) => [p.id, 0]));
  const realizedGains = new Map(adults.map((p) => [p.id, 0]));
  const buried = new Set<string>();
  const withdrawalStates = new Map<string, WithdrawalState>();

  let price = 1;
  let taxIndex = 1;
  let wageIndex = 1;
  let pensionIndex = 1;
  const cashflowSplits = new Map(plan.cashflows.map((c) => [c.id, toMap(c.split ?? household.defaultSplit)]));
  const cashflowIndex = new Map(plan.cashflows.map((c) => [c.id, 1]));
  const premiumIndex = new Map(adults.map((p) => [p.id, 1]));

  // --- Helpers ----------------------------------------------------------------------
  /** Share of a person. The survivor takes over the fraction `inherited` of a deceased person's share. */
  const portion = (split: ShareMap, p: Adult, year: number, inherited: number): number => {
    let share = split.get(p.id) ?? 0;
    if (options.household)
      for (const other of adults) if (other.id !== p.id && !alive(other, year)) share += (split.get(other.id) ?? 0) * inherited;
    return share;
  };
  const isLost = (p: Adult, month: number) =>
    losses.find((l) => l.person === p.id && month >= parseMonth(l.start) && month < parseMonth(l.start) + l.months);
  const countMonths = (year: number, test: (month: number) => boolean) => {
    let n = 0;
    for (let m = year * 12; m < year * 12 + 12; m++) if (test(m)) n++;
    return n;
  };
  const statutoryOf = (p: Adult) =>
    plan.positions.filter((x) => x.kind === "statutoryPension").filter((x) => x.owners[0]!.person === p.id);

  /** Monthly pension in today's values: accrued until work ends, then adjusted for early or late retirement. */
  const statutoryEntitlement = (p: Adult, pos: PositionOf<"statutoryPension">) => {
    const standard = monthAfterAge(p, pos.standardAge);
    const stop = retirement.get(p.id)!;
    const start = Math.max(stop, monthAfterAge(p, 63));
    const lost = losses
      .filter((l) => l.person === p.id)
      .reduce((n, l) => n + Math.max(0, Math.min(stop, parseMonth(l.start) + l.months) - Math.max(firstMonth, parseMonth(l.start))), 0);
    const share = standard > firstMonth ? Math.max(0, stop - firstMonth - lost) / (standard - firstMonth) : 1;
    const accrued = pos.earnedMonthlyAmount + (pos.expectedMonthlyAmount - pos.earnedMonthlyAmount) * share;
    const months = start - standard;
    const factor = months < 0 ? 1 + months * 0.003 : 1 + months * 0.005;
    return { start, monthly: (accrued + (pos.childRaising.included ? pos.childRaising.monthlyAmount : 0)) * factor };
  };

  const firstHolding = (owner: string, kind: "depot" | "account"): Holding => {
    const mine = holdings.filter((h) => h.owner === owner);
    const found = mine.find((h) => h.source.kind === kind && h.source.coversRetirement) ?? mine.find((h) => h.source.kind === "account" && h.source.coversRetirement);
    if (found) return found;
    // Without a matching position, a notional account collects surpluses.
    const created: Holding = {
      source: { kind: "account", id: `cash-${owner}`, name: "Verrechnungskonto", owners: [{ person: owner, share: 1 }], value: 0, coversRetirement: true },
      owner,
      value: 0,
      costBasis: 0,
    };
    holdings.push(created);
    return created;
  };
  const deposit = (h: Holding, amount: NominalEuro) => {
    h.value += amount;
    if (h.source.kind === "depot") h.costBasis += amount;
  };

  const results: YearResult[] = [];

  for (let year = first; year <= last; year++) {
    const { inflation, assets } = returns(year);
    const tv = taxValues(year);
    const sv = socialValues(year);
    const extraRate = Math.max(-sv.averageAdditionalRate, assumption(plan, "statutory-health-rate-change").value * (year - first));
    const living = adults.filter((p) => alive(p, year));
    const married = living.length === 2 && year >= marriageYear;
    const wasMarried = (deathYear: number) => deathYear > marriageYear;
    const flows = new Map(adults.map((p) => [p.id, zeroFlows()]));
    const f = (p: Adult) => flows.get(p.id)!;
    const spending = new Map(adults.map((p) => [p.id, zeroSpending()]));
    const spent = (p: Adult) => spending.get(p.id)!;

    // --- Inheritance at the start of the year --------------------------------------------------
    for (const dead of adults.filter((p) => !alive(p, year) && !buried.has(p.id))) {
      buried.add(dead.id);
      const heir = living[0];
      if (!options.household || !heir) continue;
      let estate = 0;
      const move = (owners: ShareMap): number => {
        const share = owners.get(dead.id) ?? 0;
        owners.delete(dead.id);
        if (share) owners.set(heir.id, (owners.get(heir.id) ?? 0) + share);
        return share;
      };
      for (const h of holdings.filter((x) => x.owner === dead.id)) {
        estate += h.value;
        h.owner = heir.id;
      }
      for (const x of properties) {
        const inherited = x.value * move(x.owners);
        // The family home is tax-free for spouses (§ 13 Abs. 1 Nr. 4b ErbStG).
        if (!(x.source.ownerOccupied && wasMarried(year))) estate += inherited;
      }
      for (const x of businesses) estate += x.value * move(x.owners);
      for (const x of loans) estate -= (x.balance + x.accruedInterest) * move(x.owners);
      f(heir).inheritanceTax += inheritanceTax(estate, wasMarried(year));
    }

    // --- Sales at the start of the year ----------------------------------------------------
    const saleTaxable = new Map<string, NominalEuro>();
    for (const sale of sales.filter((s) => s.year === year)) {
      const asset = [...properties, ...businesses].find((x) => x.source.id === sale.position)!;
      if (asset.value <= 0) continue;
      const gross = sale.price === undefined ? asset.value : sale.price * price;
      const net = gross * (1 - sale.costRate);
      const gain = net - asset.source.acquisitionCost;
      const { source } = asset;
      const taxFree = source.kind === "property" && (source.ownerOccupied || year * 12 - parseMonth(source.purchaseMonth) >= 120);
      for (const p of living) {
        const share = asset.owners.get(p.id) ?? 0;
        if (share <= 0) continue;
        f(p).proceeds += net * share;
        const taxable =
          source.kind === "business" ? businessSaleTaxable(gain * share, source.companyShare * share) : taxFree ? 0 : gain * share;
        saleTaxable.set(p.id, (saleTaxable.get(p.id) ?? 0) + taxable);
      }
      for (const loan of loans.filter((l) => l.source.securedBy === sale.position)) {
        for (const p of living) f(p).proceeds -= (loan.balance + loan.accruedInterest) * (loan.owners.get(p.id) ?? 0);
        loan.balance = 0;
        loan.accruedInterest = 0;
      }
      asset.value = 0;
    }

    // --- Loans and maintenance ----------------------------------------------------
    const pay = (amount: NominalEuro, split: ShareMap, owners: ShareMap, key: "debtService" | "expenses") => {
      for (const p of living) {
        const share = portion(split, p, year, 1);
        f(p)[key] += amount * share;
        if (key === "expenses") spent(p).housing += amount * share;
        equalization.set(p.id, equalization.get(p.id)! + amount * (share - (owners.get(p.id) ?? 0)));
      }
    };
    for (const loan of loans) {
      const step = loanYear(loan.source, loan, year);
      loan.balance = step.balance;
      loan.accruedInterest = step.accruedInterest;
      pay(step.paid, loan.split, loan.owners, "debtService");
    }
    for (const x of properties) if (x.value > 0) pay(x.source.annualMaintenance * price, x.split, x.owners, "expenses");

    const oneOffsNow = oneOffs.filter((e) => Math.floor(at(e.when) / 12) === year);

    // --- Income per person ---------------------------------------------------------------
    const facts = living.map((p) => {
      const flow = f(p);
      const age = ageAtYearEnd(p, year);
      const retired = retirement.get(p.id)!;
      const works = (m: number) => m < retired && !isLost(p, m);
      const benefitMonths = countMonths(year, (m) => m < retired && isLost(p, m)?.disabilityBenefits === true);
      const relief = (type: Adult["taxRelief"][number]["type"], months = 12) =>
        p.taxRelief
          .filter((x) => x.type === type)
          .reduce((s, x) => s + (x.annualAmount * price * Math.min(months, monthsInYear(year, -Infinity, x.end ? at(x.end) : Infinity))) / 12, 0);
      let deductions = Math.max(tv.specialExpensesAllowance * taxIndex, relief("specialExpenses"));
      let taxable = 0;
      let oneOffTaxable = saleTaxable.get(p.id) ?? 0;
      let pensionTaxable = 0;
      let hasFullInsurance = false;

      // Salary and tax-free income
      let employedMonths = 0;
      for (const c of plan.cashflows) {
        if (c.direction !== "income") continue;
        const split = cashflowSplits.get(c.id)!;
        const from = c.start ? at(c.start) : -Infinity;
        const to = c.end ? at(c.end) : Infinity;
        const monthly = c.monthlyAmount * cashflowIndex.get(c.id)!;
        if (c.category === "employment") {
          if (!split.has(p.id)) continue;
          const months = countMonths(year, (m) => m >= from && m < to && works(m));
          flow.employment += monthly * months;
          employedMonths = Math.max(employedMonths, months);
          if (c.socialInsurance === "full" && months > 0) hasFullInsurance = true;
        } else flow.otherIncome += monthly * monthsInYear(year, from, to) * portion(split, p, year, 1);
      }
      const bonus = oneOffsNow
        .filter((e) => e.taxedAs === "employment" && e.split![0]!.person === p.id)
        .reduce((s, e) => s + e.amount * price, 0);
      flow.employment += bonus;

      // Statutory pension
      let statutoryMonths = 0;
      for (const pos of statutoryOf(p)) {
        const { start, monthly } = statutoryEntitlement(p, pos);
        const months = monthsInYear(year, start, Infinity);
        const nominal = monthly * pensionIndex;
        if (months > 0) {
          let exempt = statutoryExempt.get(pos.id);
          if (!exempt) {
            exempt = { monthly: nominal * (1 - pensionTaxableShare(Math.floor(start / 12))) };
            statutoryExempt.set(pos.id, exempt);
          }
          flow.statutoryPension += nominal * months;
          pensionTaxable += Math.max(0, nominal - exempt.monthly) * months;
          statutoryMonths = Math.max(statutoryMonths, months);
        }
        const disability = pos.disabilityMonthlyAmount * pensionIndex * benefitMonths;
        flow.disabilityBenefit += disability;
        pensionTaxable += disability * pensionTaxableShare(year);
        if (disability > 0) statutoryMonths = Math.min(12, statutoryMonths + benefitMonths);
      }

      // Survivor's pension, reduced by 40 % of own income
      let widow = 0;
      const dead = adults.find((x) => x.id !== p.id && !alive(x, year));
      if (dead && options.household && wasMarried(birthYear(dead) + dead.planningAge + 1)) {
        const base = statutoryOf(dead).reduce((s, pos) => s + statutoryEntitlement(dead, pos).monthly, 0) * pensionIndex;
        const own = (flow.employment * 0.6 + flow.statutoryPension * 0.86) / 12;
        const over = Math.max(0, own - WIDOW_ALLOWANCE_POINTS * sv.pensionPointValue * pensionIndex);
        widow = Math.max(0, base * WIDOW_SHARE - over * 0.4) * 12;
        flow.statutoryPension += widow;
        pensionTaxable += widow * pensionTaxableShare(birthYear(dead) + dead.planningAge + 1);
      }

      // Rürup (tax-privileged basic pension) and private pension insurance
      let ruerupPaid = 0;
      let privateAnnuities = 0;
      let lumpSumCapital = 0;
      for (const c of contracts) {
        if (c.source.owners[0]!.person !== p.id) continue;
        const start = monthAfterAge(p, c.source.startAge);
        const half = Math.sqrt(1 + assets[c.source.assetClass] - c.source.annualCostRate);
        if (!c.started) {
          const monthly = c.source.monthlyContribution * (1 + c.source.annualContributionIncrease) ** (year - first);
          const active = countMonths(year, (m) => m < Math.min(start, retired));
          const waived = c.source.contributionWaiver ? Math.min(active, benefitMonths) : 0;
          const own = monthly * (active - waived);
          c.value = c.value * half + monthly * active;
          c.paid += own;
          flow.pensionContributions += own;
          if (c.source.type === "ruerup") ruerupPaid += own;
          const benefit = c.source.disabilityMonthlyAmount * Math.min(benefitMonths, countMonths(year, (m) => m < start));
          flow.disabilityBenefit += benefit;
          pensionTaxable += benefit * (c.source.type === "ruerup" ? pensionTaxableShare(year) : annuityTaxableShare(age));
          privateAnnuities += benefit;

          if (start < year * 12 + 12) {
            c.started = true;
            if (c.source.payout === "lumpSum") {
              const gain = Math.max(0, c.value - c.paid) * (1 - c.source.partialExemption);
              flow.proceeds += c.value;
              const favoured = c.source.startAge >= 62 && start - parseMonth(c.source.contractStart) >= 144;
              if (favoured) oneOffTaxable += gain / 2;
              else lumpSumCapital += gain;
            } else {
              c.annuityMonthly = (c.value / 10_000) * c.source.annuityFactor;
              c.taxableShare =
                c.source.type === "ruerup" ? pensionTaxableShare(Math.floor(start / 12)) : annuityTaxableShare(c.source.startAge);
              c.exemptMonthly = c.annuityMonthly * (1 - c.taxableShare);
            }
            c.value = 0;
          } else c.value *= half;
        } else c.annuityMonthly *= 1 + c.source.annuityIncrease;

        if (c.annuityMonthly > 0) {
          const months = monthsInYear(year, start, Infinity);
          const amount = c.annuityMonthly * months;
          flow.privatePension += amount;
          privateAnnuities += amount;
          pensionTaxable +=
            c.source.type === "ruerup" ? Math.max(0, c.annuityMonthly - c.exemptMonthly) * months : amount * c.taxableShare;
        }
      }

      // Capital income before withdrawals
      let capitalIncome = lumpSumCapital;
      for (const b of businesses) {
        const amount = b.value > 0 ? b.source.annualDistribution * price * (b.owners.get(p.id) ?? 0) : 0;
        flow.otherIncome += amount;
        capitalIncome += amount;
      }
      for (const h of holdings) {
        if (h.owner !== p.id) continue;
        if (h.source.kind === "account") capitalIncome += Math.max(0, h.value) * Math.max(0, assets.cash);
        else {
          const advance = advanceLumpSum(h.value, h.value * assets[h.source.assetClass], assumption(plan, "base-interest-rate").value);
          h.costBasis += advance;
          capitalIncome += advance * (1 - h.source.partialExemption);
        }
      }

      // Social insurance
      let healthDeductible = 0;
      if (hasFullInsurance) {
        const base = Math.min(flow.employment, sv.pensionCeiling * wageIndex);
        flow.socialInsurance = (base * (sv.pensionRate + sv.unemploymentRate)) / 2;
        deductions += (base * sv.pensionRate) / 2;
      }
      const uncovered = Math.max(0, 12 - employedMonths - statutoryMonths);
      const insurance = p.healthInsurance;
      if (insurance.type === "statutory") {
        const under25 = children.filter((c) => ageAtYearEnd(c, year) < 25).length;
        flow.health = statutoryHealth(
          {
            employment: flow.employment,
            statutoryPension: flow.statutoryPension + (statutoryMonths > 0 ? statutoryDisability(p, benefitMonths) : 0),
            otherIncome: privateAnnuities + capitalIncome + realizedGains.get(p.id)!,
            voluntaryMonths: insurance.retirementStatus === "voluntary" ? 12 - employedMonths : uncovered,
            uncoveredMonths: uncovered,
            childrenUnder25: under25,
            hasChildren: children.length > 0,
            index: wageIndex,
            extraRate,
          },
          sv,
        );
        healthDeductible = flow.health * (flow.employment > 0 ? 0.96 : 1);
      } else {
        const relief = insurance.relief && age >= insurance.relief.fromAge ? insurance.relief.monthlyAmount : 0;
        const premium = Math.max(0, insurance.monthlyAmount * premiumIndex.get(p.id)! - relief) * 12;
        const employer = Math.min(insurance.monthlyEmployerSubsidy * premiumIndex.get(p.id)! * employedMonths, premium / 2);
        const subsidy = employer + pensionSubsidy(flow.statutoryPension, premium, sv, extraRate);
        flow.health = Math.max(0, premium - subsidy);
        healthDeductible = Math.max(0, premium * insurance.deductibleShare - subsidy);
      }

      // Taxable income
      const statutoryTotal = hasFullInsurance ? Math.min(flow.employment, sv.pensionCeiling * wageIndex) * sv.pensionRate : 0;
      deductions += healthDeductible + Math.min(ruerupPaid, Math.max(0, tv.ruerupMaximum * wageIndex - statutoryTotal));
      const workExpenses = Math.max(tv.employeeAllowance * taxIndex, relief("workExpenses", employedMonths));
      const taxableSalary = (gross: NominalEuro) => Math.max(0, gross - workExpenses);
      taxable += taxableSalary(flow.employment - bonus);
      oneOffTaxable += taxableSalary(flow.employment) - taxableSalary(flow.employment - bonus);
      taxable += Math.max(0, pensionTaxable - tv.pensionerAllowance * taxIndex);
      return {
        p,
        flow,
        capitalIncome,
        lumpSumCapital,
        taxable: Math.max(0, taxable + oneOffTaxable - deductions),
        regularTaxable: Math.max(0, taxable - deductions),
        credits: relief("taxCredit"),
        allowance: tv.saverAllowance * taxIndex,
        /** Everyday expenses, which a withdrawal rule can change. */
        everyday: 0,
        everydayBy: new Map<ExpenseCategory, NominalEuro>(),
        /** One-off payments, which a withdrawal rule leaves out of its budget. */
        exceptional: -bonus,
      };
    });

    function statutoryDisability(p: Adult, months: number): NominalEuro {
      return statutoryOf(p).reduce((s, x) => s + x.disabilityMonthlyAmount, 0) * pensionIndex * months;
    }

    // --- Taxes ----------------------------------------------------------------------------
    // Each parent has half of the allowances and of the Kindergeld, a widowed parent has both halves.
    const halves = adults.length === 2 && living.length === 1 ? 2 : 1;
    const childRelief = children.flatMap((c) => {
      const months = monthsInYear(year, parseMonth(c.birthMonth), monthAfterAge(c, c.childBenefitUntilAge));
      if (months === 0) return [];
      return { allowance: (tv.childAllowance * taxIndex * halves * months) / 12, benefit: (tv.childBenefit * taxIndex * halves * months) / 2 };
    });
    const credits = facts.map((x) => x.credits);
    const taxesOn = (incomes: NominalEuro[]) =>
      married
        ? jointTaxShares(incomes, tv, taxIndex, { children: childRelief, credits: credits[0]! + credits[1]! })
        : incomes.map((x, i) => assessedTax([x], tv, taxIndex, { children: childRelief, credits: credits[i]! }));
    const taxes = taxesOn(facts.map((x) => x.taxable));
    const regularTaxes = taxesOn(facts.map((x) => x.regularTaxable));
    facts.forEach((x, i) => {
      x.flow.incomeTax = taxes[i]!;
      const result = capitalTax(x.capitalIncome, x.allowance);
      x.flow.capitalTax = result.tax;
      x.exceptional +=
        taxes[i]! - regularTaxes[i]! + result.tax - capitalTax(x.capitalIncome - x.lumpSumCapital, x.allowance).tax + x.flow.inheritanceTax;
      x.allowance = result.allowance;
    });

    // --- Expenses ------------------------------------------------------------------------------
    const retiredShare = (p: Adult) => monthsInYear(year, retirement.get(p.id)!, Infinity) / 12;
    const survivor = household.survivorExpenseShare;
    for (const c of plan.cashflows) {
      if (c.direction !== "expense") continue;
      const months = monthsInYear(year, c.start ? at(c.start) : -Infinity, c.end ? at(c.end) : Infinity);
      const amount = c.monthlyAmount * cashflowIndex.get(c.id)! * months;
      for (const x of facts) {
        const factor = 1 + (c.retirementShare - 1) * retiredShare(x.p);
        const own = amount * factor * portion(cashflowSplits.get(c.id)!, x.p, year, survivor);
        x.flow.expenses += own;
        spent(x.p)[c.category] += own;
        x.everyday += own;
        x.everydayBy.set(c.category, (x.everydayBy.get(c.category) ?? 0) + own);
      }
    }
    for (const s of sales) {
      if (year < s.year || s.followUpMonthlyRent === 0) continue;
      for (const p of living) {
        const rent = s.followUpMonthlyRent * 12 * price * portion(toMap(household.defaultSplit), p, year, 1);
        f(p).expenses += rent;
        spent(p).housing += rent;
      }
    }
    for (const e of oneOffsNow) {
      if (e.taxedAs === "employment") continue;
      for (const x of facts) {
        const amount = e.amount * price * portion(toMap(e.split ?? household.defaultSplit), x.p, year, 1);
        if (e.direction === "income") x.flow.otherIncome += amount;
        else {
          x.flow.expenses += amount;
          spent(x.p).oneOff += amount;
        }
        x.exceptional += e.direction === "income" ? -amount : amount;
      }
    }

    // --- Returns for the first half-year, then all payments at mid-year ----------------------------
    const growHalf = () => {
      for (const h of holdings) {
        const r = h.source.kind === "account" ? (h.value > 0 ? assets.cash : 0) : assets[h.source.assetClass];
        h.value *= Math.sqrt(1 + r);
      }
    };
    growHalf();

    /** Withdraws up to `need` net: accounts first, then depots. Returns what is missing. */
    const withdraw = (x: (typeof facts)[number], need: NominalEuro): NominalEuro => {
      let missing = need;
      const mine = holdings.filter((h) => h.owner === x.p.id && h.source.coversRetirement && h.value > 0);
      for (const h of mine.filter((m) => m.source.kind === "account")) {
        const taken = Math.min(missing, h.value);
        h.value -= taken;
        missing -= taken;
      }
      for (const h of mine) {
        if (h.source.kind !== "depot" || missing <= 1e-9) continue;
        const sale = sellForNet(missing, { value: h.value, costBasis: h.costBasis, partialExemption: h.source.partialExemption }, x.allowance);
        h.value -= sale.gross;
        h.costBasis -= sale.costBasis;
        x.allowance = sale.allowance;
        x.flow.capitalTax += sale.tax;
        x.flow.withdrawalTax += sale.tax;
        realizedGains.set(x.p.id, realizedGains.get(x.p.id)! + sale.taxableGain);
        missing -= sale.net;
      }
      x.flow.withdrawals += need - Math.max(0, missing);
      return missing > 1e-6 ? missing : 0;
    };

    const availableOf = (flow: Flows) =>
      flow.employment + flow.otherIncome + flow.statutoryPension + flow.privatePension + flow.disabilityBenefit +
      Math.min(0, flow.proceeds) - flow.incomeTax - flow.capitalTax - flow.inheritanceTax - flow.socialInsurance -
      flow.health - flow.expenses - flow.debtService - flow.pensionContributions;
    for (const { p, flow } of facts) {
      realizedGains.set(p.id, 0);
      if (flow.proceeds > 0) deposit(firstHolding(p.id, "depot"), flow.proceeds);
      flow.plannedExpenses = flow.expenses;
    }

    // A withdrawal rule starts with the first full year of retirement. Partners who support each other share one budget.
    if (household.withdrawal.rule !== "need") {
      const shared = options.household && household.mutualSupport;
      for (const group of shared ? [facts] : facts.map((x) => [x])) {
        if (group.length === 0 || group.some((x) => retirement.get(x.p.id)! > year * 12)) continue;
        const key = shared ? "household" : group[0]!.p.id;
        const state = withdrawalStates.get(key) ?? { previous: null };
        withdrawalStates.set(key, state);
        const ids = new Set(group.map((x) => x.p.id));
        const assetsNow = holdings.reduce((s, h) => s + (ids.has(h.owner) && h.source.coversRetirement ? Math.max(0, h.value) : 0), 0);
        const total = (of: (x: (typeof facts)[number]) => number) => group.reduce((s, x) => s + of(x), 0);
        const everyday = total((x) => x.everyday);
        const need = -total((x) => availableOf(x.flow) + x.exceptional);
        const change = adjustExpenses(everyday, need, withdrawalBudget(household.withdrawal, assetsNow, price, state), household.withdrawal.minimumShare);
        for (const x of group) {
          const own = change * (everyday > 0 ? x.everyday / everyday : 1 / group.length);
          x.flow.expenses += own;
          // The rule changes all everyday categories alike.
          if (x.everyday > 0) for (const [category, amount] of x.everydayBy) spent(x.p)[category] += (own * amount) / x.everyday;
          else spent(x.p).other += own;
        }
      }
    }

    const open = new Map<string, NominalEuro>();
    for (const x of facts) {
      const { p, flow } = x;
      const available = availableOf(flow);

      const plans = plan.positions.flatMap((d) => {
        if (d.kind !== "depot" || d.monthlyContribution === 0) return [];
        const child = children.find((c) => c.id === d.owners[0]!.person);
        const end = d.contributionEnd ? at(d.contributionEnd) : child ? monthAfterAge(child, 18) : retirement.get(p.id)!;
        const amount = d.monthlyContribution * price * monthsInYear(year, -Infinity, end) * portion(toMap(d.split ?? (child ? household.defaultSplit : d.owners)), p, year, 1);
        return amount > 0 ? [{ depot: d, amount, forChild: child !== undefined }] : [];
      });
      const planned = plans.reduce((s, x) => s + x.amount, 0);
      const scale = planned > 0 ? Math.min(1, Math.max(0, available) / planned) : 0;
      for (const { depot, amount } of plans)
        for (const o of depot.owners) {
          const h = holdings.find((h) => h.source.id === depot.id && h.owner === o.person) ?? holdings.find((h) => h.source.id === depot.id)!;
          deposit(h, amount * scale * o.share);
        }
      flow.savings = planned * scale;
      flow.plannedSavings = planned;
      flow.childSavings = plans.reduce((s, x) => s + (x.forChild ? x.amount : 0), 0) * scale;
      const rest = available - flow.savings;
      if (rest >= 0) deposit(firstHolding(p.id, household.surplusTo), rest);
      else open.set(p.id, withdraw(x, -rest));
    }

    for (const x of facts) {
      let missing = open.get(x.p.id) ?? 0;
      const partner = facts.find((y) => y !== x);
      if (missing > 0 && partner && options.household && household.mutualSupport) {
        const left = withdraw(partner, missing);
        x.flow.supportReceived = missing - left;
        partner.flow.supportGiven = missing - left;
        missing = left;
      }
      x.flow.shortfall = missing;
    }
    growHalf();

    // --- Year end --------------------------------------------------------------------------------------
    for (const x of properties) x.value *= 1 + assets.property;
    for (const x of businesses) x.value *= 1 + assets.business;
    const priceEnd = price * (1 + inflation);
    const result: YearResult = { year, priceStart: price, priceEnd, persons: {} };
    const owned = <T extends { value: number; owners: ShareMap }>(list: T[], id: string) =>
      list.reduce((s, x) => s + x.value * (x.owners.get(id) ?? 0), 0);
    for (const p of persons) {
      const mine = holdings.filter((h) => h.owner === p.id);
      const isAlive = p.role === "child" || alive(p, year);
      const sum = (covers: boolean) => mine.reduce((s, h) => s + (h.source.coversRetirement === covers ? h.value : 0), 0);
      result.persons[p.id] = {
        alive: isAlive,
        retiredMonths: p.role === "adult" ? monthsInYear(year, retirement.get(p.id)!, Infinity) : 0,
        flows: flows.get(p.id) ?? zeroFlows(),
        spending: spending.get(p.id) ?? zeroSpending(),
        stocks: isAlive
          ? {
              liquid: sum(true),
              reserved: sum(false),
              pensionContracts: contracts.reduce((s, c) => s + (c.source.owners[0]!.person === p.id ? c.value : 0), 0),
              property: owned(properties, p.id),
              business: owned(businesses, p.id),
              debt: loans.reduce((s, l) => s + (l.balance + l.accruedInterest) * (l.owners.get(p.id) ?? 0), 0),
              equalization: equalization.get(p.id) ?? 0,
            }
          : { liquid: 0, reserved: 0, pensionContracts: 0, property: 0, business: 0, debt: 0, equalization: 0 },
      };
    }
    results.push(result);

    // --- Indexation ------------------------------------------------------------------------------------
    price = priceEnd;
    const grow = (g: { value: number; basis: "real" | "nominal" }) => 1 + toNominalRate(g, inflation);
    taxIndex *= grow(assumption(plan, "tax-indexation"));
    wageIndex *= grow(assumption(plan, "wage-growth"));
    pensionIndex *= grow(assumption(plan, "statutory-pension-growth"));
    for (const c of plan.cashflows) cashflowIndex.set(c.id, cashflowIndex.get(c.id)! * grow(defaultIncrease(plan, c)));
    for (const p of adults)
      if (p.healthInsurance.type === "private") premiumIndex.set(p.id, premiumIndex.get(p.id)! * grow(p.healthInsurance.annualIncrease));
  }
  return results;
}

const birthYear = (p: Person): number => Number(p.birthMonth.slice(0, 4));

/** Last projected year: the oldest age planned for any adult. */
export const lastYear = (plan: Plan): number =>
  Math.max(...plan.persons.map((p) => (p.role === "adult" ? birthYear(p) + p.planningAge : -Infinity)));

const defaultIncrease = (plan: Plan, c: Cashflow) =>
  c.annualIncrease ??
  (c.direction === "income" && c.category === "employment" ? assumption(plan, "wage-growth") : { value: 0, basis: "real" as const });
