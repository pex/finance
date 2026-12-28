import type { Metrics } from "../engine/index.ts";
import { loanYear, type LoanState } from "../engine/loans/schedule.ts";
import type { Plan, PlanEvent, PositionOf, Shares } from "../schema.ts";
import { adultsOf, childrenOf, isChild, personName, retirementYear } from "./model.ts";
import { eventYear } from "./scenarios/moves.ts";

export interface Milestone {
  name: string;
  year: number;
  /** Path in the plan of what can be moved, such as persons.kim or events.roof. */
  id?: string;
  /** The year before the user moved it. */
  planned?: number;
}

const within = (plan: Plan, endYear: number) => (list: Milestone[]) =>
  list.filter((m) => m.year >= plan.household.firstYear && m.year <= endYear).sort((a, b) => a.year - b.year);

/** Smaller one-off payments are not marked: 1 % of the highest amount is about as much as the curve is thick. */
export const VISIBLE_SHARE = 0.01;

/** Stages of life, sales and large payments for the timeline of the overview. `peak` is the highest amount of the curve. */
export function timelineEvents(plan: Plan, who: string, endYear: number, peak: number): Milestone[] {
  const { defaultSplit, firstYear } = plan.household;
  const list: Milestone[] = [{ name: "Heute", year: firstYear }];
  for (const c of childrenOf(plan)) if (who === "all" || who === c.id) list.push({ name: `${c.name} wird 18`, year: Number(c.birthMonth.slice(0, 4)) + 18 });
  for (const p of adultsOf(plan)) if (who === "all" || who === p.id) list.push({ id: `persons.${p.id}`, name: `Rente ${p.name}`, year: retirementYear(p) });
  if (!isChild(plan, who)) list.push(...payments());
  list.push({ name: "Ende", year: endYear });
  return within(plan, endYear)(list);

  function payments(): Milestone[] {
    const share = (shares: Shares) => (who === "all" ? 1 : shares.find((s) => s.person === who)?.share ?? 0);
    const visible = (amount: number) => amount > 0 && amount >= peak * VISIBLE_SHARE;
    const events = plan.events.flatMap((e) => {
      const name = eventName(e);
      return name === null ? [] : { id: `events.${e.id}`, name, year: eventYear(e, plan.persons) };
    });
    const loans = plan.positions.flatMap((p) => {
      if (p.kind !== "loan" || !p.maturity) return [];
      const year = Number(p.maturity.slice(0, 4));
      return visible(finalPayment(plan, p, year) * share(p.split ?? defaultSplit)) ? { name: `${p.name} wird fällig`, year } : [];
    });
    return [...events, ...loans];

    function eventName(e: PlanEvent): string | null {
      switch (e.type) {
        case "sale": {
          const position = plan.positions.find((p) => p.id === e.position)!;
          return share(position.owners) > 0 ? `Verkauf ${position.name}` : null;
        }
        case "oneOff": return visible(e.amount * share(e.split ?? defaultSplit)) ? e.name : null;
        case "incomeLoss": return who === "all" || who === e.person ? `Ausfall ${personName(plan, e.person)}` : null;
        case "marriage": return "Heirat";
        case "inflationShock": return "Hohe Inflation";
      }
    }
  }
}

/** What is left to pay when the loan falls due. Zero if the instalments or a sale pay it off before. */
function finalPayment(plan: Plan, loan: PositionOf<"loan">, maturityYear: number): number {
  if (plan.events.some((e) => e.type === "sale" && e.position === loan.securedBy && e.year <= maturityYear)) return 0;
  let state: LoanState = loan;
  for (let year = plan.household.firstYear; year < maturityYear; year++) state = loanYear(loan, state, year);
  const rest = loanYear(loan, state, maturityYear).paid - loan.monthlyPayment * 12 - loan.annualExtraPayment;
  return rest > 1 ? rest : 0;
}

/** Points on the curve where the money gets tight and where it is gone. */
export const statusEvents = (m: Metrics): Milestone[] => [
  ...(m.tightFrom !== null && m.tightFrom !== (m.lastsUntil ?? Infinity) + 1 ? [{ name: "Wird knapp", year: m.tightFrom }] : []),
  ...(m.lastsUntil !== null ? [{ name: "Erspartes aufgebraucht", year: m.lastsUntil + 1 }] : []),
];
