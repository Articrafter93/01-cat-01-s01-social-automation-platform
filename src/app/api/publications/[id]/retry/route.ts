import { z } from "zod";
import { fail, handleRouteError, ok } from "@/lib/api/responses";
import { requireApiRole } from "@/server/auth/guard";
import { resolveReviewerIdentity } from "@/server/auth/reviewer";
import { retryPublication } from "@/server/services/publications-service";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiRole("/api/publications/[id]/retry", "POST");
    const author = await resolveReviewerIdentity();
    if (!author) {
      return fail("Authentication required", 401);
    }

    const { id } = z.object({ id: z.string().min(1) }).parse(await params);
    const publication = await retryPublication(id, author);

    if (!publication) {
      return fail("Publication not found", 404);
    }

    return ok(publication);
  } catch (error) {
    return handleRouteError(error);
  }
}
