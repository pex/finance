import type { Context } from "../main.ts";
import type { Moment, Plan, Position, Shares } from "../../schema.ts";
import { h } from "../dom.ts";
import { day, euro, month, pct } from "../format.ts";
import { assumptionLabel, CATEGORY_LABELS, RULE_LABELS, SIMPLIFICATIONS } from "../labels.ts";
import * as M from "../model.ts";
import { DEFAULT_SIMULATION } from "../../engine/montecarlo.ts";
import { DEFAULT_VOLATILITY } from "../../engine/returns/random.ts";
import { VOLATILITY_ASSUMPTIONS } from "../../schema.ts";

interface Line {
  name: string;
  detail: string;
  value: string;
}

const list = (lines: Line[]) =>
  h("dl", { class: "lines" }, ...lines.map((l) => h("div", {}, h("dt", {}, l.name, h("br"), h("span", { class: "muted small" }, l.detail)), h("dd", {}, l.value))));
const group = (title: string, lines: Line[]) => lines.length > 0 && h("section", { class: "card" }, h("h2", { class: "strong" }, title), list(lines));

export function assumptionsView({ plan, who }: Context): Node[] {
  const name = (id: string) => M.personName(plan, id);
  const concerns = (shares: Shares) => who === "all" || shares.some((s) => s.person === who && s.share > 0);
  const split = (shares: Shares) =>
    shares.length === 1 ? name(shares[0]!.person) : shares.map((s) => `${name(s.person)} ${Math.round(s.share * 100)} %`).join(", ");
  const fallback = plan.household.defaultSplit;

  const assumptions = plan.assumptions.map((a) => ({
    id: a.id,
    stale: M.isStale(a.asOf),
    line: {
      name: assumptionLabel(a.id),
      detail: [a.source, day(a.asOf), a.note].filter(Boolean).join(" · "),
      value: `${pct(a.value)}${a.basis === "real" ? " + Inflation" : ""}`,
    },
  }));
  const stale = assumptions.filter((a) => a.stale).map((a) => a.line);

  const isVolatility = (id: string) => (VOLATILITY_ASSUMPTIONS as readonly string[]).includes(id);
  const { seed, runs } = plan.simulation ?? DEFAULT_SIMULATION;
  const volatility: Line[] = [
    ...VOLATILITY_ASSUMPTIONS.flatMap((id): Line[] => {
      const own = assumptions.find((a) => a.id === id);
      if (own) return own.stale ? [] : [own.line];
      return [{ name: assumptionLabel(id), detail: "Vorgabe der App, eigener Wert in der Plandatei möglich", value: pct(DEFAULT_VOLATILITY[id]) }];
    }),
    { name: "Verläufe", detail: `Startwert ${seed}, gleicher Startwert ergibt gleiche Verläufe`, value: runs.toLocaleString("de-DE") },
  ];

  const persons = plan.persons
    .filter((p) => who === "all" || p.id === who)
    .flatMap((p): Line[] =>
      p.role === "child"
        ? [{ name: p.name, detail: ["Kind", p.note].filter(Boolean).join(" · "), value: `geboren ${month(p.birthMonth)}` }]
        : [
            { name: `Rentenbeginn ${p.name}`, detail: [`geboren ${month(p.birthMonth)}`, p.note].filter(Boolean).join(" · "), value: `${M.retirementYear(p)}, mit ${p.retirementAge.toLocaleString("de-DE")}` },
            { name: `Lebensdauer ${p.name}`, detail: "bis dahin wird gerechnet", value: `${p.planningAge} Jahre` },
            p.healthInsurance.type === "private"
              ? { name: `Krankenversicherung ${p.name}`, detail: `privat, steigt um ${pct(p.healthInsurance.annualIncrease.value)}${p.healthInsurance.annualIncrease.basis === "real" ? " + Inflation" : ""} im Jahr`, value: `${euro(p.healthInsurance.monthlyAmount)} im Monat` }
              : { name: `Krankenversicherung ${p.name}`, detail: `als Rentner ${p.healthInsurance.retirementStatus === "mandatory" ? "pflichtversichert" : "freiwillig versichert"}`, value: "gesetzlich" },
          ],
    );

  const positions = plan.positions
    .filter((p) => concerns(p.owners) || ("split" in p && p.split !== undefined && concerns(p.split)))
    .map((p): Line => {
      const owner = p.owners.length > 1 ? `gehört ${split(p.owners)}` : `gehört ${name(p.owners[0]!.person)}`;
      const { value, detail } = describe(p, plan);
      const payer = "split" in p || p.kind === "loan" ? `zahlt ${split(("split" in p && p.split) || fallback)}` : "";
      const pays = p.kind === "loan" || (p.kind === "property" && p.annualMaintenance > 0);
      return { name: p.name, detail: [owner, pays && payer, detail, p.note].filter(Boolean).join(" · "), value };
    });

  const cashflows = plan.cashflows
    .filter((c) => c.concerns === who || concerns(c.split ?? fallback))
    .map((c): Line => ({
      name: c.name,
      detail: [
        c.direction === "income" ? "Einnahme" : CATEGORY_LABELS[c.category],
        split(c.split ?? fallback),
        c.start && `ab ${moment(c.start, name)}`,
        c.end && `bis ${moment(c.end, name)}`,
        c.direction === "expense" && c.retirementShare !== 1 && `im Ruhestand ${Math.round(c.retirementShare * 100)} %`,
        c.note,
      ].filter(Boolean).join(" · "),
      value: `${c.direction === "income" ? "+" : "−"} ${euro(c.monthlyAmount)}`,
    }));

  const oneOffs = plan.events
    .filter((e) => e.type === "oneOff")
    .filter((e) => concerns(e.split ?? fallback))
    .map((e): Line => ({
      name: e.name,
      detail: [typeof e.when === "string" ? month(e.when) : `wenn ${moment(e.when, name)}`, split(e.split ?? fallback), e.taxedAs === "employment" && "wird wie Gehalt versteuert", e.note].filter(Boolean).join(" · "),
      value: `${e.direction === "income" ? "+" : "−"} ${euro(e.amount)}`,
    }));

  const { household } = plan;
  const { withdrawal } = household;
  const rules: Line[] = [
    { name: "Aufteilung ohne eigene Angabe", detail: "gilt für alle Posten ohne eigenen Schlüssel", value: split(fallback) },
    ...(M.adultsOf(plan).length > 1 ? [{ name: "Füreinander einspringen", detail: "wenn das Geld einer Person aufgebraucht ist", value: household.mutualSupport ? "ja" : "nein" }] : []),
    { name: "Überschüsse", detail: "was nach Ausgaben und Sparraten übrig bleibt", value: household.surplusTo === "account" ? "aufs Konto" : "ins Depot" },
    { name: "Ausgaben nach einem Todesfall", detail: "Anteil des Verstorbenen, der weiterläuft", value: pct(household.survivorExpenseShare) },
    { name: "Entnahme im Ruhestand", detail: RULE_LABELS[withdrawal.rule].detail, value: RULE_LABELS[withdrawal.rule].name },
    ...(withdrawal.rule === "need" ? [] : [
      { name: "Entnahme im Jahr", detail: "Anteil von Konten und Depots, nach Steuern auf Verkäufe", value: pct(withdrawal.rate) },
      ...(withdrawal.rule === "dynamic" ? [{ name: "Änderung zum Vorjahr", detail: "Grenzen nach Inflation", value: `−${pct(withdrawal.maxDecrease)} bis +${pct(withdrawal.maxIncrease)}` }] : []),
      { name: "Mindestbedarf", detail: "Anteil der Alltagsausgaben, den keine Regel kürzt", value: pct(withdrawal.minimumShare) },
    ]),
  ];

  return [
    h("section", { class: "hero last-tab" }, h("h1", {}, "Annahmen"), h("p", { class: "soft" }, `Stand ${day(household.asOf)}. Die Werte stehen in der Plandatei und werden dort geändert.`)),
    ...(stale.length ? [h("section", { class: "card yellow" }, h("h2", { class: "strong" }, "Bitte prüfen, älter als ein Jahr"), list(stale))] : []),
    h("div", { class: "groups" },
      ...[
        group("Rendite und Preise", assumptions.filter((a) => !a.stale && !isVolatility(a.id)).map((a) => a.line)),
        group("Übliche Schwankung im Jahr, nur für die Simulation", volatility),
        group("Personen", persons),
        group("Vermögen und Schulden", positions),
        group("Einnahmen und Ausgaben im Monat", cashflows),
        group("Einmalige Einnahmen und Ausgaben", oneOffs),
        who === "all" && group("Regeln im Haushalt", rules),
      ].filter((x): x is HTMLElement => x !== false)),
    h("section", {}, h("h2", { class: "strong" }, "Was die Rechnung vereinfacht"), h("ul", { class: "simple" }, ...SIMPLIFICATIONS.map((s) => h("li", {}, s)))),
  ];
}

