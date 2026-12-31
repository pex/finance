import type { Plan, PlanEvent, Scenario } from "../../schema.ts";
import { euro } from "../format.ts";
import * as M from "../model.ts";
import { slug } from "../scenarios/variant.ts";

/** Draft: simple patterns stand in for a model. What is missing is asked for, one question at a time. */
export type Kind = "part" | "break" | "retire" | "sale" | "expense" | "income";
export interface Idea {
  kind: Kind;
  person?: string;
  year?: number;
  age?: number;
  days?: number;
  months?: number;
  amount?: number;
  name?: string;
}
export const KINDS: { kind: Kind; name: string }[] = [
  { kind: "part", name: "Weniger arbeiten" },
  { kind: "break", name: "Auszeit" },
  { kind: "retire", name: "Früher in Rente" },
  { kind: "expense", name: "Große Ausgabe" },
  { kind: "income", name: "Erbschaft" },
];

const NUMBERS: Record<string, number> = { ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, sechs: 6 };
const THINGS = ["Auto", "Küche", "Dach", "Heizung", "Bad", "Weltreise", "Reise", "Hochzeit", "Garten", "Wohnmobil", "Boot"];
const count = (s: string) => NUMBERS[s] ?? Number(s);

export function understand(plan: Plan, text: string): Idea | null {
  const t = text.toLowerCase();
  const person = M.adultsOf(plan).find((p) => t.includes(p.name.toLowerCase()))?.id;
  const year = Number(t.match(/\b20\d\d\b/)?.[0]) || undefined;
  const rest = t.replace(/\b20\d\d\b/, " ");
  const a = rest.match(/(\d{1,3}(?:\.\d{3})+|\d+)\s*(tsd|tausend|k\b)?/);
  const amount = a ? Number(a[1]!.replaceAll(".", "")) * (a[2] ? 1000 : 1) : undefined;
  if (/auszeit|sabbat|pause|pausier/.test(t)) {
    const span = rest.match(/(\d+|eine?n?|zwei|drei|sechs)\s*(monat|jahr)/);
    return { kind: "break", person, year, months: span ? count(span[1]!) * (span[2] === "jahr" ? 12 : 1) : undefined };
  }
  const days = rest.match(/(\d|eine?n?|zwei|drei|vier)\s*tage?/);
  if ((days && count(days[1]!) < 5) || /teilzeit|weniger arbeiten/.test(t)) return { kind: "part", person, year, days: days ? count(days[1]!) : undefined };
  if (/rente|ruhestand/.test(t)) return { kind: "retire", person, age: Number(rest.match(/\b([5-7]\d)\b/)?.[1]) || undefined };
  if (/haus/.test(t) && /verkauf/.test(t)) return { kind: "sale", year, amount };
  if (/erb|schenk/.test(t)) return { kind: "income", name: /erb/.test(t) ? "Erbschaft" : "Schenkung", year, amount };
  const name = THINGS.find((x) => t.includes(x.toLowerCase()));
  if (name || /kauf|kost|brauch|ausgabe|bezahl/.test(t)) return { kind: "expense", name: name ?? "Große Ausgabe", year, amount };
  return null;
}

export interface Question {
  key: keyof Idea;
  ask: string;
  answers: { text: string; value: string | number }[];
}
export function question(plan: Plan, x: Idea): Question | null {
  const first = plan.household.firstYear;
  const numbers = (list: number[], text: (n: number) => string = String) => list.map((value) => ({ value, text: text(value) }));
  if (["part", "break", "retire"].includes(x.kind) && !x.person) return { key: "person", ask: "Wer?", answers: M.adultsOf(plan).map((p) => ({ text: p.name, value: p.id })) };
  if (x.kind === "retire") return x.age ? null : { key: "age", ask: "Mit welchem Alter?", answers: numbers([60, 62, 63, 64, 65]) };
  if (!x.year) return { key: "year", ask: "Ab wann?", answers: numbers([1, 3, 5, 10, 20].map((n) => first + n)) };
  if (x.kind === "part" && !x.days) return { key: "days", ask: "Wie viele Tage in der Woche?", answers: numbers([4, 3, 2]) };
  if (x.kind === "break" && !x.months) return { key: "months", ask: "Wie lange?", answers: numbers([3, 6, 12, 24], (n) => `${n} Monate`) };
  if (["sale", "expense", "income"].includes(x.kind) && !x.amount)
    return x.kind === "sale" ? { key: "amount", ask: "Miete danach im Monat?", answers: numbers([1000, 1300, 1600], euro) } : { key: "amount", ask: "Wie viel?", answers: numbers([10_000, 25_000, 50_000, 100_000], euro) };
  return null;
}

