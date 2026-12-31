import { formatPlan, type Plan } from "../schema.ts";

/** Today in the time zone of the reader, as in the plan file. */
export function today(now = new Date()): string {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

/** Hands the plan over as a new file. The name says when and why it was saved. */
export function downloadPlan(plan: Plan, reason: string): void {
  // Draft: the viewer allows no downloads.
  if (import.meta.env.MODE === "draft") return;
  const url = URL.createObjectURL(new Blob([formatPlan(plan)], { type: "application/json" }));
  Object.assign(document.createElement("a"), { href: url, download: `plan-${today()}-${reason}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
