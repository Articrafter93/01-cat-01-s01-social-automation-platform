export type Channel = "linkedin" | "facebook" | "instagram" | "x" | "threads";
export type SourceType = "article" | "youtube";
export type PublicationStatus =
  | "draft"
  | "processing"
  | "needs_approval"
  | "approved"
  | "publishing"
  | "partially_published"
  | "published"
  | "failed";
export type ExecutionStatus = "ok" | "needs_approval" | "retryable_error" | "fatal_error" | "skipped";
export type UserRole = "admin" | "editor" | "approver";

export interface SourceAsset {
  id: string;
  taskId: string;
  sourceType: SourceType;
  normalizedUrl: string;
  canonicalDate: string;
  title: string;
  author?: string;
  summary?: string;
  transcriptStatus: "available" | "missing" | "not_required";
  extractionStatus: ExecutionStatus;
}

export interface ChannelDraft {
  id: string;
  taskId: string;
  channel: Channel;
  headline: string;
  body: string;
  characterCount: number;
  requiresApproval: boolean;
  approvedRevision: number;
  validationWarnings: string[];
  imagePrompt?: string;
  /** Written by the demo itself (lib/simulated-drafts.ts) or part of its sample data: no AI model was called. */
  simulated?: boolean;
  /** A person changed the text, so it is no longer the one the demo wrote. */
  edited?: boolean;
}

export interface ApprovalDecision {
  id: string;
  taskId: string;
  channel: Channel;
  status: "pending" | "approved" | "rejected";
  reviewer: string;
  reviewedAt?: string;
  note?: string;
}

export interface PublishAttempt {
  id: string;
  taskId: string;
  channel: Channel;
  accountId: string;
  idempotencyKey: string;
  status: "draft" | "queued" | "published" | "failed";
  publishedAt?: string;
  /** When a failed or queued attempt got there. The Supabase tables do not keep it. */
  statusAt?: string;
  externalPostId?: string;
  lastError?: string;
}

export interface ExecutionEvent {
  id: string;
  /** Null for a change that belongs to no publication, such as an edited template. */
  taskId: string | null;
  stage: string;
  status: ExecutionStatus;
  message: string;
  createdAt: string;
  latencyMs: number;
  estimatedCostUsd: number;
  /** Not measured: a step of the sample data, or one the demo skips. */
  simulated?: boolean;
}

export interface IntegrationBinding {
  id: string;
  provider: string;
  environment: "dev" | "staging" | "prod";
  status: "healthy" | "warning" | "disconnected";
  scopes: string[];
  lastRotatedAt: string;
}

export interface PromptTemplate {
  id: string;
  brand: string;
  channel: Channel | "base";
  locale: string;
  contentType: "article" | "youtube" | "campaign";
  version: number;
  status: "draft" | "active";
  template: string;
  /** When it last changed. The Supabase table does not keep it. */
  updatedAt?: string;
}

export interface PublicationTask {
  id: string;
  correlationId: string;
  sourceUrl: string;
  normalizedUrl: string;
  sourceType: SourceType;
  title: string;
  status: PublicationStatus;
  brand: string;
  locale: string;
  tone: string;
  editorialNotes?: string;
  useAiImage: boolean;
  requestedChannels: Channel[];
  createdAt: string;
  updatedAt: string;
  lastRunStage: string;
  metrics: {
    totalEstimatedCostUsd: number;
    totalLatencyMs: number;
    retries: number;
    /** The cost comes with the sample data: nothing was spent. */
    simulated?: boolean;
  };
}

export interface DashboardMetrics {
  processed: number;
  pending: number;
  approved: number;
  published: number;
  failed: number;
  failureRate: number;
}
