import type { Adult, Plan } from "../schema.ts";
import { coveredShare, fullRetirementYear, HOUSEHOLD, type View } from "./index.ts";
import { randomReturns } from "./returns/random.ts";
import { lastYear, simulate } from "./simulate.ts";
import type { RealEuro } from "./types.ts";

export const PERCENTILES = [10, 25, 50, 75, 90] as const;
export type Percentile = (typeof PERCENTILES)[number];
export const DEFAULT_SIMULATION = { seed: 1, runs: 1000 };

export interface Simulation {
  runs: number;
  /** Runs in which every need is covered until the end. */
  successes: number;
  /** Last covered year in the worst tenth of the runs. null means the money lasts there too. */
  lowLastsUntil: number | null;
  /** Smallest share of the planned expenses in any retirement year: median run and worst tenth of the runs. */
  leanest: { median: number; low: number } | null;
  /** Percentiles per year, in today's euros: a child's own assets, otherwise what may cover retirement. */
  years: ({ year: number } & Record<Percentile, RealEuro>)[];
}

/** What a view needs from a range of runs. Ranges can be calculated apart from each other and in any order. */
export interface RunRange {
  /** Per year, one value per run. Shorter if nobody in the view is alive any more. */
  values: Float64Array[];
  /** Last covered year per run, infinite if the money lasts. */
  lasts: Float64Array;
  leanest: Float64Array;
}

/** Runs the plan through many random return paths. Everything except returns and inflation stays fixed. */
export function runSimulation(plan: Plan, view: View = HOUSEHOLD, { seed, runs } = plan.simulation ?? DEFAULT_SIMULATION): Simulation {
  return summarize(plan, simulateRuns(plan, [view], { seed, from: 0, to: runs }));
}

/** One result per view. All persons share the same runs, because without the household view nobody steps in for another. */
export function simulateRuns(plan: Plan, views: readonly View[], { seed, from, to }: { seed: number; from: number; to: number }): RunRange[] {
  const years = { first: plan.household.firstYear, last: lastYear(plan) };
  const count = to - from;
  const parts = views.map((view) => {
    const ids = view.type === "person" ? [view.id] : plan.persons.filter((p) => p.role === "adult").map((p) => p.id);
    const people = plan.persons.filter((p): p is Adult => p.role === "adult" && ids.includes(p.id));
    return {
      household: view.type === "household",
      child: people.length === 0,
      ids,
      retired: people.length > 0 ? fullRetirementYear(people) : Infinity,
      values: Array.from({ length: years.last - years.first + 1 }, () => new Float64Array(count)),
      lasts: new Float64Array(count),
      leanest: new Float64Array(count).fill(Infinity),
      length: years.last - years.first + 1,
    };
  });

  for (let run = 0; run < count; run++) {
    const returns = randomReturns(plan, years, seed, from + run);
    for (const household of [true, false]) {
      const wanted = parts.filter((p) => p.household === household);
      if (wanted.length === 0) continue;
      const result = simulate(plan, returns, { household });
      for (const part of wanted) {
        const { ids, child, retired, values, leanest } = part;
        let shortYear = Infinity;
        result.forEach((y, i) => {
          const states = ids.map((id) => y.persons[id]!);
          if (states.every((p) => !p.alive)) {
            part.length = Math.min(part.length, i);
            return;
          }
          values[i]![run] = states.reduce((s, p) => s + p.stocks.liquid + (child ? p.stocks.reserved : 0), 0) / y.priceEnd;
          const sum = (key: "expenses" | "plannedExpenses" | "shortfall" | "inheritanceTax") => states.reduce((s, p) => s + p.flows[key], 0);
          const shortfall = sum("shortfall");
          if (shortfall / y.priceStart > 1) shortYear = Math.min(shortYear, y.year);
          if (y.year >= retired)
            leanest[run] = Math.min(leanest[run]!, coveredShare({ expenses: sum("expenses"), plannedExpenses: sum("plannedExpenses"), shortfall, inheritanceTax: sum("inheritanceTax") }));
        });
        part.lasts[run] = shortYear - 1;
      }
    }
  }
  return parts.map(({ values, length, lasts, leanest }) => ({ values: values.slice(0, length), lasts, leanest }));
}

/** Puts the ranges of one view together. */
export function summarize(plan: Plan, ranges: readonly RunRange[]): Simulation {
  const lasts = sorted(ranges.map((r) => r.lasts));
  const leanest = sorted(ranges.map((r) => r.leanest));
  const low = quantile(lasts, 0.1, true);
  return {
    runs: lasts.length,
    successes: lasts.filter((year) => year === Infinity).length,
    lowLastsUntil: low === Infinity ? null : low,
    leanest: leanest[0] === Infinity ? null : { median: quantile(leanest, 0.5), low: quantile(leanest, 0.1) },
    years: ranges[0]!.values.map((_, i) => {
      const list = sorted(ranges.map((r) => r.values[i]!));
      const row = Object.fromEntries(PERCENTILES.map((p) => [p, quantile(list, p / 100)])) as Record<Percentile, RealEuro>;
      return { year: plan.household.firstYear + i, ...row };
    }),
  };
}

function sorted(lists: readonly Float64Array[]): Float64Array {
  const all = new Float64Array(lists.reduce((s, x) => s + x.length, 0));
  let at = 0;
  for (const list of lists) {
    all.set(list, at);
    at += list.length;
  }
  return all.sort();
}

/** Of a sorted list, interpolated between neighbours unless `lower` is set. */
function quantile(sorted: Float64Array, q: number, lower = false): number {
  const at = (sorted.length - 1) * q;
  const below = sorted[Math.floor(at)]!;
  return lower ? below : below + (sorted[Math.ceil(at)]! - below) * (at % 1);
}
