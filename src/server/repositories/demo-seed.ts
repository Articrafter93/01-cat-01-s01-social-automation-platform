import type {
  ApprovalDecision,
  Channel,
  ChannelDraft,
  DashboardMetrics,
  ExecutionEvent,
  IntegrationBinding,
  PromptTemplate,
  PublicationTask,
  PublishAttempt,
  SourceAsset,
} from "@/lib/types";
import { DEMO_BRAND } from "@/lib/brand";
import { buildPublishIdempotencyKey } from "@/lib/publishing/idempotency";

/** Everything one visitor can see and change. Plain JSON, so it can be stored as a single value. */
export type Store = {
  /** Goes up with every change, so a write can tell whether someone else wrote first. */
  version: number;
  /** Which write left the copy like this, so a write whose answer was lost can recognize itself. */
  lastWriteId?: string;
  publicationTasks: PublicationTask[];
  sourceAssets: SourceAsset[];
  channelDrafts: ChannelDraft[];
  approvals: ApprovalDecision[];
  publishAttempts: PublishAttempt[];
  executionEvents: ExecutionEvent[];
  promptTemplates: PromptTemplate[];
  integrationBindings: IntegrationBinding[];
};

const MINUTE = 1000 * 60;
/** In minutes, which is what the seed counts back in. */
const DAY = 60 * 24;
const TEMPLATE_CHANGES = { base: 6 * DAY, linkedin: 2 * DAY };
const AUTHOR = "editor@example.com";
const REVIEWER = "approver@example.com";
const ADMIN = "admin@example.com";

const SOURCES = {
  task_001: { normalizedUrl: "https://example.com/insights/enterprise-social-ai", canonicalDate: "2026-04-09" },
  task_002: { normalizedUrl: "https://video.example.com/watch/automation-governance", canonicalDate: "2026-04-08" },
  task_003: { normalizedUrl: "https://example.com/insights/retry-ready-editorial-calendar", canonicalDate: "2026-04-10" },
} as const;

function idempotencyKey(taskId: keyof typeof SOURCES, channel: Channel, approvedRevision: number) {
  return buildPublishIdempotencyKey({ ...SOURCES[taskId], channel, accountId: `${channel}-main`, approvedRevision });
}

// The character count is measured, never typed by hand, so the interface cannot show a wrong one. The demo
// calls no model for these texts either, so they carry the same label as the drafts of a new publication.
function draft(input: Omit<ChannelDraft, "characterCount" | "validationWarnings"> & { validationWarnings?: string[] }): ChannelDraft {
  return { validationWarnings: [], simulated: true, ...input, characterCount: input.body.length };
}

/**
 * A fresh copy of the demo data. A function and not a shared constant: every visitor gets their own
 * objects, with dates relative to the moment they arrive.
 */
