import { createMemo, createSignal, For, Show } from "solid-js";
import type { Plan } from "../../schema.ts";
import type { Simulation } from "../../engine/montecarlo.ts";
import { ageAtYearEnd } from "../../engine/time.ts";
import { childCards, monthCard, wealthCard, type CardData } from "../cards.ts";
import { Chart } from "../chart.tsx";
import { moneyFlows } from "../flows.ts";
import { day, euro, pct, thousands } from "../format.ts";
import type { ViewProps } from "../main.tsx";
import * as M from "../model.ts";
import { Legend, SimulationFailed, Waiting } from "../parts.tsx";
import { Sankey } from "../sankey.tsx";
import { baseSimulation } from "../simulation.ts";
import { StatusLine } from "../status.tsx";

const BAND = 0.015;
const FACES = ["#FFFFFF", "#FFD98A", "#FFC3AB", "#C6E8D3", "#D9D2F5"];

/** The parts are keyed by name, so their bars glide to the new size when the year changes. */
const Card = (props: { data: CardData }) => {
  const shown = createMemo(() => props.data.parts.filter((p) => Math.abs(p.value) >= 1));
  const bar = () => shown().filter((p) => p.value > 0);
  const total = () => bar().reduce((s, p) => s + p.value, 0);
  return (
    <section class="card">
      <h2>{props.data.title}</h2>
      <div class="big">{props.data.amount}{props.data.unit && <> <span class="unit">{props.data.unit}</span></>}</div>
      <Show when={!props.data.separate && shown().length > 1}>
        <div class="bar" aria-hidden="true"><For each={bar()} keyed={(p) => p.name}>{(p) => <div style={{ width: `${(p().value / total()) * 100}%`, background: p().color }} />}</For></div>
      </Show>
      <dl><For each={shown()} keyed={(p) => p.name}>{(p) => <div><span class="swatch" style={{ background: p().color }} aria-hidden="true" /><dt>{p().name}</dt><dd>{props.data.format(p().value)}</dd></div>}</For></dl>
      <For each={props.data.notes}>{(n) => <p class="muted small">{n}</p>}</For>
    </section>
  );
};

const Face = (props: { name: string; age: number; color: string }) => (
  <li>
    <svg aria-hidden="true" width={props.age < 18 ? 38 : 48} height={props.age < 18 ? 38 : 48} viewBox="0 0 48 48">
      <circle cx="24" cy="24" r="24" fill={props.color} />
      <circle cx="17" cy="21" r="2.6" fill="#17263A" />
      <circle cx="31" cy="21" r="2.6" fill="#17263A" />
      <path d="M15 29C18 35.5 30 35.5 33 29" fill="none" stroke="#17263A" stroke-width="2.6" stroke-linecap="round" />
    </svg>
    <span>{props.name}<br /><strong>{props.age}</strong></span>
  </li>
);

