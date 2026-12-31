import { DEFAULT_SIMULATION } from "../engine/montecarlo.ts";
import { correlation, DEFAULT_VOLATILITY, INFLATION_PERSISTENCE } from "../engine/returns/random.ts";
import { resolveMoment } from "../engine/time.ts";
import { EXPENSE_CATEGORIES, VOLATILITY_ASSUMPTIONS, type Moment, type Plan, type Position, type Shares } from "../schema.ts";
import { day, euro, month, pct } from "./format.ts";
import { assumptionLabel, CATEGORY_LABELS, CORRELATION_SOURCE, PERSISTENCE_SOURCE, RULE_LABELS, TAX_RELIEF_LABELS, VOLATILITY_SOURCES } from "./labels.ts";
import { PART_TIME } from "./input/ideas.ts";
import * as M from "./model.ts";
import { retirementText } from "./wording.ts";

/** What deserves a second look: a value is missing, estimated or older than a year. */
export type Mark = "missing" | "estimated" | "stale";

/** Where an input of the simulation comes from. "stated" has a source that says neither. */
export type Origin = "measured" | "assumed" | "stated";

interface Line {
  /** Id of the plan entry, if the line shows one. */
  id?: string;
  name: string;
  detail: string;
  value: string;
  marks: Mark[];
  /** Only for the inputs of the simulation. */
  origin?: Origin;
}

interface Group {
  /** Target for links from other views. */
  id: string;
  title: string;
  note?: string;
  lines: Line[];
}

const CATEGORY_IDS = ["income", "expenses", "assets", "contracts", "market", "taxes"] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

export interface Category {
  id: CategoryId;
  title: string;
  /** Sums or key values, visible while the category is closed. */
  facts: { name: string; value: string }[];
  groups: Group[];
}

/** Plan files mark open points in names and notes, see the README. */
export function marksOf(...texts: (string | undefined)[]): Mark[] {
  const text = texts.filter(Boolean).join(" ");
  if (/\bfehlt\b|\bunbekannt\b/i.test(text)) return ["missing"];
  return /\b(ein)?geschätzt|\bschätzung|\bannahme\b|\bangenommen\b/i.test(text) ? ["estimated"] : [];
}

const originOf = (source: string): Origin =>
  /annahme\b|\bangenommen\b|geschätzt/i.test(source) ? "assumed" : /\bgemessen\b/i.test(source) ? "measured" : "stated";

const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" · ");
const sum = <T>(items: readonly T[], f: (item: T) => number) => items.reduce((s, x) => s + f(x), 0);
const line = (name: string, detail: string, value: string, marks: Mark[] = [], id?: string): Line => ({ id, name, detail, value, marks });

/** The tag next to the name says it already. */
const withoutOrigin = (source: string) => source.replace(/^Gemessen: /, "");

/** Size of the yearly fluctuations: the values of the plan, otherwise the defaults of the app. */
function fluctuations(plan: Plan): (Line & { source: string })[] {
  const own = VOLATILITY_ASSUMPTIONS.map((id) => {
    const a = plan.assumptions.find((x) => x.id === id);
    const source = a?.source ?? VOLATILITY_SOURCES[id];
    const detail = a ? join(withoutOrigin(source), day(a.asOf), a.note) : join(withoutOrigin(source), originOf(source) === "measured" && "Vorgabe der App");
    return { ...line(assumptionLabel(id), detail, pct(a?.value ?? DEFAULT_VOLATILITY[id]), a && M.isStale(a.asOf) ? ["stale"] : [], a?.id), origin: originOf(source), source };
  });
  const persistence = line("Nachwirken der Inflation", join(withoutOrigin(PERSISTENCE_SOURCE), "Anteil einer Überraschung, der im nächsten Jahr bleibt"), pct(INFLATION_PERSISTENCE));
  return [...own, { ...persistence, origin: originOf(PERSISTENCE_SOURCE), source: PERSISTENCE_SOURCE }];
}

/** How the draws move together: 1 always alike, 0 independent, below 0 in opposite directions. */
function correlations(): Line[] {
  const pair = (name: string, value: number): Line => ({
    ...line(name, "", value.toLocaleString("de-DE", { maximumFractionDigits: 1 }).replace("-", "−")),
    origin: originOf(CORRELATION_SOURCE),
  });
  return [
    pair("Aktien und Anleihen", correlation("bonds", "equity")),
    pair("Aktien und Immobilie", correlation("property", "equity")),
    pair("Aktien und Firma", correlation("business", "equity")),
    pair("Aktien und Inflation", correlation("equity", "inflation")),
    pair("Anleihen und Inflation", correlation("bonds", "inflation")),
    pair("Zins auf Konten und Inflation", correlation("cash", "inflation")),
  ];
}

