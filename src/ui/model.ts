import { earliestRetirementAge, HOUSEHOLD, metrics, project, type Metrics, type Row, type View } from "../engine/index.ts";
import { loanYear, type LoanState } from "../engine/loans/schedule.ts";
import { ageAtYearEnd, monthAfterAge } from "../engine/time.ts";
import { applyScenarios } from "../scenario.ts";
import { euro, thousands } from "./format.ts";
import { eventYear } from "./moves.ts";
import type { Simulation } from "../engine/montecarlo.ts";
import type { Adult, Plan, PlanEvent, PositionOf, Scenario, Shares } from "../schema.ts";

export const adultsOf = (plan: Plan) => plan.persons.filter((p): p is Adult => p.role === "adult");
export const childrenOf = (plan: Plan) => plan.persons.filter((p) => p.role === "child");
export const personName = (plan: Plan, id: string) => plan.persons.find((p) => p.id === id)?.name ?? id;

/** "all" or the id of a person. */
export const viewOf = (who: string): View => (who === "all" ? HOUSEHOLD : { type: "person", id: who });
export const isChild = (plan: Plan, who: string) => childrenOf(plan).some((c) => c.id === who);

/** The stock shown by the curve: a child's own depot, otherwise what may cover retirement. */
export const curveValue = (row: Row, child: boolean) => (child ? row.liquid + row.reserved : row.liquid);

const capitalize = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** A point in time by age. The household names every adult still alive then. */
function untilAge(plan: Plan, who: string, year: number): string {
  const person = adultsOf(plan).find((p) => p.id === who);
  return person ? `bis zum Alter von ${ageAtYearEnd(person, year)}` : `bis ${agesAt(plan, year)} ist`;
}

function agesAt(plan: Plan, year: number): string {
  const adults = adultsOf(plan);
  const alive = adults.filter((p) => ageAtYearEnd(p, year) <= p.planningAge);
  // In the last year everyone has reached their planning age, some of them in earlier years.
  const atEnd = adults.every((p) => ageAtYearEnd(p, year) >= p.planningAge);
  const names = atEnd ? adults.map((p) => `${p.name} ${p.planningAge}`) : alive.map((p) => `${p.name} ${ageAtYearEnd(p, year)}`);
  return names.join(" und ");
}

/** Ages of the person, or of every adult still alive then. */
export const agesIn = (plan: Plan, who: string, year: number): number[] =>
  adultsOf(plan).filter((p) => (adultsOf(plan).some((a) => a.id === who) ? p.id === who : ageAtYearEnd(p, year) <= p.planningAge)).map((p) => ageAtYearEnd(p, year));

export type Status = "lasts" | "tight" | "runsOut";
export const statusOf = (m: Metrics): Status => (m.lastsUntil !== null ? "runsOut" : m.tightFrom !== null ? "tight" : "lasts");

/** When the status applies, by age first. */
export function statusDetail(plan: Plan, who: string, m: Metrics): string {
  const status = statusOf(m);
  if (status === "lasts") return "Bis zum Ende des Plans";
  if (status === "runsOut") return m.lastsUntil! < plan.household.firstYear ? `Schon ab ${plan.household.firstYear}` : `${capitalize(untilAge(plan, who, m.lastsUntil!))} (${m.lastsUntil})`;
  const person = adultsOf(plan).find((p) => p.id === who);
  return `Ab ${person ? `dem Alter von ${ageAtYearEnd(person, m.tightFrom!)}` : agesAt(plan, m.tightFrom!)} (${m.tightFrom})`;
}

/** Points on the curve where the money gets tight and where it is gone. */
export const statusEvents = (m: Metrics): Milestone[] => [
  ...(m.tightFrom !== null && m.tightFrom !== (m.lastsUntil ?? Infinity) + 1 ? [{ name: "Wird knapp", year: m.tightFrom }] : []),
  ...(m.lastsUntil !== null ? [{ name: "Erspartes aufgebraucht", year: m.lastsUntil + 1 }] : []),
];

export const genitive = (name: string) => (/[sßxz]$/i.test(name) ? `${name}’` : `${name}s`);

