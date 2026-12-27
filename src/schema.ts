import { z } from "zod";
import de from "zod/v4/locales/de.js";

// Without jitless, Zod generates code at runtime, which the CSP of the web app forbids. Messages are German because the app shows them.
z.config({ ...de(), jitless: true });

/**
 * Single source for types, runtime validation and JSON Schema.
 * The key order here is also the key order in the plan file.
 */

const id = z.string().regex(/^[a-z][a-z0-9-]*$/, "Kleinbuchstaben, Ziffern und Bindestriche");
const isoDate = z.iso.date();
const isoMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Monat als JJJJ-MM");
const year = z.int().min(1900).max(2200);
const rate = z.number().min(-1).max(1);
const fraction = z.number().min(0).max(1);
const euro = z.number();
const positiveEuro = z.number().min(0);

const shares = z
  .array(z.strictObject({ person: id, share: fraction }))
  .min(1)
  .describe("Shares per person, adding up to 1");

export const ASSET_CLASSES = ["equity", "bonds", "cash", "property", "business"] as const;
const assetClass = z.enum(ASSET_CLASSES);

/** Assumptions the engine needs. Others are allowed. */
export const REQUIRED_ASSUMPTIONS = [
  "inflation",
  "return-equity",
  "return-bonds",
  "return-cash",
  "return-property",
  "return-business",
  "wage-growth",
  "statutory-pension-growth",
  "tax-indexation",
  "base-interest-rate",
  "statutory-health-rate-change",
] as const;
export type AssumptionId = (typeof REQUIRED_ASSUMPTIONS)[number];

/** Optional assumptions for simulations, standard deviations per year. Defaults are in src/engine/returns/random.ts. */
export const VOLATILITY_ASSUMPTIONS = [
  "volatility-equity",
  "volatility-bonds",
  "volatility-cash",
  "volatility-property",
  "volatility-business",
  "volatility-inflation",
] as const;
export type VolatilityId = (typeof VOLATILITY_ASSUMPTIONS)[number];

const basis = z.enum(["real", "nominal"]).describe("real = on top of inflation");
const growth = z.strictObject({ value: rate, basis });

const moment = z
  .union([isoMonth, z.strictObject({ person: id, age: z.number().min(0).max(120) })])
  .describe("Month, or age of a person");

const assumption = z.strictObject({
  id,
  value: z.number(),
  basis,
  asOf: isoDate,
  source: z.string().min(1),
  note: z.string().optional(),
});

// --- Persons ----------------------------------------------------------------

const healthInsurance = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("statutory"),
    retirementStatus: z.enum(["mandatory", "voluntary"]).describe("Status as a pensioner"),
  }),
  z.strictObject({
    type: z.literal("private"),
    monthlyAmount: positiveEuro.describe("Premium including long-term care, before subsidies"),
    annualIncrease: growth,
    monthlyEmployerSubsidy: positiveEuro.default(0),
    deductibleShare: fraction.default(0.8).describe("Tax-deductible share (basic coverage)"),
    relief: z.strictObject({ fromAge: z.int(), monthlyAmount: positiveEuro }).optional(),
  }),
]);

export const TAX_RELIEF_TYPES = ["workExpenses", "specialExpenses", "taxCredit"] as const;

const taxRelief = z.strictObject({
  id,
  name: z.string().min(1),
  type: z
    .enum(TAX_RELIEF_TYPES)
    .describe(
      "workExpenses: Werbungskosten, count instead of the lump sum if higher, only while employed. " +
        "specialExpenses: Sonderausgaben besides pension and health contributions, as far as they are deductible. " +
        "taxCredit: taken off the tax itself, e.g. §§ 34g, 35a EStG",
    ),
  annualAmount: positiveEuro.describe("In today's euros, grows with inflation"),
  end: moment.optional().describe("First month in which the amount no longer applies"),
  note: z.string().optional(),
});

const adult = z.strictObject({
  id,
  name: z.string().min(1),
  role: z.literal("adult"),
  birthMonth: isoMonth,
  retirementAge: z.number().min(40).max(80),
  planningAge: z.int().min(60).max(120).describe("Life span covered by the projection"),
  healthInsurance,
  knownMonthlyNet: positiveEuro.optional().describe("Actual net salary, only used as a cross-check"),
  taxRelief: z.array(taxRelief).default([]).describe("Further deductions and tax credits"),
  note: z.string().optional(),
});

