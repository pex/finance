import "@fontsource-variable/dm-sans/standard.css";
import "./style.css";
import { createMemo, createSignal, flush, For, Show, untrack } from "solid-js";
import { render } from "@solidjs/web";
import type { Plan } from "../schema.ts";
import { personName } from "./model.ts";
import { Chevron } from "./parts.tsx";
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
  /** Replaces the plan, e.g. after saving a scenario. */
  replacePlan: (plan: Plan) => void;
}

function App() {
  const [file, setFile] = createSignal<PlanFile | null>(null);
  const [who, setWho] = createSignal("all");
  const [picked, setPicked] = createSignal<number | null>(null);
  const [hash, setHash] = createSignal(location.hash);
  // "#annahmen/salary" is the tab "Annahmen", with one group to be shown.
  const tabOf = (address: string) => TABS.find((t) => t.hash === address.split("/")[0]);
  const tab = createMemo(() => tabOf(hash()));
  /** The tab in the navigation. It changes at once, while a view takes a moment to calculate. */
  const [marked, setMarked] = createSignal(untrack(tab));

  /** Before the address changes, so that the tab does not go back to its hover color in between. */
  const mark = (tab: (typeof TABS)[number], e: MouseEvent) => {
    if (!(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) setMarked(tab);
  };

  let waiting = 0;
  const show = () => {
    setHash(location.hash);
    flush();
    if (tab() && !file()) history.replaceState(null, "", "#start");
    if (!reveal(location.hash.split("/")[1])) window.scrollTo(0, 0);
  };
  window.addEventListener("hashchange", () => {
    setMarked(tabOf(location.hash));
    flush();
    cancelAnimationFrame(waiting);
    // The timeout lets the browser draw the marked tab first. Pages in the background draw nothing.
    if (document.hidden) show();
    else waiting = requestAnimationFrame(() => setTimeout(show));
  });

  const open = (next: PlanFile) => {
    setFile(next);
    setWho("all");
    setPicked(null);
    location.hash = TABS[0]!.hash;
  };

  return (
    <Show when={tab() && file()} keyed fallback={<Start loaded={file()} open={open} />}>
      {({ plan, name }) => {
        let select!: HTMLSelectElement;
        const view = createMemo(() => {
          const [View, person] = [tab()?.View, who()];
          return View && (
            <View plan={plan} who={person} picked={picked} setPicked={setPicked}
              setWho={(next) => { setWho(next); select.focus(); }}
              replacePlan={(next) => setFile({ plan: next, name })} />
          );
        });
        return (
          <>
            <header class="top">
              <div class="brand">
                <a href="#start">Finanzplan</a>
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
                <For each={TABS}>{(t) => <a href={t.hash} aria-current={t === marked() ? "page" : undefined} onClick={(e) => mark(t, e)}>{t.name}</a>}</For>
              </nav>
            </header>
            <main>{view()}</main>
          </>
        );
      }}
    </Show>
  );
}

if (TABS.some((t) => t.hash === location.hash.split("/")[0])) history.replaceState(null, "", "#start");
render(() => <App />, document.getElementById("app")!);
