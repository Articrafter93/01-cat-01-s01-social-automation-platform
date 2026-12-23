"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, startTransition, useRef, useState } from "react";
import { DraftText } from "@/components/publications/draft-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { announce } from "@/lib/announcer";
import { draftBody } from "@/lib/api/action-body";
import { failureMessage } from "@/lib/api/client-messages";
import { DRAFT_EDITOR_HINT, DRAFT_LENGTH, DRAFT_LENGTH_RULE } from "@/lib/draft-rules";
import { channelLabels } from "@/lib/labels";
import type { ChannelDraft } from "@/lib/types";
import { cn } from "@/lib/utils";

const NOTHING_TO_SAVE = "No changes to save.";

/** Saves over the draft the fields were opened with. Either why it was refused, or the draft as it is now. */
async function sendDraft(openedWith: ChannelDraft, fields: FormData): Promise<{ refusal: string | null; answer: ChannelDraft | null }> {
  const response = await fetch(`/api/publications/${openedWith.taskId}/drafts/${openedWith.channel}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(draftBody(fields, openedWith)),
  });
  const result = await response.json().catch(() => null);
  if (response.ok) return { refusal: null, answer: result?.data ?? null };
  const refusal = response.status === 422 ? DRAFT_LENGTH_RULE : failureMessage(response.status, result?.error, "Could not save the draft.");
  return { refusal, answer: null };
}

/** What the last attempt left: saved, nothing to save, or why not. */
function Outcome({ message, error }: { message: string | null; error: string | null }) {
  if (error) {
    return (
      <p role="alert" className="mt-3 text-sm font-medium text-danger">
        {error}
      </p>
    );
  }
  const tone = message === NOTHING_TO_SAVE ? "text-muted-foreground" : "text-success";
  return message ? <p className={cn("mt-3 text-sm font-medium", tone)}>{message}</p> : null;
}

/** The fields of one draft. Not controlled: what was typed stays there when the server refuses it. */
function DraftForm({
  draft,
  busy,
  onSubmit,
  onCancel,
}: {
  draft: ChannelDraft;
  busy: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const fieldId = `draft-${draft.id}`;
  const channel = channelLabels[draft.channel];
  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-3">
      <div className="grid gap-2">
        <label htmlFor={`${fieldId}-headline`} className="text-sm font-medium">
          Headline<span className="sr-only"> for {channel}</span>
        </label>
        <Input
          id={`${fieldId}-headline`}
          name="headline"
          defaultValue={draft.headline}
          minLength={DRAFT_LENGTH.headline.min}
          maxLength={DRAFT_LENGTH.headline.max}
          required
          autoFocus
          aria-describedby={`${fieldId}-rule`}
        />
      </div>
      <div className="grid gap-2">
        <label htmlFor={`${fieldId}-body`} className="text-sm font-medium">
          Text<span className="sr-only"> for {channel}</span>
        </label>
        <Textarea
          id={`${fieldId}-body`}
          name="body"
          defaultValue={draft.body}
          minLength={DRAFT_LENGTH.body.min}
          maxLength={DRAFT_LENGTH.body.max}
          required
          aria-describedby={`${fieldId}-rule`}
        />
      </div>
      <p id={`${fieldId}-rule`} className="text-xs text-muted-foreground">
        {DRAFT_EDITOR_HINT}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "Saving..." : "Save draft"}
        </Button>
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * One draft with its editor. `canEdit` is decided on the server, from the role and the status, and the API
 * checks both again. An editor that is already open stays open when the publication stops being a draft, so
 * what was typed is not lost: saving then says why it cannot be saved.
 */
export function DraftEditor({ draft, canEdit }: { draft: ChannelDraft; canEdit: boolean }) {
  const router = useRouter();
  // The draft the fields were opened with, or null when they are closed. The server refuses the change if
  // the draft is no longer at this revision, so two tabs cannot overwrite each other unnoticed.
  const [editing, setEditing] = useState<ChannelDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server's answer to the last save, shown until the page itself brings that revision or a later one.
  const [saved, setSaved] = useState<ChannelDraft | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [wasClosed, setWasClosed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const shown = saved && saved.approvedRevision > draft.approvedRevision ? saved : draft;
  const channel = channelLabels[draft.channel];

  function open() {
    setOutcome(null);
    setError(null);
    setEditing(shown);
  }

  // Closing the form removes the focused button. The keyboard continues from Edit or, when the publication is
  // no longer a draft and there is no Edit, from the draft itself.
  function close() {
    setEditing(null);
    setError(null);
    setWasClosed(canEdit);
    if (!canEdit) box.current?.focus();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);

    try {
      const { refusal, answer } = await sendDraft(editing, fields);
      if (refusal) {
        setError(refusal);
        return;
      }

      close();
      // The same text is not a new revision, and saying "saved" would promise one.
      if (answer?.approvedRevision === editing.approvedRevision) {
        setOutcome(NOTHING_TO_SAVE);
        announce(NOTHING_TO_SAVE);
        return;
      }
      setSaved(answer);
      setOutcome("Saved.");
      announce(`${channel} draft saved.`);
      startTransition(() => router.refresh());
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={box} tabIndex={-1} className="rounded-[22px] border border-border bg-background/60 p-4">
      <DraftText draft={editing ?? shown}>
        {editing ? <DraftForm draft={editing} busy={busy} onSubmit={save} onCancel={close} /> : null}
      </DraftText>
      {shown.imagePrompt ? <p className="mt-3 text-xs text-muted-foreground">Image prompt: {shown.imagePrompt}</p> : null}
      {canEdit && !editing ? (
        // Once the keyboard moves on, a button that comes back after a rejection must not take the focus again.
        <Button size="sm" variant="secondary" className="mt-3" onClick={open} autoFocus={wasClosed} onBlur={() => setWasClosed(false)}>
          Edit<span className="sr-only"> the {channel} draft</span>
        </Button>
      ) : null}
      <Outcome message={outcome} error={error} />
    </div>
  );
}