const child = z.strictObject({
  id,
  name: z.string().min(1),
  role: z.literal("child"),
  birthMonth: isoMonth,
  childBenefitUntilAge: z
    .number()
    .min(0)
    .max(120)
    .default(23)
    .describe("Kindergeld entitlement ends at this age, and the child tax allowance with it. By law 18, up to 25 in education"),
  note: z.string().optional(),
});

const person = z.discriminatedUnion("role", [adult, child]);

// --- Positions ----------------------------------------------------------------

const positionBase = { id, name: z.string().min(1), owners: shares, note: z.string().optional() };

const depot = z.strictObject({
  kind: z.literal("depot"),
  ...positionBase,
  assetClass,
  value: positiveEuro,
  costBasis: positiveEuro.describe("Cost basis for the flat tax on capital income (Abgeltungsteuer)"),
  partialExemption: fraction.describe("Teilfreistellung (tax-exempt share of fund income), 0.3 for equity funds"),
  coversRetirement: z.boolean(),
  monthlyContribution: positiveEuro.default(0).describe("In today's euros"),
  split: shares.optional().describe("Who pays the contribution"),
  contributionEnd: moment.optional().describe("Default: retirement of the payer, age 18 for children"),
});

const account = z.strictObject({
  kind: z.literal("account"),
  ...positionBase,
  value: euro,
  coversRetirement: z.boolean(),
});

const loan = z.strictObject({
  kind: z.literal("loan"),
  ...positionBase,
  balance: positiveEuro,
  rate,
  monthlyPayment: positiveEuro,
  split: shares.optional().describe("Who pays the instalment"),
  fixedUntil: isoMonth.optional().describe("End of the fixed-rate period"),
  followUpRate: rate.optional().describe("Rate after the fixed-rate period"),
  annualExtraPayment: positiveEuro.default(0),
  maturity: isoMonth.optional().describe("Month in which the remainder is due"),
  deferredInterest: z.boolean().default(false).describe("Interest accrues without compounding"),
  accruedInterest: positiveEuro.default(0),
  securedBy: id.optional().describe("Position whose sale pays off the loan"),
});

const pensionContract = z.strictObject({
  kind: z.literal("pensionContract"),
  ...positionBase,
  type: z.enum(["ruerup", "private"]),
  assetClass,
  value: positiveEuro,
  paidContributions: positiveEuro,
  contractStart: isoMonth,
  monthlyContribution: positiveEuro,
  annualContributionIncrease: rate.default(0),
  annualCostRate: rate.default(0),
  startAge: z.number().min(55).max(85),
  payout: z.enum(["annuity", "lumpSum"]),
  annuityFactor: positiveEuro.describe("Rentenfaktor: monthly annuity per €10,000 of capital"),
  annuityIncrease: rate.default(0).describe("Annual annuity increase, nominal"),
  partialExemption: fraction.default(0.15).describe("Teilfreistellung (tax-exempt share) for lump-sum payouts"),
  disabilityMonthlyAmount: positiveEuro.default(0),
  contributionWaiver: z.boolean().default(false).describe("Contributions are waived during occupational disability"),
});

const statutoryPension = z.strictObject({
  kind: z.literal("statutoryPension"),
  ...positionBase,
  standardAge: z.number().default(67),
  expectedMonthlyAmount: positiveEuro.describe("When working until the standard retirement age, in today's values"),
  earnedMonthlyAmount: positiveEuro.describe("Earned so far, in today's values"),
  disabilityMonthlyAmount: positiveEuro.default(0),
  childRaising: z
    .strictObject({ monthlyAmount: positiveEuro, included: z.boolean() })
    .default({ monthlyAmount: 0, included: false }),
});

const property = z.strictObject({
  kind: z.literal("property"),
  ...positionBase,
  value: positiveEuro,
  acquisitionCost: positiveEuro,
  purchaseMonth: isoMonth,
  ownerOccupied: z.boolean(),
  annualMaintenance: positiveEuro.default(0),
  split: shares.optional().describe("Who pays for maintenance"),
});

const business = z.strictObject({
  kind: z.literal("business"),
  ...positionBase,
  value: positiveEuro.describe("Value of the share held"),
  companyShare: fraction.describe("Share of the company held"),
  acquisitionCost: positiveEuro,
  annualDistribution: positiveEuro.default(0),
});

