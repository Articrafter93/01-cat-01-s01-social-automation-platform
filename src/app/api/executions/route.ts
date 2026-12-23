import { handleRouteError, ok } from "@/lib/api/responses";
import { requireApiRole } from "@/server/auth/guard";
import { listExecutions } from "@/server/services/execution-service";

export async function GET() {
  try {
    await requireApiRole("/api/executions", "GET");
    return ok(await listExecutions());
  } catch (error) {
    return handleRouteError(error);
  }
}
