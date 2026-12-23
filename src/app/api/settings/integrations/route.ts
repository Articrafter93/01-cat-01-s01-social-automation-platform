import { handleRouteError, ok } from "@/lib/api/responses";
import { requireApiRole } from "@/server/auth/guard";
import { listIntegrations } from "@/server/services/settings-service";

export async function GET() {
  try {
    await requireApiRole("/api/settings/integrations", "GET");
    return ok(await listIntegrations());
  } catch (error) {
    return handleRouteError(error);
  }
}
