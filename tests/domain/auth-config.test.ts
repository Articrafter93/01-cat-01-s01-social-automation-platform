import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authConfig } from "@/auth.config";

// Calls the real Credentials authorize function and the real jwt callback from auth.config.ts.
type Authorize = (credentials: Record<string, unknown>) => Promise<{ email: string; role: string } | null>;
const authorize = (authConfig.providers[0] as unknown as { options: { authorize: Authorize } }).options.authorize;
const readToken = authConfig.callbacks.jwt as unknown as (params: { token: Record<string, unknown> }) => Record<string, unknown> | null;

// Hermetic: whatever the shell has, these tests start with the switch on and no Supabase backend.
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_DEMO_AUTH", "enabled");
  vi.stubEnv("DATA_SOURCE_MODE", "");
  vi.stubEnv("APP_DATA_SOURCE", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
});
afterEach(() => vi.unstubAllEnvs());

function configureSupabase() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role");
}

describe("one-click demo access", () => {
  it("signs in each listed role with its own account", async () => {
    for (const role of ["editor", "approver", "admin"]) {
      expect(await authorize({ role })).toMatchObject({ role, email: `${role}@example.com` });
    }
  });

  it("rejects anything outside the closed list", async () => {
    for (const role of ["superadmin", "ADMIN", "", undefined, ["admin"], { role: "admin" }]) {
      expect(await authorize({ role }), String(role)).toBeNull();
    }
    expect(await authorize({ email: "admin@example.com", password: "demo-access" })).toBeNull();
  });

  it("lets nobody in while the switch is off, in development and in production", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_AUTH", "");
    for (const environment of ["development", "production"]) {
      vi.stubEnv("NODE_ENV", environment);
      expect(await authorize({ role: "admin" }), environment).toBeNull();
    }
  });

  it("stays off with a Supabase backend, even with the switch on: no open door to real data", async () => {
    configureSupabase();
    expect(await authorize({ role: "admin" })).toBeNull();
  });
});

describe("open sessions", () => {
  it("last 24 hours, like the visitor's data", () => {
    expect(authConfig.session.maxAge).toBe(60 * 60 * 24);
  });

  it("takes the role from the list, not from the token", () => {
    expect(readToken({ token: { email: "editor@example.com", role: "admin" } })).toMatchObject({ role: "editor" });
  });

  it("ends when the account is not listed, the switch goes off or a backend appears", () => {
    expect(readToken({ token: { email: "someone@example.com", role: "admin" } })).toBeNull();

    vi.stubEnv("NEXT_PUBLIC_DEMO_AUTH", "");
    expect(readToken({ token: { email: "admin@example.com" } })).toBeNull();

    vi.stubEnv("NEXT_PUBLIC_DEMO_AUTH", "enabled");
    configureSupabase();
    expect(readToken({ token: { email: "admin@example.com" } })).toBeNull();
  });
});