const position = z.discriminatedUnion("kind", [
  depot,
  account,
  loan,
  pensionContract,
  statutoryPension,
  property,
  business,
]);

// --- Income and expenses ------------------------------------------------------

const cashflowBase = {
  id,
  name: z.string().min(1),
  monthlyAmount: positiveEuro.describe("In today's euros"),
  split: shares.optional(),
  start: moment.optional(),
  end: moment.optional().describe("First month in which the amount no longer applies"),
  concerns: id.optional().describe("Child whose view shows this item"),
  annualIncrease: growth.optional().describe("Default: grows with inflation, salaries with wage-growth"),
  note: z.string().optional(),
};

const income = z.strictObject({
  direction: z.literal("income"),
  category: z.enum(["employment", "taxFree"]),
  ...cashflowBase,
  socialInsurance: z
    .enum(["full", "none"])
    .default("full")
    .describe("none: no statutory pension and unemployment insurance, e.g. for controlling shareholders"),
});

export const EXPENSE_CATEGORIES = [
  "housing",
  "food",
  "children",
  "mobility",
  "insurance",
  "leisure",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

const expense = z.strictObject({
  direction: z.literal("expense"),
  category: z.enum(EXPENSE_CATEGORIES),
  ...cashflowBase,
  retirementShare: z.number().min(0).max(2).default(1).describe("Share of the amount that remains in retirement"),
});

const cashflow = z.discriminatedUnion("direction", [income, expense]);

// --- Events and scenarios --------------------------------------------------------

const event = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("sale"),
    id,
    position: id,
    year: year.describe("Sold at the start of the year"),
    price: positiveEuro.optional().describe("In today's euros, defaults to the projected value"),
    costRate: fraction.default(0),
    followUpMonthlyRent: positiveEuro.default(0).describe("Rent afterwards, in today's euros"),
  }),
  z.strictObject({
    type: z.literal("incomeLoss"),
    id,
    person: id,
    start: isoMonth,
    months: z.int().min(1),
    disabilityBenefits: z.boolean().describe("Private and statutory disability benefits are paid"),
  }),
  z.strictObject({ type: z.literal("marriage"), id, year }),
  z.strictObject({
    type: z.literal("inflationShock"),
    id,
    fromYear: year,
    years: z.int().min(1),
    rate: rate.describe("Inflation during these years"),
  }),
  z.strictObject({
    type: z.literal("oneOff"),
    id,
    name: z.string().min(1),
    direction: z.enum(["income", "expense"]),
    amount: positiveEuro.describe("In today's euros"),
    when: moment,
    split: shares.optional(),
    taxedAs: z
      .enum(["none", "employment"])
      .default("none")
      .describe("employment: a bonus, taxed and subject to social insurance like the salary of that year"),
    note: z.string().optional(),
  }),
]);

const scenario = z.strictObject({
  id,
  name: z.string().min(1),
  scope: z.string().describe("household or the id of a person"),
  overrides: z
    .array(
      z.strictObject({
        target: z.string().describe("Path, e.g. persons.p1.retirementAge or assumptions.inflation.value"),
        value: z.union([z.number(), z.string(), z.boolean()]),
      }),
    )
    .default([]),
  events: z.array(event).default([]),
});

const snapshot = z.strictObject({
  date: isoDate,
  values: z.array(z.strictObject({ position: id, value: euro })),
});

// --- Plan ---------------------------------------------------------------------------

export const WITHDRAWAL_RULES = ["need", "fixed", "percentage", "dynamic"] as const;

const withdrawal = z.strictObject({
  rule: z
    .enum(WITHDRAWAL_RULES)
    .default("need")
    .describe(
      "need: as much as the expenses require. fixed: share of the assets at retirement, then constant in real terms. " +
        "percentage: share of the current assets every year. dynamic: like percentage, with limited yearly changes",
    ),
  rate: fraction.default(0.04).describe("Share of accounts and depots per year, after tax on sales"),
  maxIncrease: fraction.default(0.05).describe("dynamic: largest real increase over the previous year"),
  maxDecrease: fraction.default(0.025).describe("dynamic: largest real decrease from the previous year"),
  minimumShare: fraction.default(0.7).describe("Share of everyday expenses that no rule may cut"),
});

