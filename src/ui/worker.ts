import type { View } from "../engine/index.ts";
import { runSimulation } from "../engine/montecarlo.ts";
import type { Plan } from "../schema.ts";

self.onmessage = ({ data }: MessageEvent<{ plan: Plan; view: View }>) => self.postMessage(runSimulation(data.plan, data.view));
