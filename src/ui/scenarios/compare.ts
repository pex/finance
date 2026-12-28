import type { Simulation } from "../../engine/montecarlo.ts";
import { thousands } from "../format.ts";
import * as M from "../model.ts";
import type { Plan, Scenario } from "../../schema.ts";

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

/** Results of the simulation for both plans. */
export interface Odds {
  base: Simulation;
  variant: Simulation;
}

export type Tone = "better" | "worse" | "same" | "mixed";
export interface Change {
  tone: Tone;
  text: string;
}
export interface Figure {
  name: string;
  value: string;
  note?: string;
  /** Null while the simulation runs. */
  change: Change | null;
  /** Less important than the others. */
  minor?: boolean;
}
export interface Verdict {
  /** The most important change. Without a tone while the simulation may still say more. */
  headline: string;
  tone: Tone | null;
  figures: Figure[];
}

/**
 * Changes up to 2 of 100 runs say nothing about a scenario: other random numbers alone move the difference that much,
 * and a return that is a quarter of a percentage point higher or lower moves it by twice as much.
 */
export const SMALL_ODDS = 2;
/** Amounts decades ahead are not known to 2 %. That is less than 0.1 percentage points of return a year. */
export const SMALL_SHARE = 0.02;

const years = (n: number) => `${n} ${n === 1 ? "Jahr" : "Jahre"}`;
const toneOf = (change: number): Tone => (change > 0 ? "better" : change < 0 ? "worse" : "same");
const round = (n: number) => Math.round(n / 1_000) * 1_000;
const UNCHANGED: Change = { tone: "same", text: "unverändert" };

/** What a variant changes: how long the money lasts counts most, then how often it lasts, then the amount. */
export function compare(who: string, base: Outcome, variant: Outcome, odds: Odds | null): Verdict {
  if (M.isChild(base.plan, who)) return compareChild(who, base.plan, variant.plan);
  const reach = reachChange(base.metrics, variant.metrics);
  const safety = odds && countChange(M.outOf100(odds.base), M.outOf100(odds.variant), (n) => `${n}`);
  const covered = odds && hasRule(base.plan, variant.plan) ? coveredChange(odds) : null;
  const money = moneyFigure(base, variant);
  return {
    ...verdict(reach, safety, covered?.change ?? null, money.change!),
    figures: [
      reachFigure(who, variant, reach.change),
      { name: "In Simulationen", value: odds ? `${M.outOf100(odds.variant)} von 100` : "…", change: safety },
      ...(hasRule(base.plan, variant.plan) ? [{ name: "Gedeckte Ausgaben", value: covered?.value ?? "…", note: "im knappsten Jahr", change: covered?.change ?? null }] : []),
      money,
    ],
  };
}

/** Without a rule that cuts expenses, the covered share says nothing beyond "x von 100". */
export const hasRule = (...plans: Plan[]) => plans.some((p) => p.household.withdrawal.rule !== "need");

function verdict(reach: Reach, safety: Change | null, covered: Change | null, money: Change): Pick<Verdict, "headline" | "tone"> {
  // A rule can make a plan safer by cutting expenses, or riskier by allowing more of them.
  const and = (headline: string, tone: Tone): Pick<Verdict, "headline" | "tone"> =>
    tone === "better" && covered?.tone === "worse" ? { headline: `${headline}, aber sparsamer`, tone: "mixed" }
    : tone === "worse" && covered?.tone === "better" ? { headline: `${headline}, aber großzügiger`, tone: "mixed" }
    : { headline, tone };
  if (reach.headline) return and(reach.headline, reach.change.tone);
  if (!safety) return { headline: "Reicht wie im Basisplan", tone: null };
  if (safety.tone !== "same") return and(safety.tone === "better" ? "Das ist sicherer" : "Das ist riskanter", safety.tone);
  if (reach.change.tone !== "same") return { headline: reach.change.tone === "better" ? "Wird weniger knapp" : "Wird knapper", tone: reach.change.tone };
  if (covered && covered.tone !== "same") return { headline: `Gleich sicher, aber ${covered.tone === "worse" ? "sparsamer" : "großzügiger"}`, tone: covered.tone };
  if (money.tone !== "same") return { headline: `Gleich sicher, ${money.tone === "better" ? "mehr" : "weniger"} Geld`, tone: money.tone };
  return { headline: "Kaum ein Unterschied", tone: "same" };
}

/** A count out of 100, with small differences named as such. */
function countChange(a: number, b: number, format: (n: number) => string): Change {
  const change = b - a;
  if (change === 0) return UNCHANGED;
  if (Math.abs(change) <= SMALL_ODDS) return { tone: "same", text: `kaum Unterschied (${change > 0 ? "+" : "−"}${format(Math.abs(change))})` };
  return { tone: toneOf(change), text: `${format(Math.abs(change))} ${change > 0 ? "mehr" : "weniger"}` };
}