const moment = (m: Moment, name: (id: string) => string) => (typeof m === "string" ? month(m) : `${name(m.person)} ${m.age.toLocaleString("de-DE")} ist`);

function describe(p: Position, plan: Plan): { value: string; detail: string } {
  switch (p.kind) {
    case "depot":
      return { value: euro(p.value), detail: [p.monthlyContribution > 0 && `Sparrate ${euro(p.monthlyContribution)}`, !p.coversRetirement && "nicht für den Ruhestand"].filter(Boolean).join(" · ") };
    case "account":
      return { value: euro(p.value), detail: "" };
    case "loan":
      return { value: `− ${euro(p.balance + p.accruedInterest)}`, detail: [pct(p.rate), p.fixedUntil && `fest bis ${month(p.fixedUntil)}, dann ${pct(p.followUpRate!)}`, p.monthlyPayment > 0 && `Rate ${euro(p.monthlyPayment)}`, p.maturity && `fällig ${month(p.maturity)}`].filter(Boolean).join(" · ") };
    case "pensionContract":
      return { value: euro(p.value), detail: `${p.type === "ruerup" ? "Rürup" : "Private Rente"} ab ${p.startAge.toLocaleString("de-DE")} · Beitrag ${euro(p.monthlyContribution)}` };
    case "statutoryPension":
      return { value: `${euro(p.expectedMonthlyAmount)} im Monat`, detail: [`bei Arbeit bis ${p.standardAge}`, `bisher erreicht ${euro(p.earnedMonthlyAmount)}`, p.childRaising.monthlyAmount > 0 && `Kindererziehung ${p.childRaising.included ? "enthalten" : "nicht enthalten"}`].filter(Boolean).join(" · ") };
    case "property":
    case "business": {
      const sale = plan.events.find((e) => e.type === "sale" && e.position === p.id);
      const planned = sale?.type === "sale" ? `Verkauf ${sale.year}` : "kein Verkauf geplant";
      const running = p.kind === "property" ? p.annualMaintenance > 0 && `Instandhaltung ${euro(p.annualMaintenance)} im Jahr` : p.annualDistribution > 0 && `Ausschüttung ${euro(p.annualDistribution)} im Jahr`;
      return { value: euro(p.value), detail: [running, planned].filter(Boolean).join(" · ") };
    }
  }
}
