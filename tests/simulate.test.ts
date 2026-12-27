import { describe, expect, it } from "vitest";
import { earliestRetirementAge, metrics, project } from "../src/engine/index.ts";
import { applyScenarios } from "../src/scenario.ts";
import { account, example, expense, flatPlan, half, own } from "./helpers.ts";

const A = { type: "person", id: "a" } as const;
const B = { type: "person", id: "b" } as const;
const income = (id: string, person: string, monthlyAmount: number, extra = {}) =>
  ({ direction: "income", category: "taxFree", id, name: id, monthlyAmount, split: own(person), ...extra });

describe("withdrawals", () => {
  it("without returns the money lasts exactly as long as the savings", () => {
    const plan = flatPlan({ b: null, positions: [account("cash", own("a"), 60_000)], cashflows: [expense("life", 1_000)] });
    const rows = project(plan);
    expect(rows.slice(0, 6).map((r) => Math.round(r.liquid))).toEqual([48_000, 36_000, 24_000, 12_000, 0, 0]);
    expect(metrics(plan).lastsUntil).toBe(2031);
    expect(rows[5]!.shortfall).toBeCloseTo(12_000);
  });

  it("lets one person step in for the other, unless disabled", () => {
    const parts = { positions: [account("cash", own("b"), 100_000)], cashflows: [expense("life", 1_000, { split: own("a") })] };
    const row = project(flatPlan(parts))[0]!;
    expect(row).toMatchObject({ supportReceived: 12_000, supportGiven: 12_000, shortfall: 0, liquid: 88_000 });
    expect(project(flatPlan({ ...parts, household: { mutualSupport: false } }))[0]).toMatchObject({ shortfall: 12_000, liquid: 100_000 });
    expect(project(flatPlan(parts), A)[0]).toMatchObject({ shortfall: 12_000, supportReceived: 0 });
  });

  it("does not touch reserved assets", () => {
    const plan = flatPlan({ b: null, positions: [{ ...account("cash", own("a"), 50_000), coversRetirement: false }], cashflows: [expense("life", 100)] });
    expect(project(plan)[0]).toMatchObject({ shortfall: 1_200, reserved: 50_000 });
  });
});

describe("splits", () => {
  it("uses the household default when an item has no split", () => {
    const plan = flatPlan({ cashflows: [expense("shared", 1_000), expense("car", 100, { split: [{ person: "a", share: 0.6 }, { person: "b", share: 0.4 }] })] });
    expect(project(plan, A)[0]!.expenses).toBeCloseTo(6_720);
    expect(project(plan, B)[0]!.expenses).toBeCloseTo(6_480);
  });

  it("tracks the difference between payments and ownership", () => {
    const loan = { kind: "loan", id: "loan", name: "Kredit", owners: half, split: own("a"), balance: 12_000, rate: 0, monthlyPayment: 1_000 };
    const plan = flatPlan({ positions: [loan] });
    expect(project(plan, A)[0]!.equalization).toBeCloseTo(6_000);
    expect(project(plan, B)[0]!.equalization).toBeCloseTo(-6_000);
    expect(project(plan)[0]!.equalization).toBeCloseTo(0);
  });
});

describe("prices", () => {
  it("keeps real expenses constant and devalues cash", () => {
    const plan = flatPlan({ b: null, assumptions: { inflation: 0.1 }, positions: [account("cash", own("a"), 110_000)], cashflows: [expense("life", 100)] });
    const [one, two] = project(plan);
    expect(one!.liquid).toBeCloseTo((110_000 - 1_200) / 1.1);
    expect(two!.expenses).toBeCloseTo(1_200);
    expect(two!.liquid).toBeCloseTo((110_000 - 1_200 - 1_320) / 1.21);
  });

  it("applies returns to contributions from mid-year", () => {
    const depot = { kind: "depot", id: "d", name: "D", owners: own("a"), assetClass: "equity", value: 10_000, costBasis: 10_000, partialExemption: 0.3, coversRetirement: true, monthlyContribution: 100 };
    const plan = flatPlan({ b: null, assumptions: { "return-equity": 0.21 }, positions: [depot], cashflows: [income("in", "a", 100)] });
    expect(project(plan)[0]!.liquid).toBeCloseTo(12_100 + 1_200 * 1.1);
  });
});

