import { createMemo, createSignal, For, onCleanup, Show, untrack, type Element } from "solid-js";
import type { Simulation } from "../../engine/montecarlo.ts";
import { formatPlan, planSchema, WITHDRAWAL_RULES, type Plan } from "../../schema.ts";
import { compareYear, yearSign, yearTitle } from "../cards.ts";
import { euro, pct, thousands } from "../format.ts";
import { RULE_LABELS } from "../labels.ts";
import type { ViewProps } from "../main.tsx";
import * as M from "../model.ts";
import { SimulationFailed, Waiting } from "../parts.tsx";
import { baseSimulation, finishedSimulation, halfOf, roughPeak, simulateVariant } from "../simulation.ts";
import { byTopic, effectText, oddsText } from "../scenarios.ts";
import { StatusIcon, StatusLegend, StatusTag } from "../status.tsx";
import { SpreadSwitch, spreadShown, YearChart } from "../year-chart.tsx";

interface Slider {
  key: string;
  name: string;
  min: number;
  max: number;
  step: number;
  read: (plan: Plan) => number;
  text: (value: number) => string;
  /** Read out instead of the name if that leaves something open. */
  fullName?: string;
  overrides: (value: number) => M.Overrides;
  /** Only shown with a withdrawal rule. */
  ruleOnly?: boolean;
}
type Rule = (typeof WITHDRAWAL_RULES)[number];

/** What the user has chosen on top of the plan. */
interface Choice {
  active: string[];
  adjusted: Record<string, number>;
  rule: Rule | null;
}
const NOTHING: Choice = { active: [], adjusted: {}, rule: null };

/** Both run the plan many times, so they wait until the slider rests. The search blocks the page, so it waits longer. */
const REST = { simulation: 80, earliest: 250 };

