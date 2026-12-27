import { createSignal, Errored, For, Loading, onCleanup, type Element } from "solid-js";

/** Shows the fallback until a calculation in the background is done. With `on`, also after every change of that value. */
export const Waiting = (props: { fallback: Element; failed: Element; on?: unknown; children: Element }) => (
  <Loading fallback={props.fallback} on={props.on}>
    <Errored fallback={props.failed}>{props.children}</Errored>
  </Loading>
);

export const SimulationFailed = (props: { retry: () => void }) => (
  <p>Die Simulation ließ sich nicht berechnen. <button class="jump" onClick={() => props.retry()}>Noch einmal versuchen</button></p>
);

/** The width of an element in whole pixels, 0 until it is on the page. */
export function createWidth(): [width: () => number, measure: (element: HTMLElement) => void] {
  const [width, setWidth] = createSignal(0);
  const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
  onCleanup(() => observer.disconnect());
  return [width, (element) => observer.observe(element)];
}

export const Chevron = (props: { size: number; strokeWidth: number }) => (
  <svg aria-hidden="true" width={props.size} height={props.size} viewBox="0 0 16 16">
    <path d="M3.5 6L8 10.5L12.5 6" fill="none" stroke="currentColor" stroke-width={props.strokeWidth} stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);

/** A card that shows its title and one figure until it is opened. */
export const Fold = (props: { title: string; fact?: Element; children: Element }) => (
  <details class="card fold">
    <summary><h2 class="strong">{props.title}</h2><span class="muted">{props.fact}</span><Chevron size={20} strokeWidth={2} /></summary>
    <div class="fold-body">{props.children}</div>
  </details>
);

export const Legend = (props: { items: { mark: "line" | "band" | "band wide"; name: string }[] }) => (
  <div class="legend">
    <For each={props.items}>{(x) => <span><i class={x.mark} />{x.name}</span>}</For>
  </div>
);

/** Copies a text. If the browser refuses, the text appears for copying by hand. */
export const CopyButton = (props: { text: () => string; primary?: boolean; children: Element }) => {
  const [state, setState] = createSignal<"idle" | "copied" | "refused">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.text());
      setState("copied");
    } catch {
      setState("refused");
    }
  };
  return (
    <>
      <button class={["button", { primary: props.primary === true }]} onClick={() => void copy()}>{state() === "copied" ? "Kopiert" : props.children}</button>
      <span class="visually-hidden" role="status">{state() === "copied" && "In die Zwischenablage kopiert"}</span>
      {state() === "refused" && <textarea class="copy-text" readonly rows="8" aria-label="Text zum Kopieren" onFocus={(e) => e.currentTarget.select()}>{props.text()}</textarea>}
    </>
  );
};
