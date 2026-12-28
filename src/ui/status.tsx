import { For } from "solid-js";
import type { Metrics } from "../engine/index.ts";
import type { Plan } from "../schema.ts";
import { STATUS_LABELS } from "./labels.ts";
import type { Change, Tone } from "./scenarios/compare.ts";
import { statusOf, type Status } from "./model.ts";
import { statusDetail } from "./wording.ts";

const ICONS: Record<Status, string> = { lasts: "M3 8.5L6.5 12L13 4.5", tight: "M8 3V9M8 12V12.6", runsOut: "M4 4L12 12M12 4L4 12" };

const Icon = (props: { status: Status }) => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16">
    <path d={ICONS[props.status]} fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);

const ARROWS: Record<Tone, string> = { better: "M8 13V3M3.5 7.5L8 3L12.5 7.5", worse: "M8 3V13M3.5 8.5L8 13L12.5 8.5", same: "M3 8H13", mixed: "M5 13V3M2 6L5 3L8 6M11 3V13M8 10L11 13L14 10" };

const Arrow = (props: { tone: Tone }) => (
  <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16">
    <path d={ARROWS[props.tone]} fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);

/** The text next to it says the same in words. */
export const ToneIcon = (props: { tone: Tone }) => <span class={["tone", props.tone]}><Arrow tone={props.tone} /></span>;
export const ChangeTag = (props: { change: Change }) => <span class={["tone", props.change.tone]}><Arrow tone={props.change.tone} />{props.change.text}</span>;

/** For lists without room for the word. Screen readers still get it. */
export const StatusIcon = (props: { status: Status }) => (
  <span class={["status-tag", "icon", props.status]}><Icon status={props.status} /><span class="visually-hidden">{STATUS_LABELS[props.status].name}</span></span>
);

/** Word, shape and color, so the status never depends on color alone. */
export const StatusTag = (props: { status: Status }) => (
  <span class={["status-tag", props.status]}>
    <Icon status={props.status} />
    {STATUS_LABELS[props.status].name}
  </span>
);

export const StatusLine = (props: { plan: Plan; who: string; metrics: Metrics }) => {
  const status = () => statusOf(props.metrics);
  return (
    <div class="status-line">
      <StatusTag status={status()} />
      <span>{status() === "tight" && `${statusDetail(props.plan, props.who, props.metrics)}. `}{STATUS_LABELS[status()].explanation}</span>
    </div>
  );
};

export const StatusLegend = () => (
  <div>
    <dl class="status-legend">
      <For each={Object.keys(STATUS_LABELS) as Status[]}>{(s) => <><dt><StatusTag status={s} /></dt><dd>{STATUS_LABELS[s].explanation}</dd></>}</For>
    </dl>
    <p class="soft small">Das gilt für die angenommenen Renditen. Wie oft das Ersparte bei schwankenden Kursen reicht, steht unter „Der ganze Plan“.</p>
  </div>
);
