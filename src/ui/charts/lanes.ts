import type { Milestone } from "../milestones.ts";

const CHARACTER = 8.4;
const GAP = 16;

export interface TimelineLabel {
  year: number;
  name: string;
  /** Pixels from the left: the point on the axis and the start of the name. */
  x: number;
  left: number;
  lane: number;
}

/** One entry per year, in order. */
export const byYear = (events: readonly Milestone[]): Milestone[] =>
  [...Map.groupBy(events, (e) => e.year)].sort(([a], [b]) => a - b).map(([year, list]) => ({ year, name: list.map((e) => e.name).join(", ") }));

/**
 * Puts the names below the axis without overlaps. Names start at their point and only turn back at the right edge.
 * From right to left, each name goes below those it would cover, so no connecting line crosses a name that starts at its point.
 */
export function placeLabels(events: readonly Milestone[], first: number, last: number, width: number): TimelineLabel[] {
  const placed: (TimelineLabel & { right: number })[] = [];
  for (const { year, name } of byYear(events).reverse()) {
    const x = ((year - first) / Math.max(1, last - first)) * width;
    const length = name.length * CHARACTER;
    const left = Math.max(0, Math.min(x, width - length));
    const right = left + length;
    const covered = placed.filter((o) => o.left < right + GAP && o.right > left - GAP).map((o) => o.lane);
    placed.unshift({ year, name, x, left, right, lane: Math.max(-1, ...covered) + 1 });
  }
  return placed.map(({ right: _, ...label }) => label);
}
