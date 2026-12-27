import { z } from "zod";
import { REQUIRED_ASSUMPTIONS, planSchema } from "../schema.ts";
import { taxValues } from "../engine/tax/values.ts";

/** Fills the template, so that the fields and the example always match the app. */
export function planGuide(template: string, example: string): string {
  const { $schema: _, ...plan } = JSON.parse(example);
  const values: Record<string, string> = {
    childBenefit: String(taxValues(plan.household.firstYear).childBenefit),
    assumptions: REQUIRED_ASSUMPTIONS.map((id) => `\`${id}\``).join(", "),
    example: JSON.stringify(plan),
    schema: JSON.stringify(z.toJSONSchema(planSchema, { io: "input" })),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (!(key in values)) throw new Error(`Unknown placeholder "${key}"`);
    return values[key]!;
  });
}
