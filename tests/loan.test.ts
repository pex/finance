import { expect, it } from "vitest";
import { loanYear } from "../src/engine/loans/schedule.ts";

const terms = { rate: 0.036, monthlyPayment: 1_000, annualExtraPayment: 0, deferredInterest: false };
const start = (balance: number) => ({ balance, accruedInterest: 0 });

it("matches the closed-form balance", () => {
  const step = loanYear(terms, start(200_000), 2027);
  const q = 1.003 ** 12;
  expect(step.balance).toBeCloseTo(200_000 * q - (1_000 * (q - 1)) / 0.003, 6);
  expect(step.paid).toBeCloseTo(12_000);
  expect(200_000 + step.interest - step.paid).toBeCloseTo(step.balance);
});

it("switches to the follow-up rate after the fixed-rate period", () => {
  const free = { ...terms, monthlyPayment: 0, deferredInterest: true, fixedUntil: "2027-06", followUpRate: 0.06 };
  expect(loanYear(free, start(100_000), 2027).interest).toBeCloseTo(1_800 + 3_000);
});

it("pays deferred interest without compounding at maturity", () => {
  const family = { ...terms, rate: 0.01, monthlyPayment: 0, deferredInterest: true, maturity: "2028-12" };
  const first = loanYear(family, start(30_000), 2027);
  expect(first).toMatchObject({ balance: 30_000, paid: 0 });
  const second = loanYear(family, first, 2028);
  expect(second.balance + second.accruedInterest).toBeCloseTo(0);
  expect(second.paid).toBeCloseTo(30_600);
});

it("pays only the remainder at the end", () => {
  const step = loanYear({ ...terms, rate: 0, annualExtraPayment: 5_000 }, start(3_500), 2027);
  expect(step).toMatchObject({ balance: 0, paid: 3_500 });
});
