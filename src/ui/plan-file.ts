import { z } from "zod";
import { planSchema, type Plan } from "../schema.ts";

/** Reads the text of a plan file, or says what is wrong with it. */
export function parsePlan(text: string): { plan: Plan } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { error: `Die Datei ist kein gültiges JSON: ${(error as Error).message}` };
  }
  const result = planSchema.safeParse(raw);
  return result.success ? { plan: result.data } : { error: z.prettifyError(result.error) };
}
