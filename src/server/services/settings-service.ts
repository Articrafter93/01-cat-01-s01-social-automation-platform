import { promptTemplateUpdateSchema } from "@/lib/schemas";
import { DomainError } from "@/lib/api/errors";
import { isRowId } from "@/lib/supabase/row-id";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { TEMPLATE_CHANGED } from "@/lib/template-rules";
import type { PromptTemplate } from "@/lib/types";
import { getVisitorId } from "@/server/demo/visitor";
import { listDemoIntegrations, listDemoPrompts, updateDemoPrompt } from "@/server/repositories/demo-store";

type PromptTemplateRow = {
  id: string;
  brand: string;
  channel: string;
  locale: string;
  content_type: string;
  version: number;
  status: "draft" | "active";
  template: string;
};

type IntegrationBindingRow = {
  id: string;
  provider: string;
  environment: "dev" | "staging" | "prod";
  status: "healthy" | "warning" | "disconnected";
  scopes: string[];
  last_rotated_at: string;
};

function assertNoError(error: { message: string } | null) {
  if (error) {
    throw new Error(error.message);
  }
}

function mapPrompt(prompt: PromptTemplateRow): PromptTemplate {
  return {
    id: prompt.id,
    brand: prompt.brand,
    channel: prompt.channel as PromptTemplate["channel"],
    locale: prompt.locale,
    contentType: prompt.content_type as PromptTemplate["contentType"],
    version: prompt.version,
    status: prompt.status,
    template: prompt.template,
  };
}

export async function listPrompts() {
  if (!hasSupabaseServerConfig()) {
    return listDemoPrompts(await getVisitorId());
  }

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("prompt_templates")
    .select("*")
    .order("brand", { ascending: true })
    .order("channel", { ascending: true })
    .order("version", { ascending: false });

  assertNoError(error);

  return ((data as PromptTemplateRow[]) ?? []).map(mapPrompt);
}

type PromptTemplateUpdate = ReturnType<typeof promptTemplateUpdateSchema.parse>;

/** What the edit changes in the row that was read. Refuses a text written on an older version. */
function templateChanges(current: PromptTemplateRow, update: PromptTemplateUpdate) {
  const newText = update.template !== undefined && update.template !== current.template;
  if (newText && update.version !== undefined && update.version !== current.version) {
    throw new DomainError(TEMPLATE_CHANGED, 409);
  }

  return {
    ...(update.status ? { status: update.status } : {}),
    ...(newText ? { template: update.template, version: current.version + 1 } : {}),
    ...(update.locale ? { locale: update.locale } : {}),
  };
}

export async function updatePrompt(id: string, input: unknown, author: string) {
  const parsed = promptTemplateUpdateSchema.parse(input);

  if (!hasSupabaseServerConfig()) {
    return updateDemoPrompt(await getVisitorId(), id, author, parsed);
  }

  // This backend records no event: its execution_events belong to a publication, and a template has none.
  if (!isRowId(id)) {
    return null;
  }

  const supabase = getSupabaseServerClient();
  const { data: row, error: readError } = await supabase.from("prompt_templates").select("*").eq("id", id).maybeSingle();
  assertNoError(readError);
  if (!row) {
    return null;
  }

  const current = row as PromptTemplateRow;
  const changes = templateChanges(current, parsed);
  if (Object.keys(changes).length === 0) {
    return mapPrompt(current);
  }

  // Only over the version that was read, so two edits that cross cannot both become the next one.
  const { data, error } = await supabase
    .from("prompt_templates")
    .update(changes)
    .eq("id", id)
    .eq("version", current.version)
    .select("*")
    .maybeSingle();
  assertNoError(error);
  if (!data) {
    throw new DomainError(TEMPLATE_CHANGED, 409);
  }

  return mapPrompt(data as PromptTemplateRow);
}

export async function listIntegrations() {
  if (!hasSupabaseServerConfig()) {
    return listDemoIntegrations(await getVisitorId());
  }

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from("integration_bindings").select("*").order("provider", { ascending: true });
  assertNoError(error);

  return ((data as IntegrationBindingRow[]) ?? []).map((integration) => ({
    id: integration.id,
    provider: integration.provider,
    environment: integration.environment,
    status: integration.status,
    scopes: integration.scopes,
    lastRotatedAt: integration.last_rotated_at,
  }));
}


