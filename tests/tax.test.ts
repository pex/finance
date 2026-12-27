import { describe, expect, it } from "vitest";
import { advanceLumpSum, capitalTax, sellForNet } from "../src/engine/tax/capital.ts";
import { assessedTax, businessSaleTaxable, incomeTax, jointTaxShares, solidarity } from "../src/engine/tax/income.ts";
import { inheritanceTax } from "../src/engine/tax/inheritance.ts";
import { annuityTaxableShare, pensionTaxableShare, socialValues, taxValues } from "../src/engine/tax/values.ts";
import { pensionSubsidy, statutoryHealth } from "../src/engine/health/contributions.ts";

const v = taxValues(2026);
const sv = socialValues(2027);

describe("income tax", () => {
  it("follows the 2026 schedule", () => {
    expect(incomeTax(12_348, v)).toBe(0);
    expect(incomeTax(40_000, v)).toBe(7_209); // z = 2.2201: (173.10z + 2397)z + 1034.87
    expect(incomeTax(100_000, v)).toBe(30_864); // 42,000 - 11,135.63
    expect(incomeTax(300_000, v)).toBe(115_529); // 135,000 - 19,470.38
  });
  it("has no jumps between zones", () => {
    for (const x of [v.basicAllowance, v.zone2End, v.zone3End, v.zone4End])
      expect(incomeTax(x + 1, v) - incomeTax(x, v)).toBeLessThanOrEqual(1);
  });
  it("moves thresholds with the index", () => {
    expect(incomeTax(80_000, v, 2)).toBe(2 * incomeTax(40_000, v));
  });
  it("splits income for married couples and allocates the whole tax", () => {
    expect(assessedTax([80_000, 0], v)).toBe(2 * 7_209);
    const shares = jointTaxShares([80_000, 20_000], v);
    expect(shares[0]! + shares[1]!).toBeCloseTo(assessedTax([80_000, 20_000], v));
    expect(jointTaxShares([0, 0], v)).toEqual([0, 0]);
  });
  it("phases in the solidarity surcharge above the limit", () => {
    expect(solidarity(20_350, 20_350)).toBe(0);
    expect(solidarity(21_350, 20_350)).toBeCloseTo(119);
    expect(solidarity(100_000, 20_350)).toBeCloseTo(5_500);
  });
});

describe("child allowances and tax credits", () => {
  const child = { allowance: 4_878, benefit: 1_554 };
  it("keeps the Kindergeld when it is worth more", () => {
    expect(assessedTax([40_000], v, 1, { children: [child], credits: 0 })).toBe(7_209);
  });
  it("deducts the allowance and adds the Kindergeld when that is better", () => {
    // 42 % of 4,878 is 2,048.76, above 1,554
    expect(assessedTax([75_000], v, 1, { children: [child], credits: 0 })).toBe(Math.floor(0.42 * 70_122 - 11_135.63) + 1_554);
  });
  it("checks each child on its own", () => {
    // From 57,000 the first allowance saves more than the Kindergeld and the second one less.
    const saved = incomeTax(57_000, v) - incomeTax(57_000 - 4_878, v);
    const second = incomeTax(57_000 - 4_878, v) - incomeTax(57_000 - 2 * 4_878, v);
    const benefit = (saved + second) / 2;
    const children = [{ ...child, benefit }, { ...child, benefit }];
    expect(assessedTax([57_000], v, 1, { children, credits: 0 })).toBeCloseTo(incomeTax(57_000, v) - saved + benefit);
  });
  it("splits allowances like incomes for married couples", () => {
    expect(assessedTax([160_000, 0], v, 1, { children: [child], credits: 0 })).toBe(2 * assessedTax([80_000], v, 1, { children: [child], credits: 0 }));
  });
  it("always considers the allowances for the solidarity surcharge", () => {
    const small = { ...child, benefit: 10_000 };
    const reduced = incomeTax(85_000 - 4_878, v);
    expect(assessedTax([85_000], v, 1, { children: [small], credits: 0 })).toBeCloseTo(incomeTax(85_000, v) + solidarity(reduced, v.solidarityThreshold));
  });
  it("takes credits off the tax, but not below zero", () => {
    expect(assessedTax([40_000], v, 1, { children: [], credits: 209 })).toBe(7_000);
    expect(assessedTax([13_000], v, 1, { children: [], credits: 5_000 })).toBe(0);
  });
});

