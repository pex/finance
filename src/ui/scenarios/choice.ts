import { WITHDRAWAL_RULES, type Plan, type Scenario } from "../../schema.ts";
import { pct } from "../format.ts";
import { adultsOf, retirementYear } from "../model.ts";
import { ageInYear, moveEvents, plannedYear, type Moves } from "./moves.ts";
import { mergeScenario, type Overrides } from "./variant.ts";

export interface Slider {
  key: string;
  name: string;
  min: number;
  max: number;
  step: number;
  read: (plan: Plan) => number;
  text: (value: number) => string;
  /** Read out instead of the name if that leaves something open. */
  fullName?: string;
  overrides: (value: number) => Overrides;
  /** Only shown with a withdrawal rule. */
  ruleOnly?: boolean;
}
export type Rule = (typeof WITHDRAWAL_RULES)[number];

/** What the user has chosen on top of the plan. */
export interface Choice {
  active: string[];
  adjusted: Record<string, number>;
  rule: Rule | null;
  moves: Moves;
}
export const NOTHING: Choice = { active: [], adjusted: {}, rule: null, moves: {} };
export const isUnchanged = (c: Choice): boolean =>
  c.active.length === 0 && Object.keys(c.adjusted).length === 0 && c.rule === null && Object.keys(c.moves).length === 0;

/** The ages to choose from. */
const RETIREMENT = { min: 50, max: 75 };

export const hasRealReturn = (plan: Plan): boolean => plan.assumptions.find((a) => a.id === "return-equity")!.basis === "real";

export function slidersOf(plan: Plan, child: boolean): Slider[] {
  const assumption = (id: string, name: string, min: number, max: number): Slider => ({
    key: id, name, min, max, step: 0.005, read: (p) => p.assumptions.find((a) => a.id === id)!.value, text: pct,
    overrides: (value) => [{ target: `assumptions.${id}.value`, value }],
  });
  const withdrawal = (key: "rate" | "minimumShare", name: string, min: number, max: number, step: number): Slider => ({
    key: `withdrawal-${key}`, name, min, max, step, ruleOnly: true, read: (p) => p.household.withdrawal[key], text: pct,
    overrides: (value) => [{ target: `household.withdrawal.${key}`, value }],
  });
  const market = [
    { ...assumption("return-equity", "Aktienrendite", -0.02, 0.1), fullName: `Aktienrendite${hasRealReturn(plan) ? " nach Inflation" : ""}` },
    assumption("inflation", "Inflation", 0, 0.1),
  ];
  if (child) return market;
  return [
    ...adultsOf(plan).map((a): Slider => ({
      key: `retire-${a.id}`, name: `Rentenalter ${a.name}`, ...RETIREMENT, step: 1,
      read: (p) => adultsOf(p).find((x) => x.id === a.id)!.retirementAge,
      text: (v) => v.toLocaleString("de-DE"),
      overrides: (value) => [{ target: `persons.${a.id}.retirementAge`, value }],
    })),
    {
      key: "spending", name: "Alltag in Rente", min: 0.5, max: 1.5, step: 0.05,
      read: () => 1, text: (v) => `${Math.round(v * 100)} %`,
      overrides: (value) => plan.cashflows.flatMap((c) =>
        c.direction === "expense" && c.category !== "children"
          ? [{ target: `cashflows.${c.id}.retirementShare`, value: Math.min(2, Math.round(c.retirementShare * value * 1000) / 1000) }]
          : []),
    },
    withdrawal("rate", "Entnahme im Jahr", 0.01, 0.1, 0.0025),
    withdrawal("minimumShare", "Mindestbedarf", 0.4, 1, 0.05),
    ...market,
  ];
}

/** The choice as a scenario, for the calculation and for saving. */
export function scenarioOf(plan: Plan, sliders: Slider[], choice: Choice, scope: string, id = "variante", name = "Variante"): Scenario {
  const { active, adjusted, rule, moves } = choice;
  const merged = mergeScenario(plan, active, [
    ...(rule ? [{ target: "household.withdrawal.rule", value: rule }] : []),
    ...sliders.flatMap((s) => (s.key in adjusted ? s.overrides(adjusted[s.key]!) : [])),
  ], id, name, scope);
  return moveEvents(plan, merged, moves);
}

const partsOf = (id: string): [kind: string, key: string] => [id.slice(0, id.indexOf(".")), id.slice(id.indexOf(".") + 1)];

/** The closest year to which something on the timeline can move. Retirement has the limits of its slider. */
export function reachableYear(plan: Plan, id: string, year: number): number {
  const [kind, key] = partsOf(id);
  if (kind === "events") return year;
  const adult = adultsOf(plan).find((a) => a.id === key)!;
  return retirementYear(adult, ageInYear(adult, year, RETIREMENT.min, RETIREMENT.max));
}

/** Retirement moves its slider, everything else is remembered as a move, unless it is back in its planned year. */
export function withMove(plan: Plan, choice: Choice, id: string, year: number): Choice {
  const [kind, key] = partsOf(id);
  if (kind === "events") {
    const { [key]: _, ...others } = choice.moves;
    return { ...choice, moves: year === plannedYear(plan, choice.active, id) ? others : { ...others, [key]: year } };
  }
  const age = ageInYear(adultsOf(plan).find((a) => a.id === key)!, year, RETIREMENT.min, RETIREMENT.max);
  return { ...choice, adjusted: { ...choice.adjusted, [`retire-${key}`]: age } };
}
