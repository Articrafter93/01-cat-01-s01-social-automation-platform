import { type DraftUpdate, publicationCreateSchema } from "@/lib/schemas";
import { assertSafeSourceUrl } from "@/lib/security/url-policy";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import type {
  ApprovalDecision,
  Channel,
  ChannelDraft,
  ExecutionEvent,
  PublicationStatus,
  PublicationTask,
  PublishAttempt,
  SourceAsset,
} from "@/lib/types";
import { DomainError } from "@/lib/api/errors";
import { isRowId } from "@/lib/supabase/row-id";
import { ALLOWED_FROM, decisionMessage, type EditorialAction, NO_PENDING_REVIEW, transitionRefusal, withNote } from "@/lib/publication-transitions";
import {
  MAX_PUBLICATION_RETRIES,
  NOTHING_TO_RETRY,
  REQUEUEABLE_ATTEMPT_STATUSES,
  planRetry,
  retryEventMessage,
  type RetryPlan,
  retryRefusal,
  type RetryTarget,
  retryTargets,
} from "@/lib/retry-policy";
import { getVisitorId } from "@/server/demo/visitor";
import {
  approveDemoPublication,
  createDemoPublication,
  editDemoDraft,
  getDemoPublicationById,
  listDemoPublications,
  rejectDemoPublication,
  requestDemoApproval,
  retryDemoPublication,
} from "@/server/repositories/demo-store";

const directChannels: Channel[] = ["linkedin", "facebook", "instagram"];
const allowedSourceHosts =
  process.env.ALLOWED_SCRAPE_HOSTS?.split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean) ?? [];

type TaskRow = {
  id: string;
  correlation_id: string;
  source_url: string;
  normalized_url: string;
  source_type: "article" | "youtube";
  title: string;
  status: PublicationTask["status"];
  brand: string;
  locale: string;
  tone: string;
  editorial_notes: string | null;
  use_ai_image: boolean;
  requested_channels: Channel[];
  total_estimated_cost_usd: number;
  total_latency_ms: number;
  retry_count: number;
  last_run_stage: string;
  created_at: string;
  updated_at: string;
};

type SourceAssetRow = {
  id: string;
  task_id: string;
  source_type: "article" | "youtube";
  normalized_url: string;
  canonical_date: string;
  title: string;
  author: string | null;
  summary: string | null;
  transcript_status: SourceAsset["transcriptStatus"];
  extraction_status: SourceAsset["extractionStatus"];
};

type ChannelDraftRow = {
  id: string;
  task_id: string;
  channel: Channel;
  headline: string;
  body: string;
  character_count: number;
  requires_approval: boolean;
  approved_revision: number;
  validation_warnings: string[];
  image_prompt: string | null;
};

type ApprovalDecisionRow = {
  id: string;
  task_id: string;
  channel: Channel;
  status: ApprovalDecision["status"];
  reviewer_name: string | null;
  reviewed_at: string | null;
  note: string | null;
};

type PublishAttemptRow = {
  id: string;
  task_id: string;
  channel: Channel;
  account_id: string;
  idempotency_key: string;
  status: PublishAttempt["status"];
  published_at: string | null;
  external_post_id: string | null;
  last_error: string | null;
};

type ExecutionEventRow = {
  id: string;
  task_id: string;
  stage: string;
  status: ExecutionEvent["status"];
  message: string;
  created_at: string;
  latency_ms: number;
  estimated_cost_usd: number;
};

