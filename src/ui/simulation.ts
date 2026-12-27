import type { View } from "../engine/index.ts";
import type { Simulation } from "../engine/montecarlo.ts";
import type { Plan } from "../schema.ts";
import type { Band } from "./chart.tsx";
import { viewOf } from "./model.ts";

export interface Job {
  result: Promise<Simulation>;
  cancel: () => void;
}

/** Runs in a worker so that the page stays responsive. Cancelling stops the worker, the promise then never settles. */
export function simulateInWorker(plan: Plan, view: View): Job {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const result = new Promise<Simulation>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<Simulation>) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
  });
  worker.postMessage({ plan, view });
  return { result, cancel: () => worker.terminate() };
}

const cache = new WeakMap<Plan, Map<string, Promise<Simulation>>>();

/** Result for an opened plan, calculated once per person and kept while the plan is open. */
export function baseSimulation(plan: Plan, who: string): Promise<Simulation> {
  const byPerson = cache.get(plan) ?? new Map<string, Promise<Simulation>>();
  cache.set(plan, byPerson);
  const known = byPerson.get(who);
  if (known) return known;
  const { result } = simulateInWorker(plan, viewOf(who));
  byPerson.set(who, result);
  result.catch(() => byPerson.delete(who));
  return result;
}

/** Half of the runs, and 80 of 100, as bands behind a curve. */
export const halfOf = (s: Simulation): Band["points"] => s.years.map((y) => ({ year: y.year, low: y[25], high: y[75] }));
export const mostOf = (s: Simulation): Band["points"] => s.years.map((y) => ({ year: y.year, low: y[10], high: y[90] }));
