import { createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import type { Plan, Scenario } from "../../schema.ts";
import { adopt } from "../input/edit.ts";
import { IdeaBox } from "../input/idea-box.tsx";
import { yearSign, yearTitle } from "../cards.ts";
import { SpreadSwitch, spreadShown, YearChart } from "../charts/year-chart.tsx";
import { HALF, VARIANT_HALF } from "../colors.ts";
import { thousands } from "../format.ts";
import { RULE_LABELS } from "../labels.ts";
import type { ViewProps } from "../main.tsx";
import { statusEvents, timelineEvents } from "../milestones.ts";
import * as M from "../model.ts";
import { Waiting } from "../parts.tsx";
import { hasRealReturn, isUnchanged, NOTHING, reachableYear, scenarioOf, slidersOf, withMove, type Choice } from "../scenarios/choice.ts";
import { byTopic, compare, type Odds, type Outcome } from "../scenarios/compare.ts";
import { Controls } from "../scenarios/controls.tsx";
import { plannedYear } from "../scenarios/moves.ts";
import { Result } from "../scenarios/result.tsx";
import { SaveButton } from "../scenarios/save.tsx";
import { PlanTable, YearTable } from "../scenarios/tables.tsx";
import { createVariantSimulation } from "../scenarios/variant-simulation.ts";
import { applyScenario, toggleScenario } from "../scenarios/variant.ts";
import { finishedSimulation, halfOf, roughPeak } from "../simulation.ts";
import { StatusIcon, StatusLegend } from "../status.tsx";
import { reachPhrase, savingsOf } from "../wording.ts";

/** The choice to start with when a new idea opens the view again. */
const [upcoming, setUpcoming] = createSignal<Choice | null>(null);
/** The plan before the last variant went into it. */
const [adopted, setAdopted] = createSignal<Plan | null>(null);

export function Scenarios({ plan, who, picked, setPicked, replacePlan, saved }: ViewProps) {
  const child = M.isChild(plan, who);
  const view = M.viewOf(who);
  const calculate = (p: Plan): Outcome => ({ plan: p, metrics: M.metrics(p, view), rows: M.project(p, view) });
  const base = calculate(plan);
  const scope = who === "all" ? "household" : who;
  const presets = plan.scenarios.filter((s) => who === "all" || s.scope === "household" || s.scope === who);
  const sliders = slidersOf(plan, child);

  const [choice, setChoice] = createSignal(untrack(upcoming) ?? NOTHING);
  onSettled(() => { setUpcoming(null); });
  /** Entries that the variant would change in the plan. */
  const adoptVariant = () => { setAdopted(plan); replacePlan(adopt(plan, variant())); };
  const undoAdopted = () => { const old = adopted(); setAdopted(null); if (old) replacePlan(old); };
  const own = new Set(plan.scenarios.map((s) => s.id).filter((id) => !saved().scenarios.some((s) => s.id === id)));
  const addIdea = (next: Plan, id: string) => { setAdopted(null); setUpcoming({ ...choice(), active: toggleScenario(next, choice().active, id) }); replacePlan(next); };
  const removeIdea = (id: string) => { setUpcoming({ ...choice(), active: choice().active.filter((x) => x !== id) }); replacePlan({ ...plan, scenarios: plan.scenarios.filter((s) => s.id !== id) }); };
  const same = createMemo(() => isUnchanged(choice()));
  const variant = createMemo(() => applyScenario(plan, scenarioOf(plan, sliders, choice(), scope)));
  const outcome = createMemo(() => calculate(variant()));
  const rows = () => outcome().rows;

  // --- The selected year -----------------------------------------------------------------
  const first = base.rows[0]!.year;
  /** A scenario can change a life span, then plan and variant end in different years. */
  const last = () => Math.max(base.rows.at(-1)!.year, rows().at(-1)!.year);
  const year = createMemo(() => Math.min(last(), Math.max(first, picked() ?? M.startYear(plan, who))));
  const baseRow = createMemo(() => base.rows.find((r) => r.year === year()));
  const variantRow = createMemo(() => rows().find((r) => r.year === year()));

  // --- Events ----------------------------------------------------------------------------
  /** The plan decides which payments are large enough, so that none disappears while it is moved. */
  const peak = Math.max(...base.rows.map((r) => M.curveValue(r, child)));
  const events = createMemo(() => [
    ...timelineEvents(variant(), who, rows().at(-1)!.year, peak).map((e) => ({ ...e, planned: e.id === undefined ? undefined : plannedYear(plan, choice().active, e.id) })),
    ...(child ? [] : statusEvents(outcome().metrics)),
  ]);
  const move = (id: string, to: number) => {
    const reached = reachableYear(plan, id, Math.min(rows().at(-1)!.year, Math.max(first, to)));
    setChoice((c) => withMove(plan, c, id, reached));
    return reached;
  };

  // --- Simulation ------------------------------------------------------------------------
  const simulation = createVariantSimulation(plan, who, variant, same);
  const { latest, isCurrent } = simulation;
  const half = createMemo(() => { const s = spreadShown() ? latest() : null; return s && halfOf(s.simulation); });
  const bands = () => {
    const points = half();
    return points ? [{ fill: `${latest()!.unchanged ? HALF : VARIANT_HALF}${isCurrent() ? "" : "80"}`, points }] : [];
  };
  /** Until the first band is there, the scale leaves room for it. */
  const expected = finishedSimulation(plan, who) || !untrack(spreadShown) ? 0 : roughPeak(plan, who);
  const reserve = () => (spreadShown() && !latest() ? expected : 0);
  const range = () => (isCurrent() ? half()?.find((p) => p.year === year()) : undefined);

  // --- Wording ---------------------------------------------------------------------------
  const compared = (odds: Odds | null) => compare(who, base, outcome(), odds);
  /** For the curve, which has no text of its own. */
  const description = () =>
    same() ? "Wie im Basisplan."
    : child ? `Dann sind es mit 18 etwa ${thousands(M.childAt18(variant(), who)?.value ?? 0)}.`
    : `Dann reicht ${savingsOf(plan, who)}${reachPhrase(variant(), who, outcome().metrics)}.`;
  const value = (r: M.Row) => ({ year: r.year, value: M.curveValue(r, child) });
  /** The result of a template in one line. */
  const templateResult = (p: Plan) => {
    if (child) return <span class="outcome">{thousands(M.childAt18(p, who)?.value ?? 0)}</span>;
    const result = M.metrics(p, view);
    const status = M.statusOf(result);
    return <span class="outcome">{status === "runsOut" ? `bis ${result.lastsUntil}` : status === "tight" && `ab ${result.tightFrom}`}<StatusIcon status={status} /></span>;
  };

  const Preset = ({ scenario: s }: { scenario: Scenario }) => (
    <button class="preset" aria-pressed={choice().active.includes(s.id) ? "true" : "false"}
      onClick={() => { setAdopted(null); setChoice((c) => ({ ...NOTHING, active: toggleScenario(plan, c.active, s.id) })); }}>
      <span>{s.name}</span>{templateResult(applyScenario(plan, s))}
    </button>
  );

  return (
    <>
      <section class="hero workbench" aria-label="Szenarien">
        <div class="choices">
          <h1>Was wäre, wenn …</h1>
          {!child && <IdeaBox plan={plan} add={addIdea} />}
          <div class="topics">
            {own.size > 0 && (
              <div role="group" aria-label="Eigene">
                <h2>Eigene</h2>
                <div class="presets"><For each={presets.filter((s) => own.has(s.id))}>{(s) => <><Preset scenario={s} /><button class="jump small remove" onClick={() => removeIdea(s.id)} aria-label={`${s.name} entfernen`}>Entfernen</button></>}</For></div>
              </div>
            )}
            <For each={byTopic(plan, presets.filter((s) => !own.has(s.id)))}>
              {(group) => (
                <div role="group" aria-label={group.topic}>
                  <h2>{group.topic}</h2>
                  <div class="presets">
                    <For each={group.scenarios}>
                      {(s) => <Preset scenario={s} />}
                    </For>
                  </div>
                </div>
              )}
            </For>
          </div>
        </div>
        <div class="stage">
          <section class="card compare" aria-label="Vergleich">
            <div class="results">
              <SpreadSwitch />
              <div role="status">
                <Show when={!child} fallback={<Result same={same()} verdict={compared(null)} />}>
                  <Waiting on={variant()} fallback={<Result same={same()} verdict={compared(null)} />} failed={<Result same={same()} verdict={compared(null)} failed />}>
                    <Result same={same()} verdict={compared({ base: simulation.ofPlan(), variant: simulation.ofVariant() })} />
                  </Waiting>
                </Show>
              </div>
            </div>
            <YearChart label={description()} line={base.rows.map(value)} variant={same() ? undefined : rows().map(value)} bands={bands()} reserve={reserve()} height={child ? 200 : 186} compact onMove={move}
              year={year()} sign={yearSign(variant(), who, baseRow(), same() ? undefined : { variant: variantRow() }, range())} events={events()} onYear={setPicked} />
          </section>
          <section class="card compare" aria-labelledby="adjust-title">
            <div class="adjust-head">
              <h2 class="strong" id="adjust-title">Selbst anpassen</h2>
              <Show when={!same()} fallback={<Show when={adopted()}><p class="adopted" role="status">Im Plan übernommen. <button class="jump" onClick={undoAdopted}>Zurücknehmen</button></p></Show>}>
                <button class="button" onClick={() => setChoice(NOTHING)}>Zurücksetzen</button>
                {!child && <button class="button primary" onClick={adoptVariant}>In den Plan übernehmen</button>}
                <SaveButton plan={plan} scenario={(id, name) => scenarioOf(plan, sliders, choice(), scope, id, name)} onSaved={replacePlan} />
              </Show>
            </div>
            <Controls plan={plan} variant={variant()} sliders={sliders} choice={choice()} withRule={!child} change={setChoice} />
          </section>
        </div>
      </section>
      <div class="split">
        <YearTable plan={plan} who={who} title={yearTitle(plan, who, year())} base={baseRow()} variant={variantRow()} />
        <PlanTable who={who} same={same()} base={base} variant={outcome()} simulation={simulation} />
      </div>
      {!child && <StatusLegend />}
      <p class="muted small">
        {!child && `Entnahme „${RULE_LABELS[variant().household.withdrawal.rule].name}“: ${RULE_LABELS[variant().household.withdrawal.rule].detail} `}{hasRealReturn(plan) && "Die Aktienrendite gilt nach Inflation. "}Die Simulation rechnet {(plan.simulation?.runs ?? 1000).toLocaleString("de-DE")} Verläufe mit schwankenden Renditen und schwankender Inflation. Basisplan und Variante erleben dieselben Verläufe. Mit einer Entnahmeregel heißt „reicht“, dass der Mindestbedarf gedeckt ist.
      </p>
    </>
  );
}