function buildCorrelationId() {
  return `corr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function mapTask(row: TaskRow): PublicationTask {
  return {
    id: row.id,
    correlationId: row.correlation_id,
    sourceUrl: row.source_url,
    normalizedUrl: row.normalized_url,
    sourceType: row.source_type,
    title: row.title,
    status: row.status,
    brand: row.brand,
    locale: row.locale,
    tone: row.tone,
    editorialNotes: row.editorial_notes ?? undefined,
    useAiImage: row.use_ai_image,
    requestedChannels: row.requested_channels,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastRunStage: row.last_run_stage,
    metrics: {
      totalEstimatedCostUsd: row.total_estimated_cost_usd,
      totalLatencyMs: row.total_latency_ms,
      retries: row.retry_count,
    },
  };
}

function mapSourceAsset(row: SourceAssetRow): SourceAsset {
  return {
    id: row.id,
    taskId: row.task_id,
    sourceType: row.source_type,
    normalizedUrl: row.normalized_url,
    canonicalDate: row.canonical_date,
    title: row.title,
    author: row.author ?? undefined,
    summary: row.summary ?? undefined,
    transcriptStatus: row.transcript_status,
    extractionStatus: row.extraction_status,
  };
}

function mapDraft(row: ChannelDraftRow): ChannelDraft {
  return {
    id: row.id,
    taskId: row.task_id,
    channel: row.channel,
    headline: row.headline,
    body: row.body,
    characterCount: row.character_count,
    // Fail closed, as the retry path does: the page and the API must agree on the approval gate.
    requiresApproval: row.requires_approval !== false,
    approvedRevision: row.approved_revision,
    validationWarnings: row.validation_warnings,
    imagePrompt: row.image_prompt ?? undefined,
  };
}

function mapApproval(row: ApprovalDecisionRow): ApprovalDecision {
  return {
    id: row.id,
    taskId: row.task_id,
    channel: row.channel,
    status: row.status,
    reviewer: row.reviewer_name ?? "Pending",
    reviewedAt: row.reviewed_at ?? undefined,
    note: row.note ?? undefined,
  };
}

function mapAttempt(row: PublishAttemptRow): PublishAttempt {
  return {
    id: row.id,
    taskId: row.task_id,
    channel: row.channel,
    accountId: row.account_id,
    idempotencyKey: row.idempotency_key,
    status: row.status,
    publishedAt: row.published_at ?? undefined,
    externalPostId: row.external_post_id ?? undefined,
    lastError: row.last_error ?? undefined,
  };
}

function mapEvent(row: ExecutionEventRow): ExecutionEvent {
  return {
    id: row.id,
    taskId: row.task_id,
    stage: row.stage,
    status: row.status,
    message: row.message,
    createdAt: row.created_at,
    latencyMs: row.latency_ms,
    estimatedCostUsd: row.estimated_cost_usd,
  };
}

// What an action really took, up to the moment it is recorded.
function elapsedMs(startedAt: number) {
  return Math.max(1, Math.round(performance.now() - startedAt));
}

/** Postgres's code for a row that repeats a unique value. */
const UNIQUE_VIOLATION = "23505";

function assertNoError(error: { message: string } | null) {
  if (error) {
    throw new Error(error.message);
  }
}

async function loadDraftMap(taskIds: string[]) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("channel_drafts")
    .select("*")
    .in("task_id", taskIds)
    .order("channel", { ascending: true });

  assertNoError(error);

  return (data as ChannelDraftRow[]).reduce<Record<string, ChannelDraft[]>>((acc, row) => {
    acc[row.task_id] = acc[row.task_id] ?? [];
    acc[row.task_id].push(mapDraft(row));
    return acc;
  }, {});
}

async function loadApprovalMap(taskIds: string[]) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from("approval_decisions").select("*").in("task_id", taskIds);
  assertNoError(error);

  return (data as ApprovalDecisionRow[]).reduce<Record<string, ApprovalDecision[]>>((acc, row) => {
    acc[row.task_id] = acc[row.task_id] ?? [];
    acc[row.task_id].push(mapApproval(row));
    return acc;
  }, {});
}

async function loadAttemptMap(taskIds: string[]) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from("publish_attempts").select("*").in("task_id", taskIds).order("created_at", { ascending: false });
  assertNoError(error);

  return (data as PublishAttemptRow[]).reduce<Record<string, PublishAttempt[]>>((acc, row) => {
    acc[row.task_id] = acc[row.task_id] ?? [];
    acc[row.task_id].push(mapAttempt(row));
    return acc;
  }, {});
}

export async function listPublications() {
  if (!hasSupabaseServerConfig()) {
    return listDemoPublications(await getVisitorId());
  }

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from("publication_tasks").select("*").order("created_at", { ascending: false });
  assertNoError(error);

  const tasks = (data as TaskRow[]) ?? [];
  if (tasks.length === 0) {
    return [];
  }

  const taskIds = tasks.map((task) => task.id);
  const [draftMap, approvalMap, attemptMap] = await Promise.all([loadDraftMap(taskIds), loadApprovalMap(taskIds), loadAttemptMap(taskIds)]);

  return tasks.map((task) => ({
    ...mapTask(task),
    drafts: draftMap[task.id] ?? [],
    approvals: approvalMap[task.id] ?? [],
    attempts: attemptMap[task.id] ?? [],
  }));
}

export async function getPublicationById(id: string) {
  if (!hasSupabaseServerConfig()) {
    return getDemoPublicationById(await getVisitorId(), id);
  }
  if (!isRowId(id)) {
    return null;
  }

  const supabase = getSupabaseServerClient();
  const [{ data: task, error: taskError }, { data: sourceAssets, error: sourceError }, { data: drafts, error: draftsError }, { data: approvals, error: approvalsError }, { data: attempts, error: attemptsError }, { data: events, error: eventsError }] =
    await Promise.all([
      supabase.from("publication_tasks").select("*").eq("id", id).maybeSingle(),
      supabase.from("source_assets").select("*").eq("task_id", id).order("canonical_date", { ascending: false }).limit(1),
      supabase.from("channel_drafts").select("*").eq("task_id", id).order("channel", { ascending: true }),
      supabase.from("approval_decisions").select("*").eq("task_id", id),
      supabase.from("publish_attempts").select("*").eq("task_id", id).order("created_at", { ascending: false }),
      supabase.from("execution_events").select("*").eq("task_id", id).order("created_at", { ascending: false }),
    ]);

  assertNoError(taskError);
  assertNoError(sourceError);
  assertNoError(draftsError);
  assertNoError(approvalsError);
  assertNoError(attemptsError);
  assertNoError(eventsError);

  const typedTask = task as TaskRow | null;
  if (!typedTask) {
    return null;
  }

  return {
    ...mapTask(typedTask),
    sourceAsset: (sourceAssets as SourceAssetRow[])[0] ? mapSourceAsset((sourceAssets as SourceAssetRow[])[0]) : null,
    drafts: ((drafts as ChannelDraftRow[]) ?? []).map(mapDraft),
    approvals: ((approvals as ApprovalDecisionRow[]) ?? []).map(mapApproval),
    attempts: ((attempts as PublishAttemptRow[]) ?? []).map(mapAttempt),
    events: ((events as ExecutionEventRow[]) ?? []).map(mapEvent),
  };
}

export async function createPublication(input: unknown, author: string) {
  const startedAt = performance.now();
  const parsed = publicationCreateSchema.parse(input);
  const safeSource = assertSafeSourceUrl(parsed.sourceUrl, allowedSourceHosts);

  if (!hasSupabaseServerConfig()) {
    return createDemoPublication(await getVisitorId(), author, parsed, safeSource.toString());
  }

  const supabase = getSupabaseServerClient();

  const { data: task, error: taskError } = await supabase
    .from("publication_tasks")
    .insert({
      correlation_id: buildCorrelationId(),
      source_url: parsed.sourceUrl,
      normalized_url: safeSource.toString(),
      source_type: parsed.sourceType,
      title: "Pending source extraction",
      status: "draft",
      brand: parsed.brand,
      locale: parsed.locale,
      tone: parsed.tone,
      editorial_notes: parsed.editorialNotes || null,
      use_ai_image: parsed.useAiImage,
      requested_channels: parsed.requestedChannels,
      total_estimated_cost_usd: 0,
      total_latency_ms: 0,
      retry_count: 0,
      last_run_stage: "ingest",
    })
    .select("*")
    .single();

  assertNoError(taskError);

  const typedTask = task as TaskRow;
  const approvalChannels = parsed.requestedChannels.filter((channel) => directChannels.includes(channel));

  if (approvalChannels.length > 0) {
    const { error } = await supabase.from("approval_decisions").insert(
      approvalChannels.map((channel) => ({
        task_id: typedTask.id,
        channel,
        status: "pending",
      })),
    );

    assertNoError(error);
  }

  const { error: eventError } = await supabase.from("execution_events").insert({
    task_id: typedTask.id,
    stage: "ingest",
    status: "ok",
    message: `Created by ${author} from the panel. Waiting for the execution layer.`,
    latency_ms: elapsedMs(startedAt),
    estimated_cost_usd: 0,
  });

  assertNoError(eventError);

  return mapTask(typedTask);
}

const CHANGED_MEANWHILE = "The publication changed in the meantime. Reload and try again.";

// Reads the task's status and refuses with a 409 what lib/publication-transitions.ts does not allow.
// False when the publication does not exist. The UPDATE that follows repeats the condition, so a
// status that changes in between is not overwritten.
async function assertTransition(id: string, action: EditorialAction): Promise<boolean> {
  if (!isRowId(id)) {
    return false;
  }

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from("publication_tasks").select("status").eq("id", id).maybeSingle();
  assertNoError(error);

  if (!data) {
    return false;
  }

  const refusal = transitionRefusal(action, (data as { status: PublicationStatus }).status);
  if (refusal) {
    throw new DomainError(refusal, 409);
  }

  return true;
}

// Before the task is claimed, so a decision nobody is waiting for changes nothing. False when this approver
// already wrote the last decision and the request failed before closing the task: repeating it closes it.
async function assertChannelWaits(id: string, channel: Channel, approver?: string): Promise<boolean> {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from("approval_decisions").select("channel, status, reviewer_name").eq("task_id", id);
  assertNoError(error);

  const decisions = (data ?? []) as Pick<ApprovalDecisionRow, "channel" | "status" | "reviewer_name">[];
  const own = decisions.find((decision) => decision.channel === channel);
  if (own?.status === "pending") {
    return true;
  }

  const onlyLeftToClose = decisions.every((decision) => decision.status === "approved");
  if (approver && own?.status === "approved" && own.reviewer_name === approver && onlyLeftToClose) {
    return false;
  }
  throw new DomainError(NO_PENDING_REVIEW, 409);
}

/**
 * Only the demo store edits drafts. On Supabase the status, the text, the decision and the event are separate
 * writes, so an approval could cross an edit and cover a text nobody reviewed. Until they are one transaction,
 * the page does not offer the editor and the API says so, instead of saving half of it.
 */
export function isDraftEditingAvailable(): boolean {
  return !hasSupabaseServerConfig();
}

export async function editDraft(id: string, channel: Channel, author: string, input: DraftUpdate) {
  if (!isDraftEditingAvailable()) {
    throw new DomainError("Editing a draft is not available with this database yet.", 501);
  }
  return editDemoDraft(await getVisitorId(), id, channel, author, input);
}

export async function requestApproval(id: string, reviewer: string, note?: string) {
  const startedAt = performance.now();
  if (!hasSupabaseServerConfig()) {
    return requestDemoApproval(await getVisitorId(), id, reviewer, note);
  }

  if (!(await assertTransition(id, "request-approval"))) {
    return null;
  }

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("publication_tasks")
    .update({
      status: "needs_approval",
      last_run_stage: "editorial-gate",
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .in("status", [...ALLOWED_FROM["request-approval"]])
    .select("*")
    .maybeSingle();

  assertNoError(error);
  if (!data) {
    throw new DomainError(CHANGED_MEANWHILE, 409);
  }

  // A resubmitted draft is reviewed again from scratch: an earlier decision was about earlier content.
  const { error: resetError } = await supabase
    .from("approval_decisions")
    .update({ status: "pending", reviewer_name: null, reviewed_at: null, note: null })
    .eq("task_id", id);
  assertNoError(resetError);

  const { error: eventError } = await supabase.from("execution_events").insert({
    task_id: id,
    stage: "request-approval",
    status: "needs_approval",
    message: withNote(`Approval requested by ${reviewer}.`, note),
    latency_ms: elapsedMs(startedAt),
    estimated_cost_usd: 0,
  });

  assertNoError(eventError);

  return mapTask(data as TaskRow);
}

/** Moves the task only while it still waits for a decision: null when somebody else moved it first. */
async function moveWaitingTask(id: string, status: PublicationStatus): Promise<TaskRow | null> {
  const { data, error } = await getSupabaseServerClient()
    .from("publication_tasks")
    .update({ status, last_run_stage: "approval", updated_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", [...ALLOWED_FROM.approve])
    .select("*")
    .maybeSingle();
  assertNoError(error);
  return data as TaskRow | null;
}

/** Approves one channel, or every one that nobody approved before: those keep the name of who did. */
async function writeApproval(id: string, reviewer: string, note?: string, channel?: Channel) {
  const query = getSupabaseServerClient()
    .from("approval_decisions")
    .update({
      status: "approved",
      reviewer_name: reviewer,
      reviewed_at: new Date().toISOString(),
      note: note ?? null,
    })
    .eq("task_id", id);

  if (!channel) {
    const { error } = await query.in("status", ["pending", "rejected"]);
    assertNoError(error);
    return;
  }

  // Two approvals of one channel can both have found it waiting. Only the first one writes.
  const { data: decided, error } = await query.eq("channel", channel).eq("status", "pending").select("channel");
  assertNoError(error);
  if ((decided ?? []).length === 0) {
    throw new DomainError(NO_PENDING_REVIEW, 409);
  }
}

/**
 * After one channel is approved, closes the task if it was the last one. What is left is counted after
 * writing. Counting before would let two crossed approvals each see the other as pending, and the task
 * would wait for a decision nobody owes.
 */
async function closeIfLastChannel(id: string): Promise<{ task: TaskRow; pending: boolean }> {
  const supabase = getSupabaseServerClient();
  // A rejected channel is left too: its rejection is from an earlier review that nobody has cleared yet.
  const { data: left, error: leftError } = await supabase.from("approval_decisions").select("channel").eq("task_id", id).in("status", ["pending", "rejected"]).limit(1);
  assertNoError(leftError);
  const pending = (left ?? []).length > 0;
  if (!pending) {
    await moveWaitingTask(id, "approved");
  }

  // A rejection can land after the claim. It wins: the task is a draft again and the decision just
  // written is cleared when it is sent for approval, so there is no approval to announce.
  const { data: current, error: currentError } = await supabase.from("publication_tasks").select("*").eq("id", id).maybeSingle();
  assertNoError(currentError);
  const task = current as TaskRow | null;
  if (!task || !["needs_approval", "approved"].includes(task.status)) {
    throw new DomainError(CHANGED_MEANWHILE, 409);
  }
  return { task, pending };
}

/** `revisions` is what the approver had on screen. Supabase does not compare it: nothing edits a draft there. */
export async function approvePublication(
  id: string,
  reviewer: string,
  note?: string,
  channel?: Channel,
  revisions?: Partial<Record<Channel, number>>,
) {
  const startedAt = performance.now();
  if (!hasSupabaseServerConfig()) {
    return approveDemoPublication(await getVisitorId(), id, reviewer, note, channel, revisions);
  }

  if (!(await assertTransition(id, "approve"))) {
    return null;
  }
  const toDecide = channel ? await assertChannelWaits(id, channel, reviewer) : true;

  // Claim the task before writing the decisions: if a rejection got there first, this matches no row and
  // nothing else is written.
  const claimed = await moveWaitingTask(id, channel ? "needs_approval" : "approved");
  if (!claimed) {
    throw new DomainError(CHANGED_MEANWHILE, 409);
  }
  if (toDecide) {
    await writeApproval(id, reviewer, note, channel);
  }

  const { task, pending } = channel ? await closeIfLastChannel(id) : { task: claimed, pending: false };

  const { error: eventError } = await getSupabaseServerClient().from("execution_events").insert({
    task_id: id,
    stage: "approve",
    status: pending ? "needs_approval" : "ok",
    message: withNote(decisionMessage(pending ? "Partly approved" : "Approved", reviewer, channel), note),
    latency_ms: elapsedMs(startedAt),
    estimated_cost_usd: 0,
  });

  assertNoError(eventError);

  return mapTask(task);
}

/** `revisions`, as in approvePublication. */
export async function rejectPublication(
  id: string,
  reviewer: string,
  note?: string,
  channel?: Channel,
  revisions?: Partial<Record<Channel, number>>,
) {
  const startedAt = performance.now();
  if (!hasSupabaseServerConfig()) {
    return rejectDemoPublication(await getVisitorId(), id, reviewer, note, channel, revisions);
  }

  if (!(await assertTransition(id, "reject"))) {
    return null;
  }
  if (channel) {
    await assertChannelWaits(id, channel);
  }

  const supabase = getSupabaseServerClient();

  const { data: task, error: taskError } = await supabase
    .from("publication_tasks")
    .update({
      status: "draft",
      last_run_stage: "revision",
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .in("status", [...ALLOWED_FROM.reject])
    .select("*")
    .maybeSingle();

  assertNoError(taskError);
  if (!task) {
    throw new DomainError(CHANGED_MEANWHILE, 409);
  }

  const rejectionQuery = supabase
    .from("approval_decisions")
    .update({
      status: "rejected",
      reviewer_name: reviewer,
      reviewed_at: new Date().toISOString(),
      note: note ?? null,
    })
    .eq("task_id", id);

  // Unlike an approval, this does not ask for a decision still pending. The task is a draft again already, so
  // a rejection wins over an approval that crossed it, and sending it for review clears every decision.
  const { error: rejectionError } = channel ? await rejectionQuery.eq("channel", channel) : await rejectionQuery;
  assertNoError(rejectionError);

  const { error: eventError } = await supabase.from("execution_events").insert({
    task_id: id,
    stage: "reject",
    status: "ok",
    message: withNote(decisionMessage("Rejected", reviewer, channel), note),
    latency_ms: elapsedMs(startedAt),
    estimated_cost_usd: 0,
  });

  assertNoError(eventError);

  return mapTask(task as TaskRow);
}

type AttemptRead = { id: string; status: PublishAttempt["status"]; idempotency_key: string; last_error: string | null };

/** Everything a retry decides on, read at once. Null when the publication does not exist. */
async function readForRetry(id: string) {
  const supabase = getSupabaseServerClient();
  const [task, assets, drafts, approvals, attempts] = await Promise.all([
    supabase.from("publication_tasks").select("*").eq("id", id).maybeSingle(),
    supabase.from("source_assets").select("*").eq("task_id", id).order("canonical_date", { ascending: false }).limit(1),
    supabase.from("channel_drafts").select("channel, approved_revision, requires_approval").eq("task_id", id),
    supabase.from("approval_decisions").select("channel, status").eq("task_id", id),
    supabase.from("publish_attempts").select("id, status, idempotency_key, last_error").eq("task_id", id),
  ]);
  for (const { error } of [task, assets, drafts, approvals, attempts]) assertNoError(error);

  return task.data
    ? {
        task: task.data as TaskRow,
        asset: (assets.data as SourceAssetRow[])[0],
        drafts: (drafts.data ?? []) as Array<{ channel: Channel; approved_revision: number; requires_approval: boolean | null }>,
        approvals: (approvals.data ?? []) as Array<{ channel: Channel; status: ApprovalDecision["status"] }>,
        attempts: (attempts.data ?? []) as AttemptRead[],
      }
    : null;
}

// Plan before writing anything (lib/retry-policy.ts): only the current draft of a channel that
// passes the editorial gate is a target; its failed or draft attempts go back to the queue and a
// target that never had an attempt gets one. Nothing to retry is a 409 that leaves the task untouched.
function planOrRefuse({ task, asset, drafts, approvals, attempts }: NonNullable<Awaited<ReturnType<typeof readForRetry>>>): RetryPlan {
  const refusal = retryRefusal(task.status, task.retry_count);
  if (refusal) {
    throw new DomainError(refusal, 409);
  }

  const targets = retryTargets({
    asset: asset ? { normalizedUrl: asset.normalized_url, canonicalDate: asset.canonical_date } : null,
    drafts: drafts.map((row) => ({
      channel: row.channel,
      approvedRevision: row.approved_revision,
      // Fail closed: anything but an explicit false keeps the draft behind the approval gate.
      requiresApproval: row.requires_approval !== false,
    })),
    approvals,
  });
  const plan = planRetry(
    attempts.map((row) => ({ id: row.id, status: row.status, idempotencyKey: row.idempotency_key })),
    targets,
  );
  if (!plan) {
    throw new DomainError(NOTHING_TO_RETRY, 409);
  }
  return plan;
}

// Claim the task with the values that were read, so two concurrent retries cannot both pass and a
// retry count changed in between is not overwritten: the second UPDATE matches no row.
async function claimForRetry(task: TaskRow): Promise<TaskRow> {
  const { data, error } = await getSupabaseServerClient()
    .from("publication_tasks")
    .update({
      status: "processing",
      last_run_stage: "retry",
      retry_count: task.retry_count + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", task.id)
    .eq("status", task.status)
    .eq("retry_count", task.retry_count)
    .lt("retry_count", MAX_PUBLICATION_RETRIES)
    .select("*")
    .maybeSingle();

  assertNoError(error);
  if (!data) {
    throw new DomainError("The publication changed while it was being retried. Reload and try again.", 409);
  }
  return data as TaskRow;
}

/** What one retry has queued so far, so a failure further on can put it back. */
type Queued = { requeued: AttemptRead[]; createdKeys: string[] };

async function requeueAttempts(ids: string[], attempts: AttemptRead[], queued: Queued) {
  if (ids.length === 0) return;
  // The status condition is part of the UPDATE: an attempt published in the meantime stays published.
  const { data, error } = await getSupabaseServerClient()
    .from("publish_attempts")
    .update({ status: "queued", last_error: null })
    .in("id", ids)
    .in("status", [...REQUEUEABLE_ATTEMPT_STATUSES])
    .select("id");
  assertNoError(error);
  const updated = new Set(((data ?? []) as Array<{ id: string }>).map((row) => row.id));
  queued.requeued = attempts.filter((attempt) => updated.has(attempt.id));
}

async function createAttempts(taskId: string, targets: RetryTarget[], queued: Queued) {
  if (targets.length === 0) return;
  const { error } = await getSupabaseServerClient().from("publish_attempts").insert(
    targets.map((target) => ({
      task_id: taskId,
      channel: target.channel,
      account_id: target.accountId,
      idempotency_key: target.idempotencyKey,
      status: "queued",
    })),
  );
  // The key leaves the task out on purpose: the same content on the same channel is one publication,
  // whichever task asks for it. The unique index refuses the second one, and the caller undoes the rest.
  if (error?.code === UNIQUE_VIOLATION) {
    throw new DomainError("Another publication already covers this content on one of these channels.", 409);
  }
  assertNoError(error);
  queued.createdKeys = targets.map((target) => target.idempotencyKey);
}

// Undo what this request did, so a failure leaves neither the task stuck in "processing" (which cannot
// be retried) nor attempts queued behind a task that says it was not retried. Best effort, and only rows
// still in the state this request left them in. A rollback write that fails is logged by its error code
// only (a message can repeat row values), so a half-undone retry leaves a trace in the server logs.
async function undoRetry(task: TaskRow, { requeued, createdKeys }: Queued) {
  const supabase = getSupabaseServerClient();
  const logRollbackError = (step: string, rollbackError: { code?: string } | null) => {
    if (rollbackError) console.error(`[retry] rollback of ${step} failed`, rollbackError.code || "unknown");
  };

  for (const attempt of requeued) {
    const { error } = await supabase
      .from("publish_attempts")
      .update({ status: attempt.status, last_error: attempt.last_error })
      .eq("id", attempt.id)
      .eq("status", "queued");
    logRollbackError("a requeued attempt", error);
  }
  if (createdKeys.length > 0) {
    const { error } = await supabase.from("publish_attempts").delete().in("idempotency_key", createdKeys).eq("status", "queued");
    logRollbackError("the new attempts", error);
  }
  const { error } = await supabase
    .from("publication_tasks")
    .update({ status: task.status, retry_count: task.retry_count, last_run_stage: task.last_run_stage })
    .eq("id", task.id)
    .eq("status", "processing");
  logRollbackError("the task", error);
}

export async function retryPublication(id: string, author: string) {
  const startedAt = performance.now();
  if (!hasSupabaseServerConfig()) {
    return retryDemoPublication(await getVisitorId(), id, author);
  }
  const read = isRowId(id) ? await readForRetry(id) : null;
  if (!read) {
    return null;
  }

  const plan = planOrRefuse(read);
  const updatedTask = await claimForRetry(read.task);

  const queued: Queued = { requeued: [], createdKeys: [] };
  try {
    await requeueAttempts(plan.requeueIds, read.attempts, queued);
    await createAttempts(id, plan.newAttempts, queued);

    const { error } = await getSupabaseServerClient().from("execution_events").insert({
      task_id: id,
      stage: "retry",
      status: "ok",
      message: withNote(`Retried by ${author}.`, retryEventMessage(queued.requeued.length, queued.createdKeys.length)),
      latency_ms: elapsedMs(startedAt),
      estimated_cost_usd: 0,
    });
    assertNoError(error);
  } catch (error) {
    // The original error is the one reported.
    await undoRetry(read.task, queued);
    throw error;
  }

  return mapTask(updatedTask);
}
