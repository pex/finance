import { createMemo, createSignal, For, Show } from "solid-js";
import type { Simulation } from "../engine/montecarlo.ts";
import { planSchema, type Plan } from "../schema.ts";
import { downloadPlan, today } from "./download.ts";
import { compareWithEarlier, unsuitable } from "./earlier-plan.ts";
import { day, difference, euro, shortDay } from "./format.ts";
import { Fold, Waiting } from "./parts.tsx";
import { parsePlan } from "./plan-file.ts";
import { assess, checkpoints, countedStocks, firstEntryDate, incomplete, parseAmount, usualRange, withSnapshot } from "./progress.ts";
import { baseSimulation } from "./simulation.ts";
import { ChangeTag } from "./status.tsx";

/** Actual totals next to the planned ones, and a form for new ones. */
export function ProgressCard({ plan, who, simulation, earlier, setEarlier, replacePlan }: {
  plan: Plan;
  who: string;
  simulation: () => Simulation;
  earlier: () => Plan | null;
  setEarlier: (plan: Plan | null) => void;
  replacePlan: (plan: Plan) => void;
}) {
  const own = { points: checkpoints(plan, who), incomplete: incomplete(plan, who) };
  /** With an earlier plan, or the reason why it cannot be compared. */
  const comparison = createMemo(() => { const e = earlier(); return e && compareWithEarlier(e, plan, who); });
  const shown = createMemo(() => { const c = comparison(); return typeof c === "string" ? { points: [], incomplete: null } : c ?? own; });
  const latest = () => shown().points.at(-1);
  const verdict = createMemo(() => { const l = latest(); return l && assess(l, null); });
  /** Follows the comparison, so that the usual range comes from the plan that made the forecast. */
  const earlierSimulation = createMemo(() => { const [e, c] = [earlier(), comparison()]; return e && c && typeof c !== "string" && c.points.length > 0 ? baseSimulation(e, c.who) : null; });
  const range = () => {
    const [e, c] = [earlier(), comparison()];
    return e && c && typeof c !== "string" ? usualRange(e, c.who, latest()!, earlierSimulation()!) : usualRange(plan, who, latest()!, simulation());
  };
  const [problem, setProblem] = createSignal<{ title: string; detail?: string } | null>(null);
  const pick = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    const result = parsePlan(await file.text());
    // The same file can be picked again after a correction.
    input.value = "";
    if ("error" in result) return setProblem({ title: `${file.name} lässt sich nicht öffnen.`, detail: result.error });
    const reason = unsuitable(result.plan, plan);
    setProblem(reason ? { title: reason } : null);
    if (!reason) setEarlier(result.plan);
  };
  const start = firstEntryDate(plan);
  let dialog!: HTMLDialogElement;
  let date!: HTMLInputElement;
  let chooser!: HTMLInputElement;
  const open = () => {
    date.value = date.max = today();
    dialog.showModal();
  };
  const stocks = countedStocks(plan, who);
  const others = who === "all" ? plan.positions.filter((p) => (p.kind === "depot" || p.kind === "account") && !stocks.some((s) => s.id === p.id)) : [];

  const check = (input: HTMLInputElement) =>
    input.setCustomValidity(input.value.trim() === "" || parseAmount(input.value) !== null ? "" : "Bitte einen Betrag eingeben, z. B. 12.345,67");
  const save = (e: SubmitEvent) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget as HTMLFormElement);
    const values = [...stocks, ...others].flatMap((p) => { const value = parseAmount(String(data.get(`value-${p.id}`))); return value === null ? [] : [{ position: p.id, value }]; });
    const next = planSchema.parse(withSnapshot(plan, { date: String(data.get("date")), values }));
    dialog.close();
    downloadPlan(next, "stand");
    replacePlan(next);
  };
  const Amount = (props: { id: string; name: string; required: boolean }) => (
    <label>{props.name}
      <input name={`value-${props.id}`} type="text" inputmode="decimal" autocomplete="off" required={props.required} placeholder="Betrag in Euro" onInput={(e) => check(e.currentTarget)} />
    </label>
  );

  return (
    <Fold title="Im Plan?" fact={<Show when={verdict()} fallback={earlier() ? "nicht vergleichbar" : "noch kein Stand"}>{(v) => <ChangeTag change={{ tone: v().tone, text: v().short }} />}</Show>}>
      <div role="status">
        <Show when={earlier()}>{(e) => <p>Verglichen mit dem Plan vom {day(e().household.asOf)}. <button class="jump" onClick={() => { setEarlier(null); chooser.focus(); }}>Vergleich beenden</button></p>}</Show>
        <Show when={typeof comparison() === "string"}><p>{comparison() as string}</p></Show>
      </div>
      <Show when={verdict()}>
        {(v) => <p><strong>{v().headline}</strong> <Waiting on={earlier()} fallback={v().detail} failed={v().detail}>{assess(latest()!, range()).detail}</Waiting></p>}
      </Show>
      <Show when={shown().points.length > 1}>
        <table class="progress-table">
          <thead><tr><th scope="col">Stand</th><th scope="col">Tatsächlich</th><th scope="col">Geplant</th><th scope="col">Unterschied</th></tr></thead>
          <tbody><For each={shown().points.toReversed()}>{(c) => <tr><th scope="row">{shortDay(c.date)}</th><td>{euro(c.actual)}</td><td>{euro(c.planned)}</td><td>{difference(c.actual - c.planned, euro)}</td></tr>}</For></tbody>
        </table>
      </Show>
      <Show when={shown().incomplete}>{(gap) => <p>Der Stand vom {day(gap().date)} zählt {earlier() ? "hier" : "noch"} nicht, es fehlt: {gap().missing.join(", ")}.</p>}</Show>
      <Show when={stocks.length > 0 && today() >= start} fallback={stocks.length > 0 && <p>Der Plan beginnt mit den Werten vom {day(plan.household.asOf)}. Ab dem {day(start)} kannst du hier eintragen, was tatsächlich auf Konten und in Depots liegt.</p>}>
        {!own.points.length && !earlier() && <p>Trag ein, was heute auf Konten und in Depots liegt. Dann siehst du, ob ihr so weit seid wie geplant.</p>}
      </Show>
      <div class="entry">
        {stocks.length > 0 && today() >= start && <button class="button" onClick={open}>Stand eintragen</button>}
        <label class="button">Mit früherem Plan vergleichen
          <input type="file" accept=".json,application/json" class="file" ref={chooser} onChange={(e) => void pick(e.currentTarget)} />
        </label>
      </div>
      <div role="alert">
        <Show when={problem()} keyed>{(p) => <div class="problem"><strong>{p.title}</strong>{p.detail && <pre>{p.detail}</pre>}</div>}</Show>
      </div>
      <Show when={!earlier()}><p class="muted small">Hast du Kontostände und Stichtag im Plan aktualisiert? Dann zeigt die alte Plandatei, ob es so gekommen ist, wie sie es erwartet hat. Hebe alte Dateien deshalb auf.</p></Show>
      <p class="muted small">Beträge in Euro des jeweiligen Tages. Innerhalb eines Jahres verteilt der Plan alles gleichmäßig, auch einmalige Zahlungen. Am genauesten ist der Vergleich zum Jahresende.</p>
      <dialog ref={dialog} aria-labelledby="entry-title">
        <form onSubmit={save}>
          <h2 class="strong" id="entry-title">Stand eintragen</h2>
          <label>Datum
            <input name="date" type="date" required min={start} ref={date} />
          </label>
          <For each={stocks}>{(p) => <Amount id={p.id} name={p.name} required />}</For>
          <For each={others}>{(p) => <Amount id={p.id} name={`${p.name} (freiwillig)`} required={false} />}</For>
          <p class="soft small">Lädt eine neue Plandatei mit diesem Stand herunter. Frühere Stände und der Plan bleiben unverändert.</p>
          <div class="actions">
            <button type="button" class="button" onClick={() => dialog.close()}>Abbrechen</button>
            <button class="button primary">Speichern</button>
          </div>
        </form>
      </dialog>
    </Fold>
  );
}
