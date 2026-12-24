import { DomainError } from "@/lib/api/errors";
import { DRAFT_CHANGED, draftWarnings, REVIEWED_TEXT_CHANGED } from "@/lib/draft-rules";
import { decisionMessage, type EditorialAction, NO_PENDING_REVIEW, transitionRefusal, withNote } from "@/lib/publication-transitions";
import { NOTHING_TO_RETRY, planRetry, retryEventMessage, retryRefusal, retryTargets } from "@/lib/retry-policy";
import { simulateContent } from "@/lib/simulated-drafts";
import { channelLabels, count, sourceLabel } from "@/lib/labels";
import type { DraftUpdate } from "@/lib/schemas";
import { TEMPLATE_CHANGED } from "@/lib/template-rules";
import type {
  Channel,
  ExecutionEvent,
  IntegrationBinding,
  PromptTemplate,
  PublicationTask,
  SourceType,
} from "@/lib/types";
import { computeDashboardMetrics, type Store } from "@/server/repositories/demo-seed";
import { loadState, updateState } from "@/server/repositories/persistence";

// Every function takes the visitor id first and works on that visitor's own copy. Reads go through
// loadState and changes through updateState, which applies them again if another action of the same
// visitor got there first. Nothing in this module outlives a call.

const directChannels: Channel[] = ["linkedin", "facebook", "instagram"];

/** Keeps one visitor's copy small: it is stored as a single value. */
export const MAX_DEMO_PUBLICATIONS = 25;

type CreatePublicationInput = {
  sourceUrl: string;
  sourceType: SourceType;
  brand: string;
  locale: string;
  tone: string;
  editorialNotes?: string;
  useAiImage: boolean;
  requestedChannels: Channel[];
};

/** The revision of each draft the approver had on screen, when the caller says it. */
type Reviewed = Partial<Record<Channel, number>> | undefined;

type PromptUpdateInput = {
  status?: "draft" | "active";
  template?: string;
  locale?: string;
  version?: number;
};

function buildId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** What the visitor's own actions really took, up to the moment they are recorded. */
function elapsedMs(startedAt: number) {
  return Math.max(1, Math.round(performance.now() - startedAt));
}

function touchTask(task: PublicationTask, patch: Partial<PublicationTask>) {
  Object.assign(task, patch, { updatedAt: new Date().toISOString() });
  return task;
}

function addEvent(state: Store, event: Omit<ExecutionEvent, "id" | "createdAt">) {
  state.executionEvents.unshift({
    id: buildId("event"),
    createdAt: new Date().toISOString(),
    ...event,
  });
}

function findTask(state: Store, id: string) {
  return state.publicationTasks.find((task) => task.id === id) ?? null;
}

/** Back to a review nobody has decided. */
function clearDecision(approval: Store["approvals"][number]) {
  approval.status = "pending";
  approval.reviewer = "Pending";
  delete approval.reviewedAt;
  delete approval.note;
}