export function Scenarios({ plan, who, picked, setPicked, replacePlan }: ViewProps) {
  const child = M.isChild(plan, who);
  const view = M.viewOf(who);
  const adults = M.adultsOf(plan);
  const base = M.project(plan, view);
  const baseMetrics = M.metrics(plan, view);
  const scope = who === "all" ? "household" : who;
  const presets = plan.scenarios.filter((s) => who === "all" || s.scope === "household" || s.scope === who);

  const assumption = (id: string) => (p: Plan) => p.assumptions.find((a) => a.id === id)!.value;
  const assumptionSlider = (id: string, name: string, min: number, max: number): Slider => ({
    key: id, name, min, max, step: 0.005, read: assumption(id), text: pct,
    overrides: (value) => [{ target: `assumptions.${id}.value`, value }],
  });
  const withdrawalSlider = (key: "rate" | "minimumShare", name: string, min: number, max: number, step: number): Slider => ({
    key: `withdrawal-${key}`, name, min, max, step, ruleOnly: true, read: (p) => p.household.withdrawal[key], text: pct,
    overrides: (value) => [{ target: `household.withdrawal.${key}`, value }],
  });
  const realReturn = plan.assumptions.find((a) => a.id === "return-equity")!.basis === "real";
  const sliders: Slider[] = [
    ...(child ? [] : adults.map((a): Slider => ({
      key: `retire-${a.id}`, name: `Rentenalter ${a.name}`, min: 50, max: 75, step: 1,
      read: (p) => M.adultsOf(p).find((x) => x.id === a.id)!.retirementAge,
      text: (v) => v.toLocaleString("de-DE"),
      overrides: (value) => [{ target: `persons.${a.id}.retirementAge`, value }],
    }))),
    ...(child ? [] : [{
      key: "spending", name: "Alltag in Rente", min: 0.5, max: 1.5, step: 0.05,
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
    { ...assumptionSlider("return-equity", "Aktienrendite", -0.02, 0.1), fullName: `Aktienrendite${realReturn ? " nach Inflation" : ""}` },
    assumptionSlider("inflation", "Inflation", 0, 0.1),
  ];

  const ruleAt = Math.max(0, sliders.findIndex((s) => s.ruleOnly));

  // --- State ---------------------------------------------------------------------------
  const [choice, setChoice] = createSignal(NOTHING);
  /** Raised to run a failed simulation again. */
  const [attempt, setAttempt] = createSignal(0);
  const scenarioOf = ({ active, adjusted, rule }: Choice, id = "variante", name = "Variante") =>
    M.mergeScenario(plan, active, [
      ...(rule ? [{ target: "household.withdrawal.rule", value: rule }] : []),
      ...sliders.flatMap((s) => (s.key in adjusted ? s.overrides(adjusted[s.key]!) : [])),
    ], id, name, scope);
  const isUnchanged = (c: Choice) => c.active.length === 0 && Object.keys(c.adjusted).length === 0 && c.rule === null;

  const same = createMemo(() => isUnchanged(choice()));
  const variant = createMemo(() => M.applyScenario(plan, scenarioOf(choice())));
  const variantRule = () => variant().household.withdrawal.rule;
  const m = createMemo(() => M.metrics(variant(), view));
  const rows = createMemo(() => M.project(variant(), view));

  // --- The selected year -----------------------------------------------------------------
  // A scenario can change a life span, then plan and variant end in different years.
  const last = () => Math.max(base.at(-1)!.year, rows().at(-1)!.year);
  const year = createMemo(() => Math.min(last(), Math.max(base[0]!.year, picked() ?? M.startYear(plan, who))));
  const baseRow = createMemo(() => base.find((r) => r.year === year()));
  const variantRow = createMemo(() => rows().find((r) => r.year === year()));
  const bothRows = createMemo(() => { const [a, b] = [baseRow(), variantRow()]; return a && b ? { a, b } : null; });
  const events = createMemo(() => [
    ...M.timelineEvents(variant(), who, rows().at(-1)!.year, Math.max(...rows().map((r) => M.curveValue(r, child)))),
    ...(child ? [] : M.statusEvents(m())),
  ]);

  // --- Calculations that take a while ----------------------------------------------------
  const whenResting = <T,>(rest: number, run: () => T | Promise<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        try {
          resolve(run());
        } catch (error) {
          reject(error);
        }
      }, rest);
      onCleanup(() => clearTimeout(timer));
    });
  const simulation = createMemo(() => {
    const [p, unchanged] = [variant(), same(), attempt()];
    let cancel = () => {};
    let outdated = false;
    onCleanup(() => {
      outdated = true;
      cancel();
    });
    const show = (result: Simulation) => {
      if (!outdated) setSimulated({ of: p, unchanged, simulation: result });
      return result;
    };
    if (unchanged) return Promise.resolve(baseSimulation(plan, who)).then(show);
    return whenResting(REST.simulation, () => {
      const job = simulateVariant(p, view);
      cancel = job.cancel;
      return job.result.then(show);
    });
  }, { lazy: true });
  const planSimulation = createMemo(() => (attempt(), baseSimulation(plan, who)), { lazy: true });
  const known = finishedSimulation(plan, who);
  /** The last finished simulation. After a change its band stays, paler, until the next one is done. */
  const [simulated, setSimulated] = createSignal<{ of: Plan; unchanged: boolean; simulation: Simulation } | null>(known && { of: untrack(variant), unchanged: true, simulation: known });
  const isCurrent = () => simulated()?.of === variant();
  const half = createMemo(() => { const s = spreadShown() ? simulated() : null; return s && halfOf(s.simulation); });
  const bands = () => {
    const points = half();
    return points ? [{ fill: `${simulated()!.unchanged ? "#A9CDEE" : "#F2BFA3"}${isCurrent() ? "" : "80"}`, points }] : [];
  };
  /** Until the first band is there, the scale leaves room for it. */
  const expected = known || !untrack(spreadShown) ? 0 : roughPeak(plan, who);
  const reserve = () => (spreadShown() && !simulated() ? expected : 0);
  const range = () => (isCurrent() ? half()?.find((p) => p.year === year()) : undefined);
  const earliest = createMemo(() => {
    const p = variant();
    return whenResting(REST.earliest, () => new Map(M.adultsOf(p).map((a) => [a.id, M.earliestText(p, a)])));
  }, { lazy: true });
  const safetyText = (s: Simulation) => `${M.outOf100(s)} von 100`;
  const leanText = (s: Simulation) => (s.leanest ? `${Math.round(s.leanest.median * 100)} %` : "–");
  /** Without a rule that cuts expenses, the middle case says nothing beyond "x von 100". */
  const hasRule = () => plan.household.withdrawal.rule !== "need" || variantRule() !== "need";
  // In development Solid warns about abandoned flights here. That is fine: the work only starts after the wait.
  /** Shows "…" after every change until the new result is there. */
  const Later = (props: { children: Element }) => <Waiting fallback="…" failed="–" on={[variant(), attempt()]}>{props.children}</Waiting>;

  // --- Comparison ----------------------------------------------------------------------
  const headline = () =>
    same() ? "Noch wie im Basisplan"
    : child ? `Dann sind es mit 18 etwa ${thousands(M.childAt18(variant(), who)?.value ?? 0)}.`
    : `Dann reicht ${M.savingsOf(plan, who)}${M.reachPhrase(variant(), who, m())}.`;
  const explanation = () =>
    child ? "In heutigen Euro."
    : `${same() ? "" : `${M.laterText(m())} `}Im Basisplan reicht es${M.reachPhrase(plan, who, baseMetrics)}. ${same() ? M.laterText(baseMetrics) : ""}`.trim();
  const value = (r: M.Row) => ({ year: r.year, value: M.curveValue(r, child) });
  const money = (n: number | null, f = euro) => (n === null ? "–" : f(n));
  const Line = (props: { name: string; detail?: string; base: Element; variant: Element }) => (
    <tr><th scope="row">{props.name}{props.detail && <span class="muted small">{props.detail}</span>}</th><td>{props.base}</td><td>{props.variant}</td></tr>
  );

  const Head = () => (
    <thead><tr><th scope="col">In heutigen Euro</th><th scope="col" class="base">Basisplan</th><th scope="col" class="variant">Variante</th></tr></thead>
  );

  // --- Controls ------------------------------------------------------------------------
  const Control = (props: { slider: Slider }) => {
    const s = props.slider;
    const current = () => choice().adjusted[s.key] ?? s.read(variant());
    const planned = s.text(s.read(plan));
    return (
      <label class="control" hidden={s.ruleOnly === true && variantRule() === "need"}>
        <span class="control-name">{s.name}{s.text(current()) !== planned && <small>statt {planned}</small>}<strong class={{ changed: s.text(current()) !== planned }}>{s.text(current())}</strong></span>
        <input type="range" min={s.min} max={s.max} step={s.step} value={current()} aria-label={s.fullName ?? s.name} aria-valuetext={`${s.text(current())}, im Basisplan ${planned}`}
          onInput={(e) => { const next = Number(e.currentTarget.value); setChoice((c) => ({ ...c, adjusted: { ...c.adjusted, [s.key]: next } })); }} />
      </label>
    );
  };
  /** The result of a template in one line. */
  const outcome = (p: Plan) => {
    if (child) return <span class="outcome">{thousands(M.childAt18(p, who)?.value ?? 0)}</span>;
    const result = M.metrics(p, view);
    const status = M.statusOf(result);
    return <span class="outcome">{status === "runsOut" ? `bis ${result.lastsUntil}` : status === "tight" && `ab ${result.tightFrom}`}<StatusIcon status={status} /></span>;
  };

  // --- Saving --------------------------------------------------------------------------
  let dialog!: HTMLDialogElement;
  let nameInput!: HTMLInputElement;
  const save = (e: SubmitEvent) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    dialog.close();
    const scenario = scenarioOf(choice(), M.slug(name, plan.scenarios.map((s) => s.id)), name);
    const next = planSchema.parse({ ...plan, scenarios: [...plan.scenarios, scenario] });
    const url = URL.createObjectURL(new Blob([formatPlan(next)], { type: "application/json" }));
    const now = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    Object.assign(document.createElement("a"), { href: url, download: `plan-${date}-${scenario.id}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    replacePlan(next);
  };

  return (
    <>
      <section class="hero workbench" aria-label="Szenarien">
        <div class="choices">
          <h1>Was wäre, wenn …</h1>
          <p class="soft">Gerechnet {who === "all" ? "für den ganzen Haushalt" : `nur für ${M.personName(plan, who)}`}. Vorlagen lassen sich kombinieren.</p>
          <div class="topics">
            <For each={byTopic(plan, presets)}>
              {(group) => (
                <div role="group" aria-label={group.topic}>
                  <h2>{group.topic}</h2>
                  <div class="presets">
                    <For each={group.scenarios}>
                      {(s) => (
                        <button class="preset" aria-pressed={choice().active.includes(s.id) ? "true" : "false"}
                          onClick={() => setChoice((c) => ({ ...NOTHING, active: M.toggleScenario(plan, c.active, s.id) }))}>
                          <span>{s.name}</span>{outcome(M.applyScenario(plan, s))}
                        </button>
                      )}
                    </For>
                  </div>
                </div>
              )}
            </For>
          </div>
        </div>
        <div class="stage">
          <section class="card compare" aria-label="Vergleich">
            <div class="result-line"><h2 class="result">{headline()}</h2><SpreadSwitch /></div>
            <p class="effect" role="status">{same() ? "Wähle ein Szenario, um die Wirkung zu sehen." : effectText(who, { plan, metrics: baseMetrics, rows: base }, { plan: variant(), metrics: m(), rows: rows() })}{!same() && !child && <> <Later>{oddsText(planSimulation(), simulation())}</Later></>}</p>
            <YearChart label={headline()} line={base.map(value)} variant={same() ? undefined : rows().map(value)} bands={bands()} reserve={reserve()} height={230} compact
              year={year()} sign={yearSign(variant(), who, baseRow(), same() ? undefined : { variant: variantRow() }, range())} events={events()} onYear={setPicked} />
          </section>
          <section class="card compare" aria-labelledby="adjust-title">
            <div class="adjust-head">
              <h2 class="strong" id="adjust-title">Selbst anpassen</h2>
              <Show when={!same()}>
                <button class="button" onClick={() => setChoice(NOTHING)}>Zurücksetzen</button>
                <button class="button primary" onClick={() => dialog.showModal()}>Speichern</button>
              </Show>
            </div>
            <div class="adjust">
              <For each={sliders.slice(0, ruleAt)}>{(s) => <Control slider={s} />}</For>
              <Show when={!child}>
                <label class="control" title={RULE_LABELS[variantRule()].detail}>
                  <span class="control-name">Entnahme</span>
                  <select value={variantRule()} onChange={(e) => { const rule = e.currentTarget.value as Rule; setChoice((c) => ({ ...c, rule })); }}>
                    <For each={WITHDRAWAL_RULES}>{(r) => <option value={r}>{RULE_LABELS[r].name}</option>}</For>
                  </select>
                </label>
              </Show>
              <For each={sliders.slice(ruleAt)}>{(s) => <Control slider={s} />}</For>
            </div>
            <dialog ref={dialog} aria-labelledby="save-title">
              <form onSubmit={save}>
                <h2 class="strong" id="save-title">Szenario speichern</h2>
                <label>Name
                  <input ref={nameInput} type="text" required pattern=".*\S.*" title="Ein Name mit mindestens einem Zeichen" placeholder="z. B. Früher in Rente" maxlength={60} />
                </label>
                <p class="soft small">Lädt eine neue Plandatei mit diesem Szenario herunter. Die bisherige bleibt unverändert.</p>
                <div class="actions">
                  <button type="button" class="button" onClick={() => dialog.close()}>Abbrechen</button>
                  <button class="button primary">Speichern</button>
                </div>
              </form>
            </dialog>
          </section>
        </div>
      </section>
      <div class="split">
        <section class="card compare">
          <h2 class="strong">{yearTitle(plan, who, year())}</h2>
          <Show when={bothRows()} fallback={<p>{baseRow() ? "Die Variante" : "Der Basisplan"} endet vorher.</p>}>
            {(row) => (
              <table>
                <Head />
                <tbody>
                  <For each={compareYear(plan, who, row().a, row().b)}>
                    {(x) => <Line name={x.name} detail={x.detail} base={x.base} variant={<>{x.variant}{x.difference && <span class="difference">{x.difference}</span>}</>} />}
                  </For>
                </tbody>
              </table>
            )}
          </Show>
        </section>
        <section class="card compare">
          <h2 class="strong">Der ganze Plan</h2>
          <p class="soft">{explanation()}</p>
          <table>
            <Head />
            <tbody>
              <Show when={!child} fallback={<Line name="Depot mit 18" base={thousands(M.childAt18(plan, who)?.value ?? 0)} variant={thousands(M.childAt18(variant(), who)?.value ?? 0)} />}>
                <Line name="Vermögen bei Rentenbeginn" base={money(baseMetrics.assetsAtRetirement, thousands)} variant={money(m().assetsAtRetirement, thousands)} />
                <Line name="Monatlich aus Erspartem" detail="im ersten vollen Rentenjahr" base={money(M.fromSavings(baseMetrics))} variant={money(M.fromSavings(m()))} />
                <Line name="Trägt es durch die Rente?" base={<StatusTag status={M.statusOf(baseMetrics)} />} variant={<StatusTag status={M.statusOf(m())} />} />
                <Line name="Das Ersparte reicht" base={M.reachText(plan, who, baseMetrics)} variant={M.reachText(variant(), who, m())} />
                <Line name="Gedeckte Ausgaben" detail="im knappsten Rentenjahr" base={M.leanestText(baseMetrics)} variant={M.leanestText(m())} />
                <For each={adults.filter((a) => who === "all" || a.id === who)}>
                  {(a) => <Line name={`Rente ${a.name} frühestens`} base={M.earliestText(plan, a)} variant={<Later>{earliest().get(a.id)}</Later>} />}
                </For>
                <Line name="Reicht in der Simulation" base={<Later>{safetyText(planSimulation())}</Later>} variant={<Later>{safetyText(simulation())}</Later>} />
                <Show when={hasRule()}>
                  <Line name="Gedeckte Ausgaben" detail="im knappsten Jahr der Simulation, mittlerer Fall" base={<Later>{leanText(planSimulation())}</Later>} variant={<Later>{leanText(simulation())}</Later>} />
                </Show>
              </Show>
            </tbody>
          </table>
          <Waiting fallback="" failed={<SimulationFailed retry={() => setAttempt((n) => n + 1)} />} on={[variant(), attempt()]}>{simulation() && planSimulation() && ""}</Waiting>
        </section>
      </div>
      {!child && <StatusLegend />}
      <p class="muted small">
        {!child && `Entnahme „${RULE_LABELS[variantRule()].name}“: ${RULE_LABELS[variantRule()].detail} `}{realReturn && "Die Aktienrendite gilt nach Inflation. "}Die Simulation rechnet {(plan.simulation?.runs ?? 1000).toLocaleString("de-DE")} Verläufe mit schwankenden Renditen und schwankender Inflation. Basisplan und Variante erleben dieselben Verläufe. Mit einer Entnahmeregel heißt „reicht“, dass der Mindestbedarf gedeckt ist.
      </p>
    </>
  );
}
