import { monthAfterAge, resolveMoment } from "../../engine/time.ts";
import type { Person, Plan, PlanEvent, Scenario } from "../../schema.ts";

/** The year in which each event starts, after the user has moved it. */
export type Moves = Record<string, number>;

const pad = (year: number) => String(year).padStart(4, "0");

export function eventYear(event: PlanEvent, persons: readonly Person[]): number {
  switch (event.type) {
    case "sale": case "marriage": return event.year;
    case "inflationShock": return event.fromYear;
    case "incomeLoss": return Number(event.start.slice(0, 4));
    case "oneOff": return Math.floor(resolveMoment(event.when, persons) / 12);
  }
}

/** The field that holds the time of an event, and its value in another year. Month and birthday stay the same. */
function timeIn(event: PlanEvent, year: number, persons: readonly Person[]): { field: string; value: number | string } {
  switch (event.type) {
    case "sale": case "marriage": return { field: "year", value: year };
    case "inflationShock": return { field: "fromYear", value: year };
    case "incomeLoss": return { field: "start", value: pad(year) + event.start.slice(4) };
    case "oneOff":
      return typeof event.when === "string"
        ? { field: "when", value: pad(year) + event.when.slice(4) }
        : { field: "when.age", value: event.when.age + year - eventYear(event, persons) };
  }
}

function moved(event: PlanEvent, year: number, persons: readonly Person[]): PlanEvent {
  const { field, value } = timeIn(event, year, persons);
  return (field === "when.age" && event.type === "oneOff" && typeof event.when === "object"
    ? { ...event, when: { ...event.when, age: value } }
    : { ...event, [field]: value }) as PlanEvent;
}

/** Events of the plan move through overrides. Overrides do not reach events that a scenario adds, so those move themselves. */
export function moveEvents(plan: Plan, scenario: Scenario, moves: Moves): Scenario {
  const own = plan.events.filter((e) => e.id in moves).map((e) => {
    const { field, value } = timeIn(e, moves[e.id]!, plan.persons);
    return { target: `events.${e.id}.${field}`, value };
  });
  const replaced = new Set(own.map((o) => o.target));
  return {
    ...scenario,
    overrides: [...scenario.overrides.filter((o) => !replaced.has(o.target)), ...own],
    events: scenario.events.map((e) => (e.id in moves ? moved(e, moves[e.id]!, plan.persons) : e)),
  };
}

/** When something happens according to the plan, or else the chosen scenarios. */
export function plannedYear(plan: Plan, active: readonly string[], id: string): number | undefined {
  const [kind, key] = id.split(".");
  if (kind === "persons") {
    const person = plan.persons.find((p) => p.id === key);
    return person?.role === "adult" ? Math.floor(monthAfterAge(person, person.retirementAge) / 12) : undefined;
  }
  const added = plan.scenarios.filter((s) => active.includes(s.id)).flatMap((s) => s.events);
  const event = [...plan.events, ...added].find((e) => e.id === key);
  return event && eventYear(event, plan.persons);
}

/** The whole age, within the limits of the slider, at which someone retires in this year or as close to it as possible. */
export function ageInYear(person: Person, year: number, min: number, max: number): number {
  const at = (age: number) => Math.floor(monthAfterAge(person, age) / 12);
  return Math.min(max, Math.max(min, min + year - at(min)));
}
