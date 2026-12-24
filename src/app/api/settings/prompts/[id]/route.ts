import { fail, handleRouteError, ok, readJson } from "@/lib/api/responses";
import { requireApiRole } from "@/server/auth/guard";
import { resolveReviewerIdentity } from "@/server/auth/reviewer";
import { updatePrompt } from "@/server/services/settings-service";
import { z } from "zod";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiRole("/api/settings/prompts/[id]", "PATCH");
    const author = await resolveReviewerIdentity();
    if (!author) {
      return fail("Authentication required", 401);
    }

    const body = await readJson(request);
    const { id } = z.object({ id: z.string().min(1) }).parse(await params);
    const prompt = await updatePrompt(id, body, author);

    if (!prompt) {
      return fail("Prompt template not found", 404);
    }

    return ok(prompt);
  } catch (error) {
    return handleRouteError(error);
  }
}
