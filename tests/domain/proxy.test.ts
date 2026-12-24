import { unstable_doesMiddlewareMatch as doesProxyMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { isVisitorId, VISITOR_COOKIE } from "@/lib/visitor-id";
import * as policy from "@/server/auth/policy";

const { reported } = vi.hoisted(() => ({ reported: [] as unknown[] }));
vi.mock("@sentry/nextjs", () => ({
  wrapMiddlewareWithSentry: (handler: (request: Request) => unknown) => async (request: Request) => {
    try {
      return await handler(request);
    } catch (error) {
      reported.push(error);
      throw error;
    }
  },
}));

const { config, proxy } = await import("@/proxy");

const VISITOR = "11111111-1111-4111-8111-111111111111";
const SESSION = "authjs.session-token=anything";

function run(path: string, cookie = "", origin = "https://demo.example.com") {
  return proxy(new NextRequest(`${origin}${path}`, { headers: cookie ? { cookie } : {} }));
}

describe("visitor cookie", () => {
  it("issues a random, httpOnly id on the login page", async () => {
    const first = (await run("/login")).cookies.get(VISITOR_COOKIE);
    const second = (await run("/login")).cookies.get(VISITOR_COOKIE);
    expect(isVisitorId(first?.value)).toBe(true);
    expect(first?.value).not.toBe(second?.value);
    expect(first).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 });
  });

  it("keeps the id a visitor already has, so switching roles keeps their data", async () => {
    expect((await run("/login", `${VISITOR_COOKIE}=${VISITOR}`)).cookies.get(VISITOR_COOKIE)?.value).toBe(VISITOR);
  });

  it("renews the cookie on every visit, so it never ends before the data does", async () => {
    const renewed = (await run("/dashboard", `${SESSION}; ${VISITOR_COOKIE}=${VISITOR}`)).cookies.get(VISITOR_COOKIE);
    expect(renewed).toMatchObject({ value: VISITOR, httpOnly: true, maxAge: 60 * 60 * 24 });
  });

  it("replaces a value that is not one of our ids, in the same request too", async () => {
    const response = await run("/dashboard", `${SESSION}; ${VISITOR_COOKIE}=../../other-key`);
    const issued = response.cookies.get(VISITOR_COOKIE)?.value;
    expect(isVisitorId(issued)).toBe(true);
    expect(response.headers.get("x-middleware-request-cookie")).toContain(`${VISITOR_COOKIE}=${issued}`);
  });
});

describe("coarse access gate", () => {
  it("sends a page without a session to the login and answers 401 to the API", async () => {
    const page = await run("/approvals");
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe("https://demo.example.com/login?callbackUrl=%2Fapprovals");
    expect((await run("/api/publications")).status).toBe(401);
  });

  it("runs on the login and on the pages and API routes of the app, and not on the public ones", () => {
    const pages = ["/dashboard", "/approvals", "/history", "/observability", "/settings", "/publications/new", "/publications/task_001"];
    const api = ["/api/publications", "/api/publications/task_001/approve", "/api/executions", "/api/settings/prompts/prompt_001"];
    for (const url of [...pages, ...api]) expect(policy.getRequiredRole(url), url).not.toBeNull();
    for (const url of ["/login", ...pages, ...api]) expect(doesProxyMatch({ config, url }), url).toBe(true);
    for (const url of ["/", "/privacy", "/icon.svg"]) expect(doesProxyMatch({ config, url }), url).toBe(false);
  });

  it("reports an error of its own, which Next.js does not pass to the instrumentation", async () => {
    const failure = new Error("broken on purpose");
    vi.spyOn(policy, "getRequiredRole").mockImplementationOnce(() => {
      throw failure;
    });
    await expect(run("/dashboard", SESSION)).rejects.toBe(failure);
    expect(reported).toEqual([failure]);
  });
});
