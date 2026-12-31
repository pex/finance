import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { Plan } from "../../schema.ts";
import { parseAmount } from "../progress.ts";
import { euro } from "../format.ts";
import { DOCUMENTS, type Document, type Found } from "./documents.ts";
import { editable, effectText, reach, withFields, withValue } from "./edit.ts";

interface Props {
  plan: Plan;
  who: string;
  done: (plan: Plan, id: string) => void;
  close: () => void;
}

const Actions = (props: { close: () => void; label: string; disabled?: boolean }) => (
  <div class="actions">
    <button type="button" class="button" onClick={() => props.close()}>Abbrechen</button>
    <button class="button primary" disabled={props.disabled === true}>{props.label}</button>
  </div>
);

/** Opens as soon as it is there and tells its owner when it closes. */
const Modal = (props: { title: string; wide?: boolean; close: () => void; children: unknown }) => {
  let dialog!: HTMLDialogElement;
  onSettled(() => dialog.showModal());
  return <dialog ref={dialog} class={{ wide: props.wide === true }} aria-label={props.title} onClose={() => props.close()}>{props.children as never}</dialog>;
};

/** One value of the plan, with its effect before it is saved. */
export function EditDialog(props: Props & { id: string; read: (doc: string) => void }) {
  const { plan, who, id } = props;
  const e = editable(plan, id)!;
  const doc = DOCUMENTS.find((d) => d.entry === id);
  const shown = e.kind === "percent" ? e.value * 100 : e.value;
  const [text, setText] = createSignal(shown.toLocaleString("de-DE", { maximumFractionDigits: 2 }));
  const [estimated, setEstimated] = createSignal(false);
  const now = reach(plan, who);
  const value = createMemo(() => {
    const n = parseAmount(text());
    if (n === null) return null;
    if (e.kind === "years") return Number.isInteger(n) && n >= 50 && n <= 75 ? n : null;
    if (e.kind === "percent") return Math.abs(n) <= 20 ? n / 100 : null;
    return n >= 0 ? n : null;
  });
  const next = createMemo(() => { const v = value(); return v === null ? null : withValue(plan, e, v, estimated()); });
  const canEstimate = e.kind === "euro";
  return (
    <Modal title={e.name} close={props.close}>
      <form onSubmit={(ev) => { ev.preventDefault(); const n = next(); if (n) props.done(n, id); }}>
        <h2 class="strong">{e.name}</h2>
        <label>{e.unit}
          <input type="text" inputmode="decimal" autocomplete="off" value={text()} onInput={(ev) => setText(ev.currentTarget.value)} onFocus={(ev) => ev.currentTarget.select()} />
        </label>
        {canEstimate && <label class="check"><input type="checkbox" checked={estimated()} onChange={(ev) => setEstimated(ev.currentTarget.checked)} />Nur geschätzt</label>}
        <p class="effect" aria-live="polite">{next() ? effectText(now, reach(next()!, who)) : e.kind === "years" ? "Bitte ein Alter von 50 bis 75." : "Bitte eine Zahl eingeben."}</p>
        <Actions close={props.close} label="Übernehmen" disabled={next() === null} />
        {doc && <button type="button" class="jump" onClick={() => props.read(doc.id)}>Lieber {doc.name} einlesen</button>}
      </form>
    </Modal>
  );
}

const PAPER = [62, 90, 74, 100, 60, 84];

/** Draft: reading is only played. The values are checked next to the place where they were found. */
export function DocumentDialog(props: Props & { start: string | null }) {
  const { plan, who } = props;
  const [doc, setDoc] = createSignal<Document | null>(null);
  const [busy, setBusy] = createSignal(false);
  const open = (d: Document) => {
    setDoc(d);
    setBusy(true);
    setTimeout(() => setBusy(false), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1200);
  };
  onSettled(() => { const d = DOCUMENTS.find((x) => x.id === props.start); if (d) open(d); });
  return (
    <Modal title="Unterlage einlesen" wide close={props.close}>
      <Show when={doc()} keyed fallback={
        <>
          <h2 class="strong">Unterlage einlesen</h2>
          <p class="soft">Hier würdest du ein PDF oder Foto wählen. Im Entwurf gibt es vier erfundene Unterlagen.</p>
          <div class="papers">
            <For each={DOCUMENTS}>{(d) => (
              <button class="paper" onClick={() => open(d)}>
                <span class="paper-sheet" aria-hidden="true"><For each={PAPER}>{(w) => <i style={{ width: `${w}%` }} />}</For></span>
                <strong>{d.name}</strong><span>{d.about}</span>
              </button>
            )}</For>
          </div>
          <button class="button" onClick={() => props.close()}>Abbrechen</button>
        </>
      }>
        {(d) => <Review doc={d} busy={busy()} plan={plan} who={who} done={props.done} close={props.close} />}
      </Show>
    </Modal>
  );
}

function Review(props: Props & { doc: Document; busy: boolean }) {
  const { doc, plan, who } = props;
  const [at, setAt] = createSignal(doc.found[0]!.key);
  const [chosen, setChosen] = createSignal<number | null>(null);
  const now = reach(plan, who);
  const valueOf = (f: Found) => (f.options ? chosen() : f.value!);
  const next = createMemo(() => {
    if (doc.found.some((f) => valueOf(f) === null)) return null;
    return withFields(plan, doc.entry, Object.fromEntries(doc.found.map((f) => [f.field, valueOf(f)])), false);
  });
  const Text = (p: { text: string }) => (
    <For each={p.text.split(/(\{[^}]*\})/)}>{(part) => {
      const m = part.match(/^\{(\w+)\|(.*)\}$/);
      return m ? <mark class={{ on: !props.busy && at() === m[1], off: props.busy }}>{m[2]}</mark> : part;
    }}</For>
  );
  return (
    <form onSubmit={(e) => { e.preventDefault(); const n = next(); if (n) props.done(n, doc.entry); }}>
      <h2 class="strong">{doc.name} {doc.about}</h2>
      <div class="review">
        <div class={["page", { busy: props.busy }]}>
          <p class="page-from"><span>{doc.from}</span><span>{doc.date}</span></p>
          <For each={doc.lines}>{(l) => (Array.isArray(l) ? <p class="page-line"><span>{l[0]}</span><b><Text text={l[1]} /></b></p> : <p>{l}</p>)}</For>
        </div>
        <Show when={!props.busy} fallback={<p class="soft" role="status">Wird gelesen …</p>}>
          <ul class="found">
            <For each={doc.found}>{(f) => (
              <li class={{ on: at() === f.key }}>
                <button type="button" onClick={() => setAt(f.key)}><span>{f.label}</span><strong>{valueOf(f) === null ? "?" : f.text ?? euro(valueOf(f) as number)}</strong></button>
                {f.why && at() === f.key && <p class="small soft">{f.why}</p>}
                {f.options && <><p>{f.ask}</p><div class="answers"><For each={f.options}>{(o) => <button type="button" aria-pressed={chosen() === o.value ? "true" : "false"} onClick={() => setChosen(o.value)}>{o.text}<small>{o.note}</small></button>}</For></div></>}
              </li>
            )}</For>
          </ul>
        </Show>
      </div>
      <Show when={!props.busy}><p class="effect" aria-live="polite">{next() ? effectText(now, reach(next()!, who)) : "Eine Frage ist noch offen."}</p></Show>
      <Actions close={props.close} label="Stimmt" disabled={props.busy || next() === null} />
    </form>
  );
}
