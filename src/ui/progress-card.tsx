import { For, Show } from "solid-js";
import type { Simulation } from "../engine/montecarlo.ts";
import { planSchema, type Plan } from "../schema.ts";
import { downloadPlan, today } from "./download.ts";
import { day, difference, euro, shortDay } from "./format.ts";
import { Fold, Waiting } from "./parts.tsx";
import { assess, checkpoints, countedStocks, firstEntryDate, incomplete, parseAmount, usualRange, withSnapshot } from "./progress.ts";
import { ChangeTag } from "./status.tsx";

/** Actual totals next to the planned ones, and a form for new ones. */
export function ProgressCard({ plan, who, simulation, replacePlan }: { plan: Plan; who: string; simulation: () => Simulation; replacePlan: (plan: Plan) => void }) {
  const points = checkpoints(plan, who);
  const latest = points.at(-1);
  const gaps = incomplete(plan, who);
  const start = firstEntryDate(plan);
  const verdict = latest && assess(latest, null);
  let dialog!: HTMLDialogElement;
  let date!: HTMLInputElement;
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
    <Fold title="Im Plan?" fact={verdict ? <ChangeTag change={{ tone: verdict.tone, text: verdict.short }} /> : "noch kein Stand"}>
      {latest && verdict && (
        <>
          <p><strong>{verdict.headline}</strong> <Waiting fallback={verdict.detail} failed={verdict.detail}>{assess(latest, usualRange(plan, who, latest, simulation())).detail}</Waiting></p>
          {points.length > 1 && (
            <table class="progress-table">
              <thead><tr><th scope="col">Stand</th><th scope="col">Tatsächlich</th><th scope="col">Geplant</th><th scope="col">Unterschied</th></tr></thead>
              <tbody><For each={points.toReversed()}>{(c) => <tr><th scope="row">{shortDay(c.date)}</th><td>{euro(c.actual)}</td><td>{euro(c.planned)}</td><td>{difference(c.actual - c.planned, euro)}</td></tr>}</For></tbody>
            </table>
          )}
        </>
      )}
      {gaps && <p>Der Stand vom {day(gaps.date)} zählt noch nicht, es fehlt: {gaps.missing.join(", ")}.</p>}
      <Show when={stocks.length > 0 && today() >= start} fallback={stocks.length > 0 && <p>Der Plan beginnt mit den Werten vom {day(plan.household.asOf)}. Ab dem {day(start)} kannst du hier eintragen, was tatsächlich auf Konten und in Depots liegt.</p>}>
        {!latest && <p>Trag ein, was heute auf Konten und in Depots liegt. Dann siehst du, ob ihr so weit seid wie geplant.</p>}
        <button class="button entry" onClick={open}>Stand eintragen</button>
      </Show>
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
