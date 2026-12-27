import type { Simulation } from "../engine/montecarlo.ts";
import { euro, thousands } from "./format.ts";
import * as M from "./model.ts";
import type { Plan, Scenario } from "../schema.ts";

export const TOPICS = ["Rente", "Rendite und Inflation", "Einkommen und Ausgaben", "Vermögen", "Familie", "Weiteres"] as const;
export type Topic = (typeof TOPICS)[number];

const EVENT_TOPICS: Record<Plan["events"][number]["type"], Topic> = {
  sale: "Vermögen", incomeLoss: "Einkommen und Ausgaben", oneOff: "Einkommen und Ausgaben", marriage: "Familie", inflationShock: "Rendite und Inflation",
};

/** The topic follows from what a scenario changes first, so plans need no field for it. */
export function topicOf(plan: Plan, scenario: Scenario): Topic {
  const [change] = scenario.overrides;
  if (!change) return scenario.events[0] ? EVENT_TOPICS[scenario.events[0].type] : "Weiteres";
  const [list, id, field] = change.target.split(".");
  switch (list) {
    case "persons":
      return field === "retirementAge" || field === "planningAge" ? "Rente" : field === "taxRelief" ? "Einkommen und Ausgaben" : "Familie";
    case "assumptions":
      return id === "wage-growth" ? "Einkommen und Ausgaben" : id === "statutory-pension-growth" ? "Rente" : "Rendite und Inflation";
    case "cashflows":
      return "Einkommen und Ausgaben";
    case "positions": {
      const kind = plan.positions.find((p) => p.id === id)?.kind;
      return kind === "statutoryPension" || kind === "pensionContract" ? "Rente" : "Vermögen";
    }
    case "events": {
      const event = plan.events.find((e) => e.id === id);
      return event ? EVENT_TOPICS[event.type] : "Weiteres";
    }
    case "household":
      return id === "withdrawal" ? "Rente" : id === "maritalStatus" ? "Familie" : id === "surplusTo" ? "Vermögen" : "Weiteres";
    default:
      return "Weiteres";
  }
}

export function byTopic(plan: Plan, scenarios: readonly Scenario[]): { topic: Topic; scenarios: Scenario[] }[] {
  const groups = Map.groupBy(scenarios, (s) => topicOf(plan, s));
  return TOPICS.flatMap((topic) => (groups.has(topic) ? [{ topic, scenarios: groups.get(topic)! }] : []));
}

/** One plan as calculated for a view. */
export interface Outcome {
  plan: Plan;
  metrics: M.Metrics;
  rows: M.Row[];
}

const more = (n: number, format: (n: number) => string) => `${format(Math.abs(n))} ${n > 0 ? "mehr" : "weniger"}`;
const years = (n: number) => `${n} ${n === 1 ? "Jahr" : "Jahre"}`;

/** What a variant changes, in a few words. Also when the curves look almost the same. */
export function effectText(who: string, base: Outcome, variant: Outcome): string {
  if (M.isChild(base.plan, who)) {
    const [a, b] = [M.childAt18(base.plan, who)?.value ?? 0, M.childAt18(variant.plan, who)?.value ?? 0];
    return Math.abs(b - a) < 0.5 ? "Am Depot mit 18 ändert sich nichts." : `${more(b - a, euro)} mit 18.`;
  }
  return [reach(base.metrics, variant.metrics), amount(who, base, variant)].filter(Boolean).join(" ");
}

/** How often the money lasts in the simulation, next to the plan. */
export function oddsText(base: Simulation, variant: Simulation): string {
  const [a, b] = [M.outOf100(base), M.outOf100(variant)];
  return a === b ? `Reicht wie im Basisplan in ${b} von 100 Simulationen.` : `Reicht in ${b} statt ${a} von 100 Simulationen.`;
}

function reach(a: M.Metrics, b: M.Metrics): string {
  const difference = (b.lastsUntil ?? b.endYear) - (a.lastsUntil ?? a.endYear);
  if (b.lastsUntil === null) {
    if (a.lastsUntil !== null) return "Reicht jetzt bis zum Ende des Plans.";
    if (b.tightFrom === null) return a.tightFrom === null ? "" : "Wird nicht mehr knapp.";
    return a.tightFrom === null ? `Wird ab ${b.tightFrom} knapp.` : "";
  }
  if (difference !== 0 && (difference < 0 || a.lastsUntil !== null)) return `Reicht ${years(Math.abs(difference))} ${difference < 0 ? "kürzer" : "länger"}.`;
  return a.lastsUntil === null ? "Reicht nicht bis zum späteren Ende des Plans." : "";
}

/** At the start of retirement if that differs, otherwise where the curves are furthest apart. */
function amount(who: string, base: Outcome, variant: Outcome): string {
  const [a, b] = [base.metrics, variant.metrics];
  const atRetirement = a.assetsAtRetirement === null || b.assetsAtRetirement === null ? 0 : round(b.assetsAtRetirement) - round(a.assetsAtRetirement);
  if (atRetirement !== 0) return `${more(atRetirement, thousands)} zum Rentenbeginn.`;
  if (a.endYear !== b.endYear) return `Der Plan endet ${years(Math.abs(b.endYear - a.endYear))} ${b.endYear > a.endYear ? "später" : "früher"}.`;
  const others = new Map(variant.rows.map((r) => [r.year, r]));
  const gaps = base.rows.flatMap((r) => {
    const other = others.get(r.year);
    return other ? [{ year: r.year, value: round(M.curveValue(other, false)) - round(M.curveValue(r, false)) }] : [];
  });
  const widest = gaps.reduce((x, y) => (Math.abs(y.value) > Math.abs(x.value) ? y : x), { year: 0, value: 0 });
  if (widest.value !== 0) return `Bis zu ${more(widest.value, thousands)} (${widest.year}).`;
  if (a.lastsUntil !== b.lastsUntil || a.tightFrom !== b.tightFrom) return "";
  return `Am Ersparten ${who === "all" ? "" : `von ${M.personName(base.plan, who)} `}ändert sich nichts.`;
}

const round = (n: number) => Math.round(n / 1_000) * 1_000;
