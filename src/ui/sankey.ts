import { h, svg } from "./dom.ts";
import { euro } from "./format.ts";
import type { FlowItem, MoneyFlows } from "./flows.ts";
import { openAssumptions } from "./views/assumptions.ts";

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

function stream(x0: number, y0: number, x1: number, y1: number, height: number, color: string): Element {
  const middle = (x0 + x1) / 2;
  const d = `M${x0} ${y0}C${middle} ${y0} ${middle} ${y1} ${x1} ${y1}V${y1 + height}C${middle} ${y1 + height} ${middle} ${y0 + height} ${x0} ${y0 + height}Z`;
  return svg("path", { class: "stream", d, fill: color });
}

const node = (x: number, box: Box, color: string) => svg("rect", { x, y: box.y, width: NODE, height: Math.max(1, box.height), rx: 2, fill: color });
const label = (x: number, box: Box, name: string, value: number, anchor: "start" | "end") =>
  svg("text", { x, y: box.y + box.height / 2, "text-anchor": anchor, "dominant-baseline": "central" }, `${name} `, svg("tspan", {}, euro(value)));

/** A link to the assumptions behind an amount. */
const linkProps = (item: FlowItem) => ({
  href: "#annahmen",
  "aria-label": `${item.name}, ${euro(item.value)} im Monat, zu den Annahmen`,
  onclick: (e: Event) => {
    e.preventDefault();
    openAssumptions(item.target);
  },
});

function wide({ sources, uses, total }: MoneyFlows, width: number): Element {
  const scale = STREAMS / Math.max(1, total);
  const columns = [LEFT, 0, 0, width - RIGHT - NODE] as [number, number, number, number];
  const inner = columns[3] - columns[0];
  columns[1] = columns[0] + inner * 0.3;
  columns[2] = columns[0] + inner * 0.58;

  let end = 0;
  const groups = uses.map((g) => {
    const items = stack(g.items.map((x) => x.value * scale), end);
    const box = { y: (end + items.end - g.value * scale) / 2, height: g.value * scale };
    end = items.end + GROUP_GAP;
    return { ...g, box, boxes: items.boxes };
  });
  const usesHeight = end - GROUP_GAP;
  const sourceStack = stack(sources.map((x) => x.value * scale), 0, 10);
  const height = Math.max(usesHeight, sourceStack.end, STREAMS);
  const shift = (box: Box, used: number): Box => ({ ...box, y: box.y + (height - used) / 2 });
  const middle = { y: (height - STREAMS) / 2, height: STREAMS };

  let into = middle.y;
  let out = middle.y;
  return svg("svg", { viewBox: `0 0 ${width} ${height}`, height, role: "group", "aria-label": `Geldflüsse im Monat, zusammen ${euro(total)}` },
    ...sources.map((s, i) => {
      const box = shift(sourceStack.boxes[i]!, sourceStack.end);
      const y = into;
      into += box.height;
      return svg("a", linkProps(s), stream(columns[0] + NODE, box.y, columns[1], y, box.height, s.color), node(columns[0], box, s.color), label(columns[0] - 10, box, s.name, s.value, "end"));
    }),
    ...groups.flatMap((g) => {
      const box = shift(g.box, usesHeight);
      const trunk = stream(columns[1] + NODE, out, columns[2], box.y, box.height, g.color);
      out += box.height;
      let from = box.y;
      return [
        trunk,
        ...g.items.map((item, i) => {
          const target = shift(g.boxes[i]!, usesHeight);
          const y = from;
          from += target.height;
          return svg("a", linkProps(item), stream(columns[2] + NODE, y, columns[3], target.y, target.height, item.color), node(columns[3], target, item.color), label(columns[3] + NODE + 10, target, item.name, item.value, "start"));
        }),
        node(columns[2], box, g.color),
      ];
    }),
    node(columns[1], middle, "#17263A"));
}

function narrow({ sources, uses, total }: MoneyFlows): Element {
  const row = (item: FlowItem) =>
    h("a", { class: "flow-row", ...linkProps(item) },
      h("span", {}, h("span", {}, item.name), h("strong", {}, euro(item.value))),
      h("i", { style: `width:${(item.value / Math.max(1, total)) * 100}%;background:${item.color}` }));
  const block = (title: string, value: number, items: FlowItem[]) => h("div", {}, h("h3", {}, h("span", {}, title), h("span", {}, euro(value))), ...items.map(row));
  return h("div", {}, block("Woher es kommt", total, sources), ...uses.map((g) => (g.items.length === 1 && g.items[0]!.name === g.name ? h("div", { class: "single" }, row(g.items[0]!)) : block(g.name, g.value, g.items))));
}

export function sankey(): { element: HTMLElement; update: (flows: MoneyFlows) => void } {
  const element = h("div", { class: "sankey" });
  let flows: MoneyFlows | undefined;
  let width = 0;
  const draw = () => {
    if (flows && width > 0) element.replaceChildren(width < NARROW ? narrow(flows) : wide(flows, width));
  };
  new ResizeObserver(([entry]) => {
    const next = Math.floor(entry!.contentRect.width);
    if (next === width) return;
    width = next;
    draw();
  }).observe(element);
  return {
    element,
    update: (next) => {
      flows = next;
      draw();
    },
  };
}
