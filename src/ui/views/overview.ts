import type { Context } from "../main.ts";
import { ageAtYearEnd } from "../../engine/time.ts";
import type { Simulation } from "../../engine/montecarlo.ts";
import { chart } from "../chart.ts";
import { h, svg } from "../dom.ts";
import { moneyFlows } from "../flows.ts";
import { day, euro, pct, thousands } from "../format.ts";
import { SURPLUS_LABELS } from "../labels.ts";
import { statusLine } from "../status.ts";
import { sankey } from "../sankey.ts";
import { baseSimulation } from "../simulation.ts";
import * as M from "../model.ts";

const BAND = 0.015;
const FACES = ["#FFFFFF", "#FFD98A", "#FFC3AB", "#C6E8D3", "#D9D2F5"];
const BLUE = "#1558B0";
const LIGHT = "#84B4E3";
const YELLOW = "#F5B62E";
const RED = "#C4451C";
const GREEN = "#5E9C76";

interface Part {
  name: string;
  value: number;
  color: string;
  /** Not part of a total, so not shown in the bar. */
  separate?: boolean;
}

function card(title: string, big: string | Node, parts: Part[], format = euro, ...more: (Node | false)[]): HTMLElement {
  const shown = parts.filter((p) => Math.abs(p.value) >= 1);
  const total = shown.reduce((s, p) => s + Math.max(0, p.value), 0) || 1;
  return h(
    "section",
    { class: "card" },
    h("h2", {}, title),
    h("div", { class: "big" }, big),
    shown.filter((p) => !p.separate).length > 1 && h("div", { class: "bar", "aria-hidden": "true" }, ...shown.filter((p) => p.value > 0).map((p) => h("div", { style: `width:${(p.value / total) * 100}%;background:${p.color}` }))),
    h("dl", {}, ...shown.map((p) => h("div", {}, h("span", { class: "swatch", style: `background:${p.color}`, "aria-hidden": "true" }), h("dt", {}, p.name), h("dd", {}, format(p.value))))),
    ...more,
  );
}

function face(name: string, age: number, color: string): HTMLElement {
  const size = age < 18 ? 38 : 48;
  return h(
    "li",
    {},
    svg("svg", { "aria-hidden": "true", width: size, height: size, viewBox: "0 0 48 48" },
      svg("circle", { cx: 24, cy: 24, r: 24, fill: color }),
      svg("circle", { cx: 17, cy: 21, r: 2.6, fill: "#17263A" }),
      svg("circle", { cx: 31, cy: 21, r: 2.6, fill: "#17263A" }),
      svg("path", { d: "M15 29C18 35.5 30 35.5 33 29", fill: "none", stroke: "#17263A", "stroke-width": 2.6, "stroke-linecap": "round" })),
    h("span", {}, name, h("br"), h("strong", {}, age)),
  );
}

