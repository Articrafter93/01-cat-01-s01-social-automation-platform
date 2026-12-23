import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { EventOrigin } from "@/components/publications/event-origin";
import { EventStatus } from "@/components/publications/event-status";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listExecutions } from "@/server/services/execution-service";
import { listPublications } from "@/server/services/publications-service";
import { requirePageRole } from "@/server/auth/guard";
import { count, latencyLabel, stageLabel } from "@/lib/labels";
import { averageLatency, summarizeByStage } from "@/lib/stage-summary";
import { formatCurrency } from "@/lib/utils";

export const metadata: Metadata = { title: "Observability" };

export const dynamic = "force-dynamic";

export default async function ObservabilityPage() {
  await requirePageRole("/observability");
  const [events, publications] = await Promise.all([listExecutions(), listPublications()]);
  const llmCost = events.reduce((sum, event) => sum + event.estimatedCostUsd, 0);
  const avgLatency = averageLatency(events);

  return (
    <AppShell currentPath="/observability" eyebrow="Observability" title="Costs, latencies and retries">
      <p className="mb-6 text-sm text-muted-foreground">
        The sample data comes with simulated costs and latencies. Your own actions are measured. The steps this demo
        skips are not, and they stay out of the averages.
      </p>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle className="text-2xl">Approximate cost</CardTitle></CardHeader>
          <CardContent><p className="font-display text-4xl">{formatCurrency(llmCost)}</p></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-2xl">Average latency</CardTitle></CardHeader>
          <CardContent><p className="font-display text-4xl">{latencyLabel(avgLatency ?? 0)}</p></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-2xl">Traced events</CardTitle></CardHeader>
          <CardContent><p className="font-display text-4xl">{events.length}</p></CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Summary by stage</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {summarizeByStage(events).map((stage) => (
            <div key={stage.label} className="flex items-center justify-between gap-3 rounded-[22px] border border-border bg-background/60 p-4 text-sm">
              <div>
                <p className="font-medium">{stage.label}</p>
                <p className="text-muted-foreground">
                  {count(stage.runs, "run")}
                  {stage.simulatedRuns > 0 ? `, ${stage.simulatedRuns} simulated` : null}
                </p>
              </div>
              <div className="text-right text-muted-foreground">
                <p>{stage.averageLatencyMs === null ? latencyLabel(0) : `${stage.averageLatencyMs} ms on average`}</p>
                <p>{formatCurrency(stage.totalCostUsd)}</p>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>All events</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {events.map((event) => (
            <div key={event.id} className="rounded-[22px] border border-border bg-background/60 p-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <p className="font-medium">{stageLabel(event.stage)}</p>
                <EventStatus event={event} />
              </div>
              <p className="mt-1 [overflow-wrap:anywhere] text-muted-foreground">{event.message}</p>
              <EventOrigin event={event} tasks={publications} />
              <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted-foreground">
                {event.simulated ? <span>Simulated</span> : null}
                <span>{latencyLabel(event.latencyMs)}</span>
                <span>{formatCurrency(event.estimatedCostUsd)}</span>
              </p>
            </div>
          ))}
        </CardContent>
      </Card>
    </AppShell>
  );
}
