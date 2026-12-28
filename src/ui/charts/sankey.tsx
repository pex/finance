import { createMemo, For, Match, Switch } from "solid-js";
import { INK } from "../colors.ts";
import { euro } from "../format.ts";
import type { FlowItem, MoneyFlows } from "../flows.ts";
import { createWidth } from "../parts.tsx";

/** Below this width the labels no longer fit next to the streams, so bars replace them. */
const NARROW = 820;
const NODE = 12;
const LEFT = 220;
const RIGHT = 270;
/** Height of all streams together. */
const STREAMS = 340;
const LABEL = 25;
const GROUP_GAP = 16;

interface Box {
  y: number;
  height: number;
}

/** Stacks boxes at their true height, but leaves every label enough room. */
function stack(heights: number[], start: number, gap = 4): { boxes: Box[]; end: number } {
  let y = start;
  const boxes = heights.map((height) => {
    const slot = Math.max(height, LABEL);
    const box = { y: y + (slot - height) / 2, height };
    y += slot + gap;
    return box;
  });
  return { boxes, end: y - gap };
}

/** An amount in the diagram: its box, and the stream that joins it to the middle. */
interface Placed {
  item: FlowItem;
  box: Box;
  /** Where the stream meets the middle or the group. */
  y: number;
}

/** Stacks boxes without gaps. */
function pack<T extends { box: Box }>(items: T[], start: number): (T & { y: number })[] {
  let y = start;
  return items.map((item) => {
    const placed = { ...item, y };
    y += item.box.height;
    return placed;
  });
}

function layout({ sources, uses, total }: MoneyFlows) {
  const scale = STREAMS / Math.max(1, total);
  let end = 0;
  const groups = uses.map((g) => {
    const items = stack(g.items.map((x) => x.value * scale), end);
    const box = { y: (end + items.end - g.value * scale) / 2, height: g.value * scale };
    end = items.end + GROUP_GAP;
    return { ...g, box, boxes: items.boxes };
  });
  const usesHeight = end - GROUP_GAP;
  const stacked = stack(sources.map((x) => x.value * scale), 0, 10);
  const height = Math.max(usesHeight, stacked.end, STREAMS);
  const center = (box: Box, used: number): Box => ({ ...box, y: box.y + (height - used) / 2 });
  const middle = { y: (height - STREAMS) / 2, height: STREAMS };
  return {
    height,
    middle,
    sources: pack(sources.map((item, i) => ({ item, box: center(stacked.boxes[i]!, stacked.end) })), middle.y) satisfies Placed[],
    groups: pack(groups.map((g) => ({ name: g.name, color: g.color, items: g.items, boxes: g.boxes, box: center(g.box, usesHeight) })), middle.y).map((g) => ({
      ...g, items: pack(g.items.map((item, i) => ({ item, box: center(g.boxes[i]!, usesHeight) })), g.box.y) satisfies Placed[],
    })),
  };
}

const Stream = (props: { from: [x: number, y: number]; to: [x: number, y: number]; height: number; color: string }) => {
  const d = () => {
    const { from: [x0, y0], to: [x1, y1], height } = props;
    const middle = (x0 + x1) / 2;
    return `M${x0} ${y0}C${middle} ${y0} ${middle} ${y1} ${x1} ${y1}V${y1 + height}C${middle} ${y1 + height} ${middle} ${y0 + height} ${x0} ${y0 + height}Z`;
  };
  return <path class="stream" d={d()} fill={props.color} />;
};
const Node = (props: { x: number; box: Box; color: string }) => <rect x={props.x} y={props.box.y} width={NODE} height={Math.max(1, props.box.height)} rx="2" fill={props.color} />;
// Moved by a transform, because the position of a text cannot be animated otherwise.
const Label = (props: { x: number; box: Box; item: FlowItem; anchor: "start" | "end" }) => (
  <text style={{ transform: `translate(${props.x}px, ${props.box.y + props.box.height / 2}px)` }} text-anchor={props.anchor} dominant-baseline="central">{props.item.name} <tspan>{euro(props.item.value)}</tspan></text>
);

