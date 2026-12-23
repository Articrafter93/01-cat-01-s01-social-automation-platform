import type { ExecutionEvent } from "@/lib/types";
import { EventStatus } from "@/components/publications/event-status";
import { latencyLabel, stageLabel } from "@/lib/labels";
import { formatDateTime } from "@/lib/utils";

export function ExecutionTimeline({ events }: { events: ExecutionEvent[] }) {
  return (
    <ol className="space-y-4">
      {events.map((event) => (
        <li key={event.id} className="rounded-[22px] border border-border bg-background/60 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap">
            <div className="min-w-0">
              <p className="text-sm font-semibold">{stageLabel(event.stage)}</p>
              <p className="mt-1 text-sm [overflow-wrap:anywhere] text-muted-foreground">{event.message}</p>
            </div>
            <EventStatus event={event} />
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span>{formatDateTime(event.createdAt)}</span>
            {event.simulated ? <span>Simulated</span> : null}
            <span>{latencyLabel(event.latencyMs)}</span>
            <span>${event.estimatedCostUsd.toFixed(2)}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}
