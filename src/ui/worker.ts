import type { View } from "../engine/index.ts";
import { simulateRuns, type RunRange } from "../engine/montecarlo.ts";
import type { Plan } from "../schema.ts";

export interface Task {
  plan: Plan;
  views: View[];
  range: { seed: number; from: number; to: number };
}

self.onmessage = ({ data }: MessageEvent<Task>) => self.postMessage(simulateRuns(data.plan, data.views, data.range) satisfies RunRange[]);
