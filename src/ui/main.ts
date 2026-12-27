import "@fontsource-variable/dm-sans/standard.css";
import "./style.css";
import type { Plan } from "../schema.ts";
import { h, svg } from "./dom.ts";
import { assumptionsView, revealTarget } from "./views/assumptions.ts";
import { overviewView } from "./views/overview.ts";
import { scenariosView } from "./views/scenarios.ts";
import { startView } from "./views/start.ts";

const TABS = [
  { hash: "#uebersicht", name: "Übersicht", view: overviewView },
  { hash: "#szenarien", name: "Szenarien", view: scenariosView },
  { hash: "#annahmen", name: "Annahmen", view: assumptionsView },
];

export interface Context {
  plan: Plan;
  who: string;
  /** Replaces the plan, e.g. after saving a scenario. */
  replacePlan: (plan: Plan) => void;
  /** Switches between the household ("all") and a person. */
  show: (who: string) => void;
}

const app = document.getElementById("app")!;
let current: { plan: Plan; name: string } | null = null;
let who = "all";

function openPlan(plan: Plan, name: string): void {
  current = { plan, name };
  who = "all";
  if (location.hash === TABS[0]!.hash) render();
  else location.hash = TABS[0]!.hash;
}

function show(next: string): void {
  who = next;
  render();
  document.querySelector<HTMLSelectElement>(".who select")?.focus();
}

function header(plan: Plan, active: string): HTMLElement {
  const label = who === "all" ? "für den Haushalt" : `für ${plan.persons.find((p) => p.id === who)!.name}`;
  const select = h(
    "select",
    {
      "aria-label": "Finanzplan anzeigen für",
      onchange: (e: Event) => {
        show((e.target as HTMLSelectElement).value);
      },
    },
    h("option", { value: "all" }, "Haushalt"),
    ...plan.persons.map((p) => h("option", { value: p.id }, p.name)),
  );
  select.value = who;
  return h(
    "header",
    { class: "top" },
    h(
      "div",
      { class: "brand" },
      h("a", { href: "#start" }, "Finanzplan"),
      h("label", { class: "who" }, h("span", { "aria-hidden": "true" }, label),
        svg("svg", { "aria-hidden": "true", width: 16, height: 16, viewBox: "0 0 16 16" },
          svg("path", { d: "M3.5 6L8 10.5L12.5 6", fill: "none", stroke: "currentColor", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round" })),
        select),
    ),
    h("nav", { "aria-label": "Ansichten" }, ...TABS.map((t) => h("a", { href: t.hash, "aria-current": t.hash === active ? "page" : undefined }, t.name))),
  );
}

function render(): void {
  const tab = TABS.find((t) => t.hash === location.hash);
  if (!tab || !current) {
    if (tab) history.replaceState(null, "", "#start");
    app.replaceChildren(startView(openPlan, current));
    return;
  }
  const { plan, name } = current;
  const context: Context = {
    plan,
    who,
    show,
    replacePlan: (next) => {
      current = { plan: next, name };
      render();
    },
  };
  app.replaceChildren(header(plan, tab.hash), h("main", {}, ...tab.view(context)));
}

window.addEventListener("hashchange", () => {
  render();
  if (!revealTarget()) window.scrollTo(0, 0);
});
render();