export function overviewView({ plan, who, show: showView }: Context): Node[] {
  const child = M.isChild(plan, who);
  const view = M.viewOf(who);
  // For children the curve ends at 30, it says nothing useful after that.
  const horizon = child ? Number(plan.persons.find((p) => p.id === who)!.birthMonth.slice(0, 4)) + 30 : Infinity;
  const rows = M.project(plan, view).filter((r, i) => i === 0 || r.year <= horizon);
  const first = rows[0]!.year;
  const last = rows.at(-1)!.year;
  const low = M.project(M.withEquityReturn(plan, -BAND), view);
  const high = M.project(M.withEquityReturn(plan, BAND), view);
  const value = (r: M.Row) => M.curveValue(r, child);
  const result = M.metrics(plan, view);
  const lowResult = M.metrics(M.withEquityReturn(plan, -BAND), view);
  const equity = plan.assumptions.find((a) => a.id === "return-equity")!.value;
  const name = who === "all" ? "" : M.personName(plan, who);
  const persons = plan.persons.filter((p) => who === "all" || p.id === who);
  const adults = M.adultsOf(plan).filter((p) => who === "all" || p.id === who);

  let headline: string;
  let subline: string;
  let year: number;
  if (child) {
    const grown = M.childAt18(plan, who);
    headline = grown ? `${name} hat mit 18 etwa ${thousands(grown.value)}.` : `Das Depot von ${name}`;
    const lowGrown = M.childAt18(M.withEquityReturn(plan, -BAND), who);
    subline = grown && lowGrown ? `Bei ${pct(equity - BAND)} Aktienrendite sind es etwa ${thousands(lowGrown.value)}. In heutigen Euro.` : "In heutigen Euro.";
    year = grown?.year ?? first;
  } else {
    headline = M.reachSentence(plan, who, result);
    subline = M.reachDetail(plan, who, result, rows);
    year = Math.min(last, Math.max(first, result.retirementYear ?? first));
  }

  // --- Curve ---------------------------------------------------------------------
  const events = [...M.curveEvents(plan, who, last), ...(child ? [] : M.statusEvents(result))];
  const curve = chart({
    label: `${child ? "Depot" : "Verfügbares Vermögen"} von ${thousands(value(rows[0]!))} Ende ${first} bis ${thousands(value(rows.at(-1)!))} Ende ${last}`,
    line: rows.map((r) => ({ year: r.year, value: value(r) })),
    bands: [{ fill: "#A9CDEE", points: rows.map((r, i) => ({ year: r.year, low: value(low[i]!), high: value(high[i]!) })) }],
    events,
    height: 310,
  });
  const amount = h("div", { class: "amount" });
  const amountLabel = h("div", { class: "soft" });
  const happening = h("div", { class: "happening" });
  const family = h("ul", { class: "family", "aria-label": "Alter in diesem Jahr" });
  const yearSlider = () => h("input", {
    type: "range", class: "years", min: first, max: last, step: 1, "aria-label": "Jahr wählen",
    oninput: (e: Event) => show(Number((e.target as HTMLInputElement).value)),
  });
  const slider = yearSlider();
  // The money flows sit further down, so they get a second slider for the same year.
  const flowSlider = yearSlider();
  const flowTitle = h("h2", { class: "strong" });
  const flowText = h("p", { class: "soft" });
  const flowChart = sankey();
  const retired = result.retirementYear !== null && result.retirementYear > first ? result.retirementYear : null;
  const jumps = M.milestones(plan, who, last).map((m) => ({ ...m, button: h("button", { class: "jump", onclick: () => show(m.year, m.name) }, m.name) }));
  const cards = h("div", { class: "cards" });

  // The search for the earliest retirement does not depend on the selected year.
  const earliest =
    adults.length > 0 &&
    h(
      "section",
      { class: "card" },
      h("h2", {}, "Frühester Rentenbeginn"),
      ...adults.flatMap((p) => [
        adults.length > 1 && h("div", { class: "soft" }, p.name),
        h("div", { class: "big tight" }, M.earliestText(plan, p)),
        h("div", { class: "muted" }, `Geplant ${M.retirementText(p)}`),
      ]),
      h("p", { class: "muted small" }, "So früh, dass das Ersparte des Haushalts bis zum Ende reicht. Die andere Person bleibt beim Plan."),
      h("a", { href: "#szenarien" }, "Szenarien vergleichen"),
    );

  function show(next: number, jump?: string): void {
    year = next;
    const row = rows.find((r) => r.year === year)!;
    for (const s of [slider, flowSlider]) {
      s.value = String(year);
      s.setAttribute("aria-valuetext", `${year}, ${thousands(value(row))}`);
    }
    if (!child) {
      const drawn = (row.withdrawals + row.withdrawalTax) / 12;
      flowTitle.textContent = `Wohin fließt das Geld ${year}?`;
      flowText.textContent = [
        "Im Monat, in heutigen Euro.",
        drawn >= 1 && `${euro(drawn)} davon kommen aus dem Vermögen.`,
        row.shortfall >= 12 && `${euro(row.shortfall / 12)} fehlen.`,
        "Ein Klick auf einen Posten zeigt die Annahmen dahinter.",
      ].filter(Boolean).join(" ");
      flowChart.update(moneyFlows(row, plan.household.surplusTo));
    }
    curve.update({ year, value: value(row) });
    amountLabel.textContent = `${child ? "Depot" : "Verfügbares Vermögen"} Ende ${year}`;
    amount.textContent = thousands(value(row));
    family.replaceChildren(
      ...persons.flatMap((p) => {
        const age = ageAtYearEnd(p, year);
        return p.role === "adult" && age > p.planningAge ? [] : [face(p.name, age, FACES[plan.persons.indexOf(p) % FACES.length]!)];
      }),
    );
    happening.textContent = events.filter((e) => e.year === year).map((e) => e.name).join(", ");
    // Several stages can share a year, only one is highlighted.
    const active = jumps.find((j) => j.year === year && j.name === jump) ?? jumps.find((j) => j.year === year);
    for (const j of jumps) {
      if (j === active) j.button.setAttribute("aria-current", "true");
      else j.button.removeAttribute("aria-current");
    }
    cards.replaceChildren(...(child ? childCards(row) : [wealthCard(row), monthCard(row), ...(earliest ? [earliest] : [])]));
  }

  function wealthCard(row: M.Row): HTMLElement {
    const equal = Math.abs(row.equalization) >= 100;
    return card(
      `Gesamtvermögen Ende ${year}`,
      thousands(row.netWorth),
      [
        { name: "Konten und Depots", value: row.liquid + row.reserved, color: BLUE },
        { name: "Rentenverträge", value: row.pensionContracts, color: GREEN },
        { name: "Immobilie", value: row.property, color: LIGHT },
        { name: "Firma", value: row.business, color: YELLOW },
        { name: "Schulden", value: -row.debt, color: RED },
      ],
      thousands,
      who !== "all" && equal && h("p", { class: "muted small" },
        `${name} hat bis dahin ${thousands(Math.abs(row.equalization))} ${row.equalization > 0 ? "mehr" : "weniger"} für Kredite und Instandhaltung gezahlt, als dem Eigentum entspricht.`),
    );
  }

  const sumLine = (amount: number, unit: string) => h("span", {}, euro(amount), " ", h("span", { class: "unit" }, `${unit}, ${year}`));

  function monthCard(row: M.Row): HTMLElement {
    const m = (n: number) => n / 12;
    const tax = row.incomeTax + row.capitalTax + row.socialInsurance + row.health + row.inheritanceTax;
    const uses = row.expenses + row.debtService + tax + row.pensionContributions;
    if (year < (result.retirementYear ?? Infinity)) {
      const income = row.employment + row.otherIncome + row.statutoryPension + row.privatePension + row.disabilityBenefit;
      const rest = income - uses - row.savings;
      return card(who === "all" ? "So verteilt sich euer Einkommen" : `So verteilt sich das Einkommen von ${name}`, sumLine(m(income), "im Monat vor Steuern"), [
        { name: "Alltag", value: m(row.expenses), color: LIGHT },
        { name: "Kreditraten", value: m(row.debtService), color: RED },
        { name: "Steuern und Versicherung", value: m(tax), color: "#8494A7" },
        { name: "Rentenverträge", value: m(row.pensionContributions), color: GREEN },
        { name: "Sparen für die Kinder", value: m(row.childSavings), color: "#8E7CC3" },
        { name: "Eigenes Sparen", value: m(row.savings - row.childSavings), color: BLUE },
        rest >= 0 ? { name: SURPLUS_LABELS[plan.household.surplusTo], value: m(rest), color: "#17263A" } : { name: "Aus Vermögen", value: m(-rest), color: YELLOW },
      ], euro, row.plannedSavings - row.savings >= 12 && h("p", { class: "muted small" },
        `Im Plan stehen ${euro(m(row.plannedSavings))} Sparraten. Jede Person spart aber nur, was nach ihren eigenen Ausgaben übrig bleibt.`));
    }
    return card(who === "all" ? "So wird euer Bedarf gedeckt" : `So wird der Bedarf von ${name} gedeckt`, sumLine(m(uses), "im Monat"), [
      { name: "Gesetzliche Rente", value: m(row.statutoryPension), color: BLUE },
      { name: "Rentenverträge", value: m(row.privatePension), color: GREEN },
      { name: "Andere Einnahmen", value: m(row.otherIncome + row.employment + row.disabilityBenefit), color: LIGHT },
      { name: "Aus Vermögen", value: m(who === "all" ? row.withdrawals : row.withdrawals - row.supportGiven), color: YELLOW },
      { name: "Nicht gedeckt", value: m(row.shortfall), color: RED },
    ], euro, h("p", { class: "muted small" }, "Einschließlich Steuern und Krankenversicherung."),
      who === "all" && row.supportGiven >= 12 && h("p", { class: "muted small" }, `Davon springt eine Person mit ${euro(m(row.supportGiven))} im Monat für die andere ein.`));
  }

  function childCards(row: M.Row): HTMLElement[] {
    const flows = plan.cashflows.filter((c) => c.concerns === who);
    const depots = plan.positions.filter((p) => p.kind === "depot" && p.owners[0]!.person === who).filter((p) => p.kind === "depot");
    return [
      card(`Vermögen Ende ${year}`, thousands(value(row)), depots.length ? [{ name: "Depot und Konto", value: value(row), color: BLUE }] : [], thousands),
      card(
        "Sparrate der Eltern im Monat",
        euro(depots.reduce((s, d) => s + d.monthlyContribution, 0)),
        [
          ...flows.map((c) => ({ name: c.name, value: c.monthlyAmount, color: c.direction === "income" ? GREEN : YELLOW, separate: true })),
        ],
        euro,
        h("p", { class: "muted small" }, "Beträge aus dem Plan. Wann sie gelten, steht unter Annahmen."),
      ),
    ];
  }

  // --- Simulation ----------------------------------------------------------------
  const safety = h("section", { class: "card safety", "aria-live": "polite" }, h("h2", { class: "strong" }, child ? "Wie sehr kann das schwanken?" : "Wie sicher ist der Plan?"), h("p", { class: "muted" }, "Rechnet zufällige Verläufe durch …"));
  const inSimulations = h("span", {});
  baseSimulation(plan, who)
    .then((s) => {
      safety.replaceChildren(...simulationCard(s));
      inSimulations.textContent = ` In ${M.outOf100(s)} von 100 Simulationen reicht es bis zum Ende.`;
    })
    .catch(() => safety.lastElementChild!.replaceWith(h("p", {}, "Die Simulation ließ sich nicht berechnen.")));

  function simulationCard(s: Simulation): Node[] {
    const years = s.years.filter((y) => y.year <= horizon);
    const count = s.runs.toLocaleString("de-DE");
    const grown = child ? years.find((y) => y.year === M.childAt18(plan, who)?.year) : undefined;
    const title = child
      ? grown ? `Mit 18 sind es in 80 von 100 Fällen ${thousands(grown[10])} bis ${thousands(grown[90])}.` : "So kann sich das Depot entwickeln."
      : `In ${M.outOf100(s)} von 100 Fällen reicht ${M.savingsOf(plan, who)}.`;
    const low = s.lowLastsUntil;
    const { rule, minimumShare } = plan.household.withdrawal;
    const lean = !child && rule !== "need" && s.leanest
      ? `Gemeint ist der Mindestbedarf, ${Math.round(minimumShare * 100)} % der geplanten Ausgaben. Im knappsten Jahr sind in der Mitte der Fälle ${Math.round(s.leanest.median * 100)} % gedeckt. `
      : "";
    const detail = child ? "" : low === null
      ? "Selbst in den schlechtesten 10 von 100 Fällen reicht es bis zum Ende des Plans. "
      : low < first ? `In den schlechtesten 10 von 100 Fällen reicht es schon ${first} nicht. ` : `In den schlechtesten 10 von 100 Fällen reicht es${M.reachEnding(plan, who, low, "höchstens")} (${low}). `;
    const fan = chart({
      label: `${title} In der Mitte der Fälle sind es Ende ${last} ${thousands(years.at(-1)![50])}, in den unteren 10 von 100 höchstens ${thousands(years.at(-1)![10])}.`,
      line: years.map((y) => ({ year: y.year, value: y[50] })),
      bands: [
        { fill: "#D3E6F9", points: years.map((y) => ({ year: y.year, low: y[10], high: y[90] })) },
        { fill: "#A9CDEE", points: years.map((y) => ({ year: y.year, low: y[25], high: y[75] })) },
      ],
      height: 280,
    });
    return [
      h("h2", { class: "strong" }, title),
      h("p", { class: "soft" }, `${lean}${detail}${count} zufällige Verläufe, in denen Renditen und Inflation von Jahr zu Jahr schwanken.`),
      fan.element,
      h("div", { class: "legend" },
        h("span", {}, h("i", { class: "line" }), "Mittlerer Verlauf"),
        h("span", {}, h("i", { class: "band" }), "50 von 100 Fällen"),
        h("span", {}, h("i", { class: "band wide" }), "80 von 100 Fällen")),
    ];
  }

  // --- Plan status ---------------------------------------------------------------
  const deviation = who === "all" ? M.planDeviation(plan) : null;
  const stale = plan.assumptions.filter((a) => M.isStale(a.asOf)).length;
  const status = h(
    "section",
    { class: "status", "aria-label": "Stand des Plans" },
    who === "all" &&
      (deviation
        ? h("div", { class: "note blue" },
            h("strong", {}, `${euro(Math.abs(deviation.actual - deviation.planned))} ${deviation.actual >= deviation.planned ? "über" : "unter"} dem Plan`), h("br"),
            `${euro(deviation.actual)} am ${day(deviation.date)}, geplant waren ${euro(deviation.planned)}.`)
        : h("div", { class: "note blue" }, h("strong", {}, `Stand ${day(plan.household.asOf)}`), h("br"), "Ob ihr im Plan liegt, zeigt sich mit dem nächsten vollständigen Stand der Konten und Depots.")),
    stale > 0 &&
      h("div", { class: "note yellow" }, h("strong", {}, stale === 1 ? "Eine Annahme ist älter als ein Jahr" : `${stale} Annahmen sind älter als ein Jahr`), h("br"), h("a", { href: "#annahmen" }, "Annahmen prüfen")),
  );

  const inheritance = who === "all" ? M.inheritanceNote(plan, rows) : null;
  const columns: [string, (r: M.Row) => number][] = child
    ? [["Depot", value]]
    : [
        ["Einnahmen", (r) => r.employment + r.otherIncome + r.statutoryPension + r.privatePension + r.disabilityBenefit],
        ["Entnahme", (r) => r.withdrawals],
        ["Verfügbar", value],
      ];
  const table = h(
    "details",
    { class: "card years-table" },
    h("summary", {}, "Jahr für Jahr"),
    h("table", {},
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Jahr"), ...columns.map(([c]) => h("th", { scope: "col" }, c)))),
      h("tbody", {}, ...rows.map((r) => h("tr", {}, h("th", { scope: "row" }, r.year), ...columns.map(([, f]) => h("td", {}, Math.abs(f(r)) < 1 ? "–" : euro(f(r)))))))),
  );

  const together = child ? null : M.togetherText(plan, who, result);
  show(year);
  return [
    h(
      "section",
      { class: "hero first-tab", "aria-label": "Vermögen über die Zeit" },
      h("h1", {}, headline),
      h("p", { class: "soft" }, subline),
      together !== null && h("button", { class: "jump", onclick: () => showView("all") }, together),
      !child && statusLine(plan, who, result),
      !child && h("p", { class: "soft small" }, `Bei ${pct(equity - BAND)} statt ${pct(equity)} Aktienrendite reicht es${M.reachPhrase(plan, who, lowResult)}.`, inSimulations, " In heutigen Euro."),
      h("div", { class: "hero-row" }, h("div", {}, amountLabel, amount, happening), family),
      curve.element,
      h("div", { class: "slider-row" }, slider),
      h("div", { class: "hero-foot" },
        h("div", { class: "jumps", role: "group", "aria-label": "Zu einem Jahr springen" }, h("span", { class: "muted", "aria-hidden": "true" }, "Springen zu"), ...jumps.map((j) => j.button)),
        h("div", { class: "legend" },
          h("span", {}, h("i", { class: "line" }), `Basisplan, Aktien ${pct(equity)}`),
          h("span", {}, h("i", { class: "band" }), `${pct(equity - BAND)} bis ${pct(equity + BAND)}`))),
    ),
    cards,
    ...(child ? [] : [h("section", { class: "card flows" },
      flowTitle, flowText,
      h("div", { class: "jumps", role: "group", "aria-label": "Jahr wählen" },
        h("button", { class: "jump", onclick: () => show(first) }, "Heute"),
        retired !== null && h("button", { class: "jump", onclick: () => show(retired) }, "Im Ruhestand")),
      flowSlider, flowChart.element)]),
    safety,
    ...(inheritance ? [h("p", { class: "note blue" }, inheritance)] : []),
    ...(status.childElementCount ? [status] : []),
    table,
    h("p", { class: "muted small" }, child
      ? "Alle Beträge in heutigen Euro. Nach dem 18. Geburtstag wächst das Depot ohne weitere Einzahlungen weiter."
      : "Alle Beträge in heutigen Euro. Verfügbar sind Konten und Depots, nicht Haus, Firma und Rentenverträge. Das Vermögen der Kinder ist nicht enthalten."),
  ];
}