describe("pensions", () => {
  const drv = (extra = {}) => ({ kind: "statutoryPension", id: "drv", name: "DRV", owners: own("a"), expectedMonthlyAmount: 2_000, earnedMonthlyAmount: 1_000, disabilityMonthlyAmount: 900, ...extra });
  const at = (retirementAge: number, extra = {}) => project(flatPlan({ a: { retirementAge }, b: null, positions: [drv(extra)] }));
  const full = (rows: ReturnType<typeof at>, year: number) => rows.find((r) => r.year === year)!.statutoryPension / 12;

  it("pays the full pension at 67 from the following month", () => {
    const rows = at(67); // born 01/1980, starts 02/2047
    expect(rows.find((r) => r.year === 2047)!.statutoryPension).toBeCloseTo(22_000);
    expect(full(rows, 2048)).toBeCloseTo(2_000);
    expect(full(at(67, { childRaising: { monthlyAmount: 100, included: true } }), 2048)).toBeCloseTo(2_100);
  });
  it("reduces accrual and applies deductions for early retirement", () => {
    const worked = (241 - 48) / 241; // 241 months from 01/2027 to 01/2047
    expect(full(at(63), 2048)).toBeCloseTo((1_000 + 1_000 * worked) * (1 - 48 * 0.003));
    expect(full(at(70), 2051)).toBeCloseTo((1_000 + 1_000 * ((241 + 36) / 241)) * 1.18);
  });
  it("does not start before 63", () => {
    const rows = at(55);
    expect(rows.find((r) => r.year === 2042)!.statutoryPension).toBe(0);
    expect(rows.find((r) => r.year === 2044)!.statutoryPension).toBeGreaterThan(0);
  });
  it("converts the capital using the annuity factor", () => {
    const contract = { kind: "pensionContract", id: "r", name: "R", owners: own("a"), type: "ruerup", assetClass: "equity", value: 100_000, paidContributions: 100_000, contractStart: "2015-01", monthlyContribution: 0, startAge: 67, payout: "annuity", annuityFactor: 25 };
    const rows = project(flatPlan({ b: null, positions: [contract] }));
    expect(rows.find((r) => r.year === 2048)).toMatchObject({ privatePension: 3_000, pensionContracts: 0 });
  });
  it("replaces lost salary with disability benefits", () => {
    const salary = { direction: "income", category: "employment", id: "s", name: "S", monthlyAmount: 3_000, split: own("a"), socialInsurance: "none" };
    const loss = { type: "incomeLoss", id: "l", person: "a", start: "2027-07", months: 6, disabilityBenefits: true };
    expect(project(flatPlan({ b: null, positions: [drv()], cashflows: [salary], events: [loss] }))[0]).toMatchObject({ employment: 18_000, disabilityBenefit: 5_400 });
  });
});

describe("events", () => {
  const house = { kind: "property", id: "house", name: "Haus", owners: half, value: 300_000, acquisitionCost: 200_000, purchaseMonth: "2020-01", ownerOccupied: true };
  const loan = { kind: "loan", id: "loan", name: "Kredit", owners: half, balance: 100_000, rate: 0, monthlyPayment: 0, securedBy: "house" };

  it("pays off the loan when the house is sold and adds rent afterwards", () => {
    const sale = { type: "sale", id: "sale", position: "house", year: 2028, costRate: 0.1, followUpMonthlyRent: 1_000 };
    const rows = project(flatPlan({ positions: [house, loan], events: [sale] }));
    expect(rows[0]).toMatchObject({ property: 300_000, debt: 100_000, netWorth: 200_000 });
    expect(rows[1]).toMatchObject({ property: 0, debt: 0, proceeds: 170_000, expenses: 12_000, incomeTax: 0, liquid: 158_000 });
  });

  it("taxes the sale of the company under the Teileinkünfteverfahren", () => {
    const company = { kind: "business", id: "co", name: "Firma", owners: own("a"), value: 225_000, companyShare: 1, acquisitionCost: 25_000 };
    const row = project(flatPlan({ b: null, positions: [company], events: [{ type: "sale", id: "s", position: "co", year: 2027 }] }))[0]!;
    // 120,000 - 36 allowance: 0.42 * 119,964 - 11,135.63 = 39,249, plus surcharge min(5.5 %, 11.9 % * 18,899)
    expect(row.incomeTax).toBeCloseTo(39_249 + 39_249 * 0.055, 0);
    expect(row.liquid).toBeCloseTo(225_000 - row.incomeTax);
  });

  it("passes assets to the other person in the household, married or not", () => {
    const parts = { a: { birthMonth: "1960-01" }, positions: [account("cash", own("a"), 120_000)] };
    const year = 1960 + 81;
    const tax = (maritalStatus: string) => project(flatPlan({ ...parts, household: { maritalStatus } })).find((r) => r.year === year)!;
    expect(tax("unmarried")).toMatchObject({ inheritanceTax: 30_000, liquid: 90_000 });
    expect(tax("married")).toMatchObject({ inheritanceTax: 0, liquid: 120_000 });
  });

  it("pays for children by age", () => {
    const plan = example();
    const juno = plan.persons.find((p) => p.id === "juno")!;
    expect(juno.birthMonth).toBe("2022-11");
    const child = project(plan, { type: "person", id: "juno" });
    expect(child.find((r) => r.year === 2039)!.reserved).toBeGreaterThan(child[0]!.reserved);
  });
});

