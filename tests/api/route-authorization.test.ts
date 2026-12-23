import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real route handlers with the real guards. Only the session, the visitor cookie and the error
// tracker are replaced, so removing requireApiRole from a handler makes these tests fail.
const { session, visitor, captured } = vi.hoisted(() => ({
  session: { role: null as string | null, withoutRole: false },
  visitor: { id: "" },
  captured: [] as unknown[],
}));

vi.mock("@/auth", () => ({
  auth: async () => (session.withoutRole ? { user: { email: "someone@example.com" } } : session.role ? { user: { email: `${session.role}@example.com`, role: session.role } } : null),
}));
vi.mock("@/server/demo/visitor", () => ({ getVisitorId: async () => visitor.id }));
vi.mock("@sentry/nextjs", () => ({ captureException: (error: unknown) => captured.push(error) }));

type Handler = (request: Request, context: { params: Promise<{ id: string; channel: string }> }) => Promise<Response>;
const modules: Record<string, () => Promise<unknown>> = {
  "publications": () => import("@/app/api/publications/route"),
  "publications/[id]": () => import("@/app/api/publications/[id]/route"),
  "publications/[id]/drafts/[channel]": () => import("@/app/api/publications/[id]/drafts/[channel]/route"),
  "publications/[id]/request-approval": () => import("@/app/api/publications/[id]/request-approval/route"),
  "publications/[id]/approve": () => import("@/app/api/publications/[id]/approve/route"),
  "publications/[id]/reject": () => import("@/app/api/publications/[id]/reject/route"),
  "publications/[id]/retry": () => import("@/app/api/publications/[id]/retry/route"),
  "executions": () => import("@/app/api/executions/route"),
  "settings/integrations": () => import("@/app/api/settings/integrations/route"),
  "settings/prompts": () => import("@/app/api/settings/prompts/route"),
  "settings/prompts/[id]": () => import("@/app/api/settings/prompts/[id]/route"),
};
const load = async (path: string, method: string) => ((await modules[path]()) as Record<string, Handler>)[method];

async function call(path: string, method: string, options: { id?: string; body?: string } = {}) {
  const handler = await load(path, method);
  const request = new Request("https://demo.example.com/api", { method, ...(method === "GET" ? {} : { body: options.body ?? "{}" }) });
  return handler(request, { params: Promise.resolve({ id: options.id ?? "task_001", channel: "linkedin" }) });
}

beforeEach(() => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  session.role = null;
  session.withoutRole = false;
  visitor.id = randomUUID();
  captured.length = 0;
});
afterEach(() => vi.unstubAllEnvs());

const ROUTES: Array<{ path: string; method: string; minimum: "editor" | "approver" | "admin" }> = [
  { path: "publications", method: "GET", minimum: "editor" },
  { path: "publications", method: "POST", minimum: "editor" },
  { path: "publications/[id]", method: "GET", minimum: "editor" },
  { path: "publications/[id]/drafts/[channel]", method: "PATCH", minimum: "editor" },
  { path: "publications/[id]/request-approval", method: "POST", minimum: "editor" },
  { path: "publications/[id]/approve", method: "POST", minimum: "approver" },
  { path: "publications/[id]/reject", method: "POST", minimum: "approver" },
  { path: "publications/[id]/retry", method: "POST", minimum: "approver" },
  { path: "executions", method: "GET", minimum: "approver" },
  { path: "settings/integrations", method: "GET", minimum: "admin" },
  { path: "settings/prompts", method: "GET", minimum: "admin" },
  { path: "settings/prompts/[id]", method: "PATCH", minimum: "admin" },
];
const ORDER = ["editor", "approver", "admin"];