/** For the simulation: which inputs are measured, with their source, and which are assumed. */
export function simulationBasis(plan: Plan): { title: string; text: string }[] {
  const all = fluctuations(plan);
  const sourced = (origin: Origin) => {
    const list = all.filter((l) => l.origin === origin);
    return [...new Set(list.map((l) => l.source))].map((source) =>
      `${list.filter((l) => l.source === source).map((l) => `${l.name} ${l.value}`).join(", ")} (${withoutOrigin(source)})`).join(". ");
  };
  const assumed = all.filter((l) => l.origin === "assumed").map((l) => `${l.name} ${l.value}`);
  return [
    { title: "Gemessen", text: sourced("measured") },
    { title: "Aus der Plandatei", text: sourced("stated") },
    { title: "Angenommen", text: [...assumed, "wie stark sich alles gemeinsam bewegt", "die mittleren Renditen"].join(", ") },
  ].filter((x) => x.text).map((x) => ({ ...x, text: `${x.text}.` }));
}

/** Sorts everything in the plan that the projection builds on into six categories. */
export function categories(plan: Plan, who: string): Category[] {
  const { household } = plan;
  const { withdrawal } = household;
  const adults = M.adultsOf(plan);
  const adultIds = new Set(adults.map((p) => p.id));
  const name = (id: string) => M.personName(plan, id);
  const moment = (m: Moment) => (typeof m === "string" ? month(m) : `${name(m.person)} ${m.age.toLocaleString("de-DE")} ist`);
  const persons = plan.persons.filter((p) => who === "all" || p.id === who);
  const fallback = household.defaultSplit;
  const split = (shares: Shares) =>
    shares.length === 1 ? name(shares[0]!.person) : shares.map((s) => `${name(s.person)} ${Math.round(s.share * 100)} %`).join(", ");
  /** Share of the current view. The household leaves out what belongs to the children, like the overview. */
  const portion = (shares: Shares) => sum(shares, (s) => ((who === "all" ? adultIds.has(s.person) : s.person === who) ? s.share : 0));
  const concerns = (shares: Shares) => who === "all" || portion(shares) > 0;

  // --- Assumptions with a source ------------------------------------------------------
  const assumed = (ids: (id: string) => boolean) =>
    plan.assumptions.filter((a) => ids(a.id)).map((a) =>
      line(assumptionLabel(a.id), join(a.source, day(a.asOf), a.note), `${pct(a.value)}${a.basis === "real" ? " + Inflation" : ""}`, M.isStale(a.asOf) ? ["stale"] : [], a.id));
  const valueOf = (id: string) => {
    const a = plan.assumptions.find((x) => x.id === id)!;
    return { name: assumptionLabel(id), value: `${pct(a.value)}${a.basis === "real" ? " + Inflation" : ""}` };
  };
  const isTax = (id: string) => ["tax-indexation", "base-interest-rate", "statutory-health-rate-change"].includes(id);
  const isVolatility = (id: string) => (VOLATILITY_ASSUMPTIONS as readonly string[]).includes(id);

  // --- Income and expenses --------------------------------------------------------------
  // A salary of zero only waits for its scenario, see input/ideas.ts.
  const cashflows = plan.cashflows.filter((c) => !(c.monthlyAmount === 0 && c.id.includes(PART_TIME))).filter((c) => c.concerns === who || concerns(c.split ?? fallback));
  const cashflowLine = (c: (typeof cashflows)[number]) =>
    line(
      c.name,
      join(
        split(c.split ?? fallback),
        c.start && `ab ${moment(c.start)}`,
        c.end && `bis ${moment(c.end)}`,
        c.direction === "expense" && c.retirementShare !== 1 && `im Ruhestand ${Math.round(c.retirementShare * 100)} %`,
        c.note,
      ),
      euro(c.monthlyAmount),
      marksOf(c.name, c.note),
      c.id,
    );
  const start = household.firstYear * 12;
  const today = (list: typeof cashflows) =>
    sum(
      list.filter((c) => (!c.start || resolveMoment(c.start, plan.persons) <= start) && (!c.end || resolveMoment(c.end, plan.persons) > start)),
      (c) => c.monthlyAmount * (c.concerns === who ? 1 : portion(c.split ?? fallback)),
    );
  const incomes = cashflows.filter((c) => c.direction === "income");
  const salaries = incomes.filter((c) => c.category === "employment");
  const otherIncomes = incomes.filter((c) => c.category !== "employment");
  const expenses = cashflows.filter((c) => c.direction === "expense");
  const byCategory = EXPENSE_CATEGORIES.map((id) => ({ id: `expenses-${id}`, title: CATEGORY_LABELS[id], list: expenses.filter((c) => c.category === id) })).filter((x) => x.list.length > 0);
  const oneOffs = (direction: "income" | "expense") =>
    plan.events.flatMap((e) =>
      e.type === "oneOff" && e.direction === direction && concerns(e.split ?? fallback)
        ? [line(
            e.name,
            join(typeof e.when === "string" ? month(e.when) : `wenn ${moment(e.when)}`, split(e.split ?? fallback), e.taxedAs === "employment" && "wird wie Gehalt versteuert", e.note),
            euro(e.amount),
            marksOf(e.name, e.note),
            e.id,
          )]
        : []);

  // --- Positions ------------------------------------------------------------------------
  const positions = plan.positions.filter((p) => concerns(p.owners) || ("split" in p && p.split !== undefined && concerns(p.split)));
  const positionLines = (...kinds: Position["kind"][]) =>
    positions.filter((p) => kinds.includes(p.kind)).map((p) => {
      const { value, detail } = describe(p, plan);
      const pays = p.kind === "loan" || (p.kind === "property" && p.annualMaintenance > 0);
      return line(p.name, join(`gehört ${split(p.owners)}`, pays && `zahlt ${split(p.split ?? fallback)}`, detail, p.note), value, marksOf(p.name, p.note), p.id);
    });
  const total = (value: (p: Position) => number) => sum(positions, (p) => value(p) * portion(p.owners));
  const kinds = (...list: Position["kind"][]) => positions.some((p) => list.includes(p.kind));

  // --- Persons ----------------------------------------------------------------------------
  const personLines = persons.flatMap((p) =>
    p.role === "child"
      ? [line(p.name, join("Kind", p.note), `geboren ${month(p.birthMonth)}`, marksOf(p.note), p.id)]
      : [
          line(`Rentenbeginn ${p.name}`, join(`geboren ${month(p.birthMonth)}`, p.note), retirementText(p), marksOf(p.note), p.id),
          line(`Lebensdauer ${p.name}`, "bis dahin wird gerechnet", `${p.planningAge} Jahre`),
        ]);
  const insured = persons.filter((p) => p.role === "adult");
  const marriage = plan.events.find((e) => e.type === "marriage");

  const single = adults.length < 2;
  const ifHousehold = <T>(...items: T[]) => (who === "all" ? items : []);
  const { seed, runs } = plan.simulation ?? DEFAULT_SIMULATION;

  const all: Category[] = [
    {
      id: "income",
      title: "Einkommen und Rente",
      facts: [
        ...(salaries.length ? [{ name: "Gehalt im Monat, brutto", value: euro(today(salaries)) }] : []),
        ...(otherIncomes.length ? [{ name: "Weitere Einnahmen im Monat", value: euro(today(otherIncomes)) }] : []),
        ...(kinds("statutoryPension") ? [{ name: "Gesetzliche Rente im Monat", value: euro(total((p) => (p.kind === "statutoryPension" ? p.expectedMonthlyAmount : 0))) }] : []),
      ],
      groups: [
        { id: "salary", title: "Gehalt im Monat, brutto", lines: salaries.map(cashflowLine) },
        { id: "other-income", title: "Weitere Einnahmen im Monat", lines: otherIncomes.map(cashflowLine) },
        { id: "one-off-income", title: "Einmalige Einnahmen", lines: oneOffs("income") },
        { id: "statutory-pension", title: "Gesetzliche Rente", lines: positionLines("statutoryPension") },
        { id: "persons", title: "Personen", lines: personLines },
      ],
    },
    {
      id: "expenses",
      title: "Ausgaben",
      facts: [
        ...(expenses.length ? [{ name: "Zusammen im Monat", value: euro(today(expenses)) }] : []),
        ...byCategory.map((x) => ({ name: x.title, amount: today(x.list) })).sort((a, b) => b.amount - a.amount).slice(0, 2).filter((x) => x.amount > 0 && byCategory.length > 1)
          .map((x) => ({ name: x.name, value: euro(x.amount) })),
      ],
      groups: [
        ...byCategory.map((x) => ({ id: x.id, title: `${x.title}, im Monat`, lines: x.list.map(cashflowLine) })),
        { id: "one-off-expenses", title: "Einmalige Ausgaben", lines: oneOffs("expense") },
        {
          id: "rules",
          title: "Regeln im Haushalt",
          lines: ifHousehold(
            line("Aufteilung ohne eigene Angabe", "gilt für alle Posten ohne eigenen Schlüssel", split(fallback)),
            ...(single ? [] : [
              line("Füreinander einspringen", "wenn das Ersparte einer Person aufgebraucht ist", household.mutualSupport ? "ja" : "nein"),
              line("Ausgaben nach einem Todesfall", "Anteil des Verstorbenen, der weiterläuft", pct(household.survivorExpenseShare)),
            ]),
          ),
        },
      ],
    },
    {
      id: "assets",
      title: "Vermögen",
      facts: [
        ...(kinds("depot", "account") ? [{ name: "Konten und Depots", value: euro(total((p) => (p.kind === "depot" || p.kind === "account" ? p.value : 0))) }] : []),
        ...(kinds("property", "business") ? [{ name: "Immobilie und Firma", value: euro(total((p) => (p.kind === "property" || p.kind === "business" ? p.value : 0))) }] : []),
        ...(kinds("loan") ? [{ name: "Schulden", value: euro(-total((p) => (p.kind === "loan" ? p.balance + p.accruedInterest : 0))) }] : []),
      ],
      groups: [
        { id: "accounts", title: "Konten und Depots", lines: positionLines("account", "depot") },
        { id: "property", title: "Immobilie und Firma", lines: positionLines("property", "business") },
        { id: "loans", title: "Schulden", lines: positionLines("loan") },
        {
          id: "withdrawal",
          title: "Überschüsse und Entnahme",
          lines: ifHousehold(
            line("Überschüsse", "was nach Ausgaben und Sparraten übrig bleibt", household.surplusTo === "account" ? "aufs Konto" : "ins Depot"),
            line("Entnahme im Ruhestand", RULE_LABELS[withdrawal.rule].detail, RULE_LABELS[withdrawal.rule].name),
            ...(withdrawal.rule === "need" ? [] : [
              line("Entnahme im Jahr", "Anteil von Konten und Depots, nach Steuern auf Verkäufe", pct(withdrawal.rate)),
              ...(withdrawal.rule === "dynamic" ? [line("Änderung zum Vorjahr", "Grenzen nach Inflation", `−${pct(withdrawal.maxDecrease)} bis +${pct(withdrawal.maxIncrease)}`)] : []),
              line("Mindestbedarf", "Anteil der Alltagsausgaben, den keine Regel kürzt", pct(withdrawal.minimumShare)),
            ]),
          ),
        },
      ],
    },
    {
      id: "contracts",
      title: "Vorsorgeverträge",
      facts: [
        { name: "Guthaben", value: euro(total((p) => (p.kind === "pensionContract" ? p.value : 0))) },
        { name: "Beitrag im Monat", value: euro(total((p) => (p.kind === "pensionContract" ? p.monthlyContribution : 0))) },
      ],
      groups: [{ id: "contracts", title: "Verträge", lines: positionLines("pensionContract") }],
    },
    {
      id: "market",
      title: "Markt",
      facts: [valueOf("inflation"), valueOf("return-equity"), valueOf("wage-growth")],
      groups: [
        { id: "returns", title: "Renditen", lines: assumed((id) => id.startsWith("return-")) },
        { id: "growth", title: "Preise, Gehälter und Renten", lines: assumed((id) => !id.startsWith("return-") && !isTax(id) && !isVolatility(id)) },
        {
          id: "volatility",
          title: "Schwankung in der Simulation",
          lines: [
            ...fluctuations(plan),
            line("Verläufe", `Startwert ${seed}, gleicher Startwert ergibt gleiche Verläufe`, runs.toLocaleString("de-DE")),
          ],
        },
        { id: "correlation", title: "Zusammenhänge in der Simulation", note: `${CORRELATION_SOURCE}. 1 heißt immer gleich, 0 unabhängig, unter 0 gegenläufig.`, lines: correlations() },
      ],
    },
    {
      id: "taxes",
      title: "Steuern und Abgaben",
      facts: insured.map((p) => ({
        name: `Krankenversicherung ${p.name}`,
        value: p.healthInsurance.type === "private" ? `privat, ${euro(p.healthInsurance.monthlyAmount)}` : "gesetzlich",
      })),
      groups: [
        {
          id: "health",
          title: "Krankenversicherung",
          lines: [
            ...insured.map(({ name, healthInsurance: x }) =>
              x.type === "private"
                ? line(name, join("privat", `steigt um ${pct(x.annualIncrease.value)}${x.annualIncrease.basis === "real" ? " + Inflation" : ""} im Jahr`), `${euro(x.monthlyAmount)} im Monat`)
                : line(name, `im Ruhestand ${x.retirementStatus === "mandatory" ? "pflichtversichert" : "freiwillig versichert"}`, "gesetzlich")),
            ...(insured.length ? assumed((id) => id === "statutory-health-rate-change") : []),
          ],
        },
        {
          id: "taxes",
          title: "Steuern",
          lines: [
            ...(insured.length && !single
              ? [line("Veranlagung", marriage?.type === "marriage" ? `Heirat ${marriage.year} eingeplant` : "bestimmt Steuertarif und Freibeträge beim Erben", household.maritalStatus === "married" ? "verheiratet" : "unverheiratet")]
              : []),
            ...insured.flatMap((p) =>
              p.taxRelief.map((x) =>
                line(x.name, join(TAX_RELIEF_LABELS[x.type], p.name, x.end && `bis ${moment(x.end)}`, x.note), `${euro(x.annualAmount)} im Jahr`, marksOf(x.name, x.note), x.id))),
            ...plan.persons.flatMap((p) =>
              p.role === "child" && (insured.length > 0 || p.id === who)
                ? [line(`Kindergeld oder Kinderfreibetrag ${p.name}`, "je nachdem, was günstiger ist", `bis ${p.childBenefitUntilAge.toLocaleString("de-DE")} Jahre`)]
                : []),
            ...assumed((id) => isTax(id) && id !== "statutory-health-rate-change"),
          ],
        },
      ],
    },
  ];
  return all.map((c) => ({ ...c, groups: c.groups.filter((g) => g.lines.length > 0) })).filter((c) => c.groups.length > 0);
}