/** "Erspartes" means accounts and depots that cover retirement, neither pensions nor the house or company. */
export function savingsOf(plan: Plan, who: string): string {
  const adults = adultsOf(plan);
  const owner = adults.find((p) => p.id === who) ?? (adults.length === 1 ? adults[0] : undefined);
  return `${owner ? genitive(owner.name) : "euer"} Erspartes`;
}

/** Continues a phrase such as "Es reicht". The household form is a clause, so it needs a comma. */
export function reachEnding(plan: Plan, who: string, year: number, qualifier = ""): string {
  const clause = !adultsOf(plan).some((p) => p.id === who);
  return `${qualifier && ` ${qualifier}`}${clause ? "," : ""} ${untilAge(plan, who, year)}`;
}

/** How long the savings last, to continue a phrase such as "Es reicht". */
export function reachPhrase(plan: Plan, who: string, m: Metrics): string {
  const { firstYear } = plan.household;
  if (m.lastsUntil === null) return " bis zum Ende des Plans";
  return m.lastsUntil < firstYear ? ` schon ${firstYear} nicht` : reachEnding(plan, who, m.lastsUntil);
}

export function reachSentence(plan: Plan, who: string, m: Metrics): string {
  return `${capitalize(savingsOf(plan, who))} reicht${reachPhrase(plan, who, m)}.`;
}

/** How long the savings last, for table cells. */
export function reachText(plan: Plan, who: string, m: Metrics): string {
  if (m.lastsUntil === null) return `bis zum Ende des Plans (${m.endYear})`;
  return m.lastsUntil < plan.household.firstYear ? reachPhrase(plan, who, m).trim() : `${untilAge(plan, who, m.lastsUntil)} (${m.lastsUntil})`;
}

/** What is missing each month once the savings are gone. Empty where no lasting gap follows. */
export function laterText(m: Metrics): string {
  if (m.laterShortfall === null) return "";
  const step = m.laterShortfall < 500 ? 10 : 50;
  const amount = Math.round(m.laterShortfall / step) * step;
  return amount > 0 ? `Danach fehlen rund ${euro(amount)} im Monat.` : "";
}

/** What the headline leaves open: when the plan ends, or what happens after the savings are gone. */
export function reachDetail(plan: Plan, who: string, m: Metrics, rows: Row[]): string {
  const person = adultsOf(plan).find((p) => p.id === who);
  if (m.lastsUntil === null) {
    if (person) return `Gerechnet bis zum Alter von ${person.planningAge} (${m.endYear}).`;
    const adults = adultsOf(plan);
    const same = adults.length > 1 && adults.every((p) => p.planningAge === adults[0]!.planningAge);
    return `Gerechnet, ${same ? `bis ihr beide ${adults[0]!.planningAge} seid` : untilAge(plan, who, m.endYear)} (${m.endYear}).`;
  }
  return [
    m.lastsUntil >= plan.household.firstYear && `Das ist ${m.lastsUntil}.`,
    laterText(m),
    person && m.pensionsContinue && "Die Renten laufen weiter.",
    person && notCounted(plan, person, rows),
  ].filter(Boolean).join(" ");
}

