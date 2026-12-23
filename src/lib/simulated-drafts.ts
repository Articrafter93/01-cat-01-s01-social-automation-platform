import type { Channel, SourceType } from "@/lib/types";

// Stands in for the extraction and AI steps in the demo. Same input, same output: it reads only the
// URL text and the form values. Nothing is downloaded and no model is called, and every draft is
// flagged as simulated so the interface can say so.
export type SimulationInput = {
  sourceUrl: string;
  sourceType: SourceType;
  brand: string;
  tone: string;
  useAiImage: boolean;
  requestedChannels: Channel[];
};

export type SimulatedDraft = {
  channel: Channel;
  headline: string;
  body: string;
  characterCount: number;
  imagePrompt?: string;
};

export type SimulatedContent = { title: string; summary: string; drafts: SimulatedDraft[] };

const MAX_TITLE_LENGTH = 90;

function titleFromUrl(sourceUrl: string, sourceType: SourceType): string {
  const url = new URL(sourceUrl);
  const host = url.hostname.replace(/^www\./, "");
  const fallback = sourceType === "youtube" ? `Video from ${host}` : `Article from ${host}`;
  const lastSegment = url.pathname.split("/").filter(Boolean).at(-1) ?? "";

  let slug = lastSegment;
  try {
    slug = decodeURIComponent(lastSegment);
  } catch {
    // A malformed escape sequence: keep the raw segment.
  }

  const words = slug
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[-_+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // A single short word ("watch", "article", "p") says less than the host does.
  if (sourceType === "youtube" || words.split(" ").length < 2) {
    return fallback;
  }

  const title = words.charAt(0).toUpperCase() + words.slice(1);
  return title.length > MAX_TITLE_LENGTH ? `${title.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…` : title;
}

const copyByChannel: Record<Channel, (title: string, brand: string) => { headline: string; body: string }> = {
  linkedin: (title, brand) => ({
    headline: title,
    body: `At ${brand}, we read "${title}" with one question in mind: what would our team change on Monday? Three takeaways, one open question, and a link to the source.`,
  }),
  facebook: (title, brand) => ({
    headline: `Worth your time: ${title}`,
    body: `${brand} picked this one for you. Here is the short version, and why it matters this week. What would you add?`,
  }),
  instagram: (title, brand) => ({
    headline: title,
    body: `Swipe for the key ideas behind "${title}". Save it for your next planning session. Curated by ${brand}.`,
  }),
  x: (title) => ({
    headline: "Short take",
    body: `"${title}" in one line: decide what you publish, then automate the rest. Source in the thread.`,
  }),
  threads: (title, brand) => ({
    headline: "Conversation starter",
    body: `We just read "${title}" at ${brand}. Agree or disagree? Tell us what your team does differently.`,
  }),
};

export function simulateContent(input: SimulationInput): SimulatedContent {
  const title = titleFromUrl(input.sourceUrl, input.sourceType);

  return {
    title,
    summary: `Simulated summary of ${new URL(input.sourceUrl).hostname}. The source was not downloaded.`,
    drafts: input.requestedChannels.map((channel) => {
      const { headline, body } = copyByChannel[channel](title, input.brand);
      return {
        channel,
        headline,
        body,
        characterCount: body.length,
        ...(input.useAiImage
          ? { imagePrompt: `Editorial illustration for "${title}", ${input.tone.toLowerCase()} tone, ${channel} format.` }
          : {}),
      };
    }),
  };
}
