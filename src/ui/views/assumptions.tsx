import { createSignal, For } from "solid-js";
import { categories, type Category, type CategoryId, type Mark, type Origin } from "../categories.ts";
import { day } from "../format.ts";
import { SIMPLIFICATIONS } from "../labels.ts";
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

function CategoryCard({ category }: { category: Category }) {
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
                      <dt>{l.name} <For each={l.marks}>{(m) => <span class={["tag", m]}>{MARKS[m].tag}</span>}</For>{l.origin && ORIGINS[l.origin] && <span class={["tag", l.origin]}>{ORIGINS[l.origin]}</span>}{l.detail && <span class="muted small">{l.detail}</span>}</dt>
                      <dd>{l.value}</dd>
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

export function Assumptions({ plan, who }: ViewProps) {
  const all = categories(plan, who);
  const allOpen = () => all.every((c) => opened().includes(c.id));
  return (
    <>
      <section class="hero last-tab assumptions-head">
        <div><h1>Annahmen</h1><p class="soft">Stand {day(plan.household.asOf)}. Die Werte stehen in der Plandatei und werden dort geändert.</p></div>
        <button class="button" onClick={() => setOpened(allOpen() ? [] : all.map((c) => c.id))}>{allOpen() ? "Alle zuklappen" : "Alle aufklappen"}</button>
      </section>
      <div class="categories"><For each={all}>{(c) => <CategoryCard category={c} />}</For></div>
      <section>
        <h2 class="strong">Was die Rechnung vereinfacht</h2>
        <ul class="simple"><For each={SIMPLIFICATIONS}>{(s) => <li>{s}</li>}</For></ul>
      </section>
    </>
  );
}
