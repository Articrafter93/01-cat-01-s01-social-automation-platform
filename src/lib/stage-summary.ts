import { stageLabel } from "@/lib/labels";
import type { ExecutionEvent } from "@/lib/types";

export interface StageSummary {
  label: string;
  runs: number;
  /** Null when no run of this stage was timed. */
  averageLatencyMs: number | null;
  totalCostUsd: number;
  /** Runs whose latency and cost come with the sample data instead of being measured. */
  simulatedRuns: number;
}

/** Over the events that took some time. A step the demo skips has none, and would only pull the average down. */
export function averageLatency(events: Pick<ExecutionEvent, "latencyMs">[]): number | null {
  const timed = events.filter((event) => event.latencyMs > 0);
  return timed.length === 0 ? null : Math.round(timed.reduce((sum, event) => sum + event.latencyMs, 0) / timed.length);
}

/** One entry per stage, in the order in which each one last ran. Expects the newest event first. */
export function summarizeByStage(events: ExecutionEvent[]): StageSummary[] {
  const stages = new Map<string, ExecutionEvent[]>();
  for (const event of events) {
    const label = stageLabel(event.stage);
    stages.set(label, [...(stages.get(label) ?? []), event]);
  }

  return [...stages].map(([label, runs]) => ({
    label,
    runs: runs.length,
    averageLatencyMs: averageLatency(runs),
    totalCostUsd: runs.reduce((sum, event) => sum + event.estimatedCostUsd, 0),
    simulatedRuns: runs.filter((event) => event.simulated).length,
  }));
}
