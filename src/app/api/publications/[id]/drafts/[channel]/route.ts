import { z } from "zod";
import { fail, handleRouteError, ok, readJson } from "@/lib/api/responses";
import { channelSchema, draftUpdateSchema } from "@/lib/schemas";
import { requireApiRole } from "@/server/auth/guard";
import { resolveReviewerIdentity } from "@/server/auth/reviewer";
import { editDraft } from "@/server/services/publications-service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; channel: string }> }) {
  try {
    await requireApiRole("/api/publications/[id]/drafts/[channel]", "PATCH");
    const author = await resolveReviewerIdentity();
    if (!author) {
      return fail("Authentication required", 401);
    }

    const body = draftUpdateSchema.parse(await readJson(request));
    const { id, channel } = z.object({ id: z.string().min(1), channel: channelSchema }).parse(await params);
    const draft = await editDraft(id, channel, author, body);

    if (!draft) {
      return fail("Draft not found", 404);
    }

    return ok(draft);
  } catch (error) {
    return handleRouteError(error);
  }
}
