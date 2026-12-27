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

/** Income tax and solidarity surcharge, with income splitting (Splittingverfahren) for two incomes. */
export function assessedTax(incomes: readonly NominalEuro[], v: TaxValues, index = 1): NominalEuro {
  const n = incomes.length;
  const sum = incomes.reduce((a, b) => a + b, 0);
  const tax = n * incomeTax(sum / n, v, index);
  return tax + solidarity(tax, n * v.solidarityThreshold * index);
}

/** Divides a joint tax in proportion to the individual taxes. */
export function jointTaxShares(incomes: readonly NominalEuro[], v: TaxValues, index = 1): NominalEuro[] {
  const joint = assessedTax(incomes, v, index);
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