describe("every API route checks the session and the role on the server", () => {
  for (const { path, method, minimum } of ROUTES) {
    it(`${method} /api/${path} needs ${minimum}`, async () => {
      expect((await call(path, method)).status, "no session").toBe(401);
      for (const role of ORDER) {
        session.role = role;
        const { status } = await call(path, method);
        if (ORDER.indexOf(role) < ORDER.indexOf(minimum)) {
          expect(status, role).toBe(403);
        } else {
          expect([401, 403], role).not.toContain(status);
        }
      }
    });
  }

  it("asks the route map for the same roles, and refuses a route that is not in it to everybody", async () => {
    const { getRequiredRole } = await import("@/server/auth/policy");
    const { requireApiRole } = await import("@/server/auth/guard");
    for (const { path, method, minimum } of ROUTES) expect(getRequiredRole(`/api/${path}`, method), path).toBe(minimum);

    session.role = "admin";
    await expect(requireApiRole("/api/unlisted", "GET")).rejects.toThrow(/no role in the route map/);
  });

  it("treats a session without a role as no session", async () => {
    session.withoutRole = true;
    for (const { path, method } of ROUTES) expect((await call(path, method)).status, `${method} ${path}`).toBe(401);
  });
});

describe("API contract", () => {
  it("takes the reviewer from the session, whatever the body says", async () => {
    session.role = "approver";
    const response = await call("publications/[id]/approve", "POST", { body: JSON.stringify({ reviewer: "someone@example.com" }) });
    expect(response.status).toBe(200);

    const { data } = await (await call("publications/[id]", "GET")).json();
    expect(data.approvals.every((approval: { reviewer: string }) => approval.reviewer === "approver@example.com")).toBe(true);
    expect(data.events[0].message).toContain("Approved by approver@example.com");
  });

  it("records a rejection with the reviewer's own words, and with none when there are none", async () => {
    session.role = "approver";
    const lastEvent = async () => (await (await call("publications/[id]", "GET")).json()).data.events[0].message;

    expect((await call("publications/[id]/reject", "POST", { body: JSON.stringify({ note: "   " }) })).status).toBe(200);
    expect(await lastEvent()).toBe("Rejected by approver@example.com.");
    expect((await call("publications/[id]/request-approval", "POST")).status).toBe(200);
    await call("publications/[id]/reject", "POST", { body: JSON.stringify({ note: " Too long. " }) });
    expect(await lastEvent()).toBe("Rejected by approver@example.com. Too long.");
  });

  it("answers 409 to a decision on a channel with no review waiting, and changes nothing", async () => {
    session.role = "approver";
    const read = async () => (await (await call("publications/[id]", "GET")).json()).data;
    const before = await read();
    // X needs no review in task_001, and it has no Threads draft.
    for (const action of ["approve", "reject"]) {
      for (const channel of ["x", "threads"]) {
        const response = await call(`publications/[id]/${action}`, "POST", { body: JSON.stringify({ channel }) });
        expect(response.status, `${action} ${channel}`).toBe(409);
      }
    }
    expect(await read()).toEqual(before);

    expect((await call("publications/[id]/approve", "POST", { body: JSON.stringify({ channel: "linkedin" }) })).status).toBe(200);
    expect((await call("publications/[id]/approve", "POST", { body: JSON.stringify({ channel: "linkedin" }) })).status).toBe(409);
  });

  it("names in the timeline who created and who retried", async () => {
    session.role = "admin";
    const body = { sourceUrl: "https://example.com/a", sourceType: "article", brand: "Quillstone Media", locale: "en-US", tone: "Calm", useAiImage: false, requestedChannels: ["linkedin"] };
    const { data: created } = await (await call("publications", "POST", { body: JSON.stringify(body) })).json();
    expect((await call("publications/[id]/retry", "POST", { id: "task_003" })).status).toBe(200);

    const messages = async (id: string) =>
      (await (await call("publications/[id]", "GET", { id })).json()).data.events.map((event: { message: string }) => event.message).join(" ");
    expect(await messages(created.id)).toContain("Created by admin@example.com");
    expect(await messages("task_003")).toContain("Retried by admin@example.com");
  });

  it("lets the Admin edit a template, records who did it without the text, and keeps it to one visitor", async () => {
    const template = "Write for busy editors: one idea, one source, no hype.";
    const edit = (text: string) => call("settings/prompts/[id]", "PATCH", { id: "prompt_002", body: JSON.stringify({ template: text }) });
    const read = async () => (await (await call("settings/prompts", "GET")).json()).data.find((entry: { id: string }) => entry.id === "prompt_002");
    session.role = "admin";
    const before = await read();

    expect((await edit(` ${template} `)).status).toBe(200);
    const after = await read();
    expect(after).toMatchObject({ template, version: before.version + 1 });
    // The date Settings shows is the one of this change, not the one of the sample.
    expect(Date.now() - Date.parse(after.updatedAt)).toBeLessThan(60_000);
    expect(Date.parse(after.updatedAt)).toBeGreaterThan(Date.parse(before.updatedAt));
    const events = (await (await call("executions", "GET")).json()).data;
    expect(events[0]).toMatchObject({ taskId: null, message: `LinkedIn template edited by admin@example.com. It is now version ${before.version + 1}.` });
    expect(JSON.stringify(events)).not.toContain(template);

    // Saving the same text again is not a change.
    expect((await edit(template)).status).toBe(200);
    expect((await (await call("executions", "GET")).json()).data).toHaveLength(events.length);

    // The sample dates count back from each visitor's arrival, so only the date can differ.
    visitor.id = randomUUID();
    expect(await read()).toEqual({ ...before, updatedAt: expect.any(String) });
  });

  it("refuses a template written on an older version, so two tabs cannot overwrite each other", async () => {
    const edit = (body: object) => call("settings/prompts/[id]", "PATCH", { id: "prompt_002", body: JSON.stringify(body) });
    session.role = "admin";
    const { version } = (await (await call("settings/prompts", "GET")).json()).data.find((entry: { id: string }) => entry.id === "prompt_002");
    const first = "The text the first tab saved.";

    expect((await edit({ template: first, version })).status).toBe(200);
    expect((await edit({ template: "The text of the second tab.", version })).status).toBe(409);
    // Sending the same text again, after a lost answer, is not a conflict.
    expect((await (await edit({ template: first, version })).json()).data).toMatchObject({ template: first, version: version + 1 });
  });

  it("refuses a template that is too short, blank or too long, and any edit by another role", async () => {
    const edit = (text: string) => call("settings/prompts/[id]", "PATCH", { id: "prompt_002", body: JSON.stringify({ template: text }) });
    session.role = "admin";
    for (const text of ["n".repeat(19), " ".repeat(40), "n".repeat(2001)]) expect((await edit(text)).status, String(text.length)).toBe(422);
    for (const text of ["n".repeat(20), "n".repeat(2000)]) expect((await edit(text)).status, String(text.length)).toBe(200);
    for (const role of ["editor", "approver"]) {
      session.role = role;
      expect((await edit("A template nobody but the Admin may write.")).status, role).toBe(403);
    }
  });

  it("answers in the documented shape: data, 400, 404, 409 and 422", async () => {
    session.role = "approver";
    expect(await (await call("publications", "GET")).json()).toHaveProperty("data");
    expect((await call("publications", "POST", { body: "{not json" })).status).toBe(400);
    expect((await call("publications", "POST", { body: "" })).status).toBe(422);
    expect((await call("publications/[id]", "GET", { id: "missing" })).status).toBe(404);
    expect((await call("publications/[id]/approve", "POST", { id: "task_002", body: "" })).status).toBe(409);
    expect(captured).toEqual([]);
  });

  it("hides an unexpected error from the caller and reports it", async () => {
    const { handleRouteError } = await import("@/lib/api/responses");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("duplicate key for https://private.example.com/draft");

    const response = handleRouteError(error);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Internal server error" });
    expect(captured).toEqual([error]);
    expect(JSON.stringify(log.mock.calls)).not.toContain("private.example.com");
    log.mockRestore();
  });
});