export function Overview({ plan, who, setWho }: ViewProps) {
  const child = M.isChild(plan, who);
  const view = M.viewOf(who);
  // For children the curve ends at 30, it says nothing useful after that.
  const horizon = child ? Number(plan.persons.find((p) => p.id === who)!.birthMonth.slice(0, 4)) + 30 : Infinity;
  const rows = M.project(plan, view).filter((r, i) => i === 0 || r.year <= horizon);
  const first = rows[0]!.year;
  const last = rows.at(-1)!.year;
  const lowPlan = M.withEquityReturn(plan, -BAND);
  const low = M.project(lowPlan, view);
  const high = M.project(M.withEquityReturn(plan, BAND), view);
  const value = (r: M.Row) => M.curveValue(r, child);
  const result = M.metrics(plan, view);
  const equity = plan.assumptions.find((a) => a.id === "return-equity")!.value;
  const adults = M.adultsOf(plan).filter((p) => who === "all" || p.id === who);
  const persons = plan.persons.filter((p) => who === "all" || p.id === who);
  const grown = child ? M.childAt18(plan, who) : null;
  /** Raised to run a failed simulation again. */
  const [attempt, setAttempt] = createSignal(0);
  const simulation = createMemo(() => (attempt(), baseSimulation(plan, who)));

  // --- The selected year ---------------------------------------------------------------
  const start = child ? grown?.year ?? first : Math.min(last, Math.max(first, result.retirementYear ?? first));
  const [selected, setSelected] = createSignal<{ year: number; jump?: string }>({ year: start });
  const year = () => selected().year;
  const row = createMemo(() => rows.find((r) => r.year === year())!);
  const YearSlider = () => (
    <input type="range" class="years" min={first} max={last} step="1" aria-label="Jahr wählen" value={year()} aria-valuetext={`${year()}, ${thousands(value(row()))}`}
      onInput={(e) => setSelected({ year: Number(e.currentTarget.value) })} />
  );

  // --- Curve -----------------------------------------------------------------------------
  const events = [...M.curveEvents(plan, who, last), ...(child ? [] : M.statusEvents(result))];
  const line = rows.map((r) => ({ year: r.year, value: value(r) }));
  const bands = [{ fill: "#A9CDEE", points: rows.map((r, i) => ({ year: r.year, low: value(low[i]!), high: value(high[i]!) })) }];
  const stock = child ? "Depot" : "Verfügbares Vermögen";
  const jumps = M.milestones(plan, who, last);
  // Several stages can share a year, only one is highlighted.
  const current = createMemo(() => jumps.find((j) => j.year === year() && j.name === selected().jump) ?? jumps.find((j) => j.year === year()));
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
    const together = M.togetherText(plan, who, result);
    return (
      <>
        <h1>{M.reachSentence(plan, who, result)}</h1>
        <p class="soft">{M.reachDetail(plan, who, result, rows)}</p>
        {together && <button class="jump" onClick={() => setWho("all")}>{together}</button>}
        <StatusLine plan={plan} who={who} metrics={result} />
        <p class="soft small">
          Bei {pct(equity - BAND)} statt {pct(equity)} Aktienrendite reicht es{M.reachPhrase(plan, who, M.metrics(lowPlan, view))}.
          <Waiting fallback="" failed=""> In {M.outOf100(simulation())} von 100 Simulationen reicht es bis zum Ende.</Waiting> In heutigen Euro.
        </p>
      </>
    );
  };

  // --- Money flows -------------------------------------------------------------------------
  const flowText = () => {
    const drawn = (row().withdrawals + row().withdrawalTax) / 12;
    return [
      "Im Monat, in heutigen Euro.",
      drawn >= 1 && `${euro(drawn)} davon kommen aus dem Vermögen.`,
      row().shortfall >= 12 && `${euro(row().shortfall / 12)} fehlen.`,
      "Ein Klick auf einen Posten zeigt die Annahmen dahinter.",
    ].filter(Boolean).join(" ");
  };

  // --- Below the curve -----------------------------------------------------------------------
  const deviation = who === "all" ? M.planDeviation(plan) : null;
  const stale = plan.assumptions.filter((a) => M.isStale(a.asOf)).length;
  const inheritance = who === "all" ? M.inheritanceNote(plan, rows) : null;
  const columns: { name: string; of: (r: M.Row) => number }[] = child
    ? [{ name: "Depot", of: value }]
    : [{ name: "Einnahmen", of: M.incomeOf }, { name: "Entnahme", of: (r) => r.withdrawals }, { name: "Verfügbar", of: value }];

  return (
    <>
      <section class="hero first-tab" aria-label="Vermögen über die Zeit">
        <Introduction />
        <div class="hero-row">
          <div>
            <div class="soft">{stock} Ende {year()}</div>
            <div class="amount">{thousands(value(row()))}</div>
            <div class="happening">{events.filter((e) => e.year === year()).map((e) => e.name).join(", ")}</div>
          </div>
          <ul class="family" aria-label="Alter in diesem Jahr">
            <For each={alive()} keyed={(x) => x.p.id}>{(x) => <Face name={x().p.name} age={x().age} color={FACES[plan.persons.indexOf(x().p) % FACES.length]!} />}</For>
          </ul>
        </div>
        <Chart label={`${stock} von ${thousands(line[0]!.value)} Ende ${first} bis ${thousands(line.at(-1)!.value)} Ende ${last}`}
          line={line} bands={bands} events={events} marker={{ year: year(), value: value(row()) }} height={310} />
        <div class="slider-row"><YearSlider /></div>
        <div class="hero-foot">
          <div class="jumps" role="group" aria-label="Zu einem Jahr springen">
            <span class="muted" aria-hidden="true">Springen zu</span>
            <For each={jumps}>{(j) => <button class="jump" aria-current={j === current() ? "true" : undefined} onClick={() => setSelected({ year: j.year, jump: j.name })}>{j.name}</button>}</For>
          </div>
          <Legend items={[{ mark: "line", name: `Basisplan, Aktien ${pct(equity)}` }, { mark: "band", name: `${pct(equity - BAND)} bis ${pct(equity + BAND)}` }]} />
        </div>
      </section>

      <div class="cards">
        <For each={child ? childCards(plan, who, row()) : [wealthCard(plan, who, row()), monthCard(plan, who, row(), year() >= (result.retirementYear ?? Infinity))]} keyed={false}>
          {(data) => <Card data={data()} />}
        </For>
        <Show when={!child}>
          <section class="card">
            <h2>Frühester Rentenbeginn</h2>
            <For each={adults}>
              {(p) => (
                <>
                  {adults.length > 1 && <div class="soft">{p.name}</div>}
                  <div class="big tight">{M.earliestText(plan, p)}</div>
                  <div class="muted">Geplant {M.retirementText(p)}</div>
                </>
              )}
            </For>
            <p class="muted small">So früh, dass das Ersparte des Haushalts bis zum Ende reicht. Die andere Person bleibt beim Plan.</p>
            <a href="#szenarien">Szenarien vergleichen</a>
          </section>
        </Show>
      </div>

      <Show when={!child}>
        <section class="card flows">
          <h2 class="strong">Wohin fließt das Geld {year()}?</h2>
          <p class="soft">{flowText()}</p>
          <div class="jumps" role="group" aria-label="Jahr wählen">
            <button class="jump" onClick={() => setSelected({ year: first })}>Heute</button>
            {result.retirementYear !== null && result.retirementYear > first && <button class="jump" onClick={() => setSelected({ year: result.retirementYear! })}>Im Ruhestand</button>}
          </div>
          <YearSlider />
          <Sankey flows={moneyFlows(row(), plan.household.surplusTo)} />
        </section>
      </Show>

      <section class="card safety" aria-live="polite">
        <Waiting
          fallback={<><SafetyTitle child={child} /><p class="muted">Rechnet zufällige Verläufe durch …</p></>}
          on={attempt()}
          failed={<><SafetyTitle child={child} /><SimulationFailed retry={() => setAttempt((n) => n + 1)} /></>}>
          <Safety plan={plan} who={who} simulation={simulation()} horizon={horizon} grownIn={grown?.year} />
        </Waiting>
      </section>

      {inheritance && <p class="note blue">{inheritance}</p>}
      <Show when={who === "all" || stale > 0}>
        <section class="status" aria-label="Stand des Plans">
          {who === "all" && (
            <div class="note blue">
              {deviation
                ? <><strong>{euro(Math.abs(deviation.actual - deviation.planned))} {deviation.actual >= deviation.planned ? "über" : "unter"} dem Plan</strong><br />{euro(deviation.actual)} am {day(deviation.date)}, geplant waren {euro(deviation.planned)}.</>
                : <><strong>Stand {day(plan.household.asOf)}</strong><br />Ob ihr im Plan liegt, zeigt sich mit dem nächsten vollständigen Stand der Konten und Depots.</>}
            </div>
          )}
          {stale > 0 && (
            <div class="note yellow">
              <strong>{stale === 1 ? "Eine Annahme ist älter als ein Jahr" : `${stale} Annahmen sind älter als ein Jahr`}</strong><br /><a href="#annahmen">Annahmen prüfen</a>
            </div>
          )}
        </section>
      </Show>
      <details class="card years-table">
        <summary>Jahr für Jahr</summary>
        <table>
          <thead><tr><th scope="col">Jahr</th><For each={columns}>{(c) => <th scope="col">{c.name}</th>}</For></tr></thead>
          <tbody>
            <For each={rows}>{(r) => <tr><th scope="row">{r.year}</th><For each={columns}>{(c) => <td>{Math.abs(c.of(r)) < 1 ? "–" : euro(c.of(r))}</td>}</For></tr>}</For>
          </tbody>
        </table>
      </details>
      <p class="muted small">
        Alle Beträge in heutigen Euro. {child
          ? "Nach dem 18. Geburtstag wächst das Depot ohne weitere Einzahlungen weiter."
          : "Verfügbar sind Konten und Depots, nicht Haus, Firma und Rentenverträge. Das Vermögen der Kinder ist nicht enthalten."}
      </p>
    </>
  );
}