/** What a single person's view leaves out: the partner's money and anything never sold. */
function notCounted(plan: Plan, person: Adult, rows: Row[]): string {
  const end = rows.at(-1);
  const partners = adultsOf(plan).filter((p) => p.id !== person.id).map((p) => `${genitive(p.name)} Geld`);
  // The partner comes last, otherwise "Kims Geld und Haus" would read as if the house were Kim's.
  const parts = [...(end && end.property > 1 ? ["Haus"] : []), ...(end && end.business > 1 ? ["Firma"] : []), ...partners];
  if (parts.length === 0) return "";
  const list = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} und ${parts.at(-1)}`;
  return `${list} ${parts.length === 1 ? "ist" : "sind"} nicht eingerechnet.`;
}

/** Shown in a single person's view when the couple's savings last longer than this person's own. */
export function togetherText(plan: Plan, who: string, m: Metrics): string | null {
  const partner = adultsOf(plan).find((p) => p.id !== who);
  if (!partner || !adultsOf(plan).some((p) => p.id === who) || m.lastsUntil === null) return null;
  const together = metrics(plan);
  if ((together.lastsUntil ?? Infinity) <= m.lastsUntil) return null;
  return `Zusammen mit ${partner.name} reicht es${reachPhrase(plan, "all", together)}`;
}

export const incomeOf = (r: Row) => r.employment + r.otherIncome + r.statutoryPension + r.privatePension + r.disabilityBenefit;

export function withEquityReturn(plan: Plan, delta: number): Plan {
  return { ...plan, assumptions: plan.assumptions.map((a) => (a.id === "return-equity" ? { ...a, value: a.value + delta } : a)) };
}

export const retirementYear = (p: Adult, age = p.retirementAge) => Math.floor(monthAfterAge(p, age) / 12);

export const retirementText = (p: Adult, age = p.retirementAge) => `mit ${age.toLocaleString("de-DE")} (${retirementYear(p, age)})`;

export function earliestText(plan: Plan, person: Adult): string {
  const age = earliestRetirementAge(plan, person.id);
  return age === null ? "nach 75" : retirementText(person, age);
}

export function childAt18(plan: Plan, id: string): { year: number; value: number } | null {
  const birth = Number(plan.persons.find((p) => p.id === id)!.birthMonth.slice(0, 4));
  const row = project(plan, viewOf(id)).find((r) => r.year === birth + 18);
  return row ? { year: row.year, value: curveValue(row, true) } : null;
}

/** The year to look at first: the start of retirement, for children the year they turn 18. */
export const startYear = (plan: Plan, who: string): number =>
  (isChild(plan, who) ? childAt18(plan, who)?.year : metrics(plan, viewOf(who)).retirementYear) ?? plan.household.firstYear;

export const isStale = (asOf: string, today = new Date()) => {
  const limit = new Date(today);
  limit.setFullYear(limit.getFullYear() - 1);
  return new Date(asOf) < limit;
};

/** Compares the latest snapshot with the plan, interpolated linearly between year ends. In euros of the snapshot date. */
export function planDeviation(plan: Plan): { date: string; actual: number; planned: number } | null {
  const latest = plan.snapshots.filter((s) => s.date > plan.household.asOf).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  if (!latest) return null;
  const adultIds = new Set(adultsOf(plan).map((p) => p.id));
  const covered = plan.positions
    .filter((p) => p.kind === "depot" || p.kind === "account")
    .filter((p) => p.coversRetirement && p.owners.every((o) => adultIds.has(o.person)));
  const values = new Map(latest.values.map((v) => [v.position, v.value]));
  if (covered.some((p) => !values.has(p.id))) return null;
  const year = Number(latest.date.slice(0, 4));
  const rows = project(plan);
  const end = rows.find((r) => r.year === year);
  if (!end) return null;
  const previous = rows.find((r) => r.year === year - 1);
  const start = previous ? previous.liquid * previous.priceEnd : covered.reduce((s, p) => s + p.value, 0);
  const elapsed = (Date.parse(latest.date) - Date.parse(`${year}-01-01`)) / (365.25 * 864e5);
  return {
    date: latest.date,
    actual: covered.reduce((s, p) => s + values.get(p.id)!, 0),
    planned: start + (end.liquid * end.priceEnd - start) * Math.min(1, elapsed),
  };
}

/** Per month in the first full year of retirement. Pensions can exceed the expenses, then nothing comes from the savings. */
export const fromSavings = (m: Metrics) => (m.monthlyGap === null ? null : Math.max(0, m.monthlyGap));

export const leanestText = (m: Metrics) =>
  m.leanest === null ? "–" : `${Math.round(m.leanest.share * 100)} %`;

/** Success rate as cases out of 100. Rounding never turns "almost" into "always" or "never". */
export function outOf100({ successes, runs }: { successes: number; runs: number }): number {
  const rounded = Math.round((successes / runs) * 100);
  if (successes < runs && rounded === 100) return 99;
  return successes > 0 && rounded === 0 ? 1 : rounded;
}

/** Explains the inheritance tax in the household view: who dies, who inherits, and what it does to the curve. */
export function inheritanceNote(plan: Plan, rows: readonly Row[]): { year: number; tax: number; text: string } | null {
  const index = rows.findIndex((r) => r.inheritanceTax > 0);
  const row = rows[index];
  const dead = adultsOf(plan).find((p) => row && ageAtYearEnd(p, row.year) === p.planningAge + 1);
  const heir = adultsOf(plan).find((p) => p !== dead);
  if (!row || !dead || !heir) return null;
  const before = rows[index - 1]?.liquid ?? 0;
  const married = plan.household.maritalStatus === "married" || plan.events.some((e) => e.type === "marriage" && e.year < row.year);
  // The family home is tax-free for spouses.
  const taxed = (kind: "property" | "business") =>
    row[kind] > 0 && plan.positions.some((p) => p.kind === kind && p.owners.some((o) => o.person === dead.id) && !(p.kind === "property" && p.ownerOccupied && married));
  const illiquid = [taxed("property") && "Immobilie", taxed("business") && "Firma"].filter(Boolean).join(" und ");
  const effect = row.shortfall >= row.inheritanceTax / 2
    ? `${illiquid ? `Besteuert wird auch der Anteil an ${illiquid}. ` : ""}Das verfügbare Vermögen reicht nicht, um die Steuer zu bezahlen.`
    : before - row.liquid >= row.inheritanceTax / 2 ? "Daher der Knick in der Kurve." : "";
  const text = [
    `Gerechnet wird, dass ${dead.name} ${dead.planningAge} Jahre alt wird und ${heir.name} ab ${row.year} alles erbt.`,
    `Darauf fallen etwa ${thousands(row.inheritanceTax)} Erbschaftsteuer an.`,
    effect,
    married ? "Der Freibetrag liegt mit Ehe bei 500.000 €." : "Ohne Ehe liegt der Freibetrag zwischen Partnern bei 20.000 €, mit Ehe bei 500.000 €.",
  ].filter(Boolean).join(" ");
  return { year: row.year, tax: row.inheritanceTax, text };
}

// --- Variant ----------------------------------------------------------------------

export type Overrides = Scenario["overrides"];

/** Adds a scenario and removes others that change the same value. */
export function toggleScenario(plan: Plan, active: readonly string[], id: string): string[] {
  if (active.includes(id)) return active.filter((x) => x !== id);
  const find = (x: string) => plan.scenarios.find((s) => s.id === x)!;
  const targets = new Set(find(id).overrides.map((o) => o.target));
  const events = new Set(find(id).events.map((e) => e.id));
  return [
    ...active.filter((x) => !find(x).overrides.some((o) => targets.has(o.target)) && !find(x).events.some((e) => events.has(e.id))),
    id,
  ];
}

/** Merges templates and sliders into one scenario. Sliders take precedence. */
export function mergeScenario(plan: Plan, active: readonly string[], adjustments: Overrides, id: string, name: string, scope: string): Scenario {
  const chosen = active.map((x) => plan.scenarios.find((s) => s.id === x)!);
  const merged = new Map([...chosen.flatMap((s) => s.overrides), ...adjustments].map((o) => [o.target, o.value]));
  return { id, name, scope, overrides: [...merged].map(([target, value]) => ({ target, value })), events: chosen.flatMap((s) => s.events) };
}

export const applyScenario = (plan: Plan, scenario: Scenario): Plan =>
  applyScenarios({ ...plan, scenarios: [...plan.scenarios.filter((s) => s.id !== scenario.id), scenario] }, [scenario.id]);

export function slug(name: string, taken: readonly string[]): string {
  const base =
    name.toLowerCase().replaceAll("ä", "ae").replaceAll("ö", "oe").replaceAll("ü", "ue").replaceAll("ß", "ss")
      .replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "") || "variante";
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

export interface Milestone {
  name: string;
  year: number;
  /** Path in the plan of what can be moved, such as persons.kim or events.roof. */
  id?: string;
  /** The year before the user moved it. */
  planned?: number;
}
const within = (plan: Plan, endYear: number) => (list: Milestone[]) =>
  list.filter((m) => m.year >= plan.household.firstYear && m.year <= endYear).sort((a, b) => a.year - b.year);

/** Smaller one-off payments are not marked: 1 % of the highest amount is about as much as the curve is thick. */
export const VISIBLE_SHARE = 0.01;

/** Stages of life, sales and large payments for the timeline of the overview. `peak` is the highest amount of the curve. */
export function timelineEvents(plan: Plan, who: string, endYear: number, peak: number): Milestone[] {
  const { defaultSplit, firstYear } = plan.household;
  const list: Milestone[] = [{ name: "Heute", year: firstYear }];
  for (const c of childrenOf(plan)) if (who === "all" || who === c.id) list.push({ name: `${c.name} wird 18`, year: Number(c.birthMonth.slice(0, 4)) + 18 });
  for (const p of adultsOf(plan)) if (who === "all" || who === p.id) list.push({ id: `persons.${p.id}`, name: `Rente ${p.name}`, year: retirementYear(p) });
  if (!isChild(plan, who)) list.push(...payments());
  list.push({ name: "Ende", year: endYear });
  return within(plan, endYear)(list);

  function payments(): Milestone[] {
    const share = (shares: Shares) => (who === "all" ? 1 : shares.find((s) => s.person === who)?.share ?? 0);
    const visible = (amount: number) => amount > 0 && amount >= peak * VISIBLE_SHARE;
    const events = plan.events.flatMap((e) => {
      const name = eventName(e);
      return name === null ? [] : { id: `events.${e.id}`, name, year: eventYear(e, plan.persons) };
    });
    const loans = plan.positions.flatMap((p) => {
      if (p.kind !== "loan" || !p.maturity) return [];
      const year = Number(p.maturity.slice(0, 4));
      return visible(finalPayment(plan, p, year) * share(p.split ?? defaultSplit)) ? { name: `${p.name} wird fällig`, year } : [];
    });
    return [...events, ...loans];

    function eventName(e: PlanEvent): string | null {
      switch (e.type) {
        case "sale": {
          const position = plan.positions.find((p) => p.id === e.position)!;
          return share(position.owners) > 0 ? `Verkauf ${position.name}` : null;
        }
        case "oneOff": return visible(e.amount * share(e.split ?? defaultSplit)) ? e.name : null;
        case "incomeLoss": return who === "all" || who === e.person ? `Ausfall ${personName(plan, e.person)}` : null;
        case "marriage": return "Heirat";
        case "inflationShock": return "Hohe Inflation";
      }
    }
  }
}

/** What is left to pay when the loan falls due. Zero if the instalments or a sale pay it off before. */
function finalPayment(plan: Plan, loan: PositionOf<"loan">, maturityYear: number): number {
  if (plan.events.some((e) => e.type === "sale" && e.position === loan.securedBy && e.year <= maturityYear)) return 0;
  let state: LoanState = loan;
  for (let year = plan.household.firstYear; year < maturityYear; year++) state = loanYear(loan, state, year);
  const rest = loanYear(loan, state, maturityYear).paid - loan.monthlyPayment * 12 - loan.annualExtraPayment;
  return rest > 1 ? rest : 0;
}

export { metrics, project, type Metrics, type Row };

/** What the simulation says about a view, the result first. Children are judged by their depot at 18, in the year grownIn. */
export function safetyText(plan: Plan, who: string, s: Simulation, grownIn?: number): { result: string; detail: string } {
  if (isChild(plan, who)) {
    const grown = s.years.find((y) => y.year === grownIn);
    return { result: grown ? `Mit 18 sind es in 80 von 100 Fällen ${thousands(grown[10])} bis ${thousands(grown[90])}.` : "So kann sich das Depot entwickeln.", detail: "" };
  }
  const { firstYear, withdrawal } = plan.household;
  const low = s.lowLastsUntil;
  const lean = withdrawal.rule !== "need" && s.leanest
    ? `Gemeint ist der Mindestbedarf, ${Math.round(withdrawal.minimumShare * 100)} % der geplanten Ausgaben. Im knappsten Jahr sind in der Mitte der Fälle ${Math.round(s.leanest.median * 100)} % gedeckt. `
    : "";
  const worst = low === null ? "Selbst in den schlechtesten 10 von 100 Fällen reicht es bis zum Ende des Plans. "
    : `In den schlechtesten 10 von 100 Fällen reicht es${low < firstYear ? ` schon ${firstYear} nicht` : `${reachEnding(plan, who, low, "höchstens")} (${low})`}. `;
  return { result: `In ${outOf100(s)} von 100 Fällen reicht ${savingsOf(plan, who)}.`, detail: lean + worst };
}
