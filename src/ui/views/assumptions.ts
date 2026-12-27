import type { Context } from "../main.ts";
import { categories, type Category, type CategoryId, type Line, type Mark } from "../categories.ts";
import { h, svg } from "../dom.ts";
import { day } from "../format.ts";
import { SIMPLIFICATIONS } from "../labels.ts";

const MARKS: Record<Mark, { tag: string; count: (n: number) => string }> = {
  missing: { tag: "Angabe fehlt", count: (n) => (n === 1 ? "1 Angabe fehlt" : `${n} Angaben fehlen`) },
  estimated: { tag: "Geschätzt", count: (n) => `${n} geschätzt` },
  stale: { tag: "Älter als ein Jahr", count: (n) => `${n} älter als ein Jahr` },
};

/** Categories the reader opened. Kept while the page is open, also when switching between persons. */
const opened = new Set<CategoryId>();

let target: string | null = null;

/** Opens the assumptions at one group, for links from other views. */
export function openAssumptions(group: string): void {
  target = group;
  location.hash = "#annahmen";
}

/** Brings the group asked for into view. Returns false if there is none. */
export function revealTarget(): boolean {
  const section = target && document.getElementById(`group-${target}`);
  target = null;
  if (!section) return false;
  section.classList.add("target");
  section.scrollIntoView({ block: "center" });
  section.focus({ preventScroll: true });
  return true;
}

const tag = (mark: Mark, text: string) => h("span", { class: `tag ${mark}` }, text);

const row = (l: Line) =>
  h("div", {},
    h("dt", {}, l.name, " ", ...l.marks.map((m) => tag(m, MARKS[m].tag)), l.detail && h("span", { class: "muted small" }, l.detail)),
    h("dd", {}, l.value));

function categoryCard(c: Category): HTMLDetailsElement {
  const lines = c.groups.flatMap((g) => g.lines);
  const counts = (Object.keys(MARKS) as Mark[]).map((mark) => ({ mark, n: lines.filter((l) => l.marks.includes(mark)).length })).filter((x) => x.n > 0);
  return h(
    "details",
    {
      class: "card category",
      open: opened.has(c.id),
      ontoggle: (e: Event) => { if ((e.target as HTMLDetailsElement).open) opened.add(c.id); else opened.delete(c.id); },
    },
    h("summary", {},
      h("span", { class: "category-head" },
        h("h2", { class: "strong" }, c.title),
        ...counts.map(({ mark, n }) => tag(mark, MARKS[mark].count(n))),
        svg("svg", { "aria-hidden": "true", width: 20, height: 20, viewBox: "0 0 16 16" },
          svg("path", { d: "M3.5 6L8 10.5L12.5 6", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }))),
      h("span", { class: "facts" }, ...c.facts.map((f) => h("span", {}, h("span", { class: "muted small" }, f.name), " ", h("strong", {}, f.value))))),
    h("div", { class: "category-body" }, ...c.groups.map((g) => h("section", { id: `group-${g.id}`, tabindex: -1 }, h("h3", {}, g.title), h("dl", { class: "lines" }, ...g.lines.map(row))))),
  );
}

export function assumptionsView({ plan, who }: Context): Node[] {
  const all = categories(plan, who);
  const wanted = all.find((c) => c.groups.some((g) => g.id === target));
  if (wanted) opened.add(wanted.id);
  const cards = all.map(categoryCard);
  const toggleAll = h("button", {
    class: "button",
    onclick: () => {
      const open = cards.some((c) => !c.open);
      for (const c of cards) c.open = open;
    },
  });
  const label = () => (toggleAll.textContent = cards.some((c) => !c.open) ? "Alle aufklappen" : "Alle zuklappen");
  for (const c of cards) c.addEventListener("toggle", label);
  label();
  return [
    h("section", { class: "hero last-tab assumptions-head" },
      h("div", {}, h("h1", {}, "Annahmen"), h("p", { class: "soft" }, `Stand ${day(plan.household.asOf)}. Die Werte stehen in der Plandatei und werden dort geändert.`)),
      toggleAll),
    h("div", { class: "categories" }, ...cards),
    h("section", {}, h("h2", { class: "strong" }, "Was die Rechnung vereinfacht"), h("ul", { class: "simple" }, ...SIMPLIFICATIONS.map((s) => h("li", {}, s)))),
  ];
}
