import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { TemplateEditor } from "@/components/settings/template-editor";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { sourceLabel } from "@/lib/labels";
import { formatShortDateTime } from "@/lib/utils";
import { listIntegrations, listPrompts } from "@/server/services/settings-service";
import { requirePageRole } from "@/server/auth/guard";

export const metadata: Metadata = { title: "Settings" };

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requirePageRole("/settings");
  const [integrations, prompts] = await Promise.all([listIntegrations(), listPrompts()]);

  return (
    <AppShell currentPath="/settings" eyebrow="Configuration" title="Integrations and templates">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Connected accounts</CardTitle>
            <CardDescription>Simulated for this demo. No real account is connected and no credential is stored.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {integrations.map((integration) => (
              <div key={integration.id} className="rounded-[22px] border border-border bg-background/60 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold">{sourceLabel(integration.provider)}</p>
                  <span className="text-xs uppercase tracking-[0.18em] text-muted-foreground">{integration.status}</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {integration.status === "healthy" ? "Simulated as ready to use." : integration.status === "warning" ? "Simulated as needing review." : "Simulated as unavailable."}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Content templates</CardTitle>
            <CardDescription>
              The instructions an AI model would follow. This demo calls none, so editing them does not change the simulated drafts.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {prompts.map((prompt) => (
              <TemplateEditor
                key={prompt.id}
                id={prompt.id}
                name={sourceLabel(prompt.channel)}
                version={prompt.version}
                template={prompt.template}
                changed={prompt.updatedAt ? formatShortDateTime(prompt.updatedAt) : undefined}
              />
            ))}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
