import { expect, it } from "vitest";
import { applyScenario, inheritanceNote, isStale, mergeScenario, metrics, planDeviation, project, reachDetail, reachSentence, reachText, savingsOf, slug, statusDetail, statusEvents, statusOf, timelineEvents, togetherText, toggleScenario } from "../src/ui/model.ts";
import type { Metrics } from "../src/engine/index.ts";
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
  const years = timelineEvents(example(), "all", 2083, 1_000_000).map((m) => m.year);
  expect(years).toEqual(years.toSorted((a, b) => a - b));
  expect(isStale("2025-12-01", new Date("2026-12-27"))).toBe(true);
  expect(isStale("2026-01-01", new Date("2026-12-27"))).toBe(false);
});

it("says by age how long the savings last", () => {
  const plan = flatPlan({ b: { birthMonth: "1985-01" } });
  const metrics = (lastsUntil: number | null): Metrics => ({ assetsAtRetirement: null, monthlyGap: null, retirementYear: null, lastsUntil, endYear: 2065, laterShortfall: null, pensionsContinue: false, tightFrom: null, leanest: null });
  const sentence = (who: string, lastsUntil: number | null) => reachSentence(plan, who, metrics(lastsUntil));
  expect(sentence("all", 2050)).toBe("Euer Erspartes reicht, bis A 70 und B 65 ist.");
  expect(sentence("b", 2050)).toBe("Bs Erspartes reicht bis zum Alter von 65.");
  // A reaches the planning age in 2060, only B is left afterwards.
  expect(sentence("all", 2062)).toBe("Euer Erspartes reicht, bis B 77 ist.");
  expect(sentence("all", null)).toBe("Euer Erspartes reicht bis zum Ende des Plans.");
  expect(sentence("all", 2026)).toBe("Euer Erspartes reicht schon 2027 nicht.");
  expect(reachText(plan, "all", metrics(2050))).toBe("bis A 70 und B 65 ist (2050)");
  expect(reachText(plan, "all", metrics(null))).toBe("bis zum Ende des Plans (2065)");
  expect(reachDetail(plan, "all", metrics(null), [])).toBe("Gerechnet, bis ihr beide 80 seid (2065).");
  expect(reachDetail(plan, "a", metrics(null), [])).toBe("Gerechnet bis zum Alter von 80 (2065).");
});

it("uses an apostrophe after names that end in an s sound", () => {
  const named = (name: string) => savingsOf(flatPlan({ b: null, a: { name } }), "all");
  expect(named("Kim")).toBe("Kims Erspartes");
  expect(named("Alex")).toBe("Alex’ Erspartes");
});

it("says what happens after the savings are gone", () => {
  const parts = {
    positions: [
      account("cash-a", own("a"), 60_000), account("cash-b", own("b"), 500_000),
      { kind: "property", id: "home", name: "Haus", owners: own("a"), value: 300_000, ownerOccupied: true, acquisitionCost: 300_000, purchaseMonth: "2010-01" },
    ],
    cashflows: [expense("x", 1_000, { split: own("a") })],
  };
  const detail = (extra: object = {}) => {
    const plan = flatPlan({ ...parts, ...extra });
    const m = metrics(plan, { type: "person", id: "a" });
    return { plan, m, text: reachDetail(plan, "a", m, project(plan, { type: "person", id: "a" })) };
  };
  const { plan, m, text } = detail();
  // No pension, so nothing is said about it.
  expect(m.pensionsContinue).toBe(false);
  expect(text).toMatch(/^Das ist \d{4}\. Danach fehlen rund [\d.]+\s€ im Monat\. Haus und Bs Geld sind nicht eingerechnet\.$/);
  expect(togetherText(plan, "a", m)).toBe("Zusammen mit B reicht es bis zum Ende des Plans");
  expect(togetherText(plan, "all", metrics(plan))).toBeNull();
  const pension = { kind: "statutoryPension", id: "drv", name: "DRV", owners: own("a"), expectedMonthlyAmount: 600, earnedMonthlyAmount: 600, disabilityMonthlyAmount: 0 };
  const retired = detail({ a: { birthMonth: "1955-01", planningAge: 90 }, positions: [...parts.positions.slice(0, 2), pension] });
  expect(retired.text).toMatch(/Danach fehlen rund [\d.]+\s€ im Monat\. Die Renten laufen weiter\. Bs Geld ist nicht eingerechnet\.$/);
  // A single expensive year is no lasting gap.
  const once = detail({ cashflows: [], events: [{ type: "oneOff", id: "roof", name: "Dach", direction: "expense", amount: 90_000, when: "2030-05", split: own("a") }] });
  expect(once.m.lastsUntil).toBe(2029);
  expect(once.m.laterShortfall).toBeNull();
  expect(once.text).toBe("Das ist 2029. Haus und Bs Geld sind nicht eingerechnet.");
});

it("marks only payments that show in the curve", () => {
  const loan = (extra: object) => ({ kind: "loan", id: "loan", name: "Darlehen", owners: own("a"), split: own("a"), balance: 12_000, rate: 0, monthlyPayment: 100, maturity: "2030-12", ...extra });
  const events = [{ type: "oneOff", id: "roof", name: "Dach", direction: "expense", amount: 20_000, when: "2028-05", split: own("b") }];
  const marked = (who: string, extra: object = {}, peak = 100_000) =>
    timelineEvents(flatPlan({ positions: [loan(extra)], events }), who, 2060, peak).filter((e) => !/^(Heute|Ende|Rente .)$/.test(e.name));
  expect(marked("all")).toEqual([{ id: "events.roof", name: "Dach", year: 2028 }, { name: "Darlehen wird fällig", year: 2030 }]);
  // 1 % of the peak: 20,000 for the roof still counts, the rest of the loan does not.
  expect(marked("all", {}, 2_000_000)).toEqual([{ id: "events.roof", name: "Dach", year: 2028 }]);
  expect(marked("all", {}, 2_000_001)).toEqual([]);
  expect(marked("a").map((e) => e.year)).toEqual([2030]);
  expect(marked("b").map((e) => e.year)).toEqual([2028]);
  // Paid off by the instalments before it falls due.
  expect(marked("a", { monthlyPayment: 500 })).toEqual([]);
});

it("explains the inheritance tax and blames it for a kink only if there is one", () => {
  const house = { kind: "property", id: "house", name: "Haus", owners: own("a"), value: 400_000, acquisitionCost: 400_000, purchaseMonth: "2015-01", ownerOccupied: true };
  const note = (positions: object[], b = {}) => {
    const plan = flatPlan({ b: { birthMonth: "1985-01", ...b }, positions });
    return inheritanceNote(plan, project(plan))?.text ?? null;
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
  expect(status(120_000)).toEqual(["runsOut", "Bis zum Alter von 76 (2036)", [2034, 2037]]);
});
