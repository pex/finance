import { earliestRetirementAge, HOUSEHOLD, metrics, project, type Metrics, type Row, type View } from "../engine/index.ts";
import { ageAtYearEnd, monthAfterAge, resolveMoment } from "../engine/time.ts";
import { applyScenarios } from "../scenario.ts";
import type { Adult, Plan, Scenario } from "../schema.ts";

export const adultsOf = (plan: Plan) => plan.persons.filter((p): p is Adult => p.role === "adult");
export const childrenOf = (plan: Plan) => plan.persons.filter((p) => p.role === "child");
export const personName = (plan: Plan, id: string) => plan.persons.find((p) => p.id === id)?.name ?? id;

/** "all" or the id of a person. */
export const viewOf = (who: string): View => (who === "all" ? HOUSEHOLD : { type: "person", id: who });
export const isChild = (plan: Plan, who: string) => childrenOf(plan).some((c) => c.id === who);

/** The stock shown by the curve: a child's own depot, otherwise what may cover retirement. */
export const curveValue = (row: Row, child: boolean) => (child ? row.liquid + row.reserved : row.liquid);

/** A point in time by age, with the year in brackets. The household names every adult still alive then. */
function untilAge(plan: Plan, who: string, year: number): string {
  const adults = adultsOf(plan);
  const person = adults.find((p) => p.id === who);
  if (person) return `bis zum Alter von ${ageAtYearEnd(person, year)} (${year})`;
  const alive = adults.filter((p) => ageAtYearEnd(p, year) <= p.planningAge);
  // In the last year everyone has reached their planning age, some of them in earlier years.
  const atEnd = adults.every((p) => ageAtYearEnd(p, year) >= p.planningAge);
  const names = atEnd ? adults.map((p) => `${p.name} ${p.planningAge}`) : alive.map((p) => `${p.name} ${ageAtYearEnd(p, year)}`);
  return `bis ${names.join(" und ")} ist (${year})`;
}

const reach = (m: Metrics): [number, string] => (m.lastsUntil === null ? [m.endYear, "mindestens"] : [m.lastsUntil, ""]);

/** How long the money lasts, for table cells and buttons. */
export function reachText(plan: Plan, who: string, m: Metrics): string {
  const [year, qualifier] = reach(m);
  return `${qualifier} ${untilAge(plan, who, year)}`.trim();
}

/** Continues a phrase such as "Das Geld reicht". The household form is a clause, so it needs a comma. */
export function reachEnding(plan: Plan, who: string, year: number, qualifier = ""): string {
  const clause = !adultsOf(plan).some((p) => p.id === who);
  return `${qualifier && ` ${qualifier}`}${clause ? "," : ""} ${untilAge(plan, who, year)}`;
}

export function reachSentence(plan: Plan, who: string, m: Metrics, prefix: string): string {
  const { firstYear } = plan.household;
  const missing = m.lastsUntil !== null && m.lastsUntil < firstYear;
  return `${prefix}${missing ? ` schon ${firstYear} nicht` : reachEnding(plan, who, ...reach(m))}`;
}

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

/** Smallest covered share of the planned expenses in retirement, for one projection. */
export const leanestText = (m: Metrics) =>
  m.leanest === null ? "–" : `${Math.round(m.leanest.share * 100)} % des Plans`;

/** Success rate as cases out of 100. Rounding never turns "almost" into "always" or "never". */
export function outOf100({ successes, runs }: { successes: number; runs: number }): number {
  const rounded = Math.round((successes / runs) * 100);
  if (successes < runs && rounded === 100) return 99;
  return successes > 0 && rounded === 0 ? 1 : rounded;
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

/** Events the overview can jump to. */
export function milestones(plan: Plan, who: string, endYear: number): { name: string; year: number }[] {
  const list = [{ name: "Heute", year: plan.household.firstYear }];
  for (const c of childrenOf(plan)) if (who === "all" || who === c.id) list.push({ name: `${c.name} wird 18`, year: Number(c.birthMonth.slice(0, 4)) + 18 });
  for (const e of plan.events) {
    if (e.type === "sale") list.push({ name: `Verkauf ${plan.positions.find((p) => p.id === e.position)?.name ?? ""}`, year: e.year });
    if (e.type === "oneOff") list.push({ name: e.name, year: Math.floor(resolveMoment(e.when, plan.persons) / 12) });
  }
  for (const p of adultsOf(plan)) if (who === "all" || who === p.id) list.push({ name: `Rente ${p.name}`, year: retirementYear(p) });
  list.push({ name: "Ende", year: endYear });
  return list.filter((m) => m.year >= plan.household.firstYear && m.year <= endYear).sort((a, b) => a.year - b.year);
}

export { metrics, project, type Metrics, type Row };
