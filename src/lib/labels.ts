import type { Channel, ExecutionEvent, PublishAttempt, UserRole } from "@/lib/types";
import { formatShortDateTime } from "@/lib/utils";

// How the interface names what the code, the database and the n8n contracts call by an identifier.

export const channelLabels: Record<Channel, string> = {
  linkedin: "LinkedIn",
  facebook: "Facebook",
  instagram: "Instagram",
  x: "X",
  threads: "Threads",
};

export const roleLabels: Record<UserRole, string> = { editor: "Editor", approver: "Approver", admin: "Admin" };

const otherLabels: Record<string, string> = { openai: "OpenAI", fal: "fal.ai", base: "Base" };

/** A connection or a template: one of the channels, a service, or the identifier as it is. */
export function sourceLabel(id: string): string {
  return (channelLabels as Record<string, string>)[id] ?? otherLabels[id] ?? id;
}

// A decision is recorded twice, as the action in the timeline and as the last stage of the task, with
// different identifiers. Both have the same name here.
const stageLabels: Record<string, string> = {
  ingest: "Creation",
  "fetch-source": "Source download",
  "extract-article": "Article extraction",
  "extract-youtube": "Video transcript",
  "summarize-content": "Source summary",
  "generate-social-copy": "Channel drafts",
  "generate-image": "Image",
  "request-approval": "Approval request",
  "editorial-gate": "Approval request",
  approve: "Approval",
  approval: "Approval",
  reject: "Rejection",
  revision: "Rejection",
  "publish-channel": "Publishing",
  retry: "Retry",
  "edit-draft": "Draft change",
  "edit-template": "Template change",
};

/** A stage without a name of its own is still readable: "notify-ops" is "Notify ops". */
export function stageLabel(stage: string): string {
  const words = stage.replaceAll("-", " ");
  return stageLabels[stage] ?? words.charAt(0).toUpperCase() + words.slice(1);
}

export type Tone = "success" | "warning" | "danger" | "muted";

const statusTones: Record<ExecutionEvent["status"], Tone> = {
  ok: "success",
  needs_approval: "warning",
  retryable_error: "warning",
  fatal_error: "danger",
  skipped: "muted",
};

/** How an event ended. A rejection is recorded as done, but for the editor it is work sent back, not an "ok". */
export function eventOutcome({ stage, status }: Pick<ExecutionEvent, "stage" | "status">): { label: string; tone: Tone } {
  if (stage === "reject" && status === "ok") return { label: "sent back", tone: "warning" };
  return { label: status.replaceAll("_", " "), tone: statusTones[status] };
}

/** A step the demo skips takes no time worth showing. Everything a person does takes at least 1 ms. */
export function latencyLabel(latencyMs: number): string {
  return latencyMs > 0 ? `${latencyMs} ms` : "Not measured";
}

export function count(amount: number, noun: string): string {
  return `${amount} ${noun}${amount === 1 ? "" : "s"}`;
}

/** The demo has no execution layer, so what a retry puts in the queue stays there. */
export const QUEUE_NOTE = "This demo does not process the queue, so it stays here.";

/** What happened to one channel, and when. */
export function channelOutcome(attempt: Pick<PublishAttempt, "status" | "publishedAt" | "statusAt" | "lastError"> | undefined): string {
  if (!attempt) return "not started";
  const when = attempt.status === "published" ? attempt.publishedAt : attempt.statusAt;
  const outcome = when ? `${attempt.status} ${formatShortDateTime(when)}` : attempt.status;
  return attempt.lastError ? `${outcome}. ${attempt.lastError}` : outcome;
}
