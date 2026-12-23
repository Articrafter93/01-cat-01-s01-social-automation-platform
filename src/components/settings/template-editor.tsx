"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, startTransition, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { announce } from "@/lib/announcer";
import { failureMessage } from "@/lib/api/client-messages";
import { TEMPLATE_LENGTH } from "@/lib/template-rules";
import { formatShortDateTime } from "@/lib/utils";

type Saved = { template: string; version: number; updatedAt?: string };

const LENGTH_RULE = `The template needs between ${TEMPLATE_LENGTH.min} and ${TEMPLATE_LENGTH.max} characters.`;

/**
 * `changed` is the date as the server wrote it: a browser may format it with other spaces, and React would not
 * match the page. Only a change saved here is formatted in the browser.
 */
function LastChange({ savedAt, changed }: { savedAt?: string; changed?: string }) {
  const when = savedAt ? formatShortDateTime(savedAt) : changed;
  return when ? <p className="mt-1 text-xs text-muted-foreground">Last changed {when}</p> : null;
}

/** One content template, with its editor. The server checks the role and the length again. */
export function TemplateEditor({
  id,
  name,
  version,
  template,
  changed,
}: {
  id: string;
  name: string;
  version: number;
  template: string;
  changed?: string;
}) {
  const router = useRouter();
  // What the field was opened with, or null when it is closed. The server refuses the change if the
  // template is no longer at this version, so two tabs cannot overwrite each other unnoticed.
  const [editing, setEditing] = useState<Saved | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server's answer to the last save, shown until the page itself brings that version or a later one.
  const [saved, setSaved] = useState<Saved | null>(null);
  const [showSaved, setShowSaved] = useState(false);
  const [wasClosed, setWasClosed] = useState(false);
  const newer = saved && saved.version > version ? saved : null;
  const shown = newer ?? { template, version };
  const fieldId = `template-${id}`;

  function open() {
    setShowSaved(false);
    setError(null);
    setEditing(shown);
  }

  function close() {
    setEditing(null);
    setError(null);
    setWasClosed(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const text = String(new FormData(event.currentTarget).get("template") ?? "");
    setBusy(true);
    setError(null);

    try {
      const response = await fetch(`/api/settings/prompts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template: text, version: editing.version }),
      });

      const result = await response.json().catch(() => null);
      if (!response.ok) {
        setError(response.status === 422 ? LENGTH_RULE : failureMessage(response.status, result?.error, "Could not save the template."));
        return;
      }

      close();
      setSaved(result?.data ?? null);
      setShowSaved(true);
      announce("Template saved.");
      startTransition(() => router.refresh());
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-[22px] border border-border bg-background/60 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold">{name}</p>
        <span className="text-xs uppercase tracking-[0.18em] text-muted-foreground">v{shown.version}</span>
      </div>
      <LastChange savedAt={newer?.updatedAt} changed={changed} />
      {editing ? (
        <form onSubmit={save} className="mt-3 space-y-3">
          <label htmlFor={fieldId} className="sr-only">
            {name} template
          </label>
          <Textarea
            id={fieldId}
            name="template"
            defaultValue={editing.template}
            minLength={TEMPLATE_LENGTH.min}
            maxLength={TEMPLATE_LENGTH.max}
            required
            autoFocus
            aria-describedby={`${fieldId}-rule`}
          />
          <p id={`${fieldId}-rule`} className="text-xs text-muted-foreground">
            {LENGTH_RULE}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? "Saving..." : "Save template"}
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">{shown.template}</p>
          {/* Closing the form removes the focused button, so the keyboard continues from here. */}
          <Button size="sm" variant="secondary" className="mt-3" onClick={open} autoFocus={wasClosed}>
            Edit<span className="sr-only"> the {name} template</span>
          </Button>
        </>
      )}
      {showSaved ? <p className="mt-3 text-sm font-medium text-success">Saved.</p> : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
