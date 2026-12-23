import type { Channel, ChannelDraft } from "@/lib/types";
import type { PublicationAction } from "@/server/auth/publication-actions";

/** What a button sends. The two decisions say which revisions were on screen, so the server can refuse a stale one. */
export function actionBody(action: PublicationAction, note: string | undefined, revisions: Partial<Record<Channel, number>>) {
  return action === "approve" || action === "reject" ? { note, revisions } : { note };
}

/** What the draft editor sends. The revision is the one it was opened with, not the newest the page knows of. */
export function draftBody(fields: FormData, openedWith: Pick<ChannelDraft, "approvedRevision">) {
  return {
    headline: String(fields.get("headline") ?? ""),
    body: String(fields.get("body") ?? ""),
    revision: openedWith.approvedRevision,
  };
}
