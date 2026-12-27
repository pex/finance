import type { NominalEuro } from "../types.ts";

const STEPS = [75_000, 300_000, 600_000, 6_000_000, 13_000_000, 26_000_000, Infinity];
const CLASS_1 = [0.07, 0.11, 0.15, 0.19, 0.23, 0.27, 0.3];

/**
 * Inheritance tax between partners (§§ 15 to 19 ErbStG), with nominal allowances.
 * Versorgungsfreibetrag (survivor's allowance) and Härteausgleich (relief just above a bracket) are left out on purpose.
 */
export function inheritanceTax(estate: NominalEuro, married: boolean): NominalEuro {
  const taxable = Math.floor(Math.max(0, estate - (married ? 500_000 : 20_000)) / 100) * 100;
  if (!married) return taxable * (taxable > 13_000_000 ? 0.5 : 0.3);
  return taxable * CLASS_1[STEPS.findIndex((s) => taxable <= s)]!;
}
