import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { planGuide } from "../src/guide/guide.ts";
import { planJsonSchema, planSchema, REQUIRED_ASSUMPTIONS } from "../src/schema.ts";
import { GUIDE_FILE, fixPrompt, startPrompt } from "../src/ui/ai.ts";
import { marksOf } from "../src/ui/categories.ts";
import { examplePath } from "./helpers.ts";

const template = readFileSync(new URL("../src/guide/plan-guide.md", import.meta.url), "utf8");
const guide = planGuide(template, readFileSync(examplePath, "utf8"));
const example = JSON.parse(guide.match(/```json\n(.*)\n```/)![1]!);
const fields = guide.split("## Feldbeschreibung")[1]!;

it("contains a valid example and the required assumptions", () => {
  expect(planSchema.safeParse(example).success).toBe(true);
  for (const id of REQUIRED_ASSUMPTIONS) expect(guide).toContain(`\`${id}\``);
  expect(guide).not.toContain("{{");
  expect(() => planGuide("{{typo}}", readFileSync(examplePath, "utf8"))).toThrow(/typo/);
});

it("names words that the app recognizes", () => {
  const [, missing, estimated] = guide.split("## Fehlende und geschätzte Werte")[1]!.split(/\n- /);
  const words = (text: string) => [...text.split(", wenn")[0]!.matchAll(/„(.+?)“/g)].map((m) => m[1]!);
  expect(words(missing!).map((w) => marksOf(w)[0])).toEqual(["missing", "missing"]);
  expect(words(estimated!).map((w) => marksOf(w)[0])).toEqual(["estimated", "estimated", "estimated", "estimated"]);
});

it("describes every field with its values, limits and defaults", () => {
  let seen = 0;
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node !== "object" || node === null) return;
    const { properties, required = [], ...rest } = node as { properties?: Record<string, Record<string, unknown>>; required?: string[] };
    for (const [key, field] of Object.entries(properties ?? {})) {
      if (key === "$schema") continue;
      const lines = fields.split("\n").filter((l) => l.trim().startsWith(`${key}${required.includes(key) ? "" : "?"}: `));
      const parts = [
        ...((field.enum ?? []) as unknown[]).map((v) => JSON.stringify(v)),
        ...(field.const === undefined ? [] : [JSON.stringify(field.const)]),
        ...[field.minimum, field.maximum].filter((n) => n !== undefined && Math.abs(n as number) !== Number.MAX_SAFE_INTEGER).map(String),
        ...(field.default === undefined || field.type === "object" || field.type === "array" ? [] : [`= ${JSON.stringify(field.default)}`]),
      ];
      expect(lines.some((l) => parts.every((p) => l.includes(p))), `${key}: ${parts.join(", ")}`).toBe(true);
      if (field.description) expect(fields).toContain(field.description);
      seen++;
      visit(field);
    }
    visit(Object.values(rest));
  };
  visit(planJsonSchema());
  expect(seen).toBeGreaterThan(100);
});

it("gives the AI everything in one message", () => {
  const prompt = startPrompt(guide);
  expect(prompt).toContain(guide);
  expect(prompt).not.toMatch(/https?:/);
  expect(prompt.trimEnd().endsWith("Ende der Anleitung.")).toBe(true);
  // Some chats are said to stop at about 32,000 characters.
  expect(prompt.length).toBeLessThan(30_000);
  expect(fixPrompt("Annahme fehlt")).toContain("Annahme fehlt");
  expect(fixPrompt("Annahme fehlt")).toContain(GUIDE_FILE);
});
