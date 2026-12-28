import { For, Show } from "solid-js";
import { WITHDRAWAL_RULES, type Plan } from "../../schema.ts";
import { RULE_LABELS } from "../labels.ts";
import type { Choice, Rule, Slider } from "./choice.ts";

/** The sliders of the variant and the withdrawal rule, which children do not have. */
export function Controls(props: { plan: Plan; variant: Plan; sliders: Slider[]; choice: Choice; withRule: boolean; change: (change: (choice: Choice) => Choice) => void }) {
  const rule = () => props.variant.household.withdrawal.rule;
  const Control = ({ slider: s }: { slider: Slider }) => {
    const current = () => props.choice.adjusted[s.key] ?? s.read(props.variant);
    const planned = () => s.text(s.read(props.plan));
    const changed = () => s.text(current()) !== planned();
    return (
      <label class="control" hidden={s.ruleOnly === true && rule() === "need"}>
        <span class="control-name">{s.name}{changed() && <small>statt {planned()}</small>}<strong class={{ changed: changed() }}>{s.text(current())}</strong></span>
        <input type="range" min={s.min} max={s.max} step={s.step} value={current()} aria-label={s.fullName ?? s.name} aria-valuetext={`${s.text(current())}, im Basisplan ${planned()}`}
          onInput={(e) => { const next = Number(e.currentTarget.value); props.change((c) => ({ ...c, adjusted: { ...c.adjusted, [s.key]: next } })); }} />
      </label>
    );
  };
  /** The rule comes before the sliders that depend on it. */
  const ruleAt = () => Math.max(0, props.sliders.findIndex((s) => s.ruleOnly));
  return (
    <div class="adjust">
      <For each={props.sliders.slice(0, ruleAt())}>{(s) => <Control slider={s} />}</For>
      <Show when={props.withRule}>
        <label class="control" title={RULE_LABELS[rule()].detail}>
          <span class="control-name">Entnahme</span>
          <select value={rule()} onChange={(e) => { const next = e.currentTarget.value as Rule; props.change((c) => ({ ...c, rule: next })); }}>
            <For each={WITHDRAWAL_RULES}>{(r) => <option value={r}>{RULE_LABELS[r].name}</option>}</For>
          </select>
        </label>
      </Show>
      <For each={props.sliders.slice(ruleAt())}>{(s) => <Control slider={s} />}</For>
    </div>
  );
}
