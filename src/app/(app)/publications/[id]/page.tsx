import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { ApprovalActions } from "@/components/publications/approval-actions";
import { draftOrigin, revisionsOf } from "@/lib/draft-rules";
import { channelOutcome, QUEUE_NOTE, stageLabel } from "@/lib/labels";
import type { ChannelDraft } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { retryBlockedReason } from "@/lib/retry-policy";
import { ChannelChip } from "@/components/publications/channel-chip";
import { DraftEditor } from "@/components/publications/draft-editor";
import { ExecutionTimeline } from "@/components/publications/execution-timeline";
import { StatusBadge } from "@/components/publications/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getPublicationById, isDraftEditingAvailable } from "@/server/services/publications-service";
import { requirePageRole } from "@/server/auth/guard";
import { actionsFor, canEditDrafts } from "@/server/auth/publication-actions";
import { resolveReviewerIdentity } from "@/server/auth/reviewer";

export const metadata: Metadata = { title: "Publication detail" };

export const dynamic = "force-dynamic";

/** Where the texts come from. Once a person changes one, it is no longer the demo's own, and its label says so. */
function DraftsOrigin({ drafts, sample }: { drafts: ChannelDraft[]; sample: boolean }) {
  const origins = drafts.map(draftOrigin);
  if (!origins.some(Boolean)) return null;
  const source = sample ? "part of the sample data" : "written from the URL and your form";
  return (
    <CardDescription>
      {`Simulated for this demo: ${source}. No AI model was called.`}
      {origins.includes("Edited") ? " The ones marked Edited were changed by a person." : null}
    </CardDescription>
  );
}

export default async function PublicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const role = await requirePageRole(`/publications/${id}`);
  const publication = await getPublicationById(id);

  if (!publication) {
    notFound();
  }

  const signedInAs = (await resolveReviewerIdentity()) ?? "the signed-in account";
  const canEdit = isDraftEditingAvailable() && canEditDrafts(role, publication.status);

  return (
    <AppShell currentPath="" eyebrow="Detail" title={publication.title}>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>Operational summary</CardTitle>
                  <CardDescription>{publication.status === "processing" ? QUEUE_NOTE : "Overview of the task and its progress."}</CardDescription>
                </div>
                <StatusBadge status={publication.status} />
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div className="rounded-[22px] border border-border bg-background/60 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Source</p>
                <p className="mt-2 text-sm font-medium [overflow-wrap:anywhere]">{publication.sourceUrl}</p>
              </div>
              <div className="rounded-[22px] border border-border bg-background/60 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Last stage</p>
                <p className="mt-2 text-sm font-medium">{stageLabel(publication.lastRunStage)}</p>
              </div>
              <div className="rounded-[22px] border border-border bg-background/60 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Channels</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {publication.requestedChannels.map((channel) => (
                    <ChannelChip key={channel} channel={channel} />
                  ))}
                </div>
              </div>
              <div className="rounded-[22px] border border-border bg-background/60 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Estimated cost</p>
                <p className="mt-2 text-sm font-medium">
                  {formatCurrency(publication.metrics.totalEstimatedCostUsd)}
                  {publication.metrics.simulated ? <span className="font-normal text-muted-foreground"> · Simulated</span> : null}
                </p>
              </div>
              <div className="rounded-[22px] border border-border bg-background/60 p-4 md:col-span-2">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Tone and language</p>
                <p className="mt-2 text-sm font-medium [overflow-wrap:anywhere]">
                  {publication.tone} · {publication.locale}
                </p>
              </div>
              {publication.editorialNotes ? (
                <div className="rounded-[22px] border border-border bg-background/60 p-4 md:col-span-2">
                  <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Editorial notes</p>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm">{publication.editorialNotes}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Drafts by channel</CardTitle>
              <DraftsOrigin drafts={publication.drafts} sample={publication.metrics.simulated === true} />
            </CardHeader>
            <CardContent className="space-y-4">
              {publication.drafts.map((draft) => (
                <DraftEditor key={draft.id} draft={draft} canEdit={canEdit} />
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Execution timeline</CardTitle>
            </CardHeader>
            <CardContent>
              <ExecutionTimeline events={publication.events} />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Quick actions</CardTitle>
              <CardDescription>What your role can do with this publication right now.</CardDescription>
            </CardHeader>
            <CardContent>
              <ApprovalActions
                publicationId={publication.id}
                actions={actionsFor(role, publication.status, retryBlockedReason(publication))}
                signedInAs={signedInAs}
                revisions={revisionsOf(publication.drafts)}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Status by channel</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {publication.requestedChannels.map((channel) => {
                const approval = publication.approvals.find((entry) => entry.channel === channel);
                const attempt = publication.attempts.find((entry) => entry.channel === channel);
                return (
                  <div key={channel} className="rounded-[22px] border border-border bg-background/60 p-4 text-sm">
                    <ChannelChip channel={channel} />
                    <p className="mt-3 break-words text-muted-foreground">
                      Review:{" "}
                      {!approval
                        ? "not required"
                        : approval.status === "pending"
                          ? publication.status === "draft"
                            ? "not requested yet"
                            : "pending"
                          : `${approval.status} by ${approval.reviewer}`}
                    </p>
                    <p className="mt-1 break-words text-muted-foreground">
                      Publishing: {channelOutcome(attempt)}
                    </p>
                  </div>
                );
              })}
              <p className="text-xs leading-5 text-muted-foreground">
                Publishing is simulated: the demo ends at approval and never posts to a real network.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
