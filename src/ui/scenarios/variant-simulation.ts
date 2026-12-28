import { createDeferred, createMemo, onCleanup, refresh, untrack } from "solid-js";
import type { Plan } from "../../schema.ts";
import { adultsOf, viewOf } from "../model.ts";
import { baseSimulation, finishedSimulation, simulateVariant } from "../simulation.ts";
import { earliestText } from "../wording.ts";

/** Both run the plan many times, so they wait until the slider rests. The search blocks the page, so it waits longer. */
const REST = { simulation: 80, earliest: 250 };

const whenResting = <T,>(rest: number, run: () => T | Promise<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        resolve(run());
      } catch (error) {
        reject(error);
      }
    }, rest);
    onCleanup(() => clearTimeout(timer));
  });

/** What takes a while to calculate for a variant. In development Solid warns about abandoned flights here. That is fine: the work only starts after the wait. */
export function createVariantSimulation(plan: Plan, who: string, variant: () => Plan, same: () => boolean) {
  const job = createMemo(() => {
    const [of, unchanged] = [variant(), same()];
    let cancel = () => {};
    onCleanup(() => cancel());
    const result = unchanged ? Promise.resolve(baseSimulation(plan, who)) : whenResting(REST.simulation, () => {
      const running = simulateVariant(of, viewOf(who));
      cancel = running.cancel;
      return running.result;
    });
    return { of, unchanged, result };
  });
  const ofVariant = createMemo(() => job().result, { lazy: true });
  const ofPlan = createMemo(() => baseSimulation(plan, who), { lazy: true });
  const known = finishedSimulation(plan, who);
  /** The last finished simulation. After a change its band stays, paler, until the next one is done. */
  const latest = createDeferred(() => {
    const { of, unchanged, result } = job();
    return result.then((simulation) => ({ of, unchanged, simulation }), () => null);
  }, { loadingValue: known && { of: untrack(variant), unchanged: true, simulation: known } });
  /** The earliest retirement of each adult. */
  const earliest = createMemo(() => {
    const p = variant();
    return whenResting(REST.earliest, () => new Map(adultsOf(p).map((a) => [a.id, earliestText(p, a)])));
  }, { lazy: true });
  return {
    ofPlan, ofVariant, latest, earliest,
    isCurrent: () => latest()?.of === variant(),
    retry: () => { refresh(ofPlan); refresh(job); },
  };
}
export type VariantSimulation = ReturnType<typeof createVariantSimulation>;
