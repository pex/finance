import { createMemo, createSignal, flush, For, Show } from "solid-js";
import { categories, type Category, type CategoryId, type Mark, type Origin } from "../categories.ts";
import { downloadPlan } from "../download.ts";
import { day } from "../format.ts";
import { DocumentDialog, EditDialog } from "../input/dialogs.tsx";
import { amountText, before, changedIds, editable, gaps, gapText, restore } from "../input/edit.ts";
import { documentFor } from "../input/documents.ts";
import { SIMPLIFICATIONS } from "../labels.ts";
import type { Plan } from "../../schema.ts";
import type { ViewProps } from "../main.tsx";
import { Chevron } from "../parts.tsx";

const MARKS: Record<Mark, { tag: string; count: (n: number) => string }> = {
  missing: { tag: "Angabe fehlt", count: (n) => (n === 1 ? "1 Angabe fehlt" : `${n} Angaben fehlen`) },
  estimated: { tag: "Geschätzt", count: (n) => `${n} geschätzt` },
  stale: { tag: "Älter als ein Jahr", count: (n) => `${n} älter als ein Jahr` },
};

const ORIGINS: Record<Origin, string | null> = { measured: "Gemessen", assumed: "Angenommen", stated: null };

/** Categories the reader opened. Kept while the page is open, also when switching between persons. */
const [opened, setOpened] = createSignal<readonly CategoryId[]>([]);

/** Brings a group into view, for links such as "#annahmen/salary". Returns false if there is none. */
export function reveal(group: string | undefined): boolean {
  const section = group && document.getElementById(`group-${group}`);
  if (!section) return false;
  section.closest("details")!.open = true;
  section.classList.add("target");
  section.scrollIntoView({ block: "center" });
  section.focus({ preventScroll: true });
  return true;
}

interface Editing {
  edit: (id: string) => void;
  can: (id: string | undefined) => boolean;
  /** Undefined if unchanged, null if the entry is new. */
  before: (id: string | undefined) => string | null | undefined;
  undo: (id: string) => void;
}

function CategoryCard({ category, editing }: { category: Category; editing: Editing }) {
  const { id, title, facts, groups } = category;
  const marks = groups.flatMap((g) => g.lines).flatMap((l) => l.marks);
  const counts = (Object.keys(MARKS) as Mark[]).map((mark) => ({ mark, n: marks.filter((m) => m === mark).length })).filter((x) => x.n > 0);
  return (
    <details class="card category" open={opened().includes(id)}
      onToggle={(e) => { const { open } = e.currentTarget; setOpened((list) => (open === list.includes(id) ? list : open ? [...list, id] : list.filter((x) => x !== id))); }}>
      <summary>
        <span class="category-head">
          <h2 class="strong">{title}</h2>
          <For each={counts}>{({ mark, n }) => <span class={["tag", mark]}>{MARKS[mark].count(n)}</span>}</For>
          <Chevron size={20} strokeWidth={2} />
        </span>
        <span class="facts">
          <For each={facts}>{(f) => <span><span class="muted small">{f.name}</span> <strong>{f.value}</strong></span>}</For>
        </span>
      </summary>
      <div class="category-body">
        <For each={groups}>
          {(g) => (
            <section id={`group-${g.id}`} tabindex={-1}>
              <h3>{g.title}</h3>
              {g.note && <p class="muted small">{g.note}</p>}
              <dl class="lines">
                <For each={g.lines}>
                  {(l) => (
                    <div>
                      <dt>{l.name} <For each={l.marks}>{(m) => <span class={["tag", m]}>{MARKS[m].tag}</span>}</For>{l.origin && ORIGINS[l.origin] && <span class={["tag", l.origin]}>{ORIGINS[l.origin]}</span>}{l.detail && <span class="muted small">{l.detail}</span>}
                        {editing.before(l.id) !== undefined && <span class="changed-line small">{editing.before(l.id) === null ? "Neu" : `Vorher ${editing.before(l.id)}`} <button class="jump" onClick={() => editing.undo(l.id!)} aria-label={`${l.name}: Änderung zurücknehmen`}>Zurücknehmen</button></span>}</dt>
                      <dd>{editing.can(l.id) ? <button class="value-button" id={`value-${l.id}`} onClick={() => editing.edit(l.id!)} aria-label={`${l.name}: ${l.value} ändern`}>{l.value}<Pencil /></button> : l.value}</dd>
                    </div>
                  )}
                </For>
              </dl>
            </section>
          )}
        </For>
      </div>
    </details>
  );
}

