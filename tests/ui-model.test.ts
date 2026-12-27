import { expect, it } from "vitest";
import { applyScenario, isStale, mergeScenario, milestones, planDeviation, project, reachSentence, reachText, slug, toggleScenario } from "../src/ui/model.ts";
import { planSchema } from "../src/schema.ts";
import { example, flatPlan } from "./helpers.ts";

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
  const metrics = (lastsUntil: number | null) => ({ assetsAtRetirement: null, monthlyGap: null, retirementYear: null, lastsUntil, endYear: 2065, leanest: null });
  const sentence = (who: string, lastsUntil: number | null) => reachSentence(plan, who, metrics(lastsUntil), "Das Geld reicht");
  expect(sentence("all", 2050)).toBe("Das Geld reicht, bis A 70 und B 65 ist (2050)");
  expect(sentence("b", 2050)).toBe("Das Geld reicht bis zum Alter von 65 (2050)");
  // A reaches the planning age in 2060, only B is left afterwards.
  expect(sentence("all", 2062)).toBe("Das Geld reicht, bis B 77 ist (2062)");
  expect(sentence("all", null)).toBe("Das Geld reicht mindestens, bis A 80 und B 80 ist (2065)");
  expect(sentence("all", 2026)).toBe("Das Geld reicht schon 2027 nicht");
  expect(reachText(plan, "all", metrics(null))).toBe("mindestens bis A 80 und B 80 ist (2065)");
});
