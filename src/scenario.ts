import { planSchema, type Plan } from "./schema.ts";

/** Applies scenarios to the base plan and validates the result again. Error messages are shown in the app. */
export function applyScenarios(plan: Plan, scenarioIds: readonly string[]): Plan {
  const result = structuredClone(plan);
  const setBy = new Map<string, string>();
  for (const id of scenarioIds) {
    const scenario = plan.scenarios.find((s) => s.id === id);
    if (!scenario) throw new Error(`Szenario "${id}" gibt es nicht`);
    for (const { target, value } of scenario.overrides) {
      const other = setBy.get(target);
      if (other) throw new Error(`"${other}" und "${id}" ändern beide ${target}`);
      setBy.set(target, id);
      setPath(result, target, value);
    }
    for (const event of scenario.events) {
      const i = result.events.findIndex((e) => e.id === event.id);
      if (i >= 0) throw new Error(`Ereignis "${event.id}" kommt mehrfach vor`);
      result.events.push(structuredClone(event));
    }
  }
  return planSchema.parse(result);
}

/** List items are addressed by id, e.g. positions.house.value. */
function setPath(root: unknown, target: string, value: unknown): void {
  const keys = target.split(".");
  const last = keys.pop()!;
  let node = root;
  for (const key of keys) {
    if (Array.isArray(node)) node = node.find((x) => (x as { id?: string }).id === key);
    else node = Object.hasOwn(Object(node), key) ? (node as Record<string, unknown>)[key] : undefined;
    if (typeof node !== "object" || node === null) throw new Error(`Ziel "${target}" gibt es nicht`);
  }
  if (Array.isArray(node) || last === "id") throw new Error(`Ziel "${target}" lässt sich nicht ändern`);
  // Optional fields may be missing. The strict schema catches typos afterwards.
  Object.defineProperty(node, last, { value, writable: true, enumerable: true, configurable: true });
}