const household = z.strictObject({
  asOf: isoDate.describe("Date of the values"),
  firstYear: year.describe("First projected year"),
  defaultSplit: shares.describe("Applies where no split is given"),
  maritalStatus: z.enum(["unmarried", "married"]),
  mutualSupport: z.boolean().default(true).describe("One person steps in when the other runs out of money"),
  surplusTo: z.enum(["account", "depot"]).default("account").describe("Where unallocated surpluses go"),
  survivorExpenseShare: fraction
    .default(0.4)
    .describe("Share of the deceased's expenses that the survivor keeps paying"),
  withdrawal: withdrawal.prefault({}).describe("How much is taken from the assets in retirement"),
});

const simulation = z
  .strictObject({
    seed: z.int().min(0).max(2 ** 31 - 1).default(1).describe("Same seed, same random paths"),
    runs: z.int().min(100).max(10_000).default(1000),
  })
  .describe("Random returns, defaults apply if missing");

const planShape = z.strictObject({
  $schema: z.string().optional(),
  version: z.literal(1),
  household,
  persons: z.array(person).min(1),
  assumptions: z.array(assumption),
  simulation: simulation.optional(),
  positions: z.array(position),
  cashflows: z.array(cashflow),
  events: z.array(event),
  snapshots: z.array(snapshot),
  scenarios: z.array(scenario),
});

