import { REQUIRED_ASSUMPTIONS, type Plan } from "../schema.ts";
import { taxValues } from "../engine/tax/values.ts";
import { describeFields } from "./fields.ts";

/** The scenarios that the guide recommends. The others would only make it longer. */
const SCENARIOS = ["return-low", "return-high", "inflation-high", "retire-63", "marriage"];

/** Fills the template, so that the fields and the example always match the app. */
export function planGuide(template: string, example: string): string {
  const { $schema: _, ...plan } = JSON.parse(example) as Plan & { $schema?: string };
  const scenarios = SCENARIOS.map((id) => plan.scenarios.find((s) => s.id === id)!);
  const values: Record<string, string> = {
    childBenefit: String(taxValues(plan.household.firstYear).childBenefit),
    assumptions: REQUIRED_ASSUMPTIONS.map((id) => `\`${id}\``).join(", "),
    example: JSON.stringify({ ...plan, scenarios }),
    fields: describeFields(),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (!(key in values)) throw new Error(`Unknown placeholder "${key}"`);
    return values[key]!;
  });
}
