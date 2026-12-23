import Link from "next/link";
import { Fragment } from "react";
import { channelLabels, channelOutcome, QUEUE_NOTE, stageLabel } from "@/lib/labels";
import type { PublicationTask, PublishAttempt } from "@/lib/types";
import { formatCurrency, formatShortDateTime } from "@/lib/utils";
import { ChannelChip } from "@/components/publications/channel-chip";
import { StatusBadge } from "@/components/publications/status-badge";

/** `history` adds when each publication was created and changed, and what happened on each channel. */
export function PublicationTable({ tasks, history = false }: { tasks: Array<PublicationTask & { attempts: PublishAttempt[] }>; history?: boolean }) {
  return (
    <div className="grid gap-3">
      {tasks.map((task) => (
        <article key={task.id} className="rounded-[24px] border border-border bg-card p-4">
          <div className="flex flex-col items-start gap-3 lg:flex-row lg:justify-between">
            <div className="min-w-0">
              <h3 className="[overflow-wrap:anywhere] text-sm font-semibold leading-6 md:text-base">{task.title}</h3>
              <p className="mt-1 text-xs leading-5 [overflow-wrap:anywhere] text-muted-foreground">{task.sourceUrl}</p>
            </div>
            <StatusBadge status={task.status} />
          </div>
          {task.status === "processing" ? <p className="mt-2 text-xs text-muted-foreground">{QUEUE_NOTE}</p> : null}

          {history ? (
            <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
              <dt className="text-muted-foreground">Created</dt>
              <dd>{formatShortDateTime(task.createdAt)}</dd>
              <dt className="text-muted-foreground">Last change</dt>
              <dd>{formatShortDateTime(task.updatedAt)}</dd>
              {task.requestedChannels.map((channel) => (
                <Fragment key={channel}>
                  <dt className="text-muted-foreground">{channelLabels[channel]}</dt>
                  <dd className="break-words">{channelOutcome(task.attempts.find((attempt) => attempt.channel === channel))}</dd>
                </Fragment>
              ))}
            </dl>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {task.requestedChannels.map((channel) => (
                <ChannelChip key={channel} channel={channel} />
              ))}
            </div>
          )}

          <div className="mt-4 grid gap-3 text-xs text-muted-foreground sm:grid-cols-3">
            <div className="rounded-2xl bg-background/60 p-3">
              <span className="block uppercase tracking-[0.16em]">Cost</span>
              <strong className="mt-1 block text-sm text-foreground">{formatCurrency(task.metrics.totalEstimatedCostUsd)}</strong>
              {task.metrics.simulated ? <span className="block">Simulated</span> : null}
            </div>
            <div className="rounded-2xl bg-background/60 p-3 sm:col-span-2">
              <span className="block uppercase tracking-[0.16em]">Last stage</span>
              <strong className="mt-1 block break-words text-sm text-foreground">{stageLabel(task.lastRunStage)}</strong>
            </div>
          </div>

          <Link href={`/publications/${task.id}`} className="mt-4 inline-flex text-sm font-semibold text-primary underline-offset-4 hover:underline">
            Open detail<span className="sr-only">: {task.title}</span>
          </Link>
        </article>
      ))}
    </div>
  );
}