/** Every amount links to the assumptions behind it. */
const href = (item: FlowItem) => `#annahmen/${item.target}`;
const linkLabel = (item: FlowItem) => `${item.name}, ${euro(item.value)} im Monat, zu den Annahmen`;

// The lists below are keyed by name. An amount keeps its elements from year to year, so it glides to its new size.
const byName = (x: { name: string }) => x.name;
const byItem = (x: Placed) => x.item.name;

function Wide(props: { flows: MoneyFlows; width: number }) {
  const all = createMemo(() => layout(props.flows));
  const right = () => props.width - RIGHT - NODE;
  const hub = () => LEFT + (right() - LEFT) * 0.3;
  const group = () => LEFT + (right() - LEFT) * 0.58;
  // Links need a <g> around them: on its own, Solid would create <a> as an HTML element.
  return (
    <svg viewBox={`0 0 ${props.width} ${all().height}`} height={all().height} role="group" aria-label={`Geldflüsse im Monat, zusammen ${euro(props.flows.total)}`}>
      <For each={all().sources} keyed={byItem}>
        {(s) => (
          <g><a href={href(s().item)} aria-label={linkLabel(s().item)}>
            <Stream from={[LEFT + NODE, s().box.y]} to={[hub(), s().y]} height={s().box.height} color={s().item.color} />
            <Node x={LEFT} box={s().box} color={s().item.color} />
            <Label x={LEFT - 10} box={s().box} item={s().item} anchor="end" />
          </a></g>
        )}
      </For>
      <For each={all().groups} keyed={byName}>
        {(g) => (
          <g>
            <Stream from={[hub() + NODE, g().y]} to={[group(), g().box.y]} height={g().box.height} color={g().color} />
            <For each={g().items} keyed={byItem}>
              {(u) => (
                <g><a href={href(u().item)} aria-label={linkLabel(u().item)}>
                  <Stream from={[group() + NODE, u().y]} to={[right(), u().box.y]} height={u().box.height} color={u().item.color} />
                  <Node x={right()} box={u().box} color={u().item.color} />
                  <Label x={right() + NODE + 10} box={u().box} item={u().item} anchor="start" />
                </a></g>
              )}
            </For>
            <Node x={group()} box={g().box} color={g().color} />
          </g>
        )}
      </For>
      <Node x={hub()} box={all().middle} color={INK} />
    </svg>
  );
}

function Narrow(props: { flows: MoneyFlows }) {
  const Bar = (bar: { item: FlowItem }) => (
    <a class="flow-row" href={href(bar.item)} aria-label={linkLabel(bar.item)}>
      <span><span>{bar.item.name}</span><strong>{euro(bar.item.value)}</strong></span>
      <i style={{ width: `${(bar.item.value / Math.max(1, props.flows.total)) * 100}%`, background: bar.item.color }} />
    </a>
  );
  const blocks = () => [{ name: "Woher es kommt", value: props.flows.total, items: props.flows.sources }, ...props.flows.uses];
  return (
    <div>
      <For each={blocks()} keyed={byName}>
        {(b) => {
          /** A group with one amount of the same name needs no heading. */
          const single = () => b().items.length === 1 && b().items[0]!.name === b().name;
          return (
            <div class={{ single: single() }}>
              {!single() && <h3><span>{b().name}</span><span>{euro(b().value)}</span></h3>}
              <For each={b().items} keyed={byName}>{(item) => <Bar item={item()} />}</For>
            </div>
          );
        }}
      </For>
    </div>
  );
}

export function Sankey(props: { flows: MoneyFlows }) {
  const [width, measure] = createWidth();
  return (
    <div class="sankey" ref={measure}>
      <Switch>
        <Match when={width() >= NARROW}><Wide flows={props.flows} width={width()} /></Match>
        <Match when={width() > 0}><Narrow flows={props.flows} /></Match>
      </Switch>
    </div>
  );
}
