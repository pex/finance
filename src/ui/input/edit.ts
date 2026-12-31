import { planSchema, type Plan } from "../../schema.ts";
import { marksOf } from "../categories.ts";
import { euro, pct, thousands } from "../format.ts";
import * as M from "../model.ts";

const LISTS = ["persons", "assumptions", "positions", "cashflows", "events"] as const;
type List = (typeof LISTS)[number];
type Entry = Plan[List][number];

/** The one number of an entry that can be changed in the app. */
interface Field {
  key: string;
  unit: string;
  kind: "euro" | "percent" | "years";
}

const find = (plan: Plan, id: string): { list: List; entry: Entry } | undefined => {
  for (const list of LISTS) {
    const entry = (plan[list] as Entry[]).find((x) => x.id === id);
    if (entry) return { list, entry };
  }
  return undefined;
};

function fieldOf(list: List, entry: Entry): Field | null {
  if (list === "assumptions") return { key: "value", unit: "Prozent", kind: "percent" };
  if (list === "cashflows") return { key: "monthlyAmount", unit: "Euro im Monat", kind: "euro" };
  if ("role" in entry) return entry.role === "adult" ? { key: "retirementAge", unit: "Alter in Jahren", kind: "years" } : null;
  if ("type" in entry && entry.type === "oneOff") return { key: "amount", unit: "Euro", kind: "euro" };
  if (!("kind" in entry)) return null;
  if (entry.kind === "loan") return { key: "balance", unit: "Restschuld in Euro", kind: "euro" };
  if (entry.kind === "statutoryPension") return { key: "expectedMonthlyAmount", unit: "Euro im Monat", kind: "euro" };
  return { key: "value", unit: "Wert in Euro", kind: "euro" };
}

export interface Editable extends Field {
  id: string;
  name: string;
  value: number;
  estimated: boolean;
}

export function editable(plan: Plan, id: string): Editable | null {
  const found = find(plan, id);
  const field = found && fieldOf(found.list, found.entry);
  if (!field) return null;
  const { entry } = found;
  const note = "note" in entry ? entry.note : undefined;
  return {
    ...field, id, name: "name" in entry ? (("role" in entry ? "Rentenbeginn " : "") + entry.name) : id,
    value: (entry as unknown as Record<string, number>)[field.key]!,
    estimated: marksOf("name" in entry ? entry.name : "", note).length > 0,
  };
}

export const amountText = (e: Field, value: number) => (e.kind === "percent" ? pct(value) : e.kind === "years" ? `${value} Jahre` : euro(value));

/** The note without the words that mark an estimate, or with one. */
function markNote(note: string | undefined, estimated: boolean): string | undefined {
  const rest = (note ?? "").replace(/\bgeschätzt\b[,.]?\s*/gi, "").trim();
  const text = rest && rest[0]!.toUpperCase() + rest.slice(1);
  return [estimated && "Geschätzt.", text].filter(Boolean).join(" ") || undefined;
}

const replace = (plan: Plan, id: string, change: (entry: Entry) => Entry | null): Plan => {
  const list = find(plan, id)!.list;
  return { ...plan, [list]: (plan[list] as Entry[]).flatMap((x) => (x.id === id ? change(x) ?? [] : [x])) } as Plan;
};

export function withFields(plan: Plan, id: string, fields: Record<string, unknown>, estimated: boolean): Plan {
  return replace(plan, id, (entry) => {
    const { note, ...rest } = entry as Entry & { note?: string };
    const next = "role" in entry || !("name" in entry) ? note : markNote(note, estimated);
    return { ...rest, ...fields, ...(next ? { note: next } : {}) } as Entry;
  });
}

export const withValue = (plan: Plan, e: Editable, value: number, estimated: boolean) => withFields(plan, e.id, { [e.key]: value }, estimated);

