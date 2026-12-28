import { createMemo, For, Show } from "solid-js";
import { byYear, placeLabels } from "./lanes.ts";
import { createWidth } from "../parts.tsx";
import type { Milestone } from "../milestones.ts";

const LANE = 32;
/** Below this width the names do not fit side by side. */
const NARROW = 560;
/** Points this close to the selected year disappear behind the handle of the slider. */
const THUMB = 16;

/** Moves an event to a year, or as close to it as possible, and returns where it is now. */
export type MoveEvent = (id: string, year: number) => number;

/** The slider for the year, with events as points on it. Wide screens name all of them, narrow ones and the compact form the neighbors. */
export function Timeline(props: { events: Milestone[]; first: number; last: number; year: number; valueText: string; compact?: boolean; onYear: (year: number) => void; onMove?: MoveEvent }) {
  const [width, measure] = createWidth();
  const events = createMemo(() => byYear(props.events));
  const labels = createMemo(() => placeLabels(props.events, props.first, props.last, width()));
  const named = () => width() >= NARROW && !props.compact;
  const share = (year: number) => `${((year - props.first) / Math.max(1, props.last - props.first)) * 100}%`;
  const here = () => events().find((e) => e.year === props.year);
  const movedHere = () => props.events.filter((e) => e.year === props.year && e.planned !== undefined && e.planned !== e.year);
  /** In a fixed order, so that a handle stays the same element while it is dragged past another. */
  const movable = createMemo(() => (props.onMove ? props.events.filter((e) => e.id).sort((a, b) => (a.id! < b.id! ? -1 : 1)) : []));
  const before = () => events().findLast((e) => e.year < props.year);
  const after = () => events().find((e) => e.year > props.year);
  return (
    <div class="timeline">
      <div class="axis" ref={measure}>
        <input type="range" class="years" min={props.first} max={props.last} step="1" aria-label="Jahr wählen" value={props.year}
          aria-valuetext={[props.year, props.valueText, here()?.name].filter(Boolean).join(", ")} onInput={(e) => props.onYear(Number(e.currentTarget.value))} />
        {/* A click on a point reaches the slider below it. */}
        <For each={events()}>{(e) => <i class="point" hidden={Math.abs(e.year - props.year) * width() < THUMB * (props.last - props.first)} style={{ left: share(e.year) }} />}</For>
        <Show when={movable().length > 0}>
          <div class="pins" role="group" aria-label="Ereignisse verschieben">
            <For each={movable()} keyed={(e) => e.id}>
              {(e) => (
                <input type="range" class={{ pin: true, moved: e().planned !== undefined && e().planned !== e().year, front: e().year === props.year }}
                  min={props.first} max={props.last} step="1" value={e().year} title={`${e().name} verschieben`} aria-label={`${e().name} verschieben`}
                  aria-valuetext={[e().year, e().planned !== undefined && e().planned !== e().year && `statt ${e().planned}`].filter(Boolean).join(", ")}
                  onClick={() => props.onYear(e().year)}
                  onInput={(event) => {
                    const year = props.onMove!(e().id!, Number(event.currentTarget.value));
                    event.currentTarget.value = String(year);
                    props.onYear(year);
                  }} />
              )}
            </For>
          </div>
        </Show>
        <Show when={named()}>
          <div class="names" role="group" aria-label="Zu einem Ereignis springen" style={{ height: `${(Math.max(0, ...labels().map((l) => l.lane)) + 1) * LANE}px` }}>
            <For each={labels()}>{(l) => <i class="stem" style={{ left: `${l.x}px`, height: `${l.lane * LANE + 10}px` }} />}</For>
            <For each={labels()}>
              {(l) => <button style={{ left: `${l.left}px`, top: `${l.lane * LANE}px` }} aria-current={l.year === props.year ? "true" : undefined} onClick={() => props.onYear(l.year)}>{l.name}</button>}
            </For>
          </div>
        </Show>
      </div>
      <Show when={width() > 0 && !named()}>
        <div class="steps" role="group" aria-label="Zum vorigen oder nächsten Ereignis springen">
          <span>{before() && <button class="jump" onClick={() => props.onYear(before()!.year)}><span aria-hidden="true">‹ </span>{before()!.name}</button>}</span>
          <strong>{here()?.name}<For each={movedHere()}>{(e) => <small>statt {e.planned}</small>}</For></strong>
          <span>{after() && <button class="jump" onClick={() => props.onYear(after()!.year)}>{after()!.name}<span aria-hidden="true"> ›</span></button>}</span>
        </div>
      </Show>
    </div>
  );
}
