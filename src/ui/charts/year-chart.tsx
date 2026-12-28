import { createMemo, createSignal, For, Show } from "solid-js";
import type { Sign } from "../cards.ts";
import { BLUE, INK, ORANGE, YELLOW } from "../colors.ts";
import { Chevron, createWidth } from "../parts.tsx";
import { Curve, Drawing } from "./chart.tsx";
import { createGlide, type Frame } from "./glide.ts";
import { createYearPicker } from "./pick.ts";
import { areaPath, MARGIN_BOTTOM, MARGIN_LEFT, scalesOf, topOf, yearsOf, type ChartData } from "./scales.ts";
import { Timeline, type MoveEvent } from "./timeline.tsx";
import type { Milestone } from "../milestones.ts";

/** Kept while the page is open, the same for all curves. */
const [spreadShown, setSpreadShown] = createSignal(true);
export { spreadShown };

export const SpreadSwitch = () => (
  <label class="spread-switch"><input type="checkbox" checked={spreadShown()} onChange={(e) => setSpreadShown(e.currentTarget.checked)} />Schwankungen zeigen</label>
);

/** The curve picks a year by click or drag. The slider below does the same for keyboards and screen readers. */
export function YearChart(props: ChartData & { label: string; height: number; events: Milestone[]; year: number; sign: Sign; compact?: boolean; onYear: (year: number) => void; onMove?: MoveEvent }) {
  const [width, measure] = createWidth();
  /** Where the sign stays while its arrows are used, so that they do not move away from the pointer. */
  const [held, setHeld] = createSignal<number | null>(null);
  const years = () => yearsOf(props);
  const first = () => years()[0];
  const last = () => years()[1];
  /** Without a variant its curve lies hidden on the line of the plan, so a new one glides away from there. */
  const target = createMemo((): Frame => ({ top: topOf(props), second: props.variant ?? props.line, bands: props.bands ?? [] }));
  const shown = createGlide(target);
  const scales = createMemo(() => scalesOf(years(), width(), props.height, shown().top, target().top));

  const pick = (year: number) => {
    setHeld(null);
    if (year !== props.year) props.onYear(year);
  };
  const picker = createYearPicker(years, pick);
  const step = (by: number) => {
    const x = scales().x(props.year);
    setHeld((h) => h ?? x);
    const next = props.year + by;
    if (next >= first() && next <= last()) props.onYear(next);
  };

  const Marker = (marker: { year: number }) => {
    const dots = () => [
      { point: props.line.find((p) => p.year === marker.year), fill: props.variant ? BLUE : YELLOW },
      { point: props.variant && shown().second.find((p) => p.year === marker.year), fill: ORANGE },
    ];
    const x = () => scales().x(marker.year);
    return (
      <>
        <line x1={x()} x2={x()} y1="0" y2={props.height - MARGIN_BOTTOM} stroke={INK} stroke-width="1.5" />
        <For each={dots()}>{(d) => d.point && <circle cx={x()} cy={scales().y(d.point.value)} r="6" fill={d.fill} stroke={INK} stroke-width="2" />}</For>
      </>
    );
  };

  return (
    <div class="year-chart">
      <div class="sign" style={{ transform: `translateX(clamp(0px, calc(${held() ?? scales().x(props.year)}px - 50%), calc(${width()}px - 100%)))` }}
        onPointerLeave={(e) => { if (e.pointerType !== "touch") setHeld(null); }}>
        <button aria-label="Ein Jahr zurück" aria-disabled={props.year === first() ? "true" : undefined} onClick={() => step(-1)}><Chevron size={16} strokeWidth={2.2} /></button>
        <div class={{ compared: props.sign.values.length > 1 }}>
          <strong>{props.sign.when}</strong>
          <div class="values"><For each={props.sign.values}>{(v) => <span class={v.kind}>{v.kind !== "only" && <i />}{v.name && <span class="name">{v.name}</span>}{v.text}</span>}</For></div>
        </div>
        <button aria-label="Ein Jahr vor" aria-disabled={props.year === last() ? "true" : undefined} onClick={() => step(1)}><Chevron size={16} strokeWidth={2.2} /></button>
      </div>
      <div class="plot" ref={measure} style={{ "min-height": `${props.height}px` }}>
        <Show when={width() > 0}>
          <Drawing label={props.label} width={width()} height={props.height} scales={scales()} line={props.line} bands={shown().bands} clip>
            <g class="variant-curve" opacity={props.variant ? "1" : "0"}>
              <path d={areaPath(props.line, shown().second, scales())} fill={ORANGE} opacity={props.bands?.length ? "0" : "0.14"} />
              <Curve points={shown().second} scales={scales()} variant />
            </g>
            <Show when={picker.preview() !== null && picker.preview() !== props.year}>
              <g opacity="0.35"><Marker year={picker.preview()!} /></g>
            </Show>
            <Marker year={props.year} />
          </Drawing>
        </Show>
        <div class="pick" style={{ left: `${MARGIN_LEFT}px` }} onPointerDown={picker.down} onPointerMove={picker.move} onPointerCancel={picker.cancel}
          onPointerLeave={picker.leave} onClick={picker.pick} />
      </div>
      <Timeline compact={props.compact} onMove={props.onMove} events={props.events} first={first()} last={last()} year={props.year} onYear={pick}
        valueText={props.sign.values.map((v) => [v.name, v.text].filter(Boolean).join(" ")).join(", ")} />
    </div>
  );
}
