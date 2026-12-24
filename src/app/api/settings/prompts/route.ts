import { handleRouteError, ok } from "@/lib/api/responses";
import { requireApiRole } from "@/server/auth/guard";
import { listPrompts } from "@/server/services/settings-service";

export async function GET() {
  try {
    await requireApiRole("/api/settings/prompts", "GET");
    return ok(await listPrompts());
  } catch (error) {
    return handleRouteError(error);
  }
}
