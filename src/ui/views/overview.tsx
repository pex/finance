import { createDeferred, createMemo, createSignal, For, refresh, Show, untrack } from "solid-js";
import type { Simulation } from "../../engine/montecarlo.ts";
import { ageAtYearEnd } from "../../engine/time.ts";
import type { Plan } from "../../schema.ts";
import { flowSummary, keyFigures, savingsCard, wealthCard, yearSign, yearTitle, type CardData } from "../cards.ts";
import { simulationBasis } from "../categories.ts";
import { Chart } from "../charts/chart.tsx";
import { Sankey } from "../charts/sankey.tsx";
import { isCut, type Band } from "../charts/scales.ts";
import { SpreadSwitch, spreadShown, YearChart } from "../charts/year-chart.tsx";
import { HALF, HALF_ON_BLUE, MOST, MOST_ON_BLUE } from "../colors.ts";
import { gaps } from "../input/edit.ts";
import { moneyFlows } from "../flows.ts";
import { euro, pct, thousands } from "../format.ts";
import type { ViewProps } from "../main.tsx";
import { statusEvents, timelineEvents } from "../milestones.ts";
import * as M from "../model.ts";
import { Fold, Legend, SimulationFailed, Waiting } from "../parts.tsx";
import { ProgressCard } from "../progress-card.tsx";
import { baseSimulation, finishedSimulation, halfOf, mostOf, roughPeak } from "../simulation.ts";
import { StatusLine } from "../status.tsx";
import { inheritanceNote, reachDetail, reachPhrase, reachSentence, safetyText, togetherText } from "../wording.ts";

/** How much lower the return is in the text about lower returns. */
const BAND = 0.015;
const HEIGHT = 310;

type Tab = "flows" | "wealth";
/** Kept while the page is open, also when switching between persons. */
const [tab, setTab] = createSignal<Tab>("flows");

/** The parts are keyed by name, so their bars glide to the new size when the year changes. */
const Breakdown = (props: { data: CardData }) => {
  const shown = createMemo(() => props.data.parts.filter((p) => Math.abs(p.value) >= 1));
  const bar = () => shown().filter((p) => p.value > 0);
  const total = () => bar().reduce((s, p) => s + p.value, 0);
  return (
    <div class="breakdown">
      <h3>{props.data.title}</h3>
      <div class="big">{props.data.amount}{props.data.unit && <> <span class="unit">{props.data.unit}</span></>}</div>
      <Show when={!props.data.separate && shown().length > 1}>
        <div class="bar" aria-hidden="true"><For each={bar()} keyed={(p) => p.name}>{(p) => <div style={{ width: `${(p().value / total()) * 100}%`, background: p().color }} />}</For></div>
      </Show>
      <dl><For each={shown()} keyed={(p) => p.name}>{(p) => <div><span class="swatch" style={{ background: p().color }} aria-hidden="true" /><dt>{p().name}</dt><dd>{props.data.format(p().value)}</dd></div>}</For></dl>
      <For each={props.data.notes}>{(n) => <p class="muted small">{n}</p>}</For>
    </div>
  );
};

