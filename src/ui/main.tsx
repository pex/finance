import "@fontsource-variable/google-sans-flex/wght.css";
import "./style.css";
import { createMemo, createSignal, flush, For, Show } from "solid-js";
import { render } from "@solidjs/web";
import type { Plan } from "../schema.ts";
import exampleText from "../../examples/plan.json?raw";
import { draftPlan } from "./input/draft-plan.ts";
import { parsePlan } from "./plan-file.ts";
import { personName } from "./model.ts";
import { Chevron } from "./parts.tsx";
import { refreshRemembered } from "./storage.ts";
import { Assumptions, reveal } from "./views/assumptions.tsx";
import { Overview } from "./views/overview.tsx";
import { Scenarios } from "./views/scenarios.tsx";
import { Start } from "./views/start.tsx";

const TABS = [
  { hash: "#uebersicht", name: "Übersicht", View: Overview },
  { hash: "#szenarien", name: "Szenarien", View: Scenarios },
  { hash: "#annahmen", name: "Annahmen", View: Assumptions },
];

export interface PlanFile {
  plan: Plan;
  name: string;
}

/** Every view gets the same props. They never change while it is open: another plan or person opens a new view. */
export interface ViewProps {
  plan: Plan;
  /** "all" or the id of a person. */
  who: string;
  setWho: (who: string) => void;
  /** The year picked in a curve, null before the first pick. Shared by the views. */
  picked: () => number | null;
  setPicked: (year: number) => void;
  /** An earlier version of the plan to compare with. */
  earlier: () => Plan | null;
  setEarlier: (plan: Plan | null) => void;
  /** Replaces the plan, e.g. after saving a scenario. */
  replacePlan: (plan: Plan) => void;
  /** The plan as it is in the file, to show what has changed since. */
  saved: () => Plan;
  markSaved: () => void;
}

// Draft: opens the example at once.
const example = parsePlan(exampleText);
const DRAFT: PlanFile | null = "plan" in example ? { plan: draftPlan(example.plan), name: "Beispielplan" } : null;

function App() {
  const [file, setFile] = createSignal<PlanFile | null>(DRAFT);
  const [saved, setSaved] = createSignal<Plan | null>(DRAFT && DRAFT.plan);
  const [who, setWho] = createSignal("all");
  const [picked, setPicked] = createSignal<number | null>(null);
  const [earlier, setEarlier] = createSignal<Plan | null>(null);
  const [hash, setHash] = createSignal(location.hash);
  // "#annahmen/salary" is the tab "Annahmen", with one group to be shown.
  const tab = createMemo(() => TABS.find((t) => t.hash === hash().split("/")[0]));
  /** Follows the tab, but a click marks the next one before its view is calculated. */
  const [marked, setMarked] = createSignal(() => tab());

  window.addEventListener("hashchange", () => {
    setHash(location.hash);
    flush();
    if (tab() && !file()) history.replaceState(null, "", "#start");
    if (!reveal(location.hash.split("/")[1])) window.scrollTo(0, 0);
  });

  const open = (next: PlanFile) => {
    setFile(next);
    setSaved(next.plan);
    setWho("all");
    setPicked(null);
    setEarlier(null);
    location.hash = TABS[0]!.hash;
  };

  return (
    <Show when={tab() && file()} keyed fallback={<Start loaded={file()} open={open} />}>
      {({ plan, name }) => {
        let select!: HTMLSelectElement;
        const view = createMemo(() => {
          const [View, person] = [tab()?.View, who()];
          return View && (
            <View plan={plan} who={person} picked={picked} setPicked={setPicked} saved={() => saved() ?? plan} markSaved={() => setSaved(plan)} earlier={earlier} setEarlier={setEarlier}
              setWho={(next) => { setWho(next); select.focus(); }}
              replacePlan={(next) => { setFile({ plan: next, name }); void refreshRemembered({ name, text: JSON.stringify(next) }); }} />
          );
        });
        return (
          <>
            <header class="top">
              <div class="brand">
                <a href="#uebersicht">Finanzplan</a>
                <label class="who">
                  <span aria-hidden="true">{who() === "all" ? "für den Haushalt" : `für ${personName(plan, who())}`}</span>
                  <Chevron size={16} strokeWidth={2.2} />
                  <select ref={select} aria-label="Finanzplan anzeigen für" value={who()} onChange={(e) => setWho(e.currentTarget.value)}>
                    <option value="all">Haushalt</option>
                    <For each={plan.persons}>{(p) => <option value={p.id}>{p.name}</option>}</For>
                  </select>
                </label>
              </div>
              <nav aria-label="Ansichten">
                <For each={TABS}>{(t) => <a href={t.hash} aria-current={t === marked() ? "page" : undefined} onClick={(e) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey) setMarked(t); }}>{t.name}</a>}</For>
              </nav>
            </header>
            <main>{view()}<p class="muted small draft-note"><span class="tag">Entwurf</span> Kim, Robin und alle Beträge sind erfunden. Unterlagen und Sätze liest noch kein Modell, das ist vorgespielt.</p></main>
          </>
        );
      }}
    </Show>
  );
}

if (!TABS.some((t) => t.hash === location.hash.split("/")[0])) history.replaceState(null, "", "#uebersicht");
render(() => <App />, document.getElementById("app")!);
