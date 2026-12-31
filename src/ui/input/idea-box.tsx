import { createMemo, createSignal, For, Show } from "solid-js";
import type { Plan } from "../../schema.ts";
import { KINDS, question, understand, withIdea, type Idea } from "./ideas.ts";

/** A sentence or a tap becomes a scenario. Only what is missing is asked for. */
export function IdeaBox(props: { plan: Plan; add: (plan: Plan, id: string) => void }) {
  const [idea, setIdea] = createSignal<Idea | null>(null);
  const [problem, setProblem] = createSignal<string | null>(null);
  let input!: HTMLInputElement;
  const open = createMemo(() => { const x = idea(); return x && question(props.plan, x); });
  const go = (x: Idea) => {
    setProblem(null);
    if (question(props.plan, x)) return setIdea(x);
    const result = withIdea(props.plan, x);
    setIdea(null);
    if ("error" in result) return setProblem(result.error);
    input.value = "";
    props.add(result.plan, result.id);
  };
  const read = (e: SubmitEvent) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const x = understand(props.plan, text);
    if (x) go(x);
    else { setIdea(null); setProblem("Das versteht der Entwurf nicht. Tipp auf eines der Beispiele."); }
  };
  return (
    <div class="idea">
      <form onSubmit={read}>
        <label for="idea">Eigene Idee</label>
        <input id="idea" ref={input} type="text" autocomplete="off" enterkeyhint="go" placeholder="2032 neues Auto" />
        <button class="button primary">Rechnen</button>
      </form>
      <div role="status">
        <Show when={problem()}><p class="small">{problem()}</p></Show>
        <Show when={open()}>{(q) => <p class="ask">{q().ask}</p>}</Show>
      </div>
      <div class="answers">
        <Show when={open()} fallback={<For each={KINDS}>{(k) => <button onClick={() => go({ kind: k.kind, ...(k.kind === "expense" || k.kind === "income" ? { name: k.name } : {}) })}>{k.name}</button>}</For>}>
          {(q) => <><For each={q().answers}>{(a) => <button onClick={() => go({ ...idea()!, [q().key]: a.value })}>{a.text}</button>}</For><button class="cancel" onClick={() => setIdea(null)}>Abbrechen</button></>}
        </Show>
      </div>
    </div>
  );
}
