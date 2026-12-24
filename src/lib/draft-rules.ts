import { channelLabels } from "@/lib/labels";
import type { Channel, ChannelDraft } from "@/lib/types";

// What a person can write in a draft. Shared by the API and the editor, and apart from schemas.ts, so the
// browser does not load the validator.

export const DRAFT_LENGTH = { headline: { min: 3, max: 300 }, body: { min: 20, max: 2000 } };

export const DRAFT_LENGTH_RULE = `The headline needs between ${DRAFT_LENGTH.headline.min} and ${DRAFT_LENGTH.headline.max} characters, and the text between ${DRAFT_LENGTH.body.min} and ${DRAFT_LENGTH.body.max}.`;

/** Under the open editor: what saving does, and what happens with a text nobody saved. */
export const DRAFT_EDITOR_HINT = `${DRAFT_LENGTH_RULE} Saving a new text creates a new revision. Requesting approval sends the last saved text.`;

export const DRAFT_CHANGED = "The draft changed in the meantime. Copy your text, reload and try again.";

/** A decision is about the text the approver had on screen, not about one that was sent later. */
export const REVIEWED_TEXT_CHANGED = "A draft changed after you opened this page. Reload and review it again.";

// Only the networks whose limit is shorter than the longest text a draft can have.
const NETWORK_LIMITS: Partial<Record<Channel, number>> = { x: 280, threads: 500 };

/** What the approver should look at in this text. Written again on every revision: a warning is about one text. */
export function draftWarnings(channel: Channel, body: string): string[] {
  const limit = NETWORK_LIMITS[channel];
  return limit && body.length > limit ? [`Over the ${limit} characters ${channelLabels[channel]} allows.`] : [];
}

/** Who wrote the text: the demo or a person. Null when the draft does not say. */
export function draftOrigin(draft: Pick<ChannelDraft, "simulated" | "edited">): "Edited" | "Simulated" | null {
  if (draft.edited) return "Edited";
  return draft.simulated ? "Simulated" : null;
}

/** The revision of each draft a person is looking at. */
export function revisionsOf(drafts: Pick<ChannelDraft, "channel" | "approvedRevision">[]): Partial<Record<Channel, number>> {
  return Object.fromEntries(drafts.map((draft) => [draft.channel, draft.approvedRevision]));
}
