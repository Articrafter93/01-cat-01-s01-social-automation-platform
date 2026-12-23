"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, startTransition, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ANSWER_LOST, creationFailureMessage } from "@/lib/api/client-messages";
import { DEMO_BRAND } from "@/lib/brand";

const channels = [
  { value: "linkedin", label: "LinkedIn" },
  { value: "facebook", label: "Facebook" },
  { value: "instagram", label: "Instagram" },
  { value: "x", label: "X" },
  { value: "threads", label: "Threads" },
];

// What to say when the API rejects a field (lib/schemas.ts is the rule; this is only the wording).
const fieldMessages: Record<string, string> = {
  sourceUrl: "Enter a full address that starts with http:// or https://.",
  requestedChannels: "Choose at least one channel.",
  brand: "The brand needs between 2 and 80 characters.",
  locale: "The language needs between 2 and 10 characters, such as en-US.",
  tone: "The tone needs between 2 and 80 characters.",
  editorialNotes: "The notes can have up to 1000 characters.",
};

type ApiResult = {
  data?: { id: string };
  error?: string;
  details?: { fieldErrors?: Record<string, string[]> };
};

function describeError(status: number, result: ApiResult | null) {
  const messages = Object.keys(result?.details?.fieldErrors ?? {}).flatMap((field) => fieldMessages[field] ?? []);
  return messages.length > 0 ? messages.join(" ") : creationFailureMessage(status, result?.error);
}

function requestBody(formData: FormData) {
  const text = (name: string, fallback = "") => String(formData.get(name) ?? fallback);
  return JSON.stringify({
    sourceUrl: text("sourceUrl"),
    sourceType: text("sourceType", "article"),
    brand: text("brand"),
    locale: text("locale"),
    tone: text("tone"),
    editorialNotes: text("editorialNotes"),
    useAiImage: formData.get("useAiImage") === "on",
    requestedChannels: formData.getAll("requestedChannels").map(String),
  });
}

const neverChanges = () => () => {};

export function NewPublicationForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Until React is running, the browser would submit the form itself and put what was typed in the
  // address bar. The button stays off for that moment, which also stops the Enter key.
  const ready = useSyncExternalStore(neverChanges, () => true, () => false);

  // onSubmit and not a form action: React resets the fields after an action, which would throw away
  // what was typed when the API rejects it.
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/publications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: requestBody(formData),
      });
      const result = (await response.json().catch(() => null)) as ApiResult | null;
      const createdId = result?.data?.id;

      if (!response.ok || !createdId) {
        setError(describeError(response.status, result));
        setBusy(false);
        return;
      }

      startTransition(() => {
        router.push(`/publications/${createdId}`);
        router.refresh();
      });
    } catch {
      setError(ANSWER_LOST);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-6">
      <div className="grid gap-2">
        <label htmlFor="sourceUrl" className="text-sm font-medium">Source URL</label>
        <Input
          id="sourceUrl"
          name="sourceUrl"
          type="url"
          defaultValue="https://example.com/insights/five-habits-of-calm-editorial-teams"
          required
        />
      </div>

      <div className="grid gap-6 md:grid-cols-2 md:items-start">
        <div className="grid gap-2">
          <label htmlFor="sourceType" className="text-sm font-medium">Source type</label>
          <Select id="sourceType" name="sourceType" defaultValue="article">
            <option value="article">Article / news</option>
            <option value="youtube">YouTube</option>
          </Select>
        </div>
        <div className="grid gap-2">
          <label htmlFor="locale" className="text-sm font-medium">Language</label>
          <Input id="locale" name="locale" defaultValue="en-US" required aria-describedby="locale-hint" />
          <p id="locale-hint" className="text-xs text-muted-foreground">
            Kept with the task. The simulated drafts are always in English.
          </p>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2 md:items-start">
        <div className="grid gap-2">
          <label htmlFor="brand" className="text-sm font-medium">Brand</label>
          <Input id="brand" name="brand" defaultValue={DEMO_BRAND} required />
        </div>
        <div className="grid gap-2">
          <label htmlFor="tone" className="text-sm font-medium">Tone</label>
          <Input id="tone" name="tone" defaultValue="Analytical premium" required aria-describedby="tone-hint" />
          <p id="tone-hint" className="text-xs text-muted-foreground">
            Kept with the task. In this demo it only changes the image prompt.
          </p>
        </div>
      </div>

      <fieldset className="grid gap-3">
        <legend className="mb-3 text-sm font-medium">Target channels</legend>
        <div className="grid gap-3 rounded-[24px] border border-border bg-background/60 p-4 md:grid-cols-3">
          {channels.map((channel) => (
            <label key={channel.value} className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                name="requestedChannels"
                value={channel.value}
                defaultChecked={["linkedin", "facebook", "instagram"].includes(channel.value)}
                className="h-4 w-4 accent-primary"
              />
              {channel.label}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex items-center justify-between gap-4 rounded-[24px] border border-border bg-background/60 px-4 py-3">
        <span>
          <span className="block text-sm font-medium">Image prompt</span>
          <span className="block text-xs text-muted-foreground">Adds a prompt to each draft. No image is generated.</span>
        </span>
        <input type="checkbox" name="useAiImage" defaultChecked className="h-5 w-5 accent-primary" />
      </label>

      <div className="grid gap-2">
        <label htmlFor="editorialNotes" className="text-sm font-medium">Editorial notes</label>
        <Textarea
          id="editorialNotes"
          name="editorialNotes"
          maxLength={1000}
          placeholder="Brief, tone constraints, CTA, campaign or exclusions."
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || !ready}>
          {busy ? "Creating..." : "Create task"}
        </Button>
        {error ? <p role="alert" className="text-sm font-medium text-danger">{error}</p> : null}
      </div>

      <p className="text-xs leading-6 text-muted-foreground">
        The drafts are simulated: the source is not downloaded and no AI model is called. Only you can see this task, and it
        is deleted 24 hours after your last change. See{" "}
        <Link href="/privacy" className="text-primary underline underline-offset-4">what this demo keeps</Link>.
      </p>
    </form>
  );
}
