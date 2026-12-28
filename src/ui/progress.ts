import type { Simulation } from "../engine/montecarlo.ts";
import type { Plan, PositionOf } from "../schema.ts";
import { day, euro, thousands } from "./format.ts";
import * as M from "./model.ts";
import type { Tone } from "./scenarios/compare.ts";

type Stock = PositionOf<"depot"> | PositionOf<"account">;
type Snapshot = Plan["snapshots"][number];

/** An actual total and what the plan expected for that day, both in euros of that day. */
export interface Checkpoint {
  date: string;
  actual: number;
  planned: number;
}

/** An entry that does not count, because amounts are missing. */
export interface Gap {
  date: string;
  missing: string[];
}

/** Up to this share, plan and reality count as equal: interest, salary and bills of a single month already move the total that much. */
const CLOSE_SHARE = 0.02;

const DAY = 864e5;
/** Planned amounts are estimates, so large ones are rounded. */
const about = (n: number) => (Math.abs(n) >= 10_000 ? thousands(n) : euro(n));
const nextDay = (date: string) => new Date(Date.parse(date) + DAY).toISOString().slice(0, 10);

/** The accounts and depots whose sum the curve of a view shows. */
export function countedStocks(plan: Plan, who: string): Stock[] {
  const child = M.isChild(plan, who);
  const adults = new Set(M.adultsOf(plan).map((p) => p.id));
  return plan.positions
    .filter((p): p is Stock => p.kind === "depot" || p.kind === "account")
    .filter((p) => (child || p.coversRetirement) && (who === "all" ? p.owners.every((o) => adults.has(o.person)) : p.owners.some((o) => o.person === who)));
}

export const ownedShare = (p: Stock, who: string) => (who === "all" ? 1 : p.owners.find((o) => o.person === who)!.share);

/** Everything entered for one day, also in several steps. The last entry counts, so mistakes can be corrected by adding. */
export function byDate(snapshots: Snapshot[], after: string): { date: string; values: Map<string, number> }[] {
  return [...Map.groupBy(snapshots.filter((s) => s.date > after), (s) => s.date)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({ date, values: new Map(list.flatMap((s) => s.values).map((v) => [v.position, v.value])) }));
}

/** Compares complete entries after the date of the plan with the plan, interpolated evenly within a year. Oldest first. */
export function checkpoints(plan: Plan, who: string): Checkpoint[] {
  const stocks = countedStocks(plan, who);
  const entries = byDate(plan.snapshots, plan.household.asOf).filter(({ values }) => stocks.length > 0 && stocks.every((p) => values.has(p.id)));
  if (entries.length === 0) return [];
  const between = yearEnds(plan, who);
  return entries.flatMap(({ date, values }) => {
    const at = between(date);
    return at ? [{ date, actual: stocks.reduce((s, p) => s + values.get(p.id)! * ownedShare(p, who), 0), planned: at.start + (at.end - at.start) * at.elapsed }] : [];
  });
}

/** What the plan says before and after a day, in euros of those days. */
export function yearEnds(plan: Plan, who: string) {
  const child = M.isChild(plan, who);
  const rows = new Map(M.project(plan, M.viewOf(who)).map((r) => [r.year, r]));
  const nominal = (r: M.Row) => M.curveValue(r, child) * r.priceEnd;
  const today = countedStocks(plan, who).reduce((s, p) => s + p.value * ownedShare(p, who), 0);
  return (date: string) => {
    const year = Number(date.slice(0, 4));
    const [previous, row] = [rows.get(year - 1), rows.get(year)];
    if (!row) return null;
    const from = Math.max(Date.parse(`${year - 1}-12-31`), previous ? 0 : Date.parse(plan.household.asOf));
    const elapsed = Math.min(1, (Date.parse(date) - from) / Math.max(DAY, Date.parse(`${year}-12-31`) - from));
    return { year, previous, row, start: previous ? nominal(previous) : today, end: nominal(row), elapsed };
  };
}

/** Where 80 of 100 simulated runs are on that day, in euros of that day. */
export function usualRange(plan: Plan, who: string, { date, planned }: Checkpoint, simulation: Simulation): { low: number; high: number } | null {
  const at = yearEnds(plan, who)(date);
  const end = at && simulation.years.find((y) => y.year === at.year);
  if (!at || !end) return null;
  const before = simulation.years.find((y) => y.year === at.year - 1);
  const bound = (p: 10 | 90) => {
    const last = end[p] * at.row.priceEnd;
    // At first the range opens with the square root of time, as random steps add up. Later the ends of the years are close enough.
    return before && at.previous ? before[p] * at.previous.priceEnd * (1 - at.elapsed) + last * at.elapsed : planned + (last - at.end) * Math.sqrt(at.elapsed);
  };
  return { low: bound(10), high: bound(90) };
}

export interface Assessment {
  tone: Tone;
  /** For the closed card. */
  short: string;
  headline: string;
  detail: string;
}

export function assess({ date, actual, planned }: Checkpoint, range: { low: number; high: number } | null): Assessment {
  const gap = actual - planned;
  const close = Math.abs(gap) <= CLOSE_SHARE * Math.max(Math.abs(actual), Math.abs(planned));
  const side = gap > 0 ? "über" : "unter";
  const detail = `${euro(actual)} am ${day(date)}, geplant waren etwa ${about(planned)}.`;
  const usual = range && (actual > range.high ? " Das ist mehr, als Kursschwankungen meist ausmachen."
    : actual < range.low ? " Das ist weniger, als Kursschwankungen meist erklären. Sieh nach, ob Sparraten, Ausgaben und Einnahmen im Plan noch stimmen."
    : ` Das ist im üblichen Rahmen: In 80 von 100 Simulationen sind es dann ${about(range.low)} bis ${about(range.high)}.`);
  return {
    tone: close ? "same" : gap > 0 ? "better" : "worse",
    short: close ? "Im Plan" : `${about(Math.abs(gap))} ${side} Plan`,
    headline: close ? "Ja, fast genau wie geplant." : `${about(Math.abs(gap))} ${side} dem Plan.`,
    detail: `${detail}${close ? "" : usual ?? ""}`,
  };
}

/** The latest entry if amounts are missing, so that nobody wonders why it does not count. */
export function incomplete(plan: Plan, who: string): Gap | null {
  const stocks = countedStocks(plan, who);
  const latest = byDate(plan.snapshots, plan.household.asOf).filter(({ values }) => stocks.some((p) => values.has(p.id))).at(-1);
  const missing = latest ? stocks.filter((p) => !latest.values.has(p.id)).map((p) => p.name) : [];
  return latest && missing.length > 0 ? { date: latest.date, missing } : null;
}

// --- New entries ---------------------------------------------------------------------------

/** The first day that can be compared. Before it, the values in the plan itself are the actual ones. */
export const firstEntryDate = (plan: Plan) => nextDay(plan.household.asOf);

/** Accepts "12.345,67 €" and "12345.67". Null if it is no amount. */
export function parseAmount(text: string): number | null {
  const plain = text.replace(/[\s€]/g, "").replace("−", "-");
  const german = /^-?(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/;
  if (german.test(plain)) return Number(plain.replaceAll(".", "").replace(",", "."));
  return /^-?\d+\.\d{1,2}$/.test(plain) ? Number(plain) : null;
}

/** Adds an entry. Earlier ones stay as they are. */
export const withSnapshot = (plan: Plan, snapshot: Snapshot): Plan => ({ ...plan, snapshots: [...plan.snapshots, snapshot] });
