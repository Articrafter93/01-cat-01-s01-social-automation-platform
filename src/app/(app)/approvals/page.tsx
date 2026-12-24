import type { Metadata } from "next";
import { CheckCheck } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { ApprovalActions } from "@/components/publications/approval-actions";
import { DraftText } from "@/components/publications/draft-text";
import { StatusBadge } from "@/components/publications/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { revisionsOf } from "@/lib/draft-rules";
import { listPublications } from "@/server/services/publications-service";
import { requirePageRole } from "@/server/auth/guard";
import { actionsFor } from "@/server/auth/publication-actions";
import { resolveReviewerIdentity } from "@/server/auth/reviewer";

export const metadata: Metadata = { title: "Approval inbox" };

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const role = await requirePageRole("/approvals");
  const signedInAs = (await resolveReviewerIdentity()) ?? "the signed-in account";
  const tasks = (await listPublications()).filter((task) => task.status === "needs_approval");

  return (
    <AppShell currentPath="/approvals" eyebrow="Editorial gate" title="Approval inbox" showAnnouncements>
      <div className="space-y-6">
        {tasks.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-16 text-center">
              <CheckCheck className="h-8 w-8 text-primary" />
              <p className="text-base font-semibold">You&apos;re all caught up</p>
              <p className="max-w-md text-sm text-muted-foreground">
                No publications are pending approval right now. New tasks that reach the editorial gate will appear here.
              </p>
            </CardContent>
          </Card>
        ) : null}
        {tasks.map((task) => (
          <Card key={task.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>{task.title}</CardTitle>
                  <CardDescription className="[overflow-wrap:anywhere]">{task.sourceUrl}</CardDescription>
                </div>
                <StatusBadge status={task.status} />
              </div>
            </CardHeader>
            <CardContent className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_340px]">
              <div className="space-y-4">
                {(task.drafts ?? []).map((draft) => (
                  <div key={draft.id} className="rounded-[24px] border border-border bg-background/60 p-4">
                    <DraftText draft={draft} />
                  </div>
                ))}
              </div>

              <div className="rounded-[24px] border border-border bg-background/60 p-4">
                <p className="text-sm font-semibold">Actions</p>
                <p className="mt-1 text-sm text-muted-foreground">Approve or send the task back for changes from here.</p>
                <div className="mt-4">
                  <ApprovalActions
                    publicationId={task.id}
                    actions={actionsFor(role, task.status, null)}
                    signedInAs={signedInAs}
                    revisions={revisionsOf(task.drafts)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </AppShell>
  );
}
