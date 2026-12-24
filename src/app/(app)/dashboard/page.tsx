import type { Metadata } from "next";
import { Activity, CheckCheck, Clock3, Share2, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { MetricCard } from "@/components/dashboard/metric-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EventOrigin } from "@/components/publications/event-origin";
import { EventStatus } from "@/components/publications/event-status";
import { PublicationTable } from "@/components/publications/publication-table";
import { getDashboardData } from "@/server/services/execution-service";
import { listPublications } from "@/server/services/publications-service";
import { requirePageRole } from "@/server/auth/guard";
import { getRequiredRole } from "@/server/auth/policy";
import { roleLabels, stageLabel } from "@/lib/labels";
import { formatPercent } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

export const dynamic = "force-dynamic";

const PROTECTED_PAGES = ["/approvals", "/observability", "/settings"];

export default async function DashboardPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePageRole("/dashboard");
  const [dashboard, publications] = await Promise.all([getDashboardData(), listPublications()]);

  const params = (await searchParams) ?? {};
  // The notice only names a real protected page: the address bar must not be able to write in it.
  const deniedPath = PROTECTED_PAGES.find((path) => path === params.denied) ?? null;
  const requiredRole = deniedPath ? getRequiredRole(deniedPath) : null;
  const neededRoleLabel = requiredRole ? roleLabels[requiredRole] : null;

  const awaitingReview = publications.filter((task) => task.status === "needs_approval");
  const inProgress = publications.filter((task) => ["processing", "publishing"].includes(task.status));
  const channelsToReview = awaitingReview.flatMap((task) => task.approvals).filter((approval) => approval.status === "pending");
  const overallStatus = [
    { label: "Waiting for approval", value: awaitingReview.length, Icon: CheckCheck },
    { label: "Publishing in progress", value: inProgress.length, Icon: Clock3 },
    { label: "Channel reviews pending", value: channelsToReview.length, Icon: Share2 },
  ];

  return (
    <AppShell currentPath="/dashboard" eyebrow="Operational control" title="Editorial dashboard">
      {deniedPath ? (
        <div
          role="alert"
          className="mb-4 rounded-2xl border border-danger/50 bg-danger/12 px-4 py-3 text-sm font-semibold text-danger"
        >
          Access denied: <span className="font-bold">{deniedPath}</span> is restricted to the{" "}
          {neededRoleLabel ?? "required"} role. You were redirected to the dashboard.
        </div>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-5">
        <MetricCard label="URLs processed" value={String(dashboard.metrics.processed)} hint="Total volume of tracked tasks." />
        <MetricCard label="Pending" value={String(dashboard.metrics.pending)} hint="Drafts, reviews and queued jobs." />
        <MetricCard label="Approved" value={String(dashboard.metrics.approved)} hint="Every required review is done." />
        <MetricCard label="Published" value={String(dashboard.metrics.published)} hint="Out on every channel." />
        <MetricCard label="Failure rate" value={formatPercent(dashboard.metrics.failureRate)} hint="With a failed channel, over the total." />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_420px]">
        <Card>
          <CardHeader>
            <CardTitle>Active pipeline</CardTitle>
            <CardDescription>Every publication with its status, channels, cost and last stage.</CardDescription>
          </CardHeader>
          <CardContent>
            <PublicationTable tasks={publications} />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-2xl">
                <Sparkles className="h-5 w-5 text-primary" />
                Overall status
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {overallStatus.map(({ label, value, Icon }) => (
                <div key={label} className="flex items-center justify-between rounded-[22px] bg-background/60 px-4 py-3">
                  <span className="flex items-center gap-2 text-sm">
                    <Icon className="h-4 w-4 text-primary" aria-hidden="true" /> {label}
                  </span>
                  <span className="font-display text-xl font-semibold">{value}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-2xl">
                <Activity className="h-5 w-5 text-primary" />
                Recent events
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {dashboard.recentEvents.map((event) => (
                <div key={event.id} className="rounded-[22px] border border-border bg-background/60 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold">{stageLabel(event.stage)}</p>
                    <EventStatus event={event} />
                  </div>
                  <p className="mt-2 text-sm [overflow-wrap:anywhere] text-muted-foreground">{event.message}</p>
                  <EventOrigin event={event} tasks={publications} />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
