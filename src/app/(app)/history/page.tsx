import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { PublicationTable } from "@/components/publications/publication-table";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { listPublications } from "@/server/services/publications-service";
import { requirePageRole } from "@/server/auth/guard";

export const metadata: Metadata = { title: "History" };

export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  await requirePageRole("/history");
  const tasks = await listPublications();

  return (
    <AppShell currentPath="/history" eyebrow="Traceability" title="History and executions">
      <Card>
        <CardHeader>
          <CardTitle>Every publication, channel by channel</CardTitle>
          <CardDescription>
            How each channel ended and when, with the cost and the last stage. The full timeline is in the detail of each
            publication. Publishing is simulated: nothing was posted.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PublicationTable tasks={tasks} history />
        </CardContent>
      </Card>
    </AppShell>
  );
}