function describe(p: Position, plan: Plan): { value: string; detail: string } {
  switch (p.kind) {
    case "depot":
      return { value: euro(p.value), detail: join(p.monthlyContribution > 0 && `Sparrate ${euro(p.monthlyContribution)}`, !p.coversRetirement && "nicht für den Ruhestand") };
    case "account":
      return { value: euro(p.value), detail: "" };
    case "loan":
      return { value: `− ${euro(p.balance + p.accruedInterest)}`, detail: join(pct(p.rate), p.fixedUntil && `fest bis ${month(p.fixedUntil)}, dann ${pct(p.followUpRate!)}`, p.monthlyPayment > 0 && `Rate ${euro(p.monthlyPayment)}`, p.maturity && `fällig ${month(p.maturity)}`) };
    case "pensionContract":
      return { value: euro(p.value), detail: `${p.type === "ruerup" ? "Rürup" : "Private Rente"} ab ${p.startAge.toLocaleString("de-DE")} · Beitrag ${euro(p.monthlyContribution)}` };
    case "statutoryPension":
      return { value: `${euro(p.expectedMonthlyAmount)} im Monat`, detail: join(`bei Arbeit bis ${p.standardAge}`, `bisher erreicht ${euro(p.earnedMonthlyAmount)}`, p.childRaising.monthlyAmount > 0 && `Kindererziehung ${p.childRaising.included ? "enthalten" : "nicht enthalten"}`) };
    case "property":
    case "business": {
      const sale = plan.events.find((e) => e.type === "sale" && e.position === p.id);
      const planned = sale?.type === "sale" ? `Verkauf ${sale.year}` : "kein Verkauf geplant";
      const running = p.kind === "property" ? p.annualMaintenance > 0 && `Instandhaltung ${euro(p.annualMaintenance)} im Jahr` : p.annualDistribution > 0 && `Ausschüttung ${euro(p.annualDistribution)} im Jahr`;
      return { value: euro(p.value), detail: join(running, planned) };
    }
  }
}
