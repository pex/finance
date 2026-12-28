import { earliestRetirementAge, metrics, type Metrics, type Row } from "../engine/index.ts";
import type { Simulation } from "../engine/montecarlo.ts";
import { ageAtYearEnd } from "../engine/time.ts";
import type { Adult, Plan } from "../schema.ts";
import { euro, thousands } from "./format.ts";
import { adultsOf, isChild, outOf100, retirementYear, statusOf } from "./model.ts";

const capitalize = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** A point in time by age. The household names every adult still alive then. */
function untilAge(plan: Plan, who: string, year: number): string {
  const person = adultsOf(plan).find((p) => p.id === who);
  return person ? `bis zum Alter von ${ageAtYearEnd(person, year)}` : `bis ${agesAt(plan, year)} ist`;
}

function agesAt(plan: Plan, year: number): string {
  const adults = adultsOf(plan);
  const alive = adults.filter((p) => ageAtYearEnd(p, year) <= p.planningAge);
  // In the last year everyone has reached their planning age, some of them in earlier years.
  const atEnd = adults.every((p) => ageAtYearEnd(p, year) >= p.planningAge);
  const names = atEnd ? adults.map((p) => `${p.name} ${p.planningAge}`) : alive.map((p) => `${p.name} ${ageAtYearEnd(p, year)}`);
  return names.join(" und ");
}

/** When the status applies, by age first. */
export function statusDetail(plan: Plan, who: string, m: Metrics): string {
  const status = statusOf(m);
  if (status === "lasts") return "Bis zum Ende des Plans";
  if (status === "runsOut") return m.lastsUntil! < plan.household.firstYear ? `Schon ab ${plan.household.firstYear}` : `${capitalize(untilAge(plan, who, m.lastsUntil!))} (${m.lastsUntil})`;
  const person = adultsOf(plan).find((p) => p.id === who);
  return `Ab ${person ? `dem Alter von ${ageAtYearEnd(person, m.tightFrom!)}` : agesAt(plan, m.tightFrom!)} (${m.tightFrom})`;
}

export const genitive = (name: string) => (/[sßxz]$/i.test(name) ? `${name}’` : `${name}s`);

/** "Erspartes" means accounts and depots that cover retirement, neither pensions nor the house or company. */
export function savingsOf(plan: Plan, who: string): string {
  const adults = adultsOf(plan);
  const owner = adults.find((p) => p.id === who) ?? (adults.length === 1 ? adults[0] : undefined);
  return `${owner ? genitive(owner.name) : "euer"} Erspartes`;
}

/** Continues a phrase such as "Es reicht". The household form is a clause, so it needs a comma. */
export function reachEnding(plan: Plan, who: string, year: number, qualifier = ""): string {
  const clause = !adultsOf(plan).some((p) => p.id === who);
  return `${qualifier && ` ${qualifier}`}${clause ? "," : ""} ${untilAge(plan, who, year)}`;
}

/** How long the savings last, to continue a phrase such as "Es reicht". */
export function reachPhrase(plan: Plan, who: string, m: Metrics): string {
  const { firstYear } = plan.household;
  if (m.lastsUntil === null) return " bis zum Ende des Plans";
  return m.lastsUntil < firstYear ? ` schon ${firstYear} nicht` : reachEnding(plan, who, m.lastsUntil);
}

export function reachSentence(plan: Plan, who: string, m: Metrics): string {
  return `${capitalize(savingsOf(plan, who))} reicht${reachPhrase(plan, who, m)}.`;
}

/** How long the savings last, for table cells. */
export function reachText(plan: Plan, who: string, m: Metrics): string {
  if (m.lastsUntil === null) return `bis zum Ende des Plans (${m.endYear})`;
  return m.lastsUntil < plan.household.firstYear ? reachPhrase(plan, who, m).trim() : `${untilAge(plan, who, m.lastsUntil)} (${m.lastsUntil})`;
}

/** What is missing each month once the savings are gone. Empty where no lasting gap follows. */
export function laterText(m: Metrics): string {
  if (m.laterShortfall === null) return "";
  const step = m.laterShortfall < 500 ? 10 : 50;
  const amount = Math.round(m.laterShortfall / step) * step;
  return amount > 0 ? `Danach fehlen rund ${euro(amount)} im Monat.` : "";
}

/** What the headline leaves open: when the plan ends, or what happens after the savings are gone. */
export function reachDetail(plan: Plan, who: string, m: Metrics, rows: Row[]): string {
  const person = adultsOf(plan).find((p) => p.id === who);
  if (m.lastsUntil === null) {
    if (person) return `Gerechnet bis zum Alter von ${person.planningAge} (${m.endYear}).`;
    const adults = adultsOf(plan);
    const same = adults.length > 1 && adults.every((p) => p.planningAge === adults[0]!.planningAge);
    return `Gerechnet, ${same ? `bis ihr beide ${adults[0]!.planningAge} seid` : untilAge(plan, who, m.endYear)} (${m.endYear}).`;
  }
  return [
    m.lastsUntil >= plan.household.firstYear && `Das ist ${m.lastsUntil}.`,
    laterText(m),
    person && m.pensionsContinue && "Die Renten laufen weiter.",
    person && notCounted(plan, person, rows),
  ].filter(Boolean).join(" ");
}

