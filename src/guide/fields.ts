import { z } from "zod";
import { planSchema } from "../schema.ts";

type Json = z.core.JSONSchema.JSONSchema;

/** Says the same as the JSON Schema in about a third of its length, so that the whole guide fits into one message to an AI. */
export function describeFields(): string {
  const root = z.toJSONSchema(planSchema, { io: "input" });
  const at = (...path: (string | number)[]) => path.reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], root) as Json;
  // Shapes that occur more than once get a name. The schema says what they look like.
  const shared = new Map<string, string>();
  const definitions = [
    ["Anteile", at("properties", "events", "items", "oneOf", 4, "properties", "split")],
    ["Zeitpunkt", at("properties", "events", "items", "oneOf", 4, "properties", "when")],
    ["Steigerung", at("properties", "cashflows", "items", "oneOf", 0, "properties", "annualIncrease")],
    ["Ereignis", at("properties", "events", "items")],
  ] as const;
  const lines = definitions.map(([name, schema]) => {
    const text = shape(schema, 0);
    shared.set(JSON.stringify(plain(schema)), name);
    return `${name} = ${text}${comment(schema.description)}`;
  });
  return [...lines, `Plan = ${shape(root, 0)}`].join("\n");

  function shape(s: Json, depth: number): string {
    const name = shared.get(JSON.stringify(plain(s)));
    if (name) return name;
    checkKeywords(s);
    const options = s.oneOf ?? s.anyOf;
    if (options) return options.map((o) => shape(o as Json, depth)).join(" | ");
    if (s.const !== undefined) return JSON.stringify(s.const);
    if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(" | ");
    if (Array.isArray(s.type)) return s.type.map((type) => shape({ type } as Json, depth)).join(" | ");
    switch (s.type) {
      case "object": return object(s, depth);
      case "array": return `Liste${s.minItems ? ` (mindestens ${s.minItems})` : ""} von ${shape(s.items as Json, depth)}`;
      case "boolean": return "true | false";
      case "number": case "integer": return number(s);
      case "string": return text(s);
    }
    throw new Error(`Cannot describe ${JSON.stringify(s)}`);
  }

  function object(s: Json, depth: number): string {
    const indent = "  ".repeat(depth + 1);
    const fields = Object.entries(s.properties!).filter(([key]) => key !== "$schema").map(([key, value]) => {
      const field = value as Json;
      const start = `${indent}${key}${s.required?.includes(key) ? "" : "?"}: ${shape(field, depth + 1)}`;
      const preset = field.default === undefined ? "" : ` = ${JSON.stringify(field.default)}`;
      const known = definitions.some(([, d]) => d.description === field.description);
      return `${start}${preset}${known ? "" : comment(field.description)}`;
    });
    return `{\n${fields.join("\n")}\n${"  ".repeat(depth)}}`;
  }
}

const comment = (text?: string) => (text ? ` // ${text}` : "");

/** Description and default belong to the field, not to the shape. */
const plain = ({ description: _, default: __, ...shape }: Json) => shape;

function number({ type, minimum, maximum }: Json): string {
  const name = type === "integer" ? "ganze Zahl" : "Zahl";
  const from = minimum === undefined || minimum === Number.MIN_SAFE_INTEGER ? null : minimum;
  const to = maximum === undefined || maximum === Number.MAX_SAFE_INTEGER ? null : maximum;
  if (from === null && to === null) return name;
  return to === null ? `${name} ab ${from}` : from === null ? `${name} bis ${to}` : `${name} ${from} bis ${to}`;
}

const PATTERNS = new Map([["^[a-z][a-z0-9-]*$", "id"], ["^\\d{4}-(0[1-9]|1[0-2])$", "Monat"]]);
function text(s: Json): string {
  if (s.format === "date") return "Tag";
  if (!s.pattern) return s.minLength ? "Text (nicht leer)" : "Text";
  const name = PATTERNS.get(s.pattern);
  if (!name) throw new Error(`Unknown pattern ${s.pattern}`);
  return name;
}

/** A rule added to the schema must not go missing here without notice. */
const KNOWN = new Set(["$schema", "type", "properties", "required", "additionalProperties", "items", "minItems", "minLength", "oneOf", "anyOf", "const", "enum", "minimum", "maximum", "pattern", "format", "default", "description"]);
function checkKeywords(s: Json): void {
  for (const key of Object.keys(s)) if (!KNOWN.has(key)) throw new Error(`Cannot describe "${key}"`);
}
