// Whether a Supabase backend is configured (real data) or the app runs on the local demo store.
// Kept free of the Supabase client so that proxy.ts, which runs on every request, does not load it.
export function hasSupabaseServerConfig() {
  if (process.env.DATA_SOURCE_MODE === "local" || process.env.APP_DATA_SOURCE === "local") {
    return false;
  }

  // Only the server key counts: the tables have row level security on and no public policy, so the
  // publishable key could not read them.
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}