describe("household and persons", () => {
  it("balances every year without returns: income is either spent or kept", () => {
    const plan = example();
    for (const a of plan.assumptions) Object.assign(a, { value: 0, basis: "nominal" });
    const rows = project(plan);
    // Without returns there is no capital income. Contracts and children's depots are not part of liquid assets.
    let before = 70_000 + 45_000 + 15_000;
    let children = 9_000;
    for (const r of rows) {
      const inflow = r.employment + r.otherIncome + r.statutoryPension + r.privatePension + r.disabilityBenefit + r.proceeds + r.shortfall;
      const outflow = r.incomeTax + r.capitalTax + r.inheritanceTax + r.socialInsurance + r.health + r.expenses + r.debtService + r.pensionContributions;
      expect(r.liquid - before + (r.children - children)).toBeCloseTo(inflow - outflow, 4);
      before = r.liquid;
      children = r.children;
    }
  });

  it("equals the sum of the persons while both are alive and nobody steps in", () => {
    const plan = example();
    const [h, k, r] = [project(plan), project(plan, { type: "person", id: "kim" }), project(plan, { type: "person", id: "robin" })];
    for (let i = 0; i < 20; i++) expect(h[i]!.netWorth).toBeCloseTo(k[i]!.netWorth + r[i]!.netWorth, 4);
  });
});

describe("scenarios", () => {
  it("leave the base plan unchanged", () => {
    const plan = example();
    const copy = structuredClone(plan);
    for (const s of plan.scenarios) project(applyScenarios(plan, [s.id]));
    expect(plan).toEqual(copy);
  });
  it("can be combined but report conflicts", () => {
    const plan = example();
    const both = applyScenarios(plan, ["return-low", "marriage"]);
    expect(both.assumptions.find((a) => a.id === "return-equity")!.value).toBe(0.02);
    expect(both.events).toHaveLength(1);
    expect(() => applyScenarios(plan, ["return-low", "return-high"])).toThrow(/ändern beide/);
    expect(() => applyScenarios(plan, ["missing"])).toThrow(/gibt es nicht/);
  });
  it("move results in the expected direction", () => {
    const plan = example();
    const wealth = (id?: string) => project(id ? applyScenarios(plan, [id]) : plan).find((r) => r.year === 2060)!.netWorth;
    expect(wealth("return-low")).toBeLessThan(wealth());
    expect(wealth("return-high")).toBeGreaterThan(wealth());
    expect(wealth("retire-63")).toBeLessThan(wealth());
    expect(wealth("income-loss-kim")).toBeLessThan(wealth());
    expect(wealth("marriage")).toBeGreaterThan(wealth());
  });
  it("finds the earliest retirement age", () => {
    const plan = example();
    const age = earliestRetirementAge(plan, "kim")!;
    const at = (n: number) => metrics({ ...plan, persons: plan.persons.map((p) => (p.id === "kim" ? { ...p, retirementAge: n } : p)) as typeof plan.persons });
    expect(at(age).lastsUntil).toBeNull();
    expect(at(age - 1).lastsUntil).not.toBeNull();
  });
});
