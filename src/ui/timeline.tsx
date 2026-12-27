import { createMemo, For, Show } from "solid-js";
import { byYear, placeLabels } from "./lanes.ts";
import type { Milestone } from "./model.ts";
import { createWidth } from "./parts.tsx";

const LANE = 32;
/** Below this width the names do not fit side by side. */
const NARROW = 560;
/** Points this close to the selected year disappear behind the handle of the slider. */
const THUMB = 16;

/** The slider for the year, with events as points on it. Wide screens name all of them, narrow ones the neighbors. */
export function Timeline(props: { events: Milestone[]; first: number; last: number; year: number; valueText: string; onYear: (year: number) => void }) {
  const [width, measure] = createWidth();
  const events = createMemo(() => byYear(props.events));
  const labels = createMemo(() => placeLabels(props.events, props.first, props.last, width()));
  const share = (year: number) => `${((year - props.first) / Math.max(1, props.last - props.first)) * 100}%`;
  const here = () => events().find((e) => e.year === props.year);
  const before = () => events().findLast((e) => e.year < props.year);
  const after = () => events().find((e) => e.year > props.year);
  return (
    <div class="timeline">
      <div class="axis" ref={measure}>
        <input type="range" class="years" min={props.first} max={props.last} step="1" aria-label="Jahr wählen" value={props.year}
          aria-valuetext={[props.year, props.valueText, here()?.name].filter(Boolean).join(", ")} onInput={(e) => props.onYear(Number(e.currentTarget.value))} />
        {/* A click on a point reaches the slider below it. */}
        <For each={events()}>{(e) => <i class="point" hidden={Math.abs(e.year - props.year) * width() < THUMB * (props.last - props.first)} style={{ left: share(e.year) }} />}</For>
        <Show when={width() >= NARROW}>
          <div class="names" role="group" aria-label="Zu einem Ereignis springen" style={{ height: `${(Math.max(0, ...labels().map((l) => l.lane)) + 1) * LANE}px` }}>
            <For each={labels()}>{(l) => <i class="stem" style={{ left: `${l.x}px`, height: `${l.lane * LANE + 10}px` }} />}</For>
            <For each={labels()}>
              {(l) => <button style={{ left: `${l.left}px`, top: `${l.lane * LANE}px` }} aria-current={l.year === props.year ? "true" : undefined} onClick={() => props.onYear(l.year)}>{l.name}</button>}
            </For>
          </div>
        </Show>
      </div>
      <Show when={width() > 0 && width() < NARROW}>
        <p class="here">{here()?.name}</p>
        <div class="steps" role="group" aria-label="Zum vorigen oder nächsten Ereignis springen">
          <Show when={before()}>{(e) => <button class="jump" onClick={() => props.onYear(e().year)}><span aria-hidden="true">‹ </span>{e().name}</button>}</Show>
          <Show when={after()}>{(e) => <button class="jump next" onClick={() => props.onYear(e().year)}>{e().name}<span aria-hidden="true"> ›</span></button>}</Show>
        </div>
      </Show>
    </div>
  );
}
