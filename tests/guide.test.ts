import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { planGuide } from "../src/guide/guide.ts";
import { planSchema, REQUIRED_ASSUMPTIONS } from "../src/schema.ts";
import { GUIDE_FILE, fixPrompt, startPrompt } from "../src/ui/ai.ts";
import { marksOf } from "../src/ui/categories.ts";
import { examplePath } from "./helpers.ts";

const template = readFileSync(new URL("../src/guide/plan-guide.md", import.meta.url), "utf8");
const guide = planGuide(template, readFileSync(examplePath, "utf8"));
const blocks = [...guide.matchAll(/```json\n(.*)\n```/g)].map((m) => JSON.parse(m[1]!));

it("contains a valid example and the whole schema", () => {
  expect(planSchema.safeParse(blocks[0]).success).toBe(true);
  expect(Object.keys(blocks[1].properties)).toEqual(expect.arrayContaining(Object.keys(blocks[0])));
  for (const id of REQUIRED_ASSUMPTIONS) expect(guide).toContain(`\`${id}\``);
  expect(guide).not.toContain("{{");
  expect(() => planGuide("{{typo}}", "{\"household\":{\"firstYear\":2027}}")).toThrow(/typo/);
});

it("names words that the app recognizes", () => {
  const [, missing, estimated] = guide.split("## Fehlende und geschätzte Werte")[1]!.split(/\n- /);
  const words = (text: string) => [...text.split(", wenn")[0]!.matchAll(/„(.+?)“/g)].map((m) => m[1]!);
  expect(words(missing!).map((w) => marksOf(w)[0])).toEqual(["missing", "missing"]);
  expect(words(estimated!).map((w) => marksOf(w)[0])).toEqual(["estimated", "estimated", "estimated", "estimated"]);
});

it("points to the guide", () => {
  const url = `https://example.org/${GUIDE_FILE}`;
  expect(startPrompt(url)).toContain(url);
  expect(fixPrompt("Annahme fehlt", url)).toContain("Annahme fehlt");
});