function newestFirst<T extends { createdAt: string }>(entries: T[]) {
  return [...entries].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

function assertTransition(action: EditorialAction, task: PublicationTask) {
  const refusal = transitionRefusal(action, task.status);
  if (refusal) {
    throw new DomainError(refusal, 409);
  }
}

export async function listDemoPublications(visitorId: string) {
  const state = await loadState(visitorId);
  return newestFirst(state.publicationTasks).map((task) => ({
    ...task,
    drafts: state.channelDrafts.filter((draft) => draft.taskId === task.id),
    approvals: state.approvals.filter((approval) => approval.taskId === task.id),
    attempts: state.publishAttempts.filter((attempt) => attempt.taskId === task.id),
  }));
}

export async function getDemoPublicationById(visitorId: string, id: string) {
  const state = await loadState(visitorId);
  const task = findTask(state, id);
  if (!task) {
    return null;
  }

  return {
    ...task,
    sourceAsset:
      state.sourceAssets
        .filter((asset) => asset.taskId === id)
        .sort((a, b) => b.canonicalDate.localeCompare(a.canonicalDate))[0] ?? null,
    drafts: state.channelDrafts.filter((draft) => draft.taskId === id).sort((a, b) => a.channel.localeCompare(b.channel)),
    approvals: state.approvals.filter((approval) => approval.taskId === id),
    attempts: state.publishAttempts.filter((attempt) => attempt.taskId === id),
    events: newestFirst(state.executionEvents.filter((event) => event.taskId === id)),
  };
}

/**
 * Creates the task together with simulated content: one draft per channel, written from the URL text
 * and the form values. The events say what was simulated and the cost stays at zero.
 */
export async function createDemoPublication(
  visitorId: string,
  author: string,
  input: CreatePublicationInput,
  normalizedUrl: string,
) {
  const startedAt = performance.now();
  return updateState(visitorId, (state) => {
    if (state.publicationTasks.length >= MAX_DEMO_PUBLICATIONS) {
      throw new DomainError(`This demo keeps up to ${MAX_DEMO_PUBLICATIONS} publications per visitor.`, 409);
    }

    const requestedChannels = [...new Set(input.requestedChannels)];
    const content = simulateContent({ ...input, requestedChannels });
    const timestamp = new Date().toISOString();
    const task: PublicationTask = {
      id: buildId("task"),
      correlationId: buildId("corr"),
      sourceUrl: input.sourceUrl,
      normalizedUrl,
      sourceType: input.sourceType,
      title: content.title,
      status: "draft",
      brand: input.brand,
      locale: input.locale,
      tone: input.tone,
      ...(input.editorialNotes ? { editorialNotes: input.editorialNotes } : {}),
      useAiImage: input.useAiImage,
      requestedChannels,
      createdAt: timestamp,
      updatedAt: timestamp,
      lastRunStage: "generate-social-copy",
      metrics: {
        totalEstimatedCostUsd: 0,
        totalLatencyMs: 0,
        retries: 0,
      },
    };

    state.publicationTasks.unshift(task);
    state.sourceAssets.push({
      id: buildId("asset"),
      taskId: task.id,
      sourceType: input.sourceType,
      normalizedUrl,
      canonicalDate: timestamp.slice(0, 10),
      title: content.title,
      summary: content.summary,
      transcriptStatus: input.sourceType === "youtube" ? "missing" : "not_required",
      extractionStatus: "skipped",
    });

    for (const draft of content.drafts) {
      state.channelDrafts.push({
        id: buildId("draft"),
        taskId: task.id,
        requiresApproval: directChannels.includes(draft.channel),
        approvedRevision: 1,
        validationWarnings: draftWarnings(draft.channel, draft.body),
        simulated: true,
        ...draft,
      });
    }

    for (const channel of requestedChannels.filter((entry) => directChannels.includes(entry))) {
      state.approvals.push({ id: buildId("approval"), taskId: task.id, channel, status: "pending", reviewer: "Pending" });
    }

    const simulatedStep = { taskId: task.id, latencyMs: 0, estimatedCostUsd: 0, simulated: true };
    addEvent(state, {
      taskId: task.id,
      stage: "ingest",
      status: "ok",
      message: `Created by ${author} from the panel.`,
      latencyMs: elapsedMs(startedAt),
      estimatedCostUsd: 0,
    });
    addEvent(state, {
      ...simulatedStep,
      stage: "fetch-source",
      status: "skipped",
      message: "Simulated in this demo: the source was not downloaded.",
    });
    addEvent(state, {
      ...simulatedStep,
      stage: "generate-social-copy",
      status: "ok",
      message: `Simulated drafts written for ${count(content.drafts.length, "channel")}. No AI model was called.`,
    });
    return task;
  });
}

/**
 * Replaces the text of one channel, only while the publication is a draft and only over the revision it was
 * written on. The new text is a new revision, so its publishing key is a new one too. A decision about the old
 * text no longer counts: the channel waits for a review again. Null when there is no such draft.
 */
export async function editDemoDraft(visitorId: string, id: string, channel: Channel, author: string, input: DraftUpdate) {
  const startedAt = performance.now();
  return updateState(visitorId, (state) => {
    const task = findTask(state, id);
    const draft = state.channelDrafts.find((entry) => entry.taskId === id && entry.channel === channel);
    if (!task || !draft) {
      return null;
    }

    assertTransition("edit-draft", task);
    // Before the revision: the same text sent again, after a lost answer, is not a conflict nor a change.
    if (draft.headline === input.headline && draft.body === input.body) {
      return draft;
    }
    if (draft.approvedRevision !== input.revision) {
      throw new DomainError(DRAFT_CHANGED, 409);
    }

    draft.headline = input.headline;
    draft.body = input.body;
    draft.characterCount = input.body.length;
    draft.validationWarnings = draftWarnings(channel, input.body);
    draft.approvedRevision += 1;
    draft.edited = true;
    delete draft.simulated;
    for (const approval of state.approvals.filter((entry) => entry.taskId === id && entry.channel === channel)) {
      clearDecision(approval);
    }
    touchTask(task, { lastRunStage: "edit-draft" });

    // Who and which channel, never the text.
    addEvent(state, {
      taskId: id,
      stage: "edit-draft",
      status: "ok",
      message: `${channelLabels[channel]} draft edited by ${author}. It is now revision ${draft.approvedRevision}.`,
      latencyMs: elapsedMs(startedAt),
      estimatedCostUsd: 0,
    });
    return draft;
  });
}

export async function requestDemoApproval(visitorId: string, id: string, reviewer: string, note?: string) {
  const startedAt = performance.now();
  return updateState(visitorId, (state) => {
    const task = findTask(state, id);
    if (!task) {
      return null;
    }

    assertTransition("request-approval", task);
    touchTask(task, { status: "needs_approval", lastRunStage: "editorial-gate" });

    // A resubmitted draft is reviewed again from scratch: an earlier decision was about earlier content.
    for (const approval of state.approvals.filter((entry) => entry.taskId === id)) {
      clearDecision(approval);
    }

    addEvent(state, {
      taskId: id,
      stage: "request-approval",
      status: "needs_approval",
      message: withNote(`Approval requested by ${reviewer}.`, note),
      latencyMs: elapsedMs(startedAt),
      estimatedCostUsd: 0,
    });
    return task;
  });
}

/** Refuses a decision taken on a text that is not the one waiting now. The page always says which ones it showed. */
function assertReviewedText(state: Store, id: string, revisions: Reviewed) {
  const stale = state.channelDrafts.some((draft) => {
    const seen = revisions?.[draft.channel];
    return draft.taskId === id && seen !== undefined && seen !== draft.approvedRevision;
  });
  if (stale) {
    throw new DomainError(REVIEWED_TEXT_CHANGED, 409);
  }
}

function recordDecision(
  state: Store,
  id: string,
  decision: { status: "approved" | "rejected"; reviewer: string; note?: string; channel?: Channel },
) {
  const waits = (entry: Store["approvals"][number]) => entry.taskId === id && entry.channel === decision.channel && entry.status === "pending";
  if (decision.channel && !state.approvals.some(waits)) {
    throw new DomainError(NO_PENDING_REVIEW, 409);
  }

  // An approval of the whole publication leaves the channels somebody approved before under that name.
  const decides = (entry: Store["approvals"][number]) =>
    decision.channel ? entry.channel === decision.channel : entry.status !== "approved" || decision.status === "rejected";
  for (const approval of state.approvals) {
    if (approval.taskId === id && decides(approval)) {
      approval.status = decision.status;
      approval.reviewer = decision.reviewer;
      approval.reviewedAt = new Date().toISOString();
      approval.note = decision.note;
    }
  }
}

export async function approveDemoPublication(visitorId: string, id: string, reviewer: string, note?: string, channel?: Channel, revisions?: Reviewed) {
  const startedAt = performance.now();
  return updateState(visitorId, (state) => {
    const task = findTask(state, id);
    if (!task) {
      return null;
    }

    assertTransition("approve", task);
    assertReviewedText(state, id, revisions);
    recordDecision(state, id, { status: "approved", reviewer, note, channel });

    const pending = state.approvals.some((approval) => approval.taskId === id && approval.status === "pending");
    touchTask(task, { status: pending ? "needs_approval" : "approved", lastRunStage: "approval" });

    addEvent(state, {
      taskId: id,
      stage: "approve",
      status: pending ? "needs_approval" : "ok",
      message: withNote(decisionMessage(pending ? "Partly approved" : "Approved", reviewer, channel), note),
      latencyMs: elapsedMs(startedAt),
      estimatedCostUsd: 0,
    });
    return task;
  });
}

export async function rejectDemoPublication(visitorId: string, id: string, reviewer: string, note?: string, channel?: Channel, revisions?: Reviewed) {
  const startedAt = performance.now();
  return updateState(visitorId, (state) => {
    const task = findTask(state, id);
    if (!task) {
      return null;
    }

    assertTransition("reject", task);
    assertReviewedText(state, id, revisions);
    recordDecision(state, id, { status: "rejected", reviewer, note, channel });
    touchTask(task, { status: "draft", lastRunStage: "revision" });

    addEvent(state, {
      taskId: id,
      stage: "reject",
      status: "ok",
      message: withNote(decisionMessage("Rejected", reviewer, channel), note),
      latencyMs: elapsedMs(startedAt),
      estimatedCostUsd: 0,
    });
    return task;
  });
}

export async function retryDemoPublication(visitorId: string, id: string, author: string) {
  const startedAt = performance.now();
  return updateState(visitorId, (state) => {
    const task = findTask(state, id);
    if (!task) {
      return null;
    }

    const refusal = retryRefusal(task.status, task.metrics.retries);
    if (refusal) {
      throw new DomainError(refusal, 409);
    }

    // Plan before changing anything (lib/retry-policy.ts): only the current draft of a channel that
    // passes the editorial gate is a target, its failed or draft attempts go back to the queue, and a
    // target that never had an attempt gets one. A published attempt never goes back.
    const asset = state.sourceAssets
      .filter((entry) => entry.taskId === id)
      .sort((a, b) => b.canonicalDate.localeCompare(a.canonicalDate))[0];
    const targets = retryTargets({
      asset: asset ?? null,
      drafts: state.channelDrafts.filter((entry) => entry.taskId === id),
      approvals: state.approvals.filter((entry) => entry.taskId === id),
    });
    const taskAttempts = state.publishAttempts.filter((attempt) => attempt.taskId === id);
    const plan = planRetry(taskAttempts, targets);
    if (!plan) {
      throw new DomainError(NOTHING_TO_RETRY, 409);
    }

    touchTask(task, {
      status: "processing",
      lastRunStage: "retry",
      metrics: { ...task.metrics, retries: task.metrics.retries + 1 },
    });

    for (const attempt of taskAttempts) {
      if (plan.requeueIds.includes(attempt.id)) {
        attempt.status = "queued";
        attempt.statusAt = task.updatedAt;
        delete attempt.lastError;
      }
    }

    for (const target of plan.newAttempts) {
      state.publishAttempts.push({ id: buildId("publish"), taskId: id, ...target, status: "queued", statusAt: task.updatedAt });
    }

    addEvent(state, {
      taskId: id,
      stage: "retry",
      status: "ok",
      message: withNote(`Retried by ${author}.`, retryEventMessage(plan.requeueIds.length, plan.newAttempts.length)),
      latencyMs: elapsedMs(startedAt),
      estimatedCostUsd: 0,
    });
    return task;
  });
}

export async function listDemoExecutions(visitorId: string) {
  const state = await loadState(visitorId);
  return newestFirst(state.executionEvents);
}

export async function getDemoDashboardData(visitorId: string) {
  const state = await loadState(visitorId);
  return {
    metrics: computeDashboardMetrics(state.publicationTasks),
    recentEvents: newestFirst(state.executionEvents).slice(0, 6),
  };
}

export async function listDemoPrompts(visitorId: string): Promise<PromptTemplate[]> {
  const state = await loadState(visitorId);
  return [...state.promptTemplates].sort((a, b) =>
    `${a.brand}:${a.channel}:${b.version}`.localeCompare(`${b.brand}:${b.channel}:${a.version}`),
  );
}

/** Applies an edit and says what it changed, for the event. Refuses a text written on an older version. */
function applyPromptUpdate(prompt: PromptTemplate, input: PromptUpdateInput): string[] {
  const changes: string[] = [];
  if (input.template && input.template !== prompt.template) {
    if (input.version !== undefined && input.version !== prompt.version) {
      throw new DomainError(TEMPLATE_CHANGED, 409);
    }
    prompt.template = input.template;
    prompt.version += 1;
    changes.push(`It is now version ${prompt.version}.`);
  }
  if (input.status && input.status !== prompt.status) {
    prompt.status = input.status;
    changes.push(`Its status is now ${prompt.status}.`);
  }
  if (input.locale && input.locale !== prompt.locale) {
    prompt.locale = input.locale;
    changes.push(`Its language is now ${prompt.locale}.`);
  }
  return changes;
}

export async function updateDemoPrompt(visitorId: string, id: string, author: string, input: PromptUpdateInput) {
  const startedAt = performance.now();
  return updateState(visitorId, (state) => {
    const prompt = state.promptTemplates.find((entry) => entry.id === id);
    if (!prompt) {
      return null;
    }

    const changes = applyPromptUpdate(prompt, input);
    if (changes.length > 0) {
      prompt.updatedAt = new Date().toISOString();
      // Who, which one and what changed, never the text.
      addEvent(state, {
        taskId: null,
        stage: "edit-template",
        status: "ok",
        message: `${sourceLabel(prompt.channel)} template edited by ${author}. ${changes.join(" ")}`,
        latencyMs: elapsedMs(startedAt),
        estimatedCostUsd: 0,
      });
    }
    return prompt;
  });
}

export async function listDemoIntegrations(visitorId: string): Promise<IntegrationBinding[]> {
  const state = await loadState(visitorId);
  return [...state.integrationBindings].sort((a, b) => a.provider.localeCompare(b.provider));
}
