import type { NominalEuro } from "../types.ts";

/** Abgeltungsteuer (flat tax on capital income): 25 % plus solidarity surcharge, without church tax. */
export const CAPITAL_TAX_RATE = 0.25 * 1.055;

/** Vorabpauschale (advance tax base, § 18 InvStG) of an accumulating fund, before Teilfreistellung (partial exemption). */
export function advanceLumpSum(openingValue: NominalEuro, growth: NominalEuro, baseRate: number): NominalEuro {
  return Math.max(0, Math.min(openingValue * 0.7 * baseRate, growth));
}

/** Uses up the Sparer-Pauschbetrag (saver's allowance) and returns the tax and what is left of it. */
export function capitalTax(income: NominalEuro, allowance: NominalEuro): { tax: NominalEuro; allowance: NominalEuro } {
  const used = Math.min(Math.max(0, income), allowance);
  return { tax: Math.max(0, income - used) * CAPITAL_TAX_RATE, allowance: allowance - used };
}

export interface FundSale {
  gross: NominalEuro;
  net: NominalEuro;
  tax: NominalEuro;
  taxableGain: NominalEuro;
  costBasis: NominalEuro;
  allowance: NominalEuro;
}

/** Sells enough to leave `need` after tax, at most the whole holding. */
export function sellForNet(
  need: NominalEuro,
  fund: { value: NominalEuro; costBasis: NominalEuro; partialExemption: number },
  allowance: NominalEuro,
): FundSale {
  const { value, costBasis, partialExemption } = fund;
  if (need <= 0 || value <= 0) return { gross: 0, net: 0, tax: 0, taxableGain: 0, costBasis: 0, allowance };
  const gainShare = Math.max(0, 1 - costBasis / value) * (1 - partialExemption);
  let gross = need;
  if (gross * gainShare > allowance) gross = (need - CAPITAL_TAX_RATE * allowance) / (1 - CAPITAL_TAX_RATE * gainShare);
  gross = Math.min(gross, value);
  const taxableGain = gross * gainShare;
  const result = capitalTax(taxableGain, allowance);
  return {
    gross,
    net: gross - result.tax,
    tax: result.tax,
    taxableGain,
    costBasis: costBasis * (gross / value),
    allowance: result.allowance,
  };
}
