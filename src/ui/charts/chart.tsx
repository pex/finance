import { createMemo, createUniqueId, For, Show, type Element } from "solid-js";
import { BLUE, GRID, ORANGE } from "../colors.ts";
import { compact } from "../format.ts";
import { createWidth } from "../parts.tsx";
import { bandPath, linePath, MARGIN_BOTTOM, MARGIN_LEFT, MARGIN_TOP, scalesOf, topOf, yearsOf, type Band, type ChartData, type Point, type Scales } from "./scales.ts";

/** The curve of the plan is solid, the one of a variant dashed. */
export const Curve = (props: { points: Point[]; scales: Scales; variant?: boolean }) => (
  <path d={linePath(props.points, props.scales)} fill="none" stroke={props.variant ? ORANGE : BLUE} stroke-width="3.5"
    stroke-linejoin="round" stroke-linecap={props.variant ? "butt" : "round"} stroke-dasharray={props.variant ? "9 5" : undefined} />
);

/** Axes, bands and the curve of the plan. The children are drawn on top. */
export function Drawing(props: { label: string; width: number; height: number; scales: Scales; line: Point[]; bands?: Band[]; clip?: boolean; children?: Element }) {
  const clip = createUniqueId();
  const bottom = () => props.height - MARGIN_BOTTOM;
  return (
    <svg class="drawing" role="img" aria-label={props.label} width={props.width} height={props.height}>
      <clipPath id={clip}><rect x={MARGIN_LEFT} y={MARGIN_TOP} width={props.width - MARGIN_LEFT} height={bottom() - MARGIN_TOP} /></clipPath>
      <For each={props.scales.values}>
        {(v) => (
          <>
            <line x1={MARGIN_LEFT} x2={props.width} y1={props.scales.y(v) + 0.5} y2={props.scales.y(v) + 0.5} stroke={GRID} stroke-opacity="0.45" />
            <text x={MARGIN_LEFT - 8.5} y={props.scales.y(v) + 0.5} dy="0.32em" text-anchor="end">{compact(v)}</text>
          </>
        )}
      </For>
      <For each={props.scales.years}>{(year) => <text x={props.scales.x(year)} y={bottom() + 9.5} dy="0.71em" text-anchor="middle">{year}</text>}</For>
      <For each={props.bands} keyed={false}>
        {(b) => <path d={bandPath(b(), props.scales)} fill={b().fill} clip-path={b().cut || props.clip ? `url(#${clip})` : undefined} />}
      </For>
      <Curve points={props.line} scales={props.scales} />
      {props.children}
    </svg>
  );
}

/** A chart to look at, as wide as its element. */
export function Chart(props: ChartData & { label: string; height: number }) {
  const [width, measure] = createWidth();
  const scales = createMemo(() => scalesOf(yearsOf(props), width(), props.height, topOf(props)));
  return (
    <div class="chart" ref={measure} style={{ "min-height": `${props.height}px` }}>
      <Show when={width() > 0}><Drawing label={props.label} width={width()} height={props.height} scales={scales()} line={props.line} bands={props.bands} /></Show>
    </div>
  );
}
