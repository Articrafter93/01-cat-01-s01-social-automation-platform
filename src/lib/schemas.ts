import { z } from "zod";
import { DRAFT_LENGTH } from "@/lib/draft-rules";
import { TEMPLATE_LENGTH } from "@/lib/template-rules";

const safeUrlRefinement = (value: string) => {
  try {
    const parsed = new URL(value);
    return ["http:", "https:"].includes(parsed.protocol);
  } catch {
    return false;
  }
};

export const channelSchema = z.enum(["linkedin", "facebook", "instagram", "x", "threads"]);
const sourceTypeSchema = z.enum(["article", "youtube"]);

export const publicationCreateSchema = z.object({
  sourceUrl: z.url().max(2048).refine(safeUrlRefinement, "URL protocol must be HTTP or HTTPS"),
  sourceType: sourceTypeSchema,
  brand: z.string().min(2).max(80),
  locale: z.string().min(2).max(10),
  tone: z.string().min(2).max(80),
  editorialNotes: z.string().trim().max(1000).optional(),
  useAiImage: z.boolean(),
  requestedChannels: z.array(channelSchema).min(1),
});

// `reviewer` is intentionally NOT accepted from the client: the reviewer
// identity is derived server-side from the authenticated session to keep the
// approval audit trail unforgeable.
// A blank note is no note: the history only keeps words the reviewer wrote.
export const approvalActionSchema = z.object({
  channel: channelSchema.optional(),
  note: z
    .string()
    .trim()
    .max(500)
    .transform((note) => note || undefined)
    .optional(),
  // The revision of each draft the approver had on screen. With it, nobody decides on a text they did not see.
  revisions: z.partialRecord(channelSchema, z.number().int().positive()).optional(),
});

// Control characters and halves of a character say nothing to a reader and take six times their size once
// stored. Tabs and line breaks stay.
const UNREADABLE = /[\u0000-\u0008\u000b-\u001f\u007f\p{Surrogate}]/gu;
const writtenText = ({ min, max }: { min: number; max: number }) =>
  z
    .string()
    .transform((text) => text.replace(UNREADABLE, ""))
    .pipe(z.string().trim().min(min).max(max));

// The whole text of one channel and the revision it was written on, so a newer one is never overwritten.
export const draftUpdateSchema = z.object({
  headline: writtenText(DRAFT_LENGTH.headline),
  body: writtenText(DRAFT_LENGTH.body),
  revision: z.number().int().positive(),
});

export type DraftUpdate = z.infer<typeof draftUpdateSchema>;

export const promptTemplateUpdateSchema = z.object({
  status: z.enum(["draft", "active"]).optional(),
  template: z.string().trim().min(TEMPLATE_LENGTH.min).max(TEMPLATE_LENGTH.max).optional(),
  locale: z.string().min(2).max(10).optional(),
  // The version the new text was written on. With it, a template that changed since is not overwritten.
  version: z.number().int().positive().optional(),
});
