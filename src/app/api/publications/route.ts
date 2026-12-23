import { fail, ok, handleRouteError, readJson } from "@/lib/api/responses";
import { requireApiRole } from "@/server/auth/guard";
import { resolveReviewerIdentity } from "@/server/auth/reviewer";
import { createPublication, listPublications } from "@/server/services/publications-service";

export async function GET() {
  try {
    await requireApiRole("/api/publications", "GET");
    return ok(await listPublications());
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireApiRole("/api/publications", "POST");
    const author = await resolveReviewerIdentity();
    if (!author) {
      return fail("Authentication required", 401);
    }

    const publication = await createPublication(await readJson(request), author);
    return ok(publication, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