const SafetyTitle = (props: { child: boolean }) => <h2 class="strong">{props.child ? "Wie sehr kann das schwanken?" : "Wie sicher ist der Plan?"}</h2>;

function Safety(props: { plan: Plan; who: string; simulation: Simulation; horizon: number; grownIn: number | undefined }) {
  const text = createMemo(() => M.safetyText(props.plan, props.who, props.simulation, props.grownIn));
  const years = createMemo(() => props.simulation.years.filter((y) => y.year <= props.horizon));
  const end = () => years().at(-1)!;
  return (
    <>
      <h2 class="strong">{text().title}</h2>
      <p class="soft">{text().detail}{props.simulation.runs.toLocaleString("de-DE")} zufällige Verläufe, in denen Renditen und Inflation von Jahr zu Jahr schwanken.</p>
      <Chart label={`${text().title} In der Mitte der Fälle sind es Ende ${end().year} ${thousands(end()[50])}, in den unteren 10 von 100 höchstens ${thousands(end()[10])}.`}
        line={years().map((y) => ({ year: y.year, value: y[50] }))}
        bands={[
          { fill: "#D3E6F9", points: years().map((y) => ({ year: y.year, low: y[10], high: y[90] })) },
          { fill: "#A9CDEE", points: years().map((y) => ({ year: y.year, low: y[25], high: y[75] })) },
        ]}
        height={280} />
      <Legend items={[{ mark: "line", name: "Mittlerer Verlauf" }, { mark: "band", name: "50 von 100 Fällen" }, { mark: "band wide", name: "80 von 100 Fällen" }]} />
    </>
  );
}
