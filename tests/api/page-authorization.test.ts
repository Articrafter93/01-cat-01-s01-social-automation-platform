import { beforeEach, describe, expect, it, vi } from "vitest";

// The real pages with the real guard. Only the session, the visitor and Next's redirect are replaced, so
// removing requirePageRole from a page, or lowering its role, makes these tests fail.
const { session } = vi.hoisted(() => ({ session: { role: null as string | null, withoutRole: false } }));

vi.mock("@/auth", () => ({
  auth: async () => (session.withoutRole ? { user: { email: "someone@example.com" } } : session.role ? { user: { email: `${session.role}@example.com`, role: session.role } } : null),
  signIn: async () => {},
  signOut: async () => {},
}));
// Only the login page needs it, to tell a refused role from any other error.
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("@/server/demo/visitor", () => ({ getVisitorId: async () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error("not found");
  },
  useRouter: () => ({}),
}));

type Page = (props: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) => Promise<unknown>;
const PAGES: Array<{ path: string; minimum: "editor" | "approver" | "admin"; load: () => Promise<{ default: unknown }> }> = [
  { path: "/dashboard", minimum: "editor", load: () => import("@/app/(app)/dashboard/page") },
  { path: "/history", minimum: "editor", load: () => import("@/app/(app)/history/page") },
  { path: "/publications/new", minimum: "editor", load: () => import("@/app/(app)/publications/new/page") },
  { path: "/publications/task_001", minimum: "editor", load: () => import("@/app/(app)/publications/[id]/page") },
  { path: "/approvals", minimum: "approver", load: () => import("@/app/(app)/approvals/page") },
  { path: "/observability", minimum: "approver", load: () => import("@/app/(app)/observability/page") },
  { path: "/settings", minimum: "admin", load: () => import("@/app/(app)/settings/page") },
];
const ORDER = ["editor", "approver", "admin"];

beforeEach(() => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
});

describe("every protected page checks the session and the role on the server", () => {
  for (const { path, minimum, load } of PAGES) {
    it(`${path} needs ${minimum}`, async () => {
      const page = (await load()).default as Page;
      const open = () => page({ params: Promise.resolve({ id: "task_001" }), searchParams: Promise.resolve({}) });

      session.role = null;
      await expect(open()).rejects.toThrow(`redirect /login?callbackUrl=${encodeURIComponent(path)}`);
      for (const role of ORDER) {
        session.role = role;
        if (ORDER.indexOf(role) < ORDER.indexOf(minimum)) {
          await expect(open(), role).rejects.toThrow(`redirect /dashboard?denied=${encodeURIComponent(path)}&need=${minimum}`);
        } else {
          await expect(open(), role).resolves.toBeTruthy();
        }
      }
    });
  }

  it("asks the route map for the same roles", async () => {
    const { getRequiredRole } = await import("@/server/auth/policy");
    for (const { path, minimum } of PAGES) expect(getRequiredRole(path), path).toBe(minimum);
  });

  it("sends a session without a role to the login, and the login does not send it back", async () => {
    session.withoutRole = true;
    const props = { params: Promise.resolve({ id: "task_001" }), searchParams: Promise.resolve({}) };
    for (const { path, load } of PAGES) {
      await expect(((await load()).default as Page)(props), path).rejects.toThrow("redirect /login");
    }
    const login = (await import("@/app/login/page")).default as unknown as Page;
    await expect(login(props)).resolves.toBeTruthy();
    session.withoutRole = false;
  });
});