export const planSchema = planShape.superRefine((plan, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  const adults = plan.persons.filter((p) => p.role === "adult");
  const adultIds = new Set(adults.map((p) => p.id));
  const personIds = new Set(plan.persons.map((p) => p.id));
  const positions = new Map(plan.positions.map((p) => [p.id, p]));

  if (adults.length < 1 || adults.length > 2) issue(["persons"], "Der Plan braucht einen oder zwei Erwachsene");
  if (plan.household.firstYear < Number(plan.household.asOf.slice(0, 4)))
    issue(["household", "firstYear"], "Das erste Jahr liegt vor dem Stand der Werte");

  for (const key of ["persons", "assumptions", "positions", "cashflows", "events", "scenarios"] as const) {
    const seen = new Set<string>();
    plan[key].forEach((item, i) => {
      if (seen.has(item.id)) issue([key, i, "id"], `Die id "${item.id}" kommt doppelt vor`);
      seen.add(item.id);
    });
  }
  for (const required of REQUIRED_ASSUMPTIONS)
    if (!plan.assumptions.some((a) => a.id === required)) issue(["assumptions"], `Annahme "${required}" fehlt`);
  plan.assumptions.forEach((a, i) => {
    if ((VOLATILITY_ASSUMPTIONS as readonly string[]).includes(a.id) && (a.value < 0 || a.value > 1))
      issue(["assumptions", i, "value"], "Eine Schwankung liegt zwischen 0 und 1");
  });

  plan.persons.forEach((p, i) => {
    if (p.role !== "adult") return;
    const seen = new Set<string>();
    p.taxRelief.forEach((x, j) => {
      if (seen.has(x.id)) issue(["persons", i, "taxRelief", j, "id"], `Die id "${x.id}" kommt doppelt vor`);
      seen.add(x.id);
      if (x.end && typeof x.end === "object" && !personIds.has(x.end.person))
        issue(["persons", i, "taxRelief", j, "end"], `Unbekannte Person "${x.end.person}"`);
    });
  });

  type Shares = z.infer<typeof shares>;
  const checkShares = (list: Shares | undefined, path: (string | number)[], allowed: Set<string>) => {
    if (!list) return;
    const sum = list.reduce((s, x) => s + x.share, 0);
    if (Math.abs(sum - 1) > 1e-6) issue(path, `Die Anteile ergeben ${sum}, nicht 1`);
    if (new Set(list.map((x) => x.person)).size < list.length) issue(path, "Eine Person kommt doppelt vor");
    for (const x of list) if (!allowed.has(x.person)) issue(path, `Unbekannte oder nicht erlaubte Person "${x.person}"`);
  };
  type Moment = z.infer<typeof moment>;
  const checkMoment = (m: Moment | undefined, path: (string | number)[]) => {
    if (m && typeof m === "object" && !personIds.has(m.person)) issue(path, `Unbekannte Person "${m.person}"`);
  };

  checkShares(plan.household.defaultSplit, ["household", "defaultSplit"], adultIds);

  plan.positions.forEach((p, i) => {
    const at = (key: string) => ["positions", i, key];
    checkShares(p.owners, at("owners"), p.kind === "depot" || p.kind === "account" ? personIds : adultIds);
    if ("split" in p) checkShares(p.split, at("split"), adultIds);
    if (p.kind === "depot") checkMoment(p.contributionEnd, at("contributionEnd"));
    if ((p.kind === "depot" || p.kind === "account") && p.owners.length > 1 && p.owners.some((o) => !adultIds.has(o.person)))
      issue(at("owners"), "Das Vermögen eines Kindes gehört ihm allein");
    if ((p.kind === "pensionContract" || p.kind === "statutoryPension") && p.owners.length !== 1)
      issue(at("owners"), "Ein Rentenanspruch gehört genau einer Person");
    if (p.kind === "pensionContract" && p.type === "ruerup") {
      if (p.payout === "lumpSum") issue(at("payout"), "Rürup lässt keine Kapitalauszahlung zu");
      if (p.startAge < 62) issue(at("startAge"), "Rürup beginnt frühestens mit 62");
    }
    if (p.kind === "loan") {
      if (p.fixedUntil && p.followUpRate === undefined) issue(at("followUpRate"), "Anschlusszins fehlt");
      if (p.securedBy && !positions.has(p.securedBy)) issue(at("securedBy"), `Unbekannte Position "${p.securedBy}"`);
    }
  });

  plan.cashflows.forEach((c, i) => {
    checkShares(c.split, ["cashflows", i, "split"], adultIds);
    checkMoment(c.start, ["cashflows", i, "start"]);
    checkMoment(c.end, ["cashflows", i, "end"]);
    if (c.concerns && !personIds.has(c.concerns)) issue(["cashflows", i, "concerns"], `Unbekannte Person "${c.concerns}"`);
    if (c.direction === "income" && c.category === "employment" && c.split?.length !== 1)
      issue(["cashflows", i, "split"], "Gehalt gehört genau einer Person");
  });

  const checkEvents = (events: z.infer<typeof event>[], path: (string | number)[]) =>
    events.forEach((e, i) => {
      const at = (key: string) => [...path, i, key];
      if (e.type === "sale") {
        const kind = positions.get(e.position)?.kind;
        if (kind !== "property" && kind !== "business") issue(at("position"), "Verkaufen lassen sich nur Immobilie und Firma");
      }
      if (e.type === "incomeLoss" && !adultIds.has(e.person)) issue(at("person"), `Unbekannte Person "${e.person}"`);
      if (e.type === "oneOff") {
        checkShares(e.split, at("split"), adultIds);
        checkMoment(e.when, at("when"));
        if (e.taxedAs === "employment" && e.direction !== "income") issue(at("taxedAs"), "Nur Einnahmen lassen sich wie Gehalt versteuern");
        if (e.taxedAs === "employment" && e.split?.length !== 1) issue(at("split"), "Eine Tantieme gehört genau einer Person");
      }
    });
  checkEvents(plan.events, ["events"]);
  plan.scenarios.forEach((s, i) => {
    if (s.scope !== "household" && !personIds.has(s.scope)) issue(["scenarios", i, "scope"], `Unbekannte Person "${s.scope}"`);
    checkEvents(s.events, ["scenarios", i, "events"]);
  });
  plan.snapshots.forEach((s, i) =>
    s.values.forEach((v, j) => {
      if (!positions.has(v.position)) issue(["snapshots", i, "values", j, "position"], `Unbekannte Position "${v.position}"`);
    }),
  );
});

export type Plan = z.infer<typeof planSchema>;
export type Person = Plan["persons"][number];
export type Adult = Extract<Person, { role: "adult" }>;
export type Position = Plan["positions"][number];
export type PositionOf<K extends Position["kind"]> = Extract<Position, { kind: K }>;
export type Cashflow = Plan["cashflows"][number];
export type PlanEvent = Plan["events"][number];
export type Scenario = Plan["scenarios"][number];
export type Shares = z.infer<typeof shares>;
export type Moment = z.infer<typeof moment>;
export type Growth = z.infer<typeof growth>;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export const planJsonSchema = () => z.toJSONSchema(planShape, { io: "input" });

/** Fixed formatting: keys in schema order, defaults written out. */
export const formatPlan = (plan: Plan): string => `${JSON.stringify(plan, null, 2)}\n`;
