import { expect, it } from "vitest";
import { runSimulation } from "../src/engine/montecarlo.ts";
import { planSchema, type Plan } from "../src/schema.ts";
import { curveValue, isChild, project, viewOf } from "../src/ui/model.ts";
import { assess, checkpoints, countedStocks, incomplete, parseAmount, usualRange, withSnapshot } from "../src/ui/progress.ts";
import { account, example, flatPlan, half, own } from "./helpers.ts";

const entry = (plan: Plan, date: string, values: Record<string, number>) =>
  withSnapshot(plan, { date, values: Object.entries(values).map(([position, value]) => ({ position, value })) });
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
const flat = flatPlan({ positions: [account("one", own("a"), 1000), account("both", half, 500)] });

it("compares every complete entry after the date of the plan", () => {
  expect(checkpoints(example(), "all")).toEqual([]);
  let plan = entry(flat, "2027-12-31", { one: 1200, both: 400 });
  plan = entry(plan, "2027-06-30", { one: 900 });
  plan = entry(plan, "2026-12-31", { one: 1, both: 1 });
  expect(checkpoints(plan, "all")).toEqual([{ date: "2027-12-31", actual: 1600, planned: 1500 }]);
  // Entered in two steps, with a correction.
  plan = entry(entry(plan, "2027-06-30", { both: 1 }), "2027-06-30", { both: 500 });
  expect(checkpoints(plan, "all").map((c) => [c.date, c.actual])).toEqual([["2027-06-30", 1400], ["2027-12-31", 1600]]);
  expect(planSchema.safeParse(plan).success).toBe(true);
});

it("counts the shares of a single person", () => {
  const plan = entry(flat, "2027-12-31", { one: 1200, both: 400 });
  expect(checkpoints(plan, "a")).toEqual([{ date: "2027-12-31", actual: 1400, planned: 1250 }]);
  expect(checkpoints(entry(flat, "2027-12-31", { both: 400 }), "b")).toEqual([{ date: "2027-12-31", actual: 200, planned: 250 }]);
});

it("expects the end of the year exactly as the curve shows it, for everyone", () => {
  const plan = example();
  const values = Object.fromEntries(plan.positions.filter((p) => p.kind === "depot" || p.kind === "account").map((p) => [p.id, 0]));
  for (const who of ["all", ...plan.persons.map((p) => p.id)]) {
    const row = project(plan, viewOf(who))[1]!;
    expect(checkpoints(entry(plan, "2028-12-31", values), who)[0]!.planned).toBeCloseTo(curveValue(row, isChild(plan, who)) * row.priceEnd, 6);
    // One day after the date of the plan, hardly anything has changed.
    const today = countedStocks(plan, who).reduce((s, p) => s + p.value * (who === "all" ? 1 : p.owners.find((o) => o.person === who)!.share), 0);
    expect(checkpoints(entry(plan, "2027-01-01", values), who)[0]!.planned / today).toBeCloseTo(1, 2);
  }
});

it("judges the difference by the spread of the simulation", () => {
  const plan = example();
  const simulation = runSimulation(plan, viewOf("all"), { seed: 1, runs: 200 });
  const at = (date: string) => ({ date, planned: checkpoints(entry(plan, date, { "depot-kim": 0, "depot-robin": 0, "account-joint": 0 }), "all")[0]!.planned, actual: 0 });
  const width = (date: string) => { const r = usualRange(plan, "all", at(date), simulation)!; return r.high - r.low; };
  expect(width("2027-03-31")).toBeGreaterThan(0);
  expect(width("2027-12-31")).toBeGreaterThan(width("2027-03-31"));
  expect(width("2028-12-31")).toBeGreaterThan(width("2027-12-31"));

  const range = { low: 80_000, high: 130_000 };
  const judge = (actual: number) => { const a = assess({ date: "2027-12-31", actual, planned: 100_000 }, range); return { ...a, short: plain(a.short), detail: plain(a.detail) }; };
  expect(judge(101_000)).toMatchObject({ tone: "same", short: "Im Plan" });
  expect(judge(90_000)).toMatchObject({ tone: "worse", short: "10.000 € unter Plan", detail: expect.stringContaining("üblichen Rahmen") });
  expect(judge(70_000).detail).toContain("Sparraten");
  expect(judge(140_000)).toMatchObject({ tone: "better", detail: expect.stringContaining("mehr, als Kursschwankungen") });
});

it("names what an entry lacks", () => {
  expect(incomplete(flat, "all")).toBeNull();
  expect(incomplete(entry(flat, "2027-06-30", { one: 1 }), "all")).toEqual({ date: "2027-06-30", missing: ["both"] });
});

it("reads amounts the German way", () => {
  expect(["12.345,67 €", "12345", "1.234", "12345.67", "−50,5", "0"].map(parseAmount)).toEqual([12345.67, 12345, 1234, 12345.67, -50.5, 0]);
  expect(["", "abc", "1,2,3", "1.23.4", "12,345"].map(parseAmount)).toEqual([null, null, null, null, null]);
});
