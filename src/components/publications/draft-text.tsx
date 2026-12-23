import type { ReactNode } from "react";
import { ChannelChip } from "@/components/publications/channel-chip";
import { draftOrigin } from "@/lib/draft-rules";
import type { ChannelDraft } from "@/lib/types";

/** One draft, as the editor and the approver read it. `children` takes the place of the text while it is edited. */
export function DraftText({ draft, children }: { draft: ChannelDraft; children?: ReactNode }) {
  const origin = draftOrigin(draft);
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <ChannelChip channel={draft.channel} />
        <span className="text-right text-xs text-muted-foreground">
          {origin ? `${origin} · ` : null}
          {draft.characterCount} chars · rev {draft.approvedRevision}
        </span>
      </div>
      {children ?? (
        <>
          <p className="mt-3 text-sm font-semibold [overflow-wrap:anywhere]">{draft.headline}</p>
          <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground [overflow-wrap:anywhere]">{draft.body}</p>
        </>
      )}
      {draft.validationWarnings.length > 0 ? (
        <p className="mt-3 text-xs text-warning-foreground dark:text-warning">To review: {draft.validationWarnings.join(" ")}</p>
      ) : null}
    </>
  );
}
