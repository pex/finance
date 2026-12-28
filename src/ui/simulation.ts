import type { View } from "../engine/index.ts";
import { DEFAULT_SIMULATION, runSimulation, summarize, type RunRange, type Simulation } from "../engine/montecarlo.ts";
import type { Plan } from "../schema.ts";
import type { Band } from "./charts/chart.tsx";
import { viewOf } from "./model.ts";
import { createPool } from "./pool.ts";
import type { Task } from "./worker.ts";

/** One core stays free for the page. */
const WORKERS = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
/** Small enough that a cancelled simulation soon makes room for the next one. */
const RUNS_PER_TASK = 50;
/** Enough to guess how high the bands will reach, and quick enough to run before the first drawing. */
const ROUGH_RUNS = 40;

const pool = createPool<Task, RunRange[]>(() => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }), WORKERS);

/** Runs in workers so that the page stays responsive. One result per view. */
function simulateInWorkers(plan: Plan, views: View[], urgent: boolean): { result: Promise<Simulation[]>; cancel: () => void } {
  const { seed, runs } = plan.simulation ?? DEFAULT_SIMULATION;
  const tasks = Array.from({ length: Math.ceil(runs / RUNS_PER_TASK) }, (_, i): Task => ({
    plan, views, range: { seed, from: i * RUNS_PER_TASK, to: Math.min(runs, (i + 1) * RUNS_PER_TASK) },
  }));
  const { result, cancel } = pool.run(tasks, urgent);
  return { result: result.then((ranges) => views.map((_, v) => summarize(plan, ranges.map((r) => r[v]!)))), cancel };
}

export function simulateVariant(plan: Plan, view: View): { result: Promise<Simulation>; cancel: () => void } {
  const { result, cancel } = simulateInWorkers(plan, [view], true);
  return { result: result.then(([simulation]) => simulation!), cancel };
}

/** All persons come out of the same runs, so there are two groups to calculate. */
type Group = "household" | "persons";
const groupOf = (who: string): Group => (who === "all" ? "household" : "persons");
interface Known {
  running: Map<Group, Promise<Map<string, Simulation>>>;
  finished: Map<string, Simulation>;
}
const cache = new WeakMap<Plan, Known>();

function start(plan: Plan, known: Known, group: Group, urgent: boolean): Promise<Map<string, Simulation>> {
  const running = known.running.get(group);
  if (running) return running;
  const people = group === "household" ? ["all"] : plan.persons.map((p) => p.id);
  const result = simulateInWorkers(plan, people.map(viewOf), urgent).result.then((list) => {
    people.forEach((who, i) => known.finished.set(who, list[i]!));
    return known.finished;
  });
  known.running.set(group, result);
  result.catch(() => known.running.delete(group));
  return result;
}

/** Result for an opened plan, kept while the plan is open. The first call also prepares the other views. */
export function baseSimulation(plan: Plan, who: string): Simulation | Promise<Simulation> {
  const known = cache.get(plan) ?? { running: new Map(), finished: new Map() };
  cache.set(plan, known);
  const finished = known.finished.get(who);
  if (finished) return finished;
  const result = start(plan, known, groupOf(who), true).then((all) => all.get(who)!);
  start(plan, known, who === "all" ? "persons" : "household", false).catch(() => {});
  return result;
}

export const finishedSimulation = (plan: Plan, who: string): Simulation | null => cache.get(plan)?.finished.get(who) ?? null;

/** About how high the band of the middle half will reach, so that the scale fits before the simulation is done. */
export function roughPeak(plan: Plan, who: string, last = Infinity): number {
  const { seed, runs } = plan.simulation ?? DEFAULT_SIMULATION;
  const rough = runSimulation(plan, viewOf(who), { seed, runs: Math.min(runs, ROUGH_RUNS) });
  return Math.max(0, ...halfOf(rough).filter((p) => p.year <= last).map((p) => p.high));
}

/** Half of the runs, and 80 of 100, as bands behind a curve. */
export const halfOf = (s: Simulation): Band["points"] => s.years.map((y) => ({ year: y.year, low: y[25], high: y[75] }));
export const mostOf = (s: Simulation): Band["points"] => s.years.map((y) => ({ year: y.year, low: y[10], high: y[90] }));
