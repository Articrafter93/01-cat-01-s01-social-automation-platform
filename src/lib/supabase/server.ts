import { createClient } from "@supabase/supabase-js";
import { DomainError } from "@/lib/api/errors";
import { hasSupabaseServerConfig } from "@/lib/supabase/config";

export { hasSupabaseServerConfig };

export function getSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new DomainError(
      "Supabase is not configured. Set its URL and its server key.",
      503,
    );
  }

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    db: {
      schema: "cat_01_s01",
    },
  });
}