export function seedStore(now: Date = new Date()): Store {
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE).toISOString();

  const publicationTasks: PublicationTask[] = [
    {
      id: "task_001",
      correlationId: "corr_20260409_001",
      sourceUrl: SOURCES.task_001.normalizedUrl,
      normalizedUrl: SOURCES.task_001.normalizedUrl,
      sourceType: "article",
      title: "How enterprise editorial teams can automate social publishing safely",
      status: "needs_approval",
      brand: DEMO_BRAND,
      locale: "en-US",
      tone: "Clear executive",
      editorialNotes: "Lead with the approval gate. Avoid any claim we cannot source.",
      useAiImage: true,
      requestedChannels: ["linkedin", "facebook", "instagram", "x"],
      createdAt: ago(180),
      updatedAt: ago(8),
      lastRunStage: "editorial-gate",
      metrics: { totalEstimatedCostUsd: 1.93, totalLatencyMs: 6069, retries: 0, simulated: true },
    },
    {
      id: "task_002",
      correlationId: "corr_20260409_002",
      sourceUrl: SOURCES.task_002.normalizedUrl,
      normalizedUrl: SOURCES.task_002.normalizedUrl,
      sourceType: "youtube",
      title: "Automation governance for multi-channel marketing",
      status: "published",
      brand: DEMO_BRAND,
      locale: "en-US",
      tone: "Analytical premium",
      useAiImage: false,
      requestedChannels: ["linkedin", "facebook", "instagram"],
      createdAt: ago(480),
      updatedAt: ago(90),
      lastRunStage: "publish-channel",
      metrics: { totalEstimatedCostUsd: 0.18, totalLatencyMs: 11061, retries: 0, simulated: true },
    },
    {
      // Seeded so the demo always has something the Retry button can act on: LinkedIn went out,
      // Facebook failed with a temporary error, and both channels are approved.
      id: "task_003",
      correlationId: "corr_20260410_003",
      sourceUrl: SOURCES.task_003.normalizedUrl,
      normalizedUrl: SOURCES.task_003.normalizedUrl,
      sourceType: "article",
      title: "Planning an editorial calendar that survives a failed channel",
      status: "partially_published",
      brand: DEMO_BRAND,
      locale: "en-US",
      tone: "Clear executive",
      useAiImage: false,
      requestedChannels: ["linkedin", "facebook"],
      createdAt: ago(300),
      updatedAt: ago(45),
      lastRunStage: "publish-channel",
      metrics: { totalEstimatedCostUsd: 0.12, totalLatencyMs: 9172, retries: 0, simulated: true },
    },
  ];

  const sourceAssets: SourceAsset[] = [
    {
      id: "asset_001",
      taskId: "task_001",
      sourceType: "article",
      ...SOURCES.task_001,
      title: "How enterprise editorial teams can automate social publishing safely",
      author: "Editorial Ops Weekly",
      summary: "A framework for editorial automation with approvals, observability and idempotent publishing.",
      transcriptStatus: "not_required",
      extractionStatus: "ok",
    },
    {
      id: "asset_002",
      taskId: "task_002",
      sourceType: "youtube",
      ...SOURCES.task_002,
      title: "Automation governance for multi-channel marketing",
      transcriptStatus: "available",
      extractionStatus: "ok",
    },
    {
      id: "asset_003",
      taskId: "task_003",
      sourceType: "article",
      ...SOURCES.task_003,
      title: "Planning an editorial calendar that survives a failed channel",
      author: "Editorial Ops Weekly",
      summary: "How to keep a multi-channel calendar on track when one network fails, without publishing twice.",
      transcriptStatus: "not_required",
      extractionStatus: "ok",
    },
  ];

  const channelDrafts: ChannelDraft[] = [
    draft({
      id: "draft_001",
      taskId: "task_001",
      channel: "linkedin",
      headline: "Nothing goes out until someone approves it",
      body: "Every post waits at one approval gate. Only then does it publish, channel by channel, and each step leaves a trace.",
      requiresApproval: true,
      approvedRevision: 2,
      edited: true,
      imagePrompt: "Editorial control room with teal accents and premium publishing dashboard.",
    }),
    draft({
      id: "draft_002",
      taskId: "task_001",
      channel: "facebook",
      headline: "First the approval, then the post",
      body: "A person signs off every post before it goes out. After that, each channel publishes once, with a record and no duplicates.",
      requiresApproval: true,
      approvedRevision: 2,
      edited: true,
    }),
    draft({
      id: "draft_003",
      taskId: "task_001",
      channel: "instagram",
      headline: "A serious editorial system",
      body: "Modular automation, upfront approval and real observability for every publication.",
      requiresApproval: true,
      approvedRevision: 1,
      validationWarnings: ["Add extended caption and curated hashtags."],
    }),
    draft({
      id: "draft_004",
      taskId: "task_001",
      channel: "x",
      headline: "Control first, then speed",
      body: "Automate the publishing, not the judgment: one approval gate, one timeline, zero duplicate posts.",
      requiresApproval: false,
      approvedRevision: 1,
    }),
    draft({
      id: "draft_005",
      taskId: "task_002",
      channel: "linkedin",
      headline: "Who owns the automation when it is wrong?",
      body: "Governance is the part of marketing automation nobody demos. Name an owner, a gate and a rollback before you scale.",
      requiresApproval: true,
      approvedRevision: 1,
    }),
    draft({
      id: "draft_006",
      taskId: "task_002",
      channel: "facebook",
      headline: "Three rules before you automate a channel",
      body: "One owner per channel, one approval per post, one place to see what went out. Everything else can wait.",
      requiresApproval: true,
      approvedRevision: 1,
    }),
    draft({
      id: "draft_007",
      taskId: "task_002",
      channel: "instagram",
      headline: "Governance, in one carousel",
      body: "Owner. Gate. Log. Three slides your team can apply this week, whatever tools you use.",
      requiresApproval: true,
      approvedRevision: 1,
    }),
    draft({
      id: "draft_008",
      taskId: "task_003",
      channel: "linkedin",
      headline: "A calendar that bends instead of breaking",
      body: "When one network fails, the rest of the plan should still ship, and the retry should never post twice.",
      requiresApproval: true,
      approvedRevision: 1,
    }),
    draft({
      id: "draft_009",
      taskId: "task_003",
      channel: "facebook",
      headline: "One failed channel, zero duplicates",
      body: "Retry only what failed, keep the same idempotency key, and leave the published posts alone.",
      requiresApproval: true,
      approvedRevision: 1,
    }),
  ];

  const approved = (id: string, taskId: string, channel: Channel, minutes: number): ApprovalDecision => ({
    id,
    taskId,
    channel,
    status: "approved",
    reviewer: REVIEWER,
    reviewedAt: ago(minutes),
  });
  const pending = (id: string, taskId: string, channel: Channel): ApprovalDecision => ({
    id,
    taskId,
    channel,
    status: "pending",
    reviewer: "Pending",
  });

  const approvals: ApprovalDecision[] = [
    pending("approval_001", "task_001", "linkedin"),
    pending("approval_002", "task_001", "facebook"),
    pending("approval_003", "task_001", "instagram"),
    approved("approval_004", "task_002", "linkedin", 120),
    approved("approval_005", "task_002", "facebook", 120),
    approved("approval_006", "task_002", "instagram", 120),
    approved("approval_007", "task_003", "linkedin", 120),
    approved("approval_008", "task_003", "facebook", 120),
  ];

  const published = (
    id: string,
    taskId: keyof typeof SOURCES,
    channel: Channel,
    minutes: number,
    externalPostId: string,
  ): PublishAttempt => ({
    id,
    taskId,
    channel,
    accountId: `${channel}-main`,
    idempotencyKey: idempotencyKey(taskId, channel, 1),
    status: "published",
    publishedAt: ago(minutes),
    externalPostId,
  });

  const publishAttempts: PublishAttempt[] = [
    published("publish_001", "task_002", "linkedin", 90, "li_778899"),
    published("publish_002", "task_002", "facebook", 90, "fb_778900"),
    published("publish_003", "task_002", "instagram", 90, "ig_778901"),
    published("publish_004", "task_003", "linkedin", 46, "li_445566"),
    {
      id: "publish_005",
      taskId: "task_003",
      channel: "facebook",
      accountId: "facebook-main",
      idempotencyKey: idempotencyKey("task_003", "facebook", 1),
      status: "failed",
      statusAt: ago(45),
      lastError: "Facebook API answered 503 (temporary outage). Safe to retry.",
    },
  ];

  // The whole story of each publication, from who created it to how it ended. What each task says it took and
  // cost is the sum of its steps, and a draft at revision 2 has the change that took it there.
  const step = (
    minutes: number,
    stage: string,
    message: string,
    latencyMs: number,
    { status = "ok", cost = 0 }: { status?: ExecutionEvent["status"]; cost?: number } = {},
  ) => ({ createdAt: ago(minutes), stage, status, message, latencyMs, estimatedCostUsd: cost, simulated: true });

  const stories = {
    task_001: [
      step(180, "ingest", `Created by ${AUTHOR} from the panel.`, 14),
      step(179, "fetch-source", "Source fetched and validated against the scrape allowlist.", 741),
      step(178, "extract-article", "Readable article extracted from the page.", 1244, { cost: 0.02 }),
      step(176, "generate-social-copy", "Drafts generated for 4 channels.", 4020, { cost: 1.91 }),
      step(150, "request-approval", `Approval requested by ${AUTHOR}.`, 9, { status: "needs_approval" }),
      step(70, "reject", `Rejected by ${REVIEWER}. LinkedIn and Facebook read like an ad. Lead with the approval gate.`, 11),
      step(24, "edit-draft", `LinkedIn draft edited by ${AUTHOR}. It is now revision 2.`, 10),
      step(17, "edit-draft", `Facebook draft edited by ${AUTHOR}. It is now revision 2.`, 12),
      step(8, "request-approval", `Approval requested by ${AUTHOR}.`, 8, { status: "needs_approval" }),
    ],
    task_002: [
      step(480, "ingest", `Created by ${AUTHOR} from the panel.`, 13),
      step(479, "fetch-source", "Source fetched and validated against the scrape allowlist.", 689),
      step(478, "extract-youtube", "Transcript read from the video.", 1530),
      step(475, "generate-social-copy", "Drafts generated for 3 channels.", 3260, { cost: 0.18 }),
      step(210, "request-approval", `Approval requested by ${AUTHOR}.`, 9, { status: "needs_approval" }),
      step(120, "approve", `Approved by ${REVIEWER}.`, 240),
      step(90, "publish-channel", "LinkedIn, Facebook and Instagram published successfully.", 5320),
    ],
    task_003: [
      step(300, "ingest", `Created by ${AUTHOR} from the panel.`, 15),
      step(299, "fetch-source", "Source fetched and validated against the scrape allowlist.", 702),
      step(298, "extract-article", "Readable article extracted from the page.", 1187),
      step(296, "generate-social-copy", "Drafts generated for 2 channels.", 2940, { cost: 0.12 }),
      step(190, "request-approval", `Approval requested by ${AUTHOR}.`, 8, { status: "needs_approval" }),
      step(120, "approve", `Approved by ${REVIEWER}.`, 210),
      step(45, "publish-channel", "LinkedIn published. Facebook failed with a temporary error and can be retried.", 4110, {
        status: "retryable_error",
      }),
    ],
  };

  const promptTemplates: PromptTemplate[] = [
    {
      id: "prompt_001",
      brand: DEMO_BRAND,
      channel: "base",
      locale: "en-US",
      contentType: "article",
      version: 4,
      status: "active",
      template: "Summarize the source in an executive tone, keep verifiable facts and return typed JSON with editorial angle and risks.",
      updatedAt: ago(TEMPLATE_CHANGES.base),
    },
    {
      id: "prompt_002",
      brand: DEMO_BRAND,
      channel: "linkedin",
      locale: "en-US",
      contentType: "article",
      version: 3,
      status: "active",
      template: "Generate LinkedIn copy with a strong opening, enterprise clarity, no hype or unverifiable claims.",
      updatedAt: ago(TEMPLATE_CHANGES.linkedin),
    },
  ];

  // The date and the version Settings shows have their event too. It belongs to no publication.
  const templateChanges = [
    step(TEMPLATE_CHANGES.base, "edit-template", `Base template edited by ${ADMIN}. It is now version 4.`, 12),
    step(TEMPLATE_CHANGES.linkedin, "edit-template", `LinkedIn template edited by ${ADMIN}. It is now version 3.`, 10),
  ];

  // Newest first, like the ones a visitor adds: past the limit of events, the oldest go.
  const executionEvents: ExecutionEvent[] = [
    ...Object.entries(stories).flatMap(([taskId, steps]) => steps.map((entry, index) => ({ id: `event_${taskId}_${index + 1}`, taskId, ...entry }))),
    ...templateChanges.map((entry, index) => ({ id: `event_template_${index + 1}`, taskId: null, ...entry })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const integrationBindings: IntegrationBinding[] = [
    {
      id: "binding_001",
      provider: "openai",
      environment: "dev",
      status: "healthy",
      scopes: ["generation", "summaries"],
      lastRotatedAt: "2026-04-09T15:00:00.000Z",
    },
    {
      id: "binding_002",
      provider: "fal",
      environment: "dev",
      status: "warning",
      scopes: ["image-generation"],
      lastRotatedAt: "2026-04-09T14:40:00.000Z",
    },
    {
      id: "binding_003",
      provider: "linkedin",
      environment: "dev",
      status: "healthy",
      scopes: ["publish"],
      lastRotatedAt: "2026-04-09T14:10:00.000Z",
    },
    {
      id: "binding_004",
      provider: "facebook",
      environment: "dev",
      status: "healthy",
      scopes: ["publish"],
      lastRotatedAt: "2026-04-09T14:10:00.000Z",
    },
    {
      id: "binding_005",
      provider: "instagram",
      environment: "dev",
      status: "healthy",
      scopes: ["publish"],
      lastRotatedAt: "2026-04-09T14:10:00.000Z",
    },
  ];

  return {
    version: 1,
    publicationTasks,
    sourceAssets,
    channelDrafts,
    approvals,
    publishAttempts,
    executionEvents,
    promptTemplates,
    integrationBindings,
  };
}

export function computeDashboardMetrics(tasks: Pick<PublicationTask, "status">[]): DashboardMetrics {
  const count = (...statuses: PublicationTask["status"][]) => tasks.filter((task) => statuses.includes(task.status)).length;
  const processed = tasks.length;
  // A publication that went out on some channels only did fail on another one.
  const failed = count("failed", "partially_published");

  return {
    processed,
    pending: count("draft", "processing", "needs_approval", "publishing"),
    approved: count("approved"),
    published: count("published"),
    failed,
    failureRate: processed === 0 ? 0 : failed / processed,
  };
}
