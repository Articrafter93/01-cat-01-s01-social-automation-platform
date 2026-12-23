import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { NewPublicationForm } from "@/components/publications/new-publication-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageRole } from "@/server/auth/guard";

export const metadata: Metadata = { title: "New publication" };

export default async function NewPublicationPage() {
  await requirePageRole("/publications/new");
  return (
    <AppShell currentPath="/publications/new" eyebrow="Ingestion" title="New publication">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_360px]">
        <Card>
          <CardHeader>
            <CardTitle>Create editorial task</CardTitle>
            <CardDescription>
              Load a source, set the tone and choose the channels you want to work on.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <NewPublicationForm />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Before submitting</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-muted-foreground">
            <p>Check that the source is correct and that the editorial angle is clear.</p>
            <p>LinkedIn, Facebook and Instagram will go through review before being published.</p>
            <p>X and Threads drafts need no review of their own, but the publication still waits for approval.</p>
            <p>The task starts as a draft. Open it, change any text you want and request approval when you are happy with it.</p>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