export function Overview({ plan, who, setWho, picked, setPicked, earlier, setEarlier, replacePlan }: ViewProps) {
  const child = M.isChild(plan, who);
  const view = M.viewOf(who);
  // For children the curve ends at 30, it says nothing useful after that.
  const horizon = child ? Number(plan.persons.find((p) => p.id === who)!.birthMonth.slice(0, 4)) + 30 : Infinity;
  const rows = M.project(plan, view).filter((r, i) => i === 0 || r.year <= horizon);
  const first = rows[0]!.year;
  const last = rows.at(-1)!.year;
  const lowPlan = M.withEquityReturn(plan, -BAND);
  const value = (r: M.Row) => M.curveValue(r, child);
  const result = M.metrics(plan, view);
  const equity = plan.assumptions.find((a) => a.id === "return-equity")!.value;
  const persons = plan.persons.filter((p) => who === "all" || p.id === who);
  const grown = child ? M.childAt18(plan, who) : null;
  const simulation = createMemo(() => baseSimulation(plan, who));
  /** The curve does not wait for the simulation, its bands appear once this is there. */
  const simulated = createDeferred(() => Promise.resolve(baseSimulation(plan, who)).catch(() => null), { loadingValue: finishedSimulation(plan, who) });
  const retry = () => { refresh(simulation); refresh(simulated); };

  // --- The selected year ---------------------------------------------------------------
  const year = createMemo(() => Math.min(last, Math.max(first, picked() ?? M.startYear(plan, who))));
  const row = createMemo(() => rows.find((r) => r.year === year())!);

  // --- Curve -----------------------------------------------------------------------------
  const line = rows.map((r) => ({ year: r.year, value: value(r) }));
  const spread = createMemo(() => {
    const s = spreadShown() ? simulated() : null;
    const visible = (points: Band["points"]) => points.filter((p) => p.year <= last);
    return s && { half: visible(halfOf(s)), most: visible(mostOf(s)) };
  });
  const bands = createMemo((): Band[] => {
    const s = spread();
    return s ? [{ fill: MOST_ON_BLUE, points: s.most, cut: true }, { fill: HALF_ON_BLUE, points: s.half }] : [];
  });
  /** Until the bands are there, the scale leaves room for them. */
  const expected = untrack(simulated) || !untrack(spreadShown) ? 0 : roughPeak(plan, who, last);
  const reserve = () => (spreadShown() && !simulated() ? expected : 0);
  const stock = child ? "Depot" : "Verfügbares Vermögen";
  const events = [...timelineEvents(plan, who, last, Math.max(...line.map((p) => p.value))), ...(child ? [] : statusEvents(result))];
  const alive = () => persons.map((p) => ({ p, age: ageAtYearEnd(p, year()) })).filter(({ p, age }) => p.role === "child" || age <= p.planningAge);

  const Introduction = () => {
    if (child) {
      const lowGrown = M.childAt18(lowPlan, who);
      return (
        <>
          <h1>{grown ? `${M.personName(plan, who)} hat mit 18 etwa ${thousands(grown.value)}.` : `Das Depot von ${M.personName(plan, who)}`}</h1>
          <p class="soft">{grown && lowGrown && `Bei ${pct(equity - BAND)} Aktienrendite sind es etwa ${thousands(lowGrown.value)}. `}In heutigen Euro.</p>
        </>
      );
    }
    const together = togetherText(plan, who, result);
    return (
      <>
        <h1>{reachSentence(plan, who, result)}</h1>
        <p class="soft">{reachDetail(plan, who, result, rows)} Alle Beträge in heutigen Euro.</p>
        {together && <button class="jump" onClick={() => setWho("all")}>{together}</button>}
        {M.statusOf(result) === "tight" && <StatusLine plan={plan} who={who} metrics={result} />}
      </>
    );
  };

  // --- The card of the year ------------------------------------------------------------------
  const flows = createMemo(() => moneyFlows(row(), plan.household.surplusTo));
  const TABS: { id: Tab; name: string }[] = [{ id: "flows", name: "Geldfluss" }, { id: "wealth", name: "Vermögen" }];

  // --- Below the curve -----------------------------------------------------------------------
  const stale = plan.assumptions.filter((a) => M.isStale(a.asOf)).length;
  const inheritance = who === "all" ? inheritanceNote(plan, rows) : null;
  const columns: { name: string; of: (r: M.Row) => number }[] = child
    ? [{ name: "Depot", of: value }]
    : [{ name: "Einnahmen", of: M.incomeOf }, { name: "Entnahme", of: (r) => r.withdrawals }, { name: "Verfügbar", of: value }];

  const open = child ? [] : gaps(plan, who);

  return (
    <>
      <section class="hero overview" aria-label="Vermögen über die Zeit">
        <Introduction />
        {!child && (
          <>
            <dl class="figures">
              <For each={keyFigures(plan, who, result)}>{(f) => <div><dt>{f.name}</dt><dd>{f.value}<span>{f.detail}</span></dd></div>}</For>
              <div><dt>In Simulationen</dt><dd><Waiting fallback="…" failed="–">{M.outOf100(simulation())} von 100</Waiting><span>reichen bis zum Ende</span></dd></div>
            </dl>
            {open.length > 0 && <p class="open-line"><span class="tag">{open.length} geschätzt</span> Am meisten ändert: {open[0]!.name}. <a href="#annahmen">Jetzt klären</a></p>}
            <p class="soft small">„Frühestens“ heißt: Das Ersparte {M.adultsOf(plan).length > 1 ? "des Haushalts reicht bis zum Ende, und die andere Person bleibt beim Plan" : "reicht bis zum Ende"}. <a href="#szenarien">Szenarien vergleichen</a></p>
          </>
        )}
        <YearChart label={`${stock} von ${thousands(line[0]!.value)} Ende ${first} bis ${thousands(line.at(-1)!.value)} Ende ${last}`}
          line={line} bands={bands()} reserve={reserve()}
          year={year()} sign={yearSign(plan, who, row(), undefined, spread()?.half.find((p) => p.year === year()))} events={events} onYear={setPicked} height={HEIGHT} />
        <div class="hero-foot">
          <Legend items={[
            { mark: "line", name: "Basisplan" },
            ...(spread() ? [
              { mark: "band" as const, name: "50 von 100 Simulationen" },
              { mark: "band wide" as const, name: `80 von 100${isCut({ line, bands: bands() }) ? ", oben abgeschnitten" : ""}` },
            ] : []),
          ]} />
          <SpreadSwitch />
        </div>
      </section>

      <section class="card year-card">
        <div class="year-head">
          <div>
            <h2>{yearTitle(plan, who, year())}</h2>
            <p class="soft">{alive().map(({ p, age }) => `${p.name} ${age}`).concat(`${thousands(value(row()))} ${child ? "im Depot" : "verfügbar"}`).join(" · ")}</p>
          </div>
          {!child && (
            <div class="switch" role="group" aria-label="Ansicht wählen">
              <For each={TABS}>{(t) => <button aria-pressed={tab() === t.id ? "true" : "false"} onClick={() => setTab(t.id)}>{t.name}</button>}</For>
            </div>
          )}
        </div>
        {child ? <Breakdown data={savingsCard(plan, who)} /> : (
          <Show when={tab() === "flows"} fallback={<Breakdown data={wealthCard(plan, who, row())} />}>
            <p class="soft">{flowSummary(who, row(), flows().total)}</p>
            <Sankey flows={flows()} />
          </Show>
        )}
      </section>

      <div class="folds">
        <Fold title="Simulation" fact={!child && <Waiting fallback="…" failed="–">{M.outOf100(simulation())} von 100</Waiting>}>
          <Waiting fallback={<p class="muted">Rechnet zufällige Verläufe durch …</p>} failed={<SimulationFailed retry={retry} />}>
            <Safety plan={plan} who={who} simulation={simulation()} horizon={horizon} grownIn={grown?.year} />
          </Waiting>
          {!child && <p>Ohne Schwankungen, aber mit {pct(equity - BAND)} statt {pct(equity)} Aktienrendite reicht es{reachPhrase(plan, who, M.metrics(lowPlan, view))}.</p>}
        </Fold>
        {inheritance && <Fold title="Erbfall" fact={`${inheritance.year} · ${thousands(inheritance.tax)} Steuer`}><p>{inheritance.text}</p></Fold>}
        <ProgressCard plan={plan} who={who} simulation={simulation} earlier={earlier} setEarlier={setEarlier} replacePlan={replacePlan} />
        {stale > 0 && (
          <Fold title="Annahmen" fact={<span class="tag stale">{stale} veraltet</span>}>
            <p>{stale === 1 ? "Eine Annahme ist älter als ein Jahr." : `${stale} Annahmen sind älter als ein Jahr.`} <a href="#annahmen">Annahmen prüfen</a></p>
          </Fold>
        )}
        <Fold title="Jahr für Jahr" fact={`${first} bis ${last}`}>
          <table class="years-table">
            <thead><tr><th scope="col">Jahr</th><For each={columns}>{(c) => <th scope="col">{c.name}</th>}</For></tr></thead>
            <tbody>
              <For each={rows}>{(r) => <tr><th scope="row">{r.year}</th><For each={columns}>{(c) => <td>{Math.abs(c.of(r)) < 1 ? "–" : euro(c.of(r))}</td>}</For></tr>}</For>
            </tbody>
          </table>
        </Fold>
      </div>
      <p class="muted small">
        {child
          ? "Nach dem 18. Geburtstag wächst das Depot ohne weitere Einzahlungen weiter."
          : "Verfügbar sind Konten und Depots, nicht Haus, Firma und Rentenverträge. Das Vermögen der Kinder ist nicht enthalten."}
      </p>
    </>
  );
}

