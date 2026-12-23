import { channelLabels } from "@/lib/labels";
import type { Channel, PublicationStatus } from "@/lib/types";

// Which editorial decision each status accepts. Shared by both stores (demo and Supabase), which
// answer 409 to anything else, and by the pages, which only offer what the API would accept.
// Retry has its own rule in lib/retry-policy.ts because it also depends on the attempts.
export type EditorialAction = "edit-draft" | "request-approval" | "approve" | "reject";

export const ALLOWED_FROM = {
  "edit-draft": ["draft"],
  "request-approval": ["draft"],
  approve: ["needs_approval"],
  reject: ["needs_approval"],
} as const satisfies Record<EditorialAction, readonly PublicationStatus[]>;

const REFUSALS: Record<EditorialAction, string> = {
  "edit-draft": "The text can only change while the publication is a draft.",
  "request-approval": "Only a draft can be sent for approval.",
  approve: "Only a publication waiting for approval can be approved.",
  reject: "Only a publication waiting for approval can be rejected.",
};

/** A decision on one channel needs a review of that channel that nobody has decided yet. */
export const NO_PENDING_REVIEW = "This channel has no review waiting for a decision.";

/** The timeline always names who acted: a resubmitted draft clears its decisions, the event stays. */
export function withNote(sentence: string, note?: string): string {
  return note ? `${sentence} ${note}` : sentence;
}

/** What the timeline says of a decision. One about a single channel names it. */
export function decisionMessage(decision: "Approved" | "Partly approved" | "Rejected", reviewer: string, channel?: Channel): string {
  return channel ? `${decision} by ${reviewer}: ${channelLabels[channel]}.` : `${decision} by ${reviewer}.`;
}

/** Why the action is refused in this status, or null when it is allowed. */
export function transitionRefusal(action: EditorialAction, status: PublicationStatus): string | null {
  return (ALLOWED_FROM[action] as readonly PublicationStatus[]).includes(status) ? null : REFUSALS[action];
}
