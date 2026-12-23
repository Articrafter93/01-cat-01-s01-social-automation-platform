import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The real login page and its real server action. Only the session, the sign-in and Next's redirect are replaced.
const { session, sent } = vi.hoisted(() => ({ session: { role: null as string | null }, sent: [] as string[] }));
vi.mock("@/auth", () => ({
  auth: async () => (session.role ? { user: { role: session.role } } : null),
  signIn: async (_provider: string, options: { redirectTo: string }) => void sent.push(options.redirectTo),
}));
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));

const { default: LoginPage } = await import("@/app/login/page");

type Action = (form: FormData) => Promise<void>;
const open = (params: Record<string, string>) => LoginPage({ searchParams: Promise.resolve(params) });

// The first prop with that name in the tree the page returns.
function findProp(node: unknown, name: string, matches: (props: Record<string, unknown>) => boolean): unknown {
  if (Array.isArray(node)) return node.map((child) => findProp(child, name, matches)).find((found) => found !== undefined);
  const props = (node as { props?: Record<string, unknown> } | null)?.props;
  if (!props) return undefined;
  return matches(props) ? props[name] : findProp(props.children, name, matches);
}

async function enterFrom(target: string) {
  const page = await open({ callbackUrl: target });
  const field = findProp(page, "value", (props) => props.name === "callbackUrl") as string;
  const enter = findProp(page, "action", (props) => typeof props.action === "function") as Action;
  // As the page sends it, and as somebody who skips the page would.
  for (const value of [field, target]) {
    const form = new FormData();
    form.set("role", "editor");
    form.set("callbackUrl", value);
    await enter(form);
  }
  return sent.splice(0);
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_DEMO_AUTH", "enabled");
  session.role = null;
  sent.length = 0;
});

describe("where the visitor goes after entering", () => {
  it("goes back to the page of the app that asked for the login", async () => {
    for (const page of ["/history", "/publications/task_001", "/dashboard?denied=/settings&need=admin"]) {
      expect(await enterFrom(page), page).toEqual([page, page]);
    }
  });

  it("never leaves the app, however the address is written", async () => {
    const outside = ["//evil.example/x", "/\\evil.example/x", "/\t/evil.example", "https://evil.example/x", "https:evil.example", "javascript:alert(1)", "/dashboard/..//evil.example"];
    for (const target of [...outside, "foo", "", "//", "/nothing-here", "/api/publications"]) {
      expect(await enterFrom(target), JSON.stringify(target)).toEqual(["/dashboard", "/dashboard"]);
    }
  });

  it("lets someone who is already in choose another role, and sends the rest to the dashboard", async () => {
    session.role = "editor";
    await expect(open({})).rejects.toThrow("redirect /dashboard");
    await expect(open({ change: "role" })).resolves.toBeTruthy();
    // Nor is the reason of a failed change lost on the way.
    await expect(open({ error: "denied" })).resolves.toBeTruthy();
  });

  it("is what the error page and the 404 link to, so their button never bounces back to the dashboard", () => {
    for (const page of ["error", "not-found"]) {
      expect(readFileSync(fileURLToPath(new URL(`../../src/app/${page}.tsx`, import.meta.url)), "utf8"), page).toContain('"/login?change=role"');
    }
  });
});
