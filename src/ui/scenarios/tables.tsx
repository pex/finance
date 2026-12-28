import { For, Show } from "solid-js";
import type { Simulation } from "../../engine/montecarlo.ts";
import type { Plan } from "../../schema.ts";
import { compareYear } from "../cards.ts";
import { euro, thousands } from "../format.ts";
import * as M from "../model.ts";
import { SimulationFailed, Waiting } from "../parts.tsx";
import { StatusTag } from "../status.tsx";
import { earliestText, laterText, leanestText, reachPhrase, reachText } from "../wording.ts";
import { hasRule, type Outcome } from "./compare.ts";
import type { VariantSimulation } from "./variant-simulation.ts";

const Head = () => (
  <thead><tr><th scope="col">In heutigen Euro</th><th scope="col" class="base">Basisplan</th><th scope="col" class="variant">Variante</th></tr></thead>
);

/** What differs from the plan stands out, the rest steps back. */
const Line = (props: { name: string; detail?: string; base: string; variant: string; difference?: string | null; status?: [M.Status, M.Status] }) => (
  <tr class={{ same: props.base === props.variant }}>
    <th scope="row">{props.name}{props.detail && <span class="muted small">{props.detail}</span>}</th>
    <td>{props.status ? <StatusTag status={props.status[0]} /> : props.base}</td>
    <td>{props.status ? <StatusTag status={props.status[1]} /> : props.variant}{props.difference && <span class="difference">{props.difference}</span>}</td>
  </tr>
);

/** The selected year. One of the plans may have ended before. */
export const YearTable = (props: { plan: Plan; who: string; title: string; base: M.Row | undefined; variant: M.Row | undefined }) => (
  <section class="card compare">
    <h2 class="strong">{props.title}</h2>
    <Show when={props.base && props.variant} fallback={<p>{props.base ? "Die Variante" : "Der Basisplan"} endet vorher.</p>}>
      <table>
        <Head />
        <tbody>
          <For each={compareYear(props.plan, props.who, props.base!, props.variant!)}>
            {(x) => <Line name={x.name} detail={x.detail} base={x.base} variant={x.variant} difference={x.difference} />}
          </For>
        </tbody>
      </table>
    </Show>
  </section>
);

const money = (n: number | null, f = euro) => (n === null ? "–" : f(n));
const safetyText = (s: Simulation) => `${M.outOf100(s)} von 100`;
const leanText = (s: Simulation) => (s.leanest ? `${Math.round(s.leanest.median * 100)} %` : "–");

export function PlanTable(props: { who: string; same: boolean; base: Outcome; variant: Outcome; simulation: VariantSimulation }) {
  const { who, base, simulation } = props;
  const { plan } = base;
  const child = M.isChild(plan, who);
  const variant = () => props.variant.plan;
  const m = () => props.variant.metrics;
  const explanation = () =>
    child ? "In heutigen Euro."
    : `${props.same ? "" : `${laterText(m())} `}Im Basisplan reicht es${reachPhrase(plan, who, base.metrics)}. ${props.same ? laterText(base.metrics) : ""}`.trim();
  /** Shows "…" after every change until the new result is there. */
  const LaterLine = (line: { name: string; detail?: string; read: () => [base: string, variant: string] }) => (
    <Waiting on={variant()} fallback={<Line name={line.name} detail={line.detail} base="…" variant="…" />} failed={<Line name={line.name} detail={line.detail} base="–" variant="–" />}>
      <Line name={line.name} detail={line.detail} base={line.read()[0]} variant={line.read()[1]} />
    </Waiting>
  );
  return (
    <section class="card compare">
      <h2 class="strong">Der ganze Plan</h2>
      <p class="soft">{explanation()}</p>
      <table>
        <Head />
        <tbody>
          <Show when={!child} fallback={<Line name="Depot mit 18" base={thousands(M.childAt18(plan, who)?.value ?? 0)} variant={thousands(M.childAt18(variant(), who)?.value ?? 0)} />}>
            <Line name="Vermögen bei Rentenbeginn" base={money(base.metrics.assetsAtRetirement, thousands)} variant={money(m().assetsAtRetirement, thousands)} />
            <Line name="Monatlich aus Erspartem" detail="im ersten vollen Rentenjahr" base={money(M.fromSavings(base.metrics))} variant={money(M.fromSavings(m()))} />
            <Line name="Trägt es durch die Rente?" base={M.statusOf(base.metrics)} variant={M.statusOf(m())} status={[M.statusOf(base.metrics), M.statusOf(m())]} />
            <Line name="Das Ersparte reicht" base={reachText(plan, who, base.metrics)} variant={reachText(variant(), who, m())} />
            <Line name="Gedeckte Ausgaben" detail="im knappsten Rentenjahr" base={leanestText(base.metrics)} variant={leanestText(m())} />
            <For each={M.adultsOf(plan).filter((a) => who === "all" || a.id === who)}>
              {(a) => <LaterLine name={`Rente ${a.name} frühestens`} read={() => [earliestText(plan, a), simulation.earliest().get(a.id)!]} />}
            </For>
            <LaterLine name="Reicht in der Simulation" read={() => [safetyText(simulation.ofPlan()), safetyText(simulation.ofVariant())]} />
            <Show when={hasRule(plan, variant())}>
              <LaterLine name="Gedeckte Ausgaben" detail="im knappsten Jahr der Simulation, mittlerer Fall" read={() => [leanText(simulation.ofPlan()), leanText(simulation.ofVariant())]} />
            </Show>
          </Show>
        </tbody>
      </table>
      <Waiting fallback="" failed={<SimulationFailed retry={simulation.retry} />} on={variant()}>{simulation.ofVariant() && simulation.ofPlan() && ""}</Waiting>
    </section>
  );
}