describe("capital income", () => {
  it("calculates the Vorabpauschale for €10,000 at a base rate of 3.20 %", () => {
    const advance = advanceLumpSum(10_000, 800, 0.032);
    expect(advance).toBeCloseTo(224);
    expect(capitalTax(advance * 0.7, 0).tax).toBeCloseTo(41.36, 1);
    expect(advanceLumpSum(10_000, -50, 0.032)).toBe(0);
  });
  it("sells exactly enough to cover the need after tax", () => {
    const fund = { value: 100_000, costBasis: 50_000, partialExemption: 0.3 };
    const sale = sellForNet(10_000, fund, 1_000);
    // 35 % of the proceeds are taxable.
    expect(sale.net).toBeCloseTo(10_000);
    expect(sale.tax).toBeCloseTo((sale.gross * 0.35 - 1_000) * 0.26375);
    expect(sale.costBasis).toBeCloseTo(sale.gross / 2);
    expect(sellForNet(2_000, fund, 1_000)).toMatchObject({ gross: 2_000, tax: 0, allowance: 300 });
  });
  it("sells at most the holding and does not tax losses", () => {
    const sale = sellForNet(50_000, { value: 10_000, costBasis: 12_000, partialExemption: 0.3 }, 0);
    expect(sale).toMatchObject({ gross: 10_000, net: 10_000, tax: 0 });
  });
});

it("applies the Teileinkünfteverfahren with its allowance", () => {
  expect(businessSaleTaxable(10_000, 1)).toBe(0); // 6,000 is below 9,060
  expect(businessSaleTaxable(70_000, 1)).toBeCloseTo(42_000 - (9_060 - 5_900));
  expect(businessSaleTaxable(200_000, 1)).toBe(120_000);
});

it("taxes inheritances with and without marriage", () => {
  expect(inheritanceTax(120_000, false)).toBe(30_000);
  expect(inheritanceTax(500_000, true)).toBe(0);
  expect(inheritanceTax(600_000, true)).toBe(11_000);
});

it("knows the taxable shares of statutory and private pensions", () => {
  expect(pensionTaxableShare(2027)).toBeCloseTo(0.845);
  expect(pensionTaxableShare(2053)).toBeCloseTo(0.975);
  expect(pensionTaxableShare(2060)).toBe(1);
  expect([55, 60, 62, 65, 67, 70, 75].map(annuityTaxableShare)).toEqual([0.26, 0.22, 0.21, 0.18, 0.17, 0.15, 0.11]);
});

describe("health insurance", () => {
  const base = { employment: 0, statutoryPension: 0, otherIncome: 0, voluntaryMonths: 0, uncoveredMonths: 0, childrenUnder25: 2, hasChildren: true, index: 1, extraRate: 0 };
  it("caps contributions from salary", () => {
    // 8.75 % health and 1.55 % long-term care insurance with two children
    expect(statutoryHealth({ ...base, employment: 60_000 }, sv)).toBeCloseTo(6_180);
    expect(statutoryHealth({ ...base, employment: 200_000 }, sv)).toBeCloseTo(76_500 * 0.103);
  });
  it("exempts private income for mandatory but not for voluntary members", () => {
    const pensioner = { ...base, childrenUnder25: 0, statutoryPension: 20_000, otherIncome: 10_000 };
    expect(statutoryHealth(pensioner, sv)).toBeCloseTo(20_000 * 0.1235);
    expect(statutoryHealth({ ...pensioner, voluntaryMonths: 12 }, sv)).toBeCloseTo(20_000 * 0.1235 + 10_000 * 0.205);
  });
  it("requires the minimum contribution without income", () => {
    expect(statutoryHealth({ ...base, childrenUnder25: 0, voluntaryMonths: 12, uncoveredMonths: 12 }, sv)).toBeCloseTo((49_560 / 3) * 0.205);
  });
  it("subsidises the privately insured by at most half", () => {
    expect(pensionSubsidy(12_000, 9_600, sv, 0)).toBeCloseTo(1_050);
    expect(pensionSubsidy(100_000, 9_600, sv, 0)).toBe(4_800);
  });
});
