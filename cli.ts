import { readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { applyScenarios } from "./src/scenario.ts";
import { earliestRetirementAge, HOUSEHOLD, metrics, monthlyNet, type View } from "./src/engine/index.ts";
import { runSimulation } from "./src/engine/montecarlo.ts";
import { formatPlan, planJsonSchema, planSchema, type Plan } from "./src/schema.ts";

const USAGE = `Usage:
  node cli.ts check <plan.json> [--write]      validates the plan, --write formats it
  node cli.ts diff <old.json> <new.json>       compares the key figures of two plans
  node cli.ts diff <plan.json> --scenario <id> compares the base plan with a scenario
  node cli.ts schema                           writes plan.schema.json`;

const euro = new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

class UserError extends Error {}

function readPlan(path: string): { plan: Plan; text: string } {
  const text = readFileSync(path, "utf8");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new UserError(`${path} is not valid JSON: ${(e as Error).message}`);
  }
  const result = planSchema.safeParse(raw);
  if (!result.success) throw new UserError(`${path} is invalid:\n${z.prettifyError(result.error)}`);
  return { plan: result.data, text };
}

function check(path: string, write: boolean): void {
  const { plan, text } = readPlan(path);
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const s of plan.scenarios) {
    try {
      metrics(applyScenarios(plan, [s.id]));
    } catch (e) {
      errors.push(`Scenario "${s.id}": ${e instanceof z.ZodError ? z.prettifyError(e) : (e as Error).message}`);
    }
  }
  const limit = new Date();
  limit.setFullYear(limit.getFullYear() - 1);
  for (const a of plan.assumptions)
    if (new Date(a.asOf) < limit) warnings.push(`Assumption "${a.id}" is older than a year (${a.asOf})`);
  for (const p of plan.persons) {
    if (p.role !== "adult" || p.knownMonthlyNet === undefined) continue;
    const net = monthlyNet(plan, p.id);
    if (Math.abs(net / p.knownMonthlyNet - 1) > 0.05)
      warnings.push(`Net salary of ${p.id}: calculated ${euro.format(net)}, stated ${euro.format(p.knownMonthlyNet)}`);
  }
  if (formatPlan(plan) !== text) {
    if (write && errors.length === 0) {
      writeFileSync(path, formatPlan(plan));
      console.log("Formatting updated");
    } else warnings.push("Formatting differs, --write fixes it");
  }

  for (const w of warnings) console.log(`Warning: ${w}`);
  for (const e of errors) console.error(`Error: ${e}`);
  if (errors.length > 0) process.exitCode = 1;
  else console.log(`${path} is valid`);
}

function keyFigures(plan: Plan): [string, string][] {
  const adults = plan.persons.filter((p) => p.role === "adult");
  const views: [string, View][] = [["Household", HOUSEHOLD], ...adults.map((p): [string, View] => [p.name, { type: "person", id: p.id }])];
  const rows = views.flatMap(([name, view]): [string, string][] => {
    const m = metrics(plan, view);
    return [
      [`${name}: assets at retirement`, m.assetsAtRetirement === null ? "–" : euro.format(m.assetsAtRetirement)],
      [`${name}: monthly gap in retirement`, m.monthlyGap === null ? "–" : euro.format(m.monthlyGap)],
      [`${name}: leanest retirement year`, m.leanest === null ? "–" : `${Math.round(m.leanest.share * 100)} % of plan`],
      [`${name}: money gets tight from`, m.tightFrom === null ? "–" : `${m.tightFrom}`],
      [`${name}: money lasts until`, m.lastsUntil === null ? `at least ${m.endYear}` : `${m.lastsUntil}`],
    ];
  });
  for (const p of adults) rows.push([`${p.name}: earliest retirement age`, `${earliestRetirementAge(plan, p.id) ?? "over 75"}`]);
  const { successes, runs } = runSimulation(plan);
  rows.push(["Household: money lasts in simulations", `${((successes / runs) * 100).toFixed(1)} %`]);
  return rows;
}

function diff(before: Plan, after: Plan): void {
  const a = keyFigures(before);
  const b = new Map(keyFigures(after));
  const width = Math.max(...a.map(([k]) => k.length));
  for (const [k, v] of a) {
    const next = b.get(k) ?? "–";
    console.log(`${k.padEnd(width)}  ${v.padStart(16)}  ${next.padStart(16)}${v === next ? "" : "  *"}`);
  }
  console.log("\nAmounts in today's euros. * = changed");
}

try {
  const [command, ...args] = process.argv.slice(2);
  const scenarioAt = args.indexOf("--scenario");
  if (command === "check" && args[0]) check(args[0], args.includes("--write"));
  else if (command === "diff" && args[0] && scenarioAt === 1 && args[2]) {
    const { plan } = readPlan(args[0]);
    diff(plan, applyScenarios(plan, args[2].split(",")));
  } else if (command === "diff" && args[0] && args[1] && scenarioAt < 0) diff(readPlan(args[0]).plan, readPlan(args[1]).plan);
  else if (command === "schema") writeFileSync("plan.schema.json", `${JSON.stringify(planJsonSchema(), null, 2)}\n`);
  else throw new UserError(USAGE);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