function Safety(props: { plan: Plan; who: string; simulation: Simulation; horizon: number; grownIn: number | undefined }) {
  const text = createMemo(() => safetyText(props.plan, props.who, props.simulation, props.grownIn));
  const years = createMemo(() => props.simulation.years.filter((y) => y.year <= props.horizon));
  const end = () => years().at(-1)!;
  return (
    <>
      <p class="soft"><strong>{text().result}</strong> {text().detail}{props.simulation.runs.toLocaleString("de-DE")} zufällige Verläufe, in denen Renditen und Inflation von Jahr zu Jahr schwanken.</p>
      <Chart label={`${text().result} In der Mitte der Fälle sind es Ende ${end().year} ${thousands(end()[50])}, in den unteren 10 von 100 höchstens ${thousands(end()[10])}.`}
        line={years().map((y) => ({ year: y.year, value: y[50] }))}
        bands={[
          { fill: MOST, points: mostOf({ ...props.simulation, years: years() }) },
          { fill: HALF, points: halfOf({ ...props.simulation, years: years() }) },
        ]}
        height={280} />
      <Legend items={[{ mark: "line", name: "Mittlerer Verlauf" }, { mark: "band", name: "50 von 100 Fällen" }, { mark: "band wide", name: "80 von 100 Fällen" }]} />
      <For each={simulationBasis(props.plan)}>{(b) => <p class="small"><strong>{b.title}:</strong> {b.text}</p>}</For>
      <p class="small"><a href="#annahmen/volatility">Alle Werte mit Quelle</a></p>
    </>
  );
}
