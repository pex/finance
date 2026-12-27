import type { Plan } from "../schema.ts";
import { HOUSEHOLD, type View } from "./index.ts";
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
  /** Percentiles per year, in today's euros: a child's own assets, otherwise what may cover retirement. */
  years: ({ year: number } & Record<Percentile, RealEuro>)[];
}

/** Runs the plan through many random return paths. Everything except returns and inflation stays fixed. */
export function runSimulation(plan: Plan, view: View = HOUSEHOLD, options = plan.simulation ?? DEFAULT_SIMULATION): Simulation {
  const { seed, runs } = options;
  const years = { first: plan.household.firstYear, last: lastYear(plan) };
  const child = view.type === "person" && plan.persons.find((p) => p.id === view.id)?.role === "child";
  const ids = view.type === "person" ? [view.id] : plan.persons.filter((p) => p.role === "adult").map((p) => p.id);
  const values: Float64Array[] = Array.from({ length: years.last - years.first + 1 }, () => new Float64Array(runs));
  const lasts = new Float64Array(runs);
  let successes = 0;
  let length = values.length;

  for (let run = 0; run < runs; run++) {
    const result = simulate(plan, randomReturns(plan, years, seed, run), { household: view.type === "household" });
    let shortYear = Infinity;
    result.forEach((y, i) => {
      const people = ids.map((id) => y.persons[id]!);
      if (people.every((p) => !p.alive)) {
        length = Math.min(length, i);
        return;
      }
      values[i]![run] = people.reduce((s, p) => s + p.stocks.liquid + (child ? p.stocks.reserved : 0), 0) / y.priceEnd;
      if (people.reduce((s, p) => s + p.flows.shortfall, 0) / y.priceStart > 1) shortYear = Math.min(shortYear, y.year);
    });
    lasts[run] = shortYear - 1;
    if (shortYear === Infinity) successes++;
  }

  const low = quantile(lasts.sort(), 0.1, true);
  return {
    runs,
    successes,
    lowLastsUntil: low === Infinity ? null : low,
    years: values.slice(0, length).map((list, i) => {
      list.sort();
      const row = Object.fromEntries(PERCENTILES.map((p) => [p, quantile(list, p / 100)])) as Record<Percentile, RealEuro>;
      return { year: years.first + i, ...row };
    }),
  };
}

/** Of a sorted list, interpolated between neighbours unless `lower` is set. */
function quantile(sorted: Float64Array, q: number, lower = false): number {
  const at = (sorted.length - 1) * q;
  const below = sorted[Math.floor(at)]!;
  return lower ? below : below + (sorted[Math.ceil(at)]! - below) * (at % 1);
}
