import { expect, it } from "vitest";
import { applyScenario, curveEvents, inheritanceNote, isStale, mergeScenario, metrics, milestones, planDeviation, project, reachSentence, reachText, slug, statusDetail, statusEvents, statusOf, toggleScenario } from "../src/ui/model.ts";
import { planSchema } from "../src/schema.ts";
import { account, example, expense, flatPlan, own } from "./helpers.ts";

it("replaces conflicting templates and combines the rest", () => {
  const plan = example();
  let active = toggleScenario(plan, [], "return-low");
  active = toggleScenario(plan, active, "marriage");
  expect(active).toEqual(["return-low", "marriage"]);
  active = toggleScenario(plan, active, "return-high");
  expect(active).toEqual(["marriage", "return-high"]);
  expect(toggleScenario(plan, active, "marriage")).toEqual(["return-high"]);
});

it("gives sliders precedence and saves a valid scenario", () => {
  const plan = example();
  const s = mergeScenario(plan, ["return-low", "marriage"], [{ target: "assumptions.return-equity.value", value: 0.05 }], "meins", "Meins", "household");
  expect(s.overrides).toEqual([{ target: "assumptions.return-equity.value", value: 0.05 }]);
  expect(applyScenario(plan, s).events).toHaveLength(1);
  expect(planSchema.safeParse({ ...plan, scenarios: [...plan.scenarios, s] }).success).toBe(true);
});

it("creates valid, unused ids", () => {
  expect(slug("Früher in Rente!", [])).toBe("frueher-in-rente");
  expect(slug("2030 weg", ["weg"])).toBe("weg-2");
  expect(slug("???", [])).toBe("variante");
});

it("compares a later snapshot with the plan in euros of its date", () => {
  const plan = example();
  expect(planDeviation(plan)).toBeNull();
  const first = project(plan)[0]!;
  const values = [["depot-kim", 90_000], ["depot-robin", 50_000], ["account-joint", 20_000]].map(([position, value]) => ({ position: position as string, value: value as number }));
  plan.snapshots.push({ date: "2027-12-31", values });
  const result = planDeviation(plan)!;
  expect(result.actual).toBe(160_000);
  expect(result.planned / (first.liquid * first.priceEnd)).toBeCloseTo(1, 2);
  plan.snapshots.at(-1)!.values.pop();
  expect(planDeviation(plan)).toBeNull();
});

it("lists events in order and detects outdated assumptions", () => {
  const years = milestones(example(), "all", 2083).map((m) => m.year);
  expect(years).toEqual(years.toSorted((a, b) => a - b));
  expect(isStale("2025-12-01", new Date("2026-12-27"))).toBe(true);
  expect(isStale("2026-01-01", new Date("2026-12-27"))).toBe(false);
});

it("says by age how long the money lasts", () => {
  const plan = flatPlan({ b: { birthMonth: "1985-01" } });
  const metrics = (lastsUntil: number | null) => ({ assetsAtRetirement: null, monthlyGap: null, retirementYear: null, lastsUntil, endYear: 2065, tightFrom: null, leanest: null });
  const sentence = (who: string, lastsUntil: number | null) => reachSentence(plan, who, metrics(lastsUntil), "Das Geld reicht");
  expect(sentence("all", 2050)).toBe("Das Geld reicht, bis A 70 und B 65 ist (2050)");
  expect(sentence("b", 2050)).toBe("Das Geld reicht bis zum Alter von 65 (2050)");
  // A reaches the planning age in 2060, only B is left afterwards.
  expect(sentence("all", 2062)).toBe("Das Geld reicht, bis B 77 ist (2062)");
  expect(sentence("all", null)).toBe("Das Geld reicht mindestens, bis A 80 und B 80 ist (2065)");
  expect(sentence("all", 2026)).toBe("Das Geld reicht schon 2027 nicht");
  expect(reachText(plan, "all", metrics(null))).toBe("mindestens bis A 80 und B 80 ist (2065)");
});

it("marks events that change the curve", () => {
  const loan = (extra: object) => ({ kind: "loan", id: "loan", name: "Darlehen", owners: own("a"), split: own("a"), balance: 12_000, rate: 0, monthlyPayment: 100, maturity: "2030-12", ...extra });
  const events = [{ type: "oneOff", id: "roof", name: "Dach", direction: "expense", amount: 20_000, when: "2028-05", split: own("b") }];
  const marked = (who: string, extra: object = {}) => curveEvents(flatPlan({ positions: [loan(extra)], events }), who, 2060);
  expect(marked("all")).toEqual([{ name: "Dach", year: 2028 }, { name: "Darlehen wird fällig", year: 2030 }]);
  expect(marked("a").map((e) => e.year)).toEqual([2030]);
  expect(marked("b").map((e) => e.year)).toEqual([2028]);
  // Paid off by the instalments before it falls due.
  expect(marked("a", { monthlyPayment: 500 })).toEqual([]);
});

it("explains the inheritance tax and blames it for a kink only if there is one", () => {
  const house = { kind: "property", id: "house", name: "Haus", owners: own("a"), value: 400_000, acquisitionCost: 400_000, purchaseMonth: "2015-01", ownerOccupied: true };
  const note = (positions: object[], b = {}) => {
    const plan = flatPlan({ b: { birthMonth: "1985-01", ...b }, positions });
    return inheritanceNote(plan, project(plan));
  };
  const rich = note([account("cash", own("a"), 1_000_000)])!;
  expect(rich).toContain("dass A 80 Jahre alt wird und B ab 2061 alles erbt");
  expect(rich).toContain("Daher der Knick");
  const poor = note([house])!;
  expect(poor).toContain("Besteuert wird auch der Anteil an Immobilie. Das verfügbare Vermögen reicht nicht");
  expect(poor).not.toContain("Knick");
  expect(note([])).toBeNull();
});

it("tells apart money that lasts, gets tight and runs out", () => {
  const status = (value: number) => {
    const plan = flatPlan({ b: null, a: { birthMonth: "1960-01" }, positions: [account("cash", own("a"), value)], cashflows: [expense("x", 1_000)] });
    const m = metrics(plan);
    return [statusOf(m), statusDetail(plan, "a", m), statusEvents(m).map((e) => e.year)];
  };
  // €12,000 a year for 14 years, 2027 to 2040.
  expect(status(220_000)).toEqual(["lasts", "Bis zum Ende des Plans", []]);
  // Less than €36,000 is left at the end of 2038.
  expect(status(179_000)).toEqual(["tight", "Ab dem Alter von 78 (2038)", [2038]]);
  expect(status(120_000)).toEqual(["runsOut", "Reicht bis zum Alter von 76 (2036)", [2034, 2037]]);
});
