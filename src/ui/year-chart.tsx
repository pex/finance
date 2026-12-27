import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack } from "solid-js";
import { BLUE, INK, ORANGE, YELLOW } from "./colors.ts";
import type { Sign } from "./cards.ts";
import { Chart, chartScales, MARGIN_BOTTOM, MARGIN_LEFT, topOf, yearsOf, type ChartProps, type Point } from "./chart.tsx";
import { between, type Frame } from "./glide.ts";
import type { Milestone } from "./model.ts";
import { Chevron, createWidth } from "./parts.tsx";
import { Timeline, type MoveEvent } from "./timeline.tsx";

/** A finger has to move this far sideways before it picks a year. Otherwise scrolling past the curve would change it. */
const DRAG = 6;

/** Kept while the page is open, the same for all curves. */
const [spreadShown, setSpreadShown] = createSignal(true);
export { spreadShown };

export const SpreadSwitch = () => (
  <label class="spread-switch"><input type="checkbox" checked={spreadShown()} onChange={(e) => setSpreadShown(e.currentTarget.checked)} />Schwankungen zeigen</label>
);

const GLIDE = 350;

/** Follows the target in small steps, so that curve, bands and scale move together. */
function createGlide(target: () => Frame): () => Frame {
  const [shown, setShown] = createSignal(untrack(target));
  let request = 0;
  onCleanup(() => cancelAnimationFrame(request));
  createEffect(target, (to) => {
    cancelAnimationFrame(request);
    const from = untrack(shown);
    if (from === to) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(to);
      return;
    }
    let start: number | null = null;
    const step = (now: number) => {
      start ??= now;
      const share = Math.min(1, (now - start) / GLIDE);
      setShown(between(from, to, 1 - (1 - share) ** 3));
      if (share < 1) request = requestAnimationFrame(step);
    };
    request = requestAnimationFrame(step);
  });
  return shown;
}

/** The curve picks a year by click or drag. The slider below does the same for keyboards and screen readers. */
export function YearChart(props: ChartProps & { events: Milestone[]; year: number; sign: Sign; compact?: boolean; onYear: (year: number) => void; onMove?: MoveEvent }) {
  const [width, measure] = createWidth();
  const [preview, setPreview] = createSignal<number | null>(null);
  /** Where the sign stays while its arrows are used, so that they do not move away from the pointer. */
  const [held, setHeld] = createSignal<number | null>(null);
  const first = () => yearsOf(props)[0];
  const last = () => yearsOf(props)[1];
  /** Without a variant its curve lies hidden on the line of the plan, so a new one glides away from there. */
  const target = createMemo((): Frame => ({ top: topOf(props), second: props.variant ?? props.line, bands: props.bands ?? [] }));
  const shown = createGlide(target);
  const scale = () => ({ top: shown().top, end: target().top });
  const scales = createMemo(() => chartScales({ label: "", line: props.line, variant: props.variant, height: props.height, scale: scale() }, width()));
  const within = (year: number) => Math.min(last(), Math.max(first(), year));

  const pick = (year: number) => {
    setHeld(null);
    setPreview(null);
    if (year !== props.year) props.onYear(year);
  };
  const step = (by: number) => {
    const x = scales().x(props.year);
    setHeld((h) => h ?? x);
    if (within(props.year + by) !== props.year) props.onYear(props.year + by);
  };

  const yearAt = (e: MouseEvent & { currentTarget: HTMLElement }) => {
    const box = e.currentTarget.getBoundingClientRect();
    return within(Math.round(first() + ((e.clientX - box.left) / box.width) * (last() - first())));
  };
  let start: { x: number; y: number } | null = null;
  const down = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (e.button !== 0) return;
    if (e.pointerType === "touch") start = { x: e.clientX, y: e.clientY };
    else {
      e.currentTarget.setPointerCapture(e.pointerId);
      pick(yearAt(e));
    }
  };
  const move = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (e.pointerType !== "touch") {
      if (e.buttons & 1) pick(yearAt(e));
      else setPreview(yearAt(e));
      return;
    }
    if (start) {
      const [dx, dy] = [Math.abs(e.clientX - start.x), Math.abs(e.clientY - start.y)];
      if (dx < DRAG || dx < dy) return;
      start = null;
    }
    pick(yearAt(e));
  };

  const path = (points: Point[]) => points.map((p) => `${scales().x(p.year).toFixed(1)} ${scales().y(p.value).toFixed(1)}`).join("L");
  /** Only the years that both have. */
  const area = () => {
    const [a, b] = [props.line, shown().second];
    const shared = Math.min(a.length, b.length);
    return `M${path(a.slice(0, shared))}L${path(b.slice(0, shared).toReversed())}Z`;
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
      <div class="plot" ref={measure}>
        <Chart label={props.label} line={props.line} bands={shown().bands} variant={props.variant} scale={scale()} height={props.height} />
        <Show when={width() > 0}>
          <svg aria-hidden="true" width={width()} height={props.height}>
            <g class="variant-curve" opacity={props.variant ? "1" : "0"}>
              <path d={area()} fill={ORANGE} opacity={props.bands?.length ? "0" : "0.14"} />
              <path d={`M${path(shown().second)}`} fill="none" stroke={ORANGE} stroke-width="3.5" stroke-dasharray="9 5" />
            </g>
            <Show when={preview() !== null && preview() !== props.year}>
              <g opacity="0.35"><Marker year={preview()!} /></g>
            </Show>
            <Marker year={props.year} />
          </svg>
        </Show>
        <div class="pick" style={{ left: `${MARGIN_LEFT}px` }} onPointerDown={down} onPointerMove={move} onPointerCancel={() => { start = null; }}
          onPointerLeave={() => setPreview(null)} onClick={(e) => pick(yearAt(e))} />
      </div>
      <Timeline compact={props.compact} onMove={props.onMove} events={props.events} first={first()} last={last()} year={props.year} onYear={pick}
        valueText={props.sign.values.map((v) => [v.name, v.text].filter(Boolean).join(" ")).join(", ")} />
    </div>
  );
}
