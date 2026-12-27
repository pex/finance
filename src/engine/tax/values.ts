/** Statutory values per year. Add new years here, the engine uses the latest matching entry. */
export interface TaxValues {
  year: number;
  basicAllowance: number;
  zone2End: number;
  zone3End: number;
  zone4End: number;
  zone2: readonly [number, number];
  zone3: readonly [number, number, number];
  zone4: readonly [number, number];
  zone5: readonly [number, number];
  solidarityThreshold: number;
  saverAllowance: number;
  employeeAllowance: number;
  pensionerAllowance: number;
  specialExpensesAllowance: number;
  ruerupMaximum: number;
  /** Per parent, child and year: Kinderfreibetrag plus the allowance for care, education and training. */
  childAllowance: number;
  /** Kindergeld per child and month, for both parents together. */
  childBenefit: number;
}

const tariff2026 = {
  // § 32a Abs. 1 EStG, from tax year 2026
  basicAllowance: 12_348,
  zone2End: 17_799,
  zone3End: 69_878,
  zone4End: 277_825,
  zone2: [914.51, 1_400],
  zone3: [173.1, 2_397, 1_034.87],
  zone4: [0.42, 11_135.63],
  zone5: [0.45, 19_470.38],
  // § 3 Abs. 3 SolZG
  solidarityThreshold: 20_350,
  // § 20 Abs. 9, § 9a, § 10c EStG
  saverAllowance: 1_000,
  employeeAllowance: 1_230,
  pensionerAllowance: 102,
  specialExpensesAllowance: 36,
  // § 32 Abs. 6 EStG: 3,414 + 1,464
  childAllowance: 4_878,
  // § 66 Abs. 1 EStG
  childBenefit: 259,
} as const;

export const TAX_VALUES: readonly TaxValues[] = [
  // § 10 Abs. 3 EStG: maximum contribution to the miners' pension insurance, rounded up
  { year: 2026, ...tariff2026, ruerupMaximum: 30_826 },
  // As of 2026-12-27 the tax reform has not been passed, so the 2026 schedule still applies.
  // €130,800 contribution ceiling * 24.7 %
  { year: 2027, ...tariff2026, ruerupMaximum: 32_308 },
];

export interface SocialValues {
  year: number;
  healthRate: number;
  reducedHealthRate: number;
  averageAdditionalRate: number;
  careRate: number;
  careChildDiscount: number;
  pensionRate: number;
  unemploymentRate: number;
  healthCeiling: number;
  pensionCeiling: number;
  referenceAmount: number;
  pensionPointValue: number;
}

export const SOCIAL_VALUES: readonly SocialValues[] = [
  {
    // Sozialversicherungsrechengrößen-Verordnung 2027, https://lohn-info.de/sozialversicherungsbeitraege2027.html
    year: 2027,
    healthRate: 0.146,
    reducedHealthRate: 0.14,
    averageAdditionalRate: 0.029,
    careRate: 0.036,
    careChildDiscount: 0.0025,
    pensionRate: 0.186,
    unemploymentRate: 0.026,
    healthCeiling: 76_500,
    pensionCeiling: 106_200,
    referenceAmount: 49_560,
    // Aktueller Rentenwert (value of one pension point) since 1 July 2026
    pensionPointValue: 42.52,
  },
];

const latest = <T extends { year: number }>(values: readonly T[], year: number): T =>
  values.findLast((v) => v.year <= year) ?? values[0]!;

export const taxValues = (year: number): TaxValues => latest(TAX_VALUES, year);
export const socialValues = (year: number): SocialValues => latest(SOCIAL_VALUES, year);

/** § 22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. aa EStG */
export function pensionTaxableShare(startYear: number): number {
  if (startYear >= 2058) return 1;
  if (startYear >= 2023) return 0.825 + (startYear - 2023) * 0.005;
  if (startYear >= 2020) return 0.8 + (startYear - 2020) * 0.01;
  return Math.max(0.5, 0.5 + (startYear - 2005) * 0.02);
}

/** § 22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb EStG, Alter 55 bis 75 */
const ANNUITY_SHARES = [26, 26, 25, 24, 23, 22, 22, 21, 20, 19, 18, 18, 17, 16, 15, 15, 14, 13, 13, 12, 11];
export const annuityTaxableShare = (age: number): number =>
  ANNUITY_SHARES[Math.min(75, Math.max(55, Math.floor(age))) - 55]! / 100;