const Pencil = () => <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="m2 14 .8-3.4L10.9 2.500a1.400 1.400 0 0 1 2 0l.6.6a1.400 1.400 0 0 1 0 2L5.400 13.200 2 14Z" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linejoin="round" /></svg>;

const FIRST_GAPS = 3;

export function Assumptions({ plan, who, replacePlan, saved, markSaved }: ViewProps) {
  const all = categories(plan, who);
  const allOpen = () => all.every((c) => opened().includes(c.id));
  const changed = createMemo(() => changedIds(plan, saved()));
  const open = gaps(plan, who);
  const [every, setEvery] = createSignal(false);
  const [editing, setEditing] = createSignal<string | null>(null);
  const [reading, setReading] = createSignal<{ start: string | null } | null>(null);
  const done = (next: Plan, id: string) => {
    replacePlan(next);
    flush();
    document.getElementById(`value-${id}`)?.focus({ preventScroll: true });
  };
  const tools: Editing = {
    edit: setEditing,
    can: (id) => id !== undefined && editable(plan, id) !== null,
    before: (id) => (id !== undefined && changed().includes(id) ? before(saved(), id) : undefined),
    undo: (id) => done(restore(plan, saved(), id), id),
  };
  return (
    <>
      <section class="hero assumptions-head">
        <div>
          <h1>Annahmen</h1>
          <Show when={changed().length > 0} fallback={<p class="soft">Stand {day(plan.household.asOf)}. Tipp auf einen Wert, um ihn zu ändern.</p>}>
            <p class="soft">{changed().length === 1 ? "1 Änderung ist" : `${changed().length} Änderungen sind`} noch nicht in deiner Plandatei.</p>
          </Show>
        </div>
        <div class="head-buttons">
          <button class="button" onClick={() => setReading({ start: null })}>Unterlage einlesen</button>
          <Show when={changed().length > 0}><button class="button primary" onClick={() => { downloadPlan(plan, "geaendert"); markSaved(); }}>Plandatei speichern</button></Show>
        </div>
      </section>
      {open.length > 0 && (
        <section class="card open-points" aria-labelledby="open-title">
          <h2 class="strong" id="open-title">Noch geschätzt</h2>
          <p class="muted small">Das Wichtigste zuerst, gerechnet mit 25 % mehr oder weniger.</p>
          <ul>
            <For each={every() ? open : open.slice(0, FIRST_GAPS)}>
              {(g) => (
                <li>
                  <div>
                    <strong>{g.name}</strong> <span>{amountText(g, g.value)}</span>
                    <span class="weight" aria-hidden="true"><i style={{ width: `${Math.max(2, (g.weight / open[0]!.weight) * 100)}%` }} /></span>
                    <span class="muted small">{gapText(g)}</span>
                  </div>
                  {documentFor(g.id)
                    ? <button class="button" onClick={() => setReading({ start: documentFor(g.id)!.id })} aria-label={`${g.name}: Unterlage einlesen`}>Einlesen</button>
                    : <button class="button" onClick={() => setEditing(g.id)} aria-label={`${g.name} eintragen`}>Eintragen</button>}
                </li>
              )}
            </For>
          </ul>
          {open.length > FIRST_GAPS && <button class="jump" onClick={() => setEvery((x) => !x)}>{every() ? "Weniger zeigen" : `Alle ${open.length} zeigen`}</button>}
        </section>
      )}
      <div class="list-head"><h2 class="strong">Alle Werte</h2><button class="jump" onClick={() => setOpened(allOpen() ? [] : all.map((c) => c.id))}>{allOpen() ? "Alle zuklappen" : "Alle aufklappen"}</button></div>
      <div class="categories"><For each={all}>{(c) => <CategoryCard category={c} editing={tools} />}</For></div>
      <section>
        <h2 class="strong">Was die Rechnung vereinfacht</h2>
        <ul class="simple"><For each={SIMPLIFICATIONS}>{(s) => <li>{s}</li>}</For></ul>
      </section>
      <Show when={editing()} keyed>{(id) => <EditDialog plan={plan} who={who} id={id} done={done} close={() => setEditing(null)} read={(start) => { setEditing(null); setReading({ start }); }} />}</Show>
      <Show when={reading()} keyed>{(r) => <DocumentDialog plan={plan} who={who} start={r.start} done={done} close={() => setReading(null)} />}</Show>
    </>
  );
}
