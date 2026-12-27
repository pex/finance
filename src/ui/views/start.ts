import { z } from "zod";
import exampleText from "../../../examples/plan.json?raw";
import { planSchema, type Plan } from "../../schema.ts";
import { h, svg } from "../dom.ts";
import { day } from "../format.ts";
import { forget, recall, remember } from "../storage.ts";

type Opened = { plan: Plan; name: string };

function parse(text: string): { plan: Plan } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: "Die Datei ist kein gültiges JSON." };
  }
  const result = planSchema.safeParse(raw);
  return result.success ? { plan: result.data } : { error: z.prettifyError(result.error) };
}

export function startView(open: (plan: Plan, name: string) => void, loaded: Opened | null): HTMLElement {
  const card = h("div", { class: "start-card" });
  const problem = h("div", { role: "alert" });
  let shown = loaded;
  let keep = false;

  const fail = (title: string, detail = "") =>
    problem.replaceChildren(h("div", { class: "problem" }, h("strong", {}, title), detail && h("pre", {}, detail)));

  const store = async (on: boolean) => {
    try {
      if (on && shown) await remember({ name: shown.name, text: JSON.stringify(shown.plan) });
      if (!on) await forget();
      keep = on;
    } catch {
      keep = false;
      fail(on ? "Der Browser konnte den Plan nicht merken." : "Der gemerkte Plan ließ sich nicht löschen.");
    }
    draw();
  };

  const pick = async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const result = parse(await file.text());
    if ("error" in result) return fail(`${file.name} lässt sich nicht öffnen.`, result.error);
    shown = { plan: result.plan, name: file.name };
    if (keep) await store(true);
    open(shown.plan, shown.name);
  };

  const draw = () => {
    const input = h("input", { type: "file", accept: ".json,application/json", class: "file", onchange: pick });
    const choose = h("label", { class: shown ? "button" : "button primary" }, shown ? "Andere Datei wählen" : "Plandatei wählen", input);
    card.replaceChildren(
      ...(shown
        ? [
            h("div", { class: "file-line" }, h("strong", {}, shown.name), h("span", { class: "muted small" }, `Stand ${day(shown.plan.household.asOf)}`)),
            h("button", { class: "button primary", onclick: () => open(shown!.plan, shown!.name) }, "Plan öffnen"),
          ]
        : []),
      choose,
      h(
        "label",
        { class: "keep" },
        h("input", { type: "checkbox", checked: keep, onchange: (e: Event) => void store((e.target as HTMLInputElement).checked) }),
        h("span", {}, "Auf diesem Gerät merken", h("br"), h("span", { class: "muted small" }, "Ausschalten löscht den gemerkten Plan. Änderungen an der Datei kommen erst an, wenn du sie neu öffnest.")),
      ),
    );
  };
  draw();

  recall()
    .then((saved) => {
      if (!saved) return;
      keep = true;
      const result = parse(saved.text);
      if ("error" in result) fail("Der gemerkte Plan passt nicht mehr zu dieser Version. Bitte öffne die Datei neu.");
      else shown ??= { plan: result.plan, name: saved.name };
      draw();
    })
    .catch(() => {});

  return h(
    "div",
    { class: "start" },
    svg("svg", { "aria-hidden": "true", viewBox: "0 0 100 100", preserveAspectRatio: "none" },
      svg("path", { d: "M0 92C25 82 42 50 60 26C74 12 88 16 100 24L100 100L0 100Z", fill: "#BDD9F3" }),
      svg("path", { d: "M0 96C28 90 44 66 60 50C74 40 88 50 100 62L100 100L0 100Z", fill: "#A3C9EC" }),
      svg("path", { d: "M0 94C27 86 43 58 60 38C74 26 88 34 100 44", fill: "none", stroke: "#1558B0", "stroke-width": 3, "vector-effect": "non-scaling-stroke" })),
    h(
      "main",
      {},
      h("div", {}, h("h1", {}, "Finanzplan"), h("p", {}, "Der Finanzplan bleibt auf diesem Gerät.")),
      card,
      problem,
      h("button", {
        class: "button example",
        onclick: () => {
          const result = parse(exampleText);
          if ("plan" in result) open(result.plan, "Beispielplan");
        },
      }, "Beispielplan ansehen"),
    ),
  );
}
