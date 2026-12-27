import type { Metrics } from "../engine/index.ts";
import type { Plan } from "../schema.ts";
import { h, svg } from "./dom.ts";
import { STATUS_LABELS } from "./labels.ts";
import { statusDetail, statusOf, type Status } from "./model.ts";

const ICONS: Record<Status, string> = { lasts: "M3 8.5L6.5 12L13 4.5", tight: "M8 3V9M8 12V12.6", runsOut: "M4 4L12 12M12 4L4 12" };

/** Word, shape and color, so the status never depends on color alone. */
export const statusTag = (status: Status): HTMLElement =>
  h("span", { class: `status-tag ${status}` },
    svg("svg", { "aria-hidden": "true", width: 14, height: 14, viewBox: "0 0 16 16" },
      svg("path", { d: ICONS[status], fill: "none", stroke: "currentColor", "stroke-width": 2.6, "stroke-linecap": "round", "stroke-linejoin": "round" })),
    STATUS_LABELS[status].name);

export const statusLine = (plan: Plan, who: string, m: Metrics): HTMLElement =>
  h("div", { class: "status-line" }, statusTag(statusOf(m)),
    h("span", {}, statusOf(m) === "tight" ? `${statusDetail(plan, who, m)}. ${STATUS_LABELS.tight.explanation}` : STATUS_LABELS[statusOf(m)].explanation));

export const statusLegend = (): HTMLElement =>
  h("div", {}, h("dl", { class: "status-legend" }, ...(Object.keys(STATUS_LABELS) as Status[]).flatMap((s) => [h("dt", {}, statusTag(s)), h("dd", {}, STATUS_LABELS[s].explanation)])),
    h("p", { class: "soft small" }, "Das gilt für die angenommenen Renditen. Wie oft das Ersparte bei schwankenden Kursen reicht, steht in der Simulation unten."));