function coveredChange({ base, variant }: Odds): { value: string; change: Change } | null {
  if (!base.leanest || !variant.leanest) return null;
  const [a, b] = [Math.round(base.leanest.median * 100), Math.round(variant.leanest.median * 100)];
  return { value: `${b} %`, change: countChange(a, b, (n) => `${n} Punkte`.replace(/^1 Punkte/, "1 Punkt")) };
}

interface Reach {
  /** Null if the money lasts as long as before. */
  headline: string | null;
  change: Change;
}

function reachChange(a: M.Metrics, b: M.Metrics): Reach {
  if (b.lastsUntil === null) {
    if (a.lastsUntil !== null) return { headline: "Reicht jetzt bis zum Ende", change: { tone: "better", text: "bis zum Ende" } };
    if (a.tightFrom !== b.tightFrom) return { headline: null, change: tightChange(a.tightFrom, b.tightFrom) };
    if (a.endYear !== b.endYear) return { headline: null, change: { tone: "same", text: `Plan ${years(Math.abs(b.endYear - a.endYear))} ${b.endYear > a.endYear ? "länger" : "kürzer"}` } };
    return { headline: null, change: UNCHANGED };
  }
  const change = b.lastsUntil - (a.lastsUntil ?? a.endYear);
  if (a.lastsUntil === null && change >= 0) return { headline: "Reicht nicht bis zum Ende", change: { tone: "worse", text: "Plan endet später" } };
  if (change === 0) return { headline: null, change: UNCHANGED };
  const text = `${years(Math.abs(change))} ${change < 0 ? "kürzer" : "länger"}`;
  return { headline: `Reicht ${text}`, change: { tone: toneOf(change), text } };
}

function tightChange(a: number | null, b: number | null): Change {
  if (b === null) return { tone: "better", text: "wird nicht mehr knapp" };
  return a === null ? { tone: "worse", text: `wird ab ${b} knapp` } : { tone: toneOf(b - a), text: `knapp ab ${b} statt ${a}` };
}

function reachFigure(who: string, { plan, metrics }: Outcome, change: Change): Figure {
  const until = metrics.lastsUntil;
  if (until === null) return { name: "Reicht bis", value: "zum Ende", note: String(metrics.endYear), change };
  if (until < plan.household.firstYear) return { name: "Reicht", value: "nicht", note: `schon ab ${plan.household.firstYear}`, change };
  return { name: "Reicht bis", value: String(until), note: `mit ${M.agesIn(plan, who, until).join(" und ")}`, change };
}

function moneyChange(a: number, b: number): Change {
  const change = round(b) - round(a);
  if (change === 0) return UNCHANGED;
  if (Math.abs(change) <= SMALL_SHARE * Math.max(Math.abs(a), Math.abs(b))) return { tone: "same", text: "kaum Unterschied" };
  return { tone: toneOf(change), text: `${thousands(Math.abs(change))} ${change > 0 ? "mehr" : "weniger"}` };
}

/** At the start of retirement if that differs, otherwise where the curves are furthest apart. */
function moneyFigure(base: Outcome, variant: Outcome): Figure {
  const [a, b] = [base.metrics.assetsAtRetirement, variant.metrics.assetsAtRetirement];
  const atRetirement: Figure | null = a === null || b === null ? null : { name: "Zum Rentenbeginn", value: thousands(b), change: moneyChange(a, b), minor: true };
  // In the last year of the shorter plan, the inheritance alone would look like a difference.
  if (atRetirement && (round(a!) !== round(b!) || base.metrics.endYear !== variant.metrics.endYear)) return atRetirement;
  const others = new Map(variant.rows.map((r) => [r.year, M.curveValue(r, false)]));
  const pairs = base.rows.flatMap((r) => (others.has(r.year) ? [{ year: r.year, a: M.curveValue(r, false), b: others.get(r.year)! }] : []));
  const widest = pairs.reduce((x, y) => (Math.abs(y.b - y.a) > Math.abs(x.b - x.a) ? y : x));
  if (atRetirement && round(widest.a) === round(widest.b)) return atRetirement;
  return { name: `Erspartes ${widest.year}`, value: thousands(widest.b), change: moneyChange(widest.a, widest.b), minor: true };
}

function compareChild(who: string, base: Plan, variant: Plan): Verdict {
  const [a, b] = [base, variant].map((p) => M.childAt18(p, who)?.value ?? 0) as [number, number];
  const change = moneyChange(a, b);
  return {
    headline: change.tone === "same" ? "Kaum ein Unterschied" : `${change.tone === "better" ? "Mehr" : "Weniger"} Geld mit 18`,
    tone: change.tone,
    figures: [{ name: "Depot mit 18", value: thousands(b), change }],
  };
}
