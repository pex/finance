import { applyScenarios } from "../../scenario.ts";
import type { Plan, Scenario } from "../../schema.ts";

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
