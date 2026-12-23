"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, startTransition, useState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { announce } from "@/lib/announcer";
import { failureMessage } from "@/lib/api/client-messages";
import { actionBody } from "@/lib/api/action-body";
import type { Channel } from "@/lib/types";
import type { ActionState, PublicationAction } from "@/server/auth/publication-actions";

const presentation: Record<PublicationAction, { label: string; busy: string; done: string; variant: ButtonProps["variant"] }> = {
  "request-approval": { label: "Request approval", busy: "Sending...", done: "Sent for approval.", variant: "primary" },
  approve: { label: "Approve", busy: "Approving...", done: "Approved.", variant: "primary" },
  reject: { label: "Reject", busy: "Rejecting...", done: "Rejected and sent back.", variant: "danger" },
  retry: { label: "Retry", busy: "Retrying...", done: "Back in the queue.", variant: "secondary" },
};

/**
 * A decision removes the button or the form that had the focus. The keyboard continues from the message
 * that says what happened, unless the visitor has already moved somewhere else on the page.
 */
function keepFocus(message: HTMLElement | null) {
  const active = document.activeElement;
  if (message && (active === document.body || message.parentElement?.contains(active))) message.focus();
}

/**
 * The buttons for one publication. Which ones appear is decided on the server, from the role and the
 * status (server/auth/publication-actions.ts). The server also takes the reviewer from the session,
 * so the name shown here is information, not input. Rejecting asks for a reason first: the history
 * keeps it as the reviewer's words, so it is only ever what the reviewer typed.
 */
export function ApprovalActions({
  publicationId,
  actions,
  signedInAs,
  revisions,
}: {
  publicationId: string;
  actions: ActionState[];
  signedInAs: string;
  /** The revision of each draft on this page, so a decision cannot cover a text that changed since. */
  revisions: Partial<Record<Channel, number>>;
}) {
  const router = useRouter();
  const [busyAction, setBusyAction] = useState<PublicationAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [wasCancelled, setWasCancelled] = useState(false);
  const canReject = actions.some(({ action }) => action === "reject");
  const reasonId = `reject-reason-${publicationId}`;

  async function submit(action: PublicationAction, note?: string) {
    setBusyAction(action);
    setError(null);
    setDone(null);

    try {
      const response = await fetch(`/api/publications/${publicationId}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(actionBody(action, note, revisions)),
      });

      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setError(failureMessage(response.status, result?.error, `Action failed (${response.status}).`));
        return;
      }

      setRejecting(false);
      setWasCancelled(false);
      setDone(presentation[action].done);
      // In the inbox the whole card goes away with the decision, and this message with it.
      announce(presentation[action].done);
      startTransition(() => {
        router.refresh();
      });
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusyAction(null);
    }
  }

  function cancelRejection() {
    setRejecting(false);
    setError(null);
    setWasCancelled(true);
  }

  function sendRejection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit("reject", String(new FormData(event.currentTarget).get("reason") ?? ""));
  }

  const blockedReasons = actions.flatMap(({ blockedReason }) => (blockedReason ? [blockedReason] : []));

  return (
    <div className="space-y-3">
      {actions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing to do here for your role right now.</p>
      ) : rejecting && canReject ? (
        <form onSubmit={sendRejection} className="space-y-3">
          <label htmlFor={reasonId} className="block text-sm font-medium">
            Reason for the editor (optional)
          </label>
          <Textarea id={reasonId} name="reason" maxLength={500} autoFocus aria-describedby={`${reasonId}-hint`} />
          <p id={`${reasonId}-hint`} className="break-words text-xs text-muted-foreground">
            It stays in the timeline, signed by <span className="font-medium text-foreground">{signedInAs}</span>.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant="danger" disabled={busyAction !== null}>
              {busyAction === "reject" ? presentation.reject.busy : "Reject and send back"}
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={busyAction !== null} onClick={cancelRejection}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {actions.map(({ action, blockedReason }) => (
              <Button
                key={action}
                size="sm"
                variant={presentation[action].variant}
                onClick={() => (action === "reject" ? setRejecting(true) : submit(action))}
                disabled={busyAction !== null || blockedReason !== null}
                // Cancel removes the focused button, so the keyboard continues from here.
                autoFocus={action === "reject" && wasCancelled}
              >
                {busyAction === action ? presentation[action].busy : presentation[action].label}
              </Button>
            ))}
          </div>
          {blockedReasons.map((reason) => (
            <p key={reason} className="text-xs text-muted-foreground">
              {reason}
            </p>
          ))}
          <p className="break-words text-xs text-muted-foreground">
            Recorded as <span className="font-medium text-foreground">{signedInAs}</span>
          </p>
        </>
      )}
      {done ? (
        <p ref={keepFocus} tabIndex={-1} className="text-sm font-medium text-success">
          {done}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
