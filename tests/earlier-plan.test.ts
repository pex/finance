import { expect, it } from "vitest";
import type { Plan } from "../src/schema.ts";
import { compareWithEarlier, unsuitable, type Comparison } from "../src/ui/earlier-plan.ts";
import { withSnapshot } from "../src/ui/progress.ts";
import { account, example, flatPlan, half, own } from "./helpers.ts";

const entry = (plan: Plan, date: string, values: Record<string, number>) =>
  withSnapshot(plan, { date, values: Object.entries(values).map(([position, value]) => ({ position, value })) });
const later = { asOf: "2027-12-31", firstYear: 2028 };
const old = flatPlan({ positions: [account("one", own("a"), 1000), account("both", half, 500)] });
const compare = (earlier: Plan, plan: Plan, who = "all") => compareWithEarlier(earlier, plan, who) as Comparison;

it("compares the values of the new plan with what the old one expected for that day", () => {
  const plan = flatPlan({ household: later, positions: [account("one", own("a"), 1300), account("both", half, 400)] });
  expect(compare(old, plan)).toEqual({ who: "all", points: [{ date: "2027-12-31", actual: 1700, planned: 1500 }], incomplete: null });
  expect(compare(old, plan, "a").points).toEqual([{ date: "2027-12-31", actual: 1500, planned: 1250 }]);
  expect(compare(old, plan, "b").points).toEqual([{ date: "2027-12-31", actual: 200, planned: 250 }]);
});

it("compares totals when accounts were closed, opened or renamed", () => {
  const plan = flatPlan({ household: later, positions: [account("one", own("a"), 900), account("new", half, 700)] });
  expect(compare(old, plan).points).toEqual([{ date: "2027-12-31", actual: 1600, planned: 1500 }]);
  expect(compare(old, flatPlan({ household: later })).points).toEqual([{ date: "2027-12-31", actual: 0, planned: 1500 }]);
});

it("counts what the old plan counted", () => {
  const locked = { ...account("locked", half, 100), coversRetirement: false };
  const before = flatPlan({ positions: [account("one", own("a"), 1000), locked] });
  const plan = flatPlan({ household: later, positions: [{ ...account("one", own("a"), 1000), coversRetirement: false }, account("locked", half, 100)] });
  expect(compare(before, plan).points).toEqual([{ date: "2027-12-31", actual: 1000, planned: 1000 }]);
});

it("uses the entries of both files", () => {
  let plan = flatPlan({ household: later, positions: [account("one", own("a"), 1300), account("new", half, 400)] });
  plan = entry(entry(plan, "2028-06-30", { one: 1400, new: 500 }), "2028-07-31", { one: 1 });
  const before = entry(entry(old, "2027-06-30", { one: 1100, both: 450 }), "2027-12-31", { one: 1, both: 1 });
  expect(compare(before, plan)).toEqual({
    who: "all",
    points: [
      { date: "2027-06-30", actual: 1550, planned: 1500 },
      { date: "2027-12-31", actual: 1700, planned: 1500 },
      { date: "2028-06-30", actual: 1900, planned: 1500 },
    ],
    incomplete: { date: "2028-07-31", missing: ["new"] },
  });
  // An entry whose closed account was removed from the new file would show too little.
  expect(compare(old, entry(plan, "2027-03-31", { one: 1000 })).points.map((p) => p.date)).toEqual(["2027-12-31", "2028-06-30"]);
});

it("compares with the original plan when only assumptions have changed", () => {
  const plan = entry(flatPlan({ assumptions: { inflation: 0.05 }, positions: [account("one", own("a"), 1000), account("both", half, 500)] }), "2027-12-31", { one: 1000, both: 600 });
  expect(compare(old, plan).points).toEqual([{ date: "2027-12-31", actual: 1600, planned: 1500 }]);
  expect(compareWithEarlier(old, { ...plan, snapshots: [] }, "all")).toContain("noch kein Stand");
});

it("finds persons again whose ids have changed", () => {
  const text = JSON.stringify(flatPlan({ household: later, positions: [account("x", [{ person: "a", share: 1 }], 1200), account("y", half, 500)] }));
  // Both ids are swapped, the names stay.
  const plan = JSON.parse(text.replaceAll('"a"', '"?"').replaceAll('"b"', '"a"').replaceAll('"?"', '"b"')) as Plan;
  plan.persons.forEach((p, i) => { p.birthMonth = `198${i + 1}-05`; });
  expect(compare(old, plan, "b")).toMatchObject({ who: "a", points: [{ actual: 1450, planned: 1250 }] });
});

it("says why a file does not fit", () => {
  const plan = flatPlan({ household: later });
  expect(unsuitable(old, plan)).toBeNull();
  expect(unsuitable(plan, old)).toContain("neuer als der geöffnete Plan");
  expect(unsuitable(old, structuredClone(old))).toContain("gerade geöffnet");
  expect(unsuitable(example(), plan)).toContain("andere Personen");
  const single = flatPlan({ b: null, positions: [account("one", own("a"), 1000)] });
  expect(unsuitable(single, plan)).toBeNull();
  expect(compareWithEarlier(single, plan, "all")).toContain("andere Erwachsene");
  expect(compareWithEarlier(single, plan, "b")).toBe("B kommt im früheren Plan nicht vor.");
  expect(compareWithEarlier(single, plan, "a")).toMatchObject({ points: [{ actual: 0, planned: 1000 }] });
  expect(compareWithEarlier(old, flatPlan({ household: { asOf: "2099-12-31", firstYear: 2100 } }), "all")).toContain("nichts mehr gerechnet");
});
