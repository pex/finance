import type { PositionOf } from "../../schema.ts";
import { parseMonth } from "../time.ts";
import type { NominalEuro } from "../types.ts";

export interface LoanState {
  balance: NominalEuro;
  accruedInterest: NominalEuro;
}

export interface LoanYear extends LoanState {
  interest: NominalEuro;
  /** Everything paid in this year, including extra and final payments. */
  paid: NominalEuro;
}

type LoanTerms = Pick<
  PositionOf<"loan">,
  "rate" | "monthlyPayment" | "fixedUntil" | "followUpRate" | "annualExtraPayment" | "maturity" | "deferredInterest"
>;

/** Calculates monthly so that the balance matches the bank statement. */
export function loanYear(loan: LoanTerms, state: LoanState, year: number): LoanYear {
  let { balance, accruedInterest } = state;
  let interestSum = 0;
  let paid = 0;
  const fixedEnd = loan.fixedUntil ? parseMonth(loan.fixedUntil) : Infinity;
  const maturity = loan.maturity ? parseMonth(loan.maturity) : Infinity;

  for (let month = year * 12; month < year * 12 + 12 && balance + accruedInterest > 0; month++) {
    const rate = month <= fixedEnd ? loan.rate : (loan.followUpRate ?? loan.rate);
    const interest = (balance * rate) / 12;
    interestSum += interest;
    if (loan.deferredInterest) accruedInterest += interest;
    else balance += interest;

    let payment = month >= maturity ? Infinity : loan.monthlyPayment;
    if (month % 12 === 11) payment += loan.annualExtraPayment;
    const principal = Math.min(payment, balance);
    balance -= principal;
    const deferred = Math.min(payment - principal, accruedInterest);
    if (balance <= 0 && deferred > 0) accruedInterest -= deferred;
    paid += principal + (balance <= 0 ? Math.max(0, deferred) : 0);
  }
  return { balance, accruedInterest, interest: interestSum, paid };
}
