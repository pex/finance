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

const Check = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 16 16"><path d="M3 8.5L6.5 12L13 4.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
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

/** How long the button itself says that it worked. The next step stays. */
const CONFIRMED = 4000;

/** Copies a text and says what comes next. If the browser refuses, the text appears for copying by hand. */
export const CopyButton = (props: { text: () => string; primary?: boolean; done: string; next: string; children: Element }) => {
  const [state, setState] = createSignal<"idle" | "copied" | "refused">("idle");
  const [fresh, setFresh] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.text());
      setState("copied");
      setFresh(true);
      clearTimeout(timer);
      timer = setTimeout(() => setFresh(false), CONFIRMED);
    } catch {
      setState("refused");
      setFresh(false);
    }
  };
  return (
    <>
      <button class={["button", { primary: props.primary === true, copied: fresh() }]} onClick={() => void copy()}>
        {fresh() ? <><Check />{props.done}</> : props.children}
      </button>
      <div class="copy-result" role="status">
        {fresh() && <span class="visually-hidden">{props.done}. </span>}
        {state() === "copied" && <p>{props.next}</p>}
        {state() === "refused" && <p>Kopieren hat nicht geklappt. Markiere den Text und kopiere ihn selbst.</p>}
      </div>
      {state() === "refused" && <textarea class="copy-text" readonly rows="8" aria-label="Text zum Kopieren" onFocus={(e) => e.currentTarget.select()}>{props.text()}</textarea>}
    </>
  );
};
