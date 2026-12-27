import type { Context } from "../main.ts";
import type { Simulation } from "../../engine/montecarlo.ts";
import { formatPlan, planSchema, WITHDRAWAL_RULES, type Plan } from "../../schema.ts";
import { chart } from "../chart.ts";
import { h } from "../dom.ts";
import { euro, pct, thousands } from "../format.ts";
import { RULE_LABELS } from "../labels.ts";
import * as M from "../model.ts";
import { statusLegend, statusTag } from "../status.ts";
import { baseSimulation, simulateInWorker, type Job } from "../simulation.ts";

interface Slider {
  key: string;
  name: string;
  min: number;
  max: number;
  step: number;
  read: (plan: Plan) => number;
  text: (value: number) => string;
  overrides: (value: number) => M.Overrides;
  /** Only shown with a withdrawal rule. */
  ruleOnly?: boolean;
}
type Rule = (typeof WITHDRAWAL_RULES)[number];

export function scenariosView({ plan, who, replacePlan }: Context): Node[] {
  const child = M.isChild(plan, who);
  const view = M.viewOf(who);
  const adults = M.adultsOf(plan);
  const base = M.project(plan, view);
  const baseMetrics = M.metrics(plan, view);
  const scope = who === "all" ? "household" : who;
  const presets = plan.scenarios.filter((s) => who === "all" || s.scope === "household" || s.scope === who);

  let active: string[] = [];
  const adjusted = new Map<string, number>();
  let rule: Rule | null = null;

  const assumption = (id: string) => (p: Plan) => p.assumptions.find((a) => a.id === id)!.value;
  const assumptionSlider = (id: string, name: string, min: number, max: number): Slider => ({
    key: id, name, min, max, step: 0.005, read: assumption(id), text: pct,
    overrides: (value) => [{ target: `assumptions.${id}.value`, value }],
  });
  const withdrawalSlider = (key: "rate" | "minimumShare", name: string, min: number, max: number, step: number): Slider => ({
    key: `withdrawal-${key}`, name, min, max, step, ruleOnly: true, read: (p) => p.household.withdrawal[key], text: pct,
    overrides: (value) => [{ target: `household.withdrawal.${key}`, value }],
  });
  const sliders: Slider[] = [
    ...(child ? [] : adults.map((a): Slider => ({
      key: `retire-${a.id}`, name: `Rentenalter ${a.name}`, min: 50, max: 75, step: 1,
      read: (p) => M.adultsOf(p).find((x) => x.id === a.id)!.retirementAge,
      text: (v) => `${v.toLocaleString("de-DE")} Jahre`,
      overrides: (value) => [{ target: `persons.${a.id}.retirementAge`, value }],
    }))),
    ...(child ? [] : [{
      key: "spending", name: "Alltag im Ruhestand", min: 0.5, max: 1.5, step: 0.05,
      read: () => 1, text: (v: number) => `${Math.round(v * 100)} %`,
      overrides: (value: number) => plan.cashflows.flatMap((c) =>
        c.direction === "expense" && c.category !== "children"
          ? [{ target: `cashflows.${c.id}.retirementShare`, value: Math.min(2, Math.round(c.retirementShare * value * 1000) / 1000) }]
          : []),
    }]),
    ...(child ? [] : [
      withdrawalSlider("rate", "Entnahme im Jahr", 0.01, 0.1, 0.0025),
      withdrawalSlider("minimumShare", "Mindestbedarf", 0.4, 1, 0.05),
    ]),
    assumptionSlider("return-equity", `Rendite Aktien ${plan.assumptions.find((a) => a.id === "return-equity")!.basis === "real" ? "nach Inflation" : ""}`.trim(), -0.02, 0.1),
    assumptionSlider("inflation", "Inflation", 0, 0.1),
  ];

  const current = (id = "variante", name = "Variante") =>
    M.mergeScenario(plan, active, [
      ...(rule ? [{ target: "household.withdrawal.rule", value: rule }] : []),
      ...sliders.flatMap((s) => (adjusted.has(s.key) ? s.overrides(adjusted.get(s.key)!) : [])),
    ], id, name, scope);
  const unchanged = () => active.length === 0 && adjusted.size === 0 && rule === null;
  const clear = () => {
    adjusted.clear();
    rule = null;
  };

  // --- Templates ---------------------------------------------------------------------
  const outcome = (p: Plan): Node[] => {
    if (child) return [h("strong", {}, `${thousands(M.childAt18(p, who)?.value ?? 0)} mit 18`)];
    const m = M.metrics(p, view);
    return [h("span", { class: "outcome" }, statusTag(M.statusOf(m)), h("strong", {}, M.statusDetail(p, who, m)))];
  };
  const buttons = presets.map((s) => ({
    id: s.id,
    button: h("button", { class: "preset", "aria-pressed": "false", onclick: () => { active = M.toggleScenario(plan, active, s.id); clear(); update(); } },
      h("span", {}, s.name), ...outcome(M.applyScenario(plan, s))),
  }));

  // --- Sliders -------------------------------------------------------------------------
  const controls = sliders.map((s) => {
    const text = h("strong", {});
    const input = h("input", {
      type: "range", min: s.min, max: s.max, step: s.step,
      oninput: (e: Event) => { adjusted.set(s.key, Number((e.target as HTMLInputElement).value)); update(); },
    });
    return { slider: s, text, input, element: h("label", { class: "control" }, h("span", {}, h("span", {}, s.name), text), input, h("small", {}, `Basisplan ${s.text(s.read(plan))}`)) };
  });

  const ruleDetail = h("small", {});
  const ruleSelect = h("select", { onchange: (e: Event) => { rule = (e.target as HTMLSelectElement).value as Rule; update(); } },
    ...WITHDRAWAL_RULES.map((r) => h("option", { value: r }, RULE_LABELS[r].name)));
  const ruleControl = h("label", { class: "control" }, h("span", {}, "Entnahme im Ruhestand"), ruleSelect, ruleDetail);
  const ruleAt = controls.findIndex((c) => c.slider.ruleOnly);

  const comparison = h("section", { class: "card compare", "aria-label": "Vergleich", "aria-live": "off" });
  const earliestCells = new Map<string, HTMLElement>();
  let pending: ReturnType<typeof setTimeout> | undefined;
  let job: Job | undefined;
  let frame = 0;

  function update(): void {
    for (const b of buttons) b.button.setAttribute("aria-pressed", String(active.includes(b.id)));
    const variant = M.applyScenario(plan, current());
    const variantRule = variant.household.withdrawal.rule;
    ruleSelect.value = variantRule;
    ruleDetail.textContent = RULE_LABELS[variantRule].detail;
    for (const c of controls) {
      c.element.hidden = c.slider.ruleOnly === true && variantRule === "need";
      const value = adjusted.get(c.slider.key) ?? c.slider.read(variant);
      c.input.value = String(value);
      c.text.textContent = c.slider.text(value);
      c.input.setAttribute("aria-valuetext", c.slider.text(value));
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => compare(variant));
  }

  function compare(variant: Plan): void {
    const rows = M.project(variant, view);
    const m = M.metrics(variant, view);
    const same = unchanged();
    const value = (r: M.Row) => ({ year: r.year, value: M.curveValue(r, child) });
    const headline = same
      ? "Die Variante entspricht dem Basisplan."
      : child ? `Dann sind es mit 18 etwa ${thousands(M.childAt18(variant, who)?.value ?? 0)}.` : `Dann reicht ${M.savingsOf(plan, who)}${M.reachPhrase(variant, who, m)}.`;
    const graph = chart({ label: headline, line: base.map(value), variant: same ? undefined : rows.map(value), events: child ? [] : M.statusEvents(m), height: 340 });

    const line = (name: string, a: string | HTMLElement, b: string | HTMLElement) => h("tr", {}, h("th", { scope: "row" }, name), h("td", {}, a), h("td", {}, b));
    const money = (n: number | null, f = euro) => (n === null ? "–" : f(n));
    const body: HTMLElement[] = [];
    const baseSafety = h("span", {}, "…");
    const safety = h("span", {}, "…");
    const baseLean = h("span", {}, "…");
    const lean = h("span", {}, "…");
    earliestCells.clear();
    if (child) body.push(line("Depot mit 18", thousands(M.childAt18(plan, who)?.value ?? 0), thousands(M.childAt18(variant, who)?.value ?? 0)));
    else {
      body.push(
        line("Vermögen bei Rentenbeginn", money(baseMetrics.assetsAtRetirement, thousands), money(m.assetsAtRetirement, thousands)),
        line("Lücke im Monat", money(baseMetrics.monthlyGap), money(m.monthlyGap)),
        line("Trägt es durch die Rente?", statusTag(M.statusOf(baseMetrics)), statusTag(M.statusOf(m))),
        line("Das Ersparte reicht", M.reachText(plan, who, baseMetrics), M.reachText(variant, who, m)),
        line("Alltag im knappsten Rentenjahr", M.leanestText(baseMetrics), M.leanestText(m)),
      );
      for (const a of adults.filter((x) => who === "all" || x.id === who)) {
        const cell = h("span", {}, "…");
        earliestCells.set(a.id, cell);
        body.push(line(`Rente ${a.name} frühestens`, baseEarliest(a.id), cell));
      }
      body.push(
        h("tr", {}, h("th", { scope: "row" }, "Reicht in der Simulation"), h("td", {}, baseSafety), h("td", {}, safety)),
        h("tr", {}, h("th", { scope: "row" }, "Knappstes Jahr in der Simulation"), h("td", {}, baseLean), h("td", {}, lean)),
      );
    }
    comparison.replaceChildren(
      h("h2", {}, headline),
      h("p", { class: "soft" }, child ? "In heutigen Euro." : `${same ? "" : `${M.laterText(m)} `}Im Basisplan reicht es${M.reachPhrase(plan, who, baseMetrics)}. ${same ? M.laterText(baseMetrics) : ""}`.trim()),
      graph.element,
      h("table", {}, h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "In heutigen Euro"), h("th", { scope: "col", class: "base" }, "Basisplan"), h("th", { scope: "col", class: "variant" }, "Variante"))), h("tbody", {}, ...body)),
    );
    // The search runs the plan many times, so wait until the slider rests.
    clearTimeout(pending);
    job?.cancel();
    job = undefined;
    const showSafety = (cell: HTMLElement, leanCell: HTMLElement, result: Promise<Simulation>) =>
      result
        .then((s) => {
          cell.textContent = `${M.outOf100(s)} von 100`;
          leanCell.textContent = s.leanest ? `${Math.round(s.leanest.median * 100)} % des Plans` : "–";
        })
        .catch(() => (cell.textContent = leanCell.textContent = "–"));
    if (!child) void showSafety(baseSafety, baseLean, baseSimulation(plan, who));
    pending = setTimeout(() => {
      if (!child && comparison.isConnected) {
        if (!same) job = simulateInWorker(variant, view);
        void showSafety(safety, lean, job?.result ?? baseSimulation(plan, who));
      }
      for (const [id, cell] of earliestCells) cell.textContent = M.earliestText(variant, M.adultsOf(variant).find((p) => p.id === id)!);
    }, 250);
  }

  const cache = new Map<string, string>();
  function baseEarliest(id: string): string {
    if (!cache.has(id)) cache.set(id, M.earliestText(plan, adults.find((p) => p.id === id)!));
    return cache.get(id)!;
  }

  // --- Saving --------------------------------------------------------------------------
  const nameInput = h("input", { type: "text", id: "scenario-name", placeholder: "z. B. Früher in Rente", maxlength: 60 });
  const message = h("p", { class: "muted small", role: "status" }, "Speichern lädt eine neue Plandatei herunter. Die bisherige bleibt unverändert.");
  const save = () => {
    const name = nameInput.value.trim();
    if (!name || unchanged()) {
      message.textContent = name ? "Wähle zuerst eine Vorlage oder ändere einen Wert." : "Gib dem Szenario einen Namen.";
      if (!name) nameInput.focus();
      return;
    }
    const scenario = current(M.slug(name, plan.scenarios.map((s) => s.id)), name);
    const next = planSchema.parse({ ...plan, scenarios: [...plan.scenarios, scenario] });
    const url = URL.createObjectURL(new Blob([formatPlan(next)], { type: "application/json" }));
    const now = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    h("a", { href: url, download: `plan-${date}-${scenario.id}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    replacePlan(next);
  };

  update();
  return [
    h("section", { class: "hero", "aria-label": "Vorlagen" },
      h("h1", {}, "Was wäre, wenn …"),
      h("p", { class: "soft" }, who === "all"
        ? "Gerechnet für den ganzen Haushalt. Vorlagen lassen sich kombinieren."
        : `Gerechnet nur für ${M.personName(plan, who)}. Vorlagen lassen sich kombinieren.`),
      h("div", { class: "presets", role: "group", "aria-label": "Vorlagen" }, ...buttons.map((b) => b.button)),
      !child && statusLegend()),
    h("div", { class: "split" },
      comparison,
      h("section", { class: "card adjust", "aria-label": "Variante anpassen" },
        h("h2", {}, "Variante anpassen"),
        ...controls.slice(0, Math.max(0, ruleAt)).map((c) => c.element),
        !child && ruleControl,
        ...controls.slice(Math.max(0, ruleAt)).map((c) => c.element),
        h("label", { class: "field", for: "scenario-name" }, "Name des Szenarios", nameInput),
        h("div", { class: "actions" },
          h("button", { class: "button primary", onclick: save }, "Szenario speichern"),
          h("button", { class: "button", onclick: () => { active = []; clear(); update(); } }, "Zurücksetzen")),
        message)),
    h("p", { class: "muted small" }, `Die Simulation rechnet ${(plan.simulation?.runs ?? 1000).toLocaleString("de-DE")} Verläufe mit schwankenden Renditen und schwankender Inflation. Basisplan und Variante erleben dieselben Verläufe. Beim knappsten Jahr zählt der mittlere Verlauf. Mit einer Entnahmeregel heißt „reicht“, dass der Mindestbedarf gedeckt ist.`),
  ];
}
