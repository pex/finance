import type { Moment, Person } from "../schema.ts";

/** Consecutive month number: year * 12 + month (0 to 11). */
export type MonthIndex = number;

export const parseMonth = (iso: string): MonthIndex => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

/** First month after the month in which the age is reached. Pensions start the same way. */
export const monthAfterAge = (person: Pick<Person, "birthMonth">, age: number): MonthIndex =>
  parseMonth(person.birthMonth) + Math.round(age * 12) + 1;

export const ageAtYearEnd = (person: Pick<Person, "birthMonth">, year: number): number =>
  year - Number(person.birthMonth.slice(0, 4));

export function resolveMoment(moment: Moment, persons: readonly Person[]): MonthIndex {
  if (typeof moment === "string") return parseMonth(moment);
  const person = persons.find((p) => p.id === moment.person);
  if (!person) throw new Error(`Unknown person "${moment.person}"`);
  return monthAfterAge(person, moment.age);
}

/** Months of the year within [from, to). */
export const monthsInYear = (year: number, from: MonthIndex, to: MonthIndex): number =>
  Math.max(0, Math.min(to, year * 12 + 12) - Math.max(from, year * 12));
