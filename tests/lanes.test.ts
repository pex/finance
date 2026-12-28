import { expect, it } from "vitest";
import { byYear, placeLabels } from "../src/ui/charts/lanes.ts";

const events = [
  { name: "Heute", year: 2027 }, { name: "Verkauf Firma", year: 2029 }, { name: "Darlehen wird fällig", year: 2031 },
  { name: "Rente A", year: 2053 }, { name: "Rente B", year: 2053 }, { name: "Erspartes aufgebraucht", year: 2080 }, { name: "Ende", year: 2083 },
];

it("joins events of the same year", () => {
  expect(byYear(events)[3]).toEqual({ year: 2053, name: "Rente A, Rente B" });
});

it("places names inside the axis, without overlaps and without lines through names", () => {
  for (const width of [560, 800, 1000]) {
    const labels = placeLabels(events, 2027, 2083, width).map((l) => ({ ...l, right: l.left + l.name.length * 8.4 }));
    expect(labels.map((l) => l.year)).toEqual([2027, 2029, 2031, 2053, 2080, 2083]);
    for (const a of labels) {
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.right).toBeLessThanOrEqual(width + 0.01);
      for (const b of labels.filter((x) => x !== a)) {
        if (a.lane === b.lane) expect(a.right < b.left || b.right < a.left).toBe(true);
        // Names pushed back by the right edge may hide a line, they have a background.
        if (a.lane > b.lane && b.left === b.x) expect(a.x > b.left && a.x < b.right).toBe(false);
      }
    }
  }
});