/** What a single person's view leaves out: the partner's money and anything never sold. */
function notCounted(plan: Plan, person: Adult, rows: Row[]): string {
  const end = rows.at(-1);
  const partners = adultsOf(plan).filter((p) => p.id !== person.id).map((p) => `${genitive(p.name)} Geld`);
  // The partner comes last, otherwise "Kims Geld und Haus" would read as if the house were Kim's.
  const parts = [...(end && end.property > 1 ? ["Haus"] : []), ...(end && end.business > 1 ? ["Firma"] : []), ...partners];
  if (parts.length === 0) return "";
  const list = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} und ${parts.at(-1)}`;
  return `${list} ${parts.length === 1 ? "ist" : "sind"} nicht eingerechnet.`;
}

/** Shown in a single person's view when the couple's savings last longer than this person's own. */
export function togetherText(plan: Plan, who: string, m: Metrics): string | null {
  const partner = adultsOf(plan).find((p) => p.id !== who);
  if (!partner || !adultsOf(plan).some((p) => p.id === who) || m.lastsUntil === null) return null;
  const together = metrics(plan);
  if ((together.lastsUntil ?? Infinity) <= m.lastsUntil) return null;
  return `Zusammen mit ${partner.name} reicht es${reachPhrase(plan, "all", together)}`;
}

export const retirementText = (p: Adult, age = p.retirementAge) => `mit ${age.toLocaleString("de-DE")} (${retirementYear(p, age)})`;

export function earliestText(plan: Plan, person: Adult): string {
  const age = earliestRetirementAge(plan, person.id);
  return age === null ? "nach 75" : retirementText(person, age);
}

export const leanestText = (m: Metrics) =>
  m.leanest === null ? "–" : `${Math.round(m.leanest.share * 100)} %`;

/** Explains the inheritance tax in the household view: who dies, who inherits, and what it does to the curve. */
export function inheritanceNote(plan: Plan, rows: readonly Row[]): { year: number; tax: number; text: string } | null {
  const index = rows.findIndex((r) => r.inheritanceTax > 0);
  const row = rows[index];
  const dead = adultsOf(plan).find((p) => row && ageAtYearEnd(p, row.year) === p.planningAge + 1);
  const heir = adultsOf(plan).find((p) => p !== dead);
  if (!row || !dead || !heir) return null;
  const before = rows[index - 1]?.liquid ?? 0;
  const married = plan.household.maritalStatus === "married" || plan.events.some((e) => e.type === "marriage" && e.year < row.year);
  // The family home is tax-free for spouses.
  const taxed = (kind: "property" | "business") =>
    row[kind] > 0 && plan.positions.some((p) => p.kind === kind && p.owners.some((o) => o.person === dead.id) && !(p.kind === "property" && p.ownerOccupied && married));
  const illiquid = [taxed("property") && "Immobilie", taxed("business") && "Firma"].filter(Boolean).join(" und ");
  const effect = row.shortfall >= row.inheritanceTax / 2
    ? `${illiquid ? `Besteuert wird auch der Anteil an ${illiquid}. ` : ""}Das verfügbare Vermögen reicht nicht, um die Steuer zu bezahlen.`
    : before - row.liquid >= row.inheritanceTax / 2 ? "Daher der Knick in der Kurve." : "";
  const text = [
    `Gerechnet wird, dass ${dead.name} ${dead.planningAge} Jahre alt wird und ${heir.name} ab ${row.year} alles erbt.`,
    `Darauf fallen etwa ${thousands(row.inheritanceTax)} Erbschaftsteuer an.`,
    effect,
    married ? "Der Freibetrag liegt mit Ehe bei 500.000 €." : "Ohne Ehe liegt der Freibetrag zwischen Partnern bei 20.000 €, mit Ehe bei 500.000 €.",
  ].filter(Boolean).join(" ");
  return { year: row.year, tax: row.inheritanceTax, text };
}

/** What the simulation says about a view, the result first. Children are judged by their depot at 18, in the year grownIn. */
export function safetyText(plan: Plan, who: string, s: Simulation, grownIn?: number): { result: string; detail: string } {
  if (isChild(plan, who)) {
    const grown = s.years.find((y) => y.year === grownIn);
    return { result: grown ? `Mit 18 sind es in 80 von 100 Fällen ${thousands(grown[10])} bis ${thousands(grown[90])}.` : "So kann sich das Depot entwickeln.", detail: "" };
  }
  const { firstYear, withdrawal } = plan.household;
  const low = s.lowLastsUntil;
  const lean = withdrawal.rule !== "need" && s.leanest
    ? `Gemeint ist der Mindestbedarf, ${Math.round(withdrawal.minimumShare * 100)} % der geplanten Ausgaben. Im knappsten Jahr sind in der Mitte der Fälle ${Math.round(s.leanest.median * 100)} % gedeckt. `
    : "";
  const worst = low === null ? "Selbst in den schlechtesten 10 von 100 Fällen reicht es bis zum Ende des Plans. "
    : `In den schlechtesten 10 von 100 Fällen reicht es${low < firstYear ? ` schon ${firstYear} nicht` : `${reachEnding(plan, who, low, "höchstens")} (${low})`}. `;
  return { result: `In ${outOf100(s)} von 100 Fällen reicht ${savingsOf(plan, who)}.`, detail: lean + worst };
}
