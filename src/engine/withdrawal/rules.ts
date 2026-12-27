import type { Plan } from "../../schema.ts";
import type { NominalEuro, RealEuro } from "../types.ts";

export type WithdrawalPlan = Plan["household"]["withdrawal"];

/** Withdrawal of the previous year in today's euros, null before the first one. */
export interface WithdrawalState {
  previous: RealEuro | null;
}

/** What a rule allows to take from the assets this year. `need` has no budget, it follows the expenses. */
export function withdrawalBudget(plan: WithdrawalPlan, assets: NominalEuro, price: number, state: WithdrawalState): NominalEuro {
  const share = (plan.rate * assets) / price;
  const { previous } = state;
  let real = share;
  if (previous !== null && plan.rule === "fixed") real = previous;
  if (previous !== null && plan.rule === "dynamic")
    real = Math.min(previous * (1 + plan.maxIncrease), Math.max(previous * (1 - plan.maxDecrease), share));
  state.previous = real;
  return Math.min(real * price, assets);
}

/**
 * Change of everyday expenses so that they fit the budget. They never fall below the minimum,
 * even if that takes more than the rule allows. `need` is what the assets have to pay with planned expenses.
 */
export function adjustExpenses(expenses: NominalEuro, need: NominalEuro, budget: NominalEuro, minimumShare: number): NominalEuro {
  return Math.max(budget - need, -(1 - minimumShare) * expenses);
}
