import type { NominalEuro } from "../types.ts";
import type { TaxValues } from "./values.ts";

/** Income tax schedule, § 32a EStG. `index` moves all thresholds: at 1.02 they are 2 % higher. */
export function incomeTax(taxableIncome: NominalEuro, v: TaxValues, index = 1): NominalEuro {
  const x = Math.floor(Math.max(0, taxableIncome) / index);
  let tax = 0;
  if (x > v.zone4End) tax = v.zone5[0] * x - v.zone5[1];
  else if (x > v.zone3End) tax = v.zone4[0] * x - v.zone4[1];
  else if (x > v.zone2End) {
    const z = (x - v.zone2End) / 10_000;
    tax = (v.zone3[0] * z + v.zone3[1]) * z + v.zone3[2];
  } else if (x > v.basicAllowance) {
    const y = (x - v.basicAllowance) / 10_000;
    tax = (v.zone2[0] * y + v.zone2[1]) * y;
  }
  return Math.floor(tax) * index;
}

/** Solidarity surcharge: 5.5 % with an exemption limit and a phase-in rate of 11.9 % (§§ 3, 4 SolZG). */
export function solidarity(tax: NominalEuro, threshold: NominalEuro): NominalEuro {
  return Math.max(0, Math.min(tax * 0.055, (tax - threshold) * 0.119));
}

/** What the assessment considers besides the incomes. */
export interface TaxRelief {
  /** One entry per child, the oldest first. Amounts per parent and year. */
  children: readonly { allowance: NominalEuro; benefit: NominalEuro }[];
  /** Tax credits (Steuerermäßigungen) of everybody assessed together. */
  credits: NominalEuro;
}

const NO_RELIEF: TaxRelief = { children: [], credits: 0 };

/**
 * Income tax and solidarity surcharge, with income splitting (Splittingverfahren) for two incomes.
 *
 * Günstigerprüfung (§ 31 EStG): a child's allowance counts if it saves more than the Kindergeld, which is then added to
 * the tax (§ 2 Abs. 6 EStG). Checked child by child from the oldest (BFH III R 86/07). The solidarity surcharge always
 * considers the allowances (§ 3 Abs. 2 SolZG).
 */
export function assessedTax(incomes: readonly NominalEuro[], v: TaxValues, index = 1, relief = NO_RELIEF): NominalEuro {
  const n = incomes.length;
  const average = incomes.reduce((a, b) => a + b, 0) / n;
  const taxAfter = (allowances: NominalEuro) => n * incomeTax(average - allowances, v, index);
  let deducted = 0;
  let tax = taxAfter(0);
  let benefits = 0;
  for (const child of relief.children) {
    const reduced = taxAfter(deducted + child.allowance);
    if (tax - reduced <= n * child.benefit) continue;
    deducted += child.allowance;
    tax = reduced;
    benefits += n * child.benefit;
  }
  const allAllowances = relief.children.reduce((s, c) => s + c.allowance, 0);
  const solidarityBase = Math.max(0, taxAfter(allAllowances) - relief.credits);
  return Math.max(0, tax + benefits - relief.credits) + solidarity(solidarityBase, n * v.solidarityThreshold * index);
}

/** Divides a joint tax in proportion to the individual taxes before any relief. */
export function jointTaxShares(incomes: readonly NominalEuro[], v: TaxValues, index = 1, relief = NO_RELIEF): NominalEuro[] {
  const joint = assessedTax(incomes, v, index, relief);
  const single = incomes.map((x) => assessedTax([x], v, index));
  const total = single.reduce((a, b) => a + b, 0);
  return single.map((t) => (total > 0 ? (joint * t) / total : 0));
}

/** § 17 EStG: taxable part of the gain after the allowance, under the Teileinkünfteverfahren (60 % of the gain is taxable). */
export function businessSaleTaxable(gain: NominalEuro, companyShare: number): NominalEuro {
  const taxable = gain * 0.6;
  if (taxable <= 0) return taxable;
  const reduction = Math.max(0, taxable - 36_100 * companyShare);
  return taxable - Math.min(taxable, Math.max(0, 9_060 * companyShare - reduction));
}
