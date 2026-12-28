import { For } from "solid-js";
import { ChangeTag, ToneIcon } from "../status.tsx";
import type { Verdict } from "./compare.ts";

/** What the variant changes, the most important first. */
export const Result = (props: { verdict: Verdict; same: boolean; failed?: boolean }) => (
  <>
    <h2 class="result">{!props.same && props.verdict.tone && <ToneIcon tone={props.verdict.tone} />}{props.same ? "Noch wie im Basisplan" : props.verdict.headline}</h2>
    <dl class="outcomes">
      <For each={props.verdict.figures}>
        {(f) => (
          <div class={{ minor: f.minor === true }}>
            <dt>{f.name}</dt>
            <dd><strong>{props.failed && f.value === "…" ? "–" : f.value}</strong>{f.note && <> <span class="note">{f.note}</span></>}</dd>
            <dd class="change">{!props.same && f.change && <ChangeTag change={f.change} />}</dd>
          </div>
        )}
      </For>
    </dl>
  </>
);