function nameOf(plan: Plan, x: Idea): string {
  const who = x.person && M.personName(plan, x.person);
  switch (x.kind) {
    case "part": return `${who}: ${x.days} ${x.days === 1 ? "Tag" : "Tage"} ab ${x.year}`;
    case "break": return `Auszeit ${who} ${x.year}, ${x.months} Mon.`;
    case "retire": return `${who} geht mit ${x.age}`;
    case "sale": return `Hausverkauf ${x.year}`;
    default: return `${x.name} ${x.year}, ${euro(x.amount!)}`;
  }
}

export const PART_TIME = "-part-time";

/** Adds the idea to the plan as a scenario, so that it can be combined, moved and saved like the others. */
export function withIdea(plan: Plan, x: Idea): { plan: Plan; id: string } | { error: string } {
  const name = nameOf(plan, x);
  const id = slug(name, [...plan.scenarios, ...plan.events].map((s) => s.id));
  const scenario = (overrides: Scenario["overrides"], events: PlanEvent[]): Scenario => ({ id, name, scope: x.person ?? "household", overrides, events });
  const add = (s: Scenario, cashflows = plan.cashflows) => ({ id, plan: { ...plan, cashflows, scenarios: [...plan.scenarios, s] } });
  const first = plan.household.firstYear;
  if (x.year !== undefined && (x.year < first || x.year > first + 60)) return { error: `Das Jahr muss zwischen ${first} und ${first + 60} liegen.` };
  const adult = M.adultsOf(plan).find((p) => p.id === x.person);
  if (adult && x.year !== undefined && x.year >= M.retirementYear(adult)) return { error: `${adult.name} ist ${x.year} schon in Rente.` };
  switch (x.kind) {
    case "retire": return add(scenario([{ target: `persons.${x.person}.retirementAge`, value: x.age! }], []));
    case "break": return add(scenario([], [{ type: "incomeLoss", id, person: x.person!, start: `${x.year}-01`, months: x.months!, disabilityBenefits: false }]));
    case "sale": {
      const house = plan.positions.find((p) => p.kind === "property");
      return house ? add(scenario([], [{ type: "sale", id, position: house.id, year: x.year!, costRate: 0.03, followUpMonthlyRent: x.amount! }])) : { error: "Im Plan steht kein Haus." };
    }
    case "part": {
      const pay = plan.cashflows.find((c) => c.direction === "income" && c.category === "employment" && !c.end && !c.start && c.split?.some((s) => s.person === x.person));
      if (!pay) return { error: "Im Plan steht kein Gehalt, das sich kürzen lässt." };
      const share = x.days! / 5;
      const later = `${pay.id}${PART_TIME}-${x.year}-${x.days}`;
      // A scenario cannot add a salary, so the plan gets one of zero euros that the scenario raises.
      const cashflows = plan.cashflows.some((c) => c.id === later) ? plan.cashflows
        : [...plan.cashflows, { ...pay, id: later, name: `${pay.name}, ${x.days} Tage`, start: `${x.year}-01`, monthlyAmount: 0, note: undefined }];
      const pension = plan.positions.find((p) => p.kind === "statutoryPension" && p.owners.some((o) => o.person === x.person));
      const overrides: Scenario["overrides"] = [
        { target: `cashflows.${pay.id}.end`, value: `${x.year}-01` },
        { target: `cashflows.${later}.monthlyAmount`, value: Math.round(pay.monthlyAmount * share) },
      ];
      if (pension?.kind === "statutoryPension" && adult) {
        const end = Number(adult.birthMonth.slice(0, 4)) + pension.standardAge;
        const lost = (pension.expectedMonthlyAmount - pension.earnedMonthlyAmount) * (1 - share) * Math.max(0, (end - x.year!) / (end - first));
        overrides.push({ target: `positions.${pension.id}.expectedMonthlyAmount`, value: Math.round(pension.expectedMonthlyAmount - lost) });
      }
      return add(scenario(overrides, []), cashflows);
    }
    default:
      return add(scenario([], [{ type: "oneOff", id, name: x.name!, direction: x.kind, amount: x.amount!, when: `${x.year}-06`, taxedAs: "none" }]));
  }
}