// --- What has changed since the plan file was saved ---------------------------------------------

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Ids of all entries that differ from the saved plan. */
export const changedIds = (plan: Plan, saved: Plan): string[] =>
  ([...LISTS, "scenarios"] as const).flatMap((list) => {
    const old = new Map((saved[list] as Entry[]).map((x) => [x.id, x]));
    // A salary of zero only waits for its scenario, see ideas.ts.
    const now = (plan[list] as Entry[]).filter((x) => !("monthlyAmount" in x && x.monthlyAmount === 0 && !old.has(x.id)));
    return [...now.filter((x) => !same(sorted(x), sorted(old.get(x.id)))).map((x) => x.id), ...[...old.keys()].filter((id) => !now.some((x) => x.id === id))];
  });
const sorted = (x: object | undefined) => x && Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)));

/** Puts one entry back to the saved state. New ones disappear. */
export function restore(plan: Plan, saved: Plan, id: string): Plan {
  const old = find(saved, id);
  return replace(plan, id, () => old?.entry ?? null);
}

/** What the entry was before, or null for a new one. */
export function before(saved: Plan, id: string): string | null {
  const e = editable(saved, id);
  return e && amountText(e, e.value);
}

// --- Effect on the result -------------------------------------------------------------------------

export interface Reach {
  until: number | null;
  endYear: number;
  /** What is left at the end, minus everything that was missing before. */
  left: number;
}
/** Children have no savings that must last, so they show the household. */
export function reach(plan: Plan, who: string): Reach {
  const view = M.viewOf(M.isChild(plan, who) ? "all" : who);
  const m = M.metrics(plan, view);
  const rows = M.project(plan, view);
  return { until: m.lastsUntil, endYear: m.endYear, left: rows.at(-1)!.liquid - rows.reduce((s, r) => s + r.shortfall, 0) };
}
export const until = (r: Reach) => (r.until === null ? "bis zum Ende" : `bis ${r.until}`);

/** The difference that a change makes, in one sentence. */
export function effectText(a: Reach, b: Reach): string {
  if (a.until !== b.until) return `Das Ersparte reicht dann ${until(b)} statt ${until(a)}.`;
  const diff = b.left - a.left;
  if (Math.abs(diff) < 1000) return `Das Ersparte reicht weiter ${until(b)}.`;
  const amount = thousands(Math.abs(diff));
  return a.until === null ? `Am Ende bleiben ${amount} ${diff > 0 ? "mehr" : "weniger"}.` : `Es reicht weiter ${until(b)}, danach fehlt ${diff > 0 ? "weniger" : "mehr"}.`;
}

// --- Open points, the most important first ------------------------------------------------------------

export interface Gap extends Editable {
  /** Result if the value is a quarter lower or higher. */
  low: Reach;
  high: Reach;
  weight: number;
}
const SPREAD = 0.25;

export function gaps(plan: Plan, who: string): Gap[] {
  return [...plan.positions, ...plan.cashflows, ...plan.events].flatMap((x) => {
    const e = editable(plan, x.id);
    if (!e?.estimated) return [];
    const [low, high] = [1 - SPREAD, 1 + SPREAD].map((f) => reach(withValue(plan, e, e.value * f, true), who));
    return [{ ...e, low: low!, high: high!, weight: Math.abs(high!.left - low!.left) }];
  }).sort((a, b) => b.weight - a.weight);
}

export function gapText(g: Gap): string {
  if (g.low.until !== g.high.until) return `Je nach Wert reicht es ${[g.low, g.high].sort((a, b) => (a.until ?? Infinity) - (b.until ?? Infinity)).map(until).join(" oder ")}`;
  return g.weight < 50_000 ? "Ändert kaum etwas" : `Je nach Wert am Ende ${thousands(g.weight)} Unterschied`;
}

/** Makes the variant the plan. Templates whose event is now planned would add it twice, so they go. */
export function adopt(plan: Plan, variant: Plan): Plan {
  const planned = new Set(variant.events.map((e) => e.id));
  return planSchema.parse({ ...variant, scenarios: plan.scenarios.filter((s) => !s.events.some((e) => planned.has(e.id))) });
}
