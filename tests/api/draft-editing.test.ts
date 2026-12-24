import { randomUUID } from "node:crypto";
import { Children, isValidElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actionBody, draftBody } from "@/lib/api/action-body";
import { buildPublishIdempotencyKey } from "@/lib/publishing/idempotency";
import type { ChannelDraft, ExecutionEvent, PublicationStatus, UserRole } from "@/lib/types";
import { getDemoPublicationById, retryDemoPublication } from "@/server/repositories/demo-store";
import { updateState } from "@/server/repositories/persistence";

// The real handlers, guards and demo store. Only the session, the visitor cookie, the error tracker and the
// "is Supabase connected" switch are replaced.
const { session, visitor, supabase } = vi.hoisted(() => ({
  session: { role: "editor" as string },
  visitor: { id: "" },
  supabase: { connected: false },
}));

vi.mock("@/auth", () => ({ auth: async () => ({ user: { email: `${session.role}@example.com`, role: session.role } }), signOut: async () => {} }));
vi.mock("@/server/demo/visitor", () => ({ getVisitorId: async () => visitor.id }));
vi.mock("@sentry/nextjs", () => ({ captureException: () => "report" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), redirect: () => {}, notFound: () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  hasSupabaseServerConfig: () => supabase.connected,
  getSupabaseServerClient: () => {
    throw new Error("An edit must not reach Supabase.");
  },
}));

const BODY = {
  sourceUrl: "https://example.com/insights/five-habits-of-calm-editorial-teams",
  sourceType: "article",
  brand: "Quillstone Media",
  locale: "en-US",
  tone: "Friendly",
  useAiImage: false,
  requestedChannels: ["linkedin", "facebook", "x"],
};
const TEXT = { headline: "Approval first", body: "Nothing goes out until a person has read it and said yes." };

type Detail = {
  status: PublicationStatus;
  lastRunStage: string;
  drafts: ChannelDraft[];
  approvals: Array<{ channel: string; status: string; reviewer: string }>;
  events: ExecutionEvent[];
};

const as = (role: UserRole) => {
  session.role = role;
};
const request = (method: string, body?: unknown) =>
  new Request("https://demo.example.com/api", { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

async function create(): Promise<string> {
  const { POST } = await import("@/app/api/publications/route");
  return (await (await POST(request("POST", BODY))).json()).data.id;
}

async function read(id: string): Promise<Detail> {
  const { GET } = await import("@/app/api/publications/[id]/route");
  return (await (await GET(request("GET"), { params: Promise.resolve({ id }) })).json()).data;
}

async function edit(id: string, body: unknown, channel = "linkedin") {
  const { PATCH } = await import("@/app/api/publications/[id]/drafts/[channel]/route");
  return PATCH(request("PATCH", body), { params: Promise.resolve({ id, channel }) });
}

async function act(id: string, action: "request-approval" | "approve" | "reject", body: unknown = {}) {
  const { POST } = await {
    "request-approval": () => import("@/app/api/publications/[id]/request-approval/route"),
    approve: () => import("@/app/api/publications/[id]/approve/route"),
    reject: () => import("@/app/api/publications/[id]/reject/route"),
  }[action]();
  return POST(request("POST", body), { params: Promise.resolve({ id }) });
}

const draftOf = (detail: Detail, channel: string) => detail.drafts.find((draft) => draft.channel === channel)!;

beforeEach(() => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  visitor.id = randomUUID();
  supabase.connected = false;
  as("editor");
});
afterEach(() => vi.unstubAllEnvs());

describe("a rejection leads to a new text", () => {
  it("runs the whole cycle: reject, change one channel, send again and approve", async () => {
    const id = await create();
    await act(id, "request-approval");
    as("approver");
    await act(id, "reject", { note: "Say who approves." });

    as("editor");
    const before = await read(id);
    const response = await edit(id, { ...TEXT, revision: 1 });
    expect(response.status).toBe(200);

    const after = await read(id);
    expect(draftOf(after, "linkedin")).toMatchObject({ ...TEXT, approvedRevision: 2, characterCount: TEXT.body.length, edited: true });
    // It is no longer the text the demo wrote, and the other channels still are.
    expect(draftOf(after, "linkedin").simulated).toBeUndefined();
    expect(draftOf(after, "facebook")).toEqual(draftOf(before, "facebook"));
    expect(after).toMatchObject({ status: "draft", lastRunStage: "edit-draft" });

    expect((await act(id, "request-approval")).status).toBe(200);
    as("approver");
    expect((await act(id, "approve", { revisions: { linkedin: 2, facebook: 1, x: 1 } })).status).toBe(200);
    const approved = await read(id);
    expect(approved.status).toBe("approved");
    expect(draftOf(approved, "linkedin").body).toBe(TEXT.body);
    expect(approved.events.map((event) => event.stage)).toEqual(
      expect.arrayContaining(["reject", "edit-draft", "request-approval", "approve"]),
    );
  });

  it("records who changed which channel, measured, and never the text", async () => {
    const id = await create();
    await edit(id, { ...TEXT, revision: 1 });
    const { events } = await read(id);
    const recorded = events.filter((event) => event.stage === "edit-draft");
    expect(recorded.map((event) => event.message)).toEqual(["LinkedIn draft edited by editor@example.com. It is now revision 2."]);
    expect(recorded[0].simulated).toBeUndefined();
    expect(recorded[0].latencyMs).toBeGreaterThan(0);
    for (const text of Object.values(TEXT)) expect(JSON.stringify(events)).not.toContain(text);
  });

  it("clears the decision about the text that changed, and only that one", async () => {
    const id = await create();
    await act(id, "request-approval");
    as("approver");
    await act(id, "approve", { channel: "linkedin" });
    await act(id, "reject", { channel: "facebook" });

    as("editor");
    await edit(id, { ...TEXT, revision: 1 });
    const { approvals } = await read(id);
    expect(Object.fromEntries(approvals.map(({ channel, status, reviewer }) => [channel, `${status} ${reviewer}`]))).toEqual({
      linkedin: "pending Pending",
      facebook: "rejected approver@example.com",
    });
  });

  it("writes the warnings again for the new text", async () => {
    const id = await create();
    await edit(id, { headline: "Too long for X", body: "n".repeat(281), revision: 1 }, "x");
    expect(draftOf(await read(id), "x").validationWarnings).toEqual(["Over the 280 characters X allows."]);
    await edit(id, { headline: "Too long for X", body: "n".repeat(280), revision: 2 }, "x");
    expect(draftOf(await read(id), "x")).toMatchObject({ validationWarnings: [], characterCount: 280, approvedRevision: 3 });
  });
});

describe("what an edit cannot do", () => {
  it("only changes a draft: any other status is a 409 and nothing moves", async () => {
    const waiting = await create();
    await act(waiting, "request-approval");
    // Waiting, published and partially published.
    for (const id of [waiting, "task_001", "task_002", "task_003"]) {
      const before = await read(id);
      for (const role of ["editor", "approver", "admin"] as const) {
        as(role);
        const response = await edit(id, { ...TEXT, revision: draftOf(before, "linkedin").approvedRevision });
        expect(response.status, `${id} ${role}`).toBe(409);
      }
      expect(await read(id), id).toEqual(before);
    }
  });

  it("refuses a text written on an older revision, and accepts the same text sent twice as one change", async () => {
    const id = await create();
    expect((await edit(id, { ...TEXT, revision: 1 })).status).toBe(200);
    expect((await edit(id, { ...TEXT, body: "The text of a second tab, still on revision one.", revision: 1 })).status).toBe(409);
    // The answer was lost and the browser sends it again.
    expect((await (await edit(id, { ...TEXT, revision: 1 })).json()).data).toMatchObject({ ...TEXT, approvedRevision: 2 });

    const { drafts, events } = await read(id);
    expect(drafts.find((draft) => draft.channel === "linkedin")?.approvedRevision).toBe(2);
    expect(events.filter((event) => event.stage === "edit-draft")).toHaveLength(1);
  });

  it("lets only one of two crossed edits through, and keeps two edits of different channels", async () => {
    const id = await create();
    const crossed = await Promise.all([1, 2].map((tab) => edit(id, { headline: "Two tabs", body: `The text of the tab number ${tab}.`, revision: 1 })));
    expect(crossed.map((response) => response.status).sort()).toEqual([200, 409]);

    const apart = await Promise.all(["facebook", "x"].map((channel) => edit(id, { ...TEXT, revision: 1 }, channel)));
    expect(apart.map((response) => response.status)).toEqual([200, 200]);
    expect((await read(id)).drafts.map((draft) => draft.approvedRevision)).toEqual([2, 2, 2]);
  });

  it("stays inside one visitor's copy", async () => {
    const id = await create();
    const owner = visitor.id;
    visitor.id = randomUUID();
    expect((await edit(id, { ...TEXT, revision: 1 })).status).toBe(404);
    visitor.id = owner;
    expect(draftOf(await read(id), "linkedin").approvedRevision).toBe(1);
  });

  it("drops the control characters, keeps the line breaks, and counts what is left", async () => {
    const id = await create();
    const { data } = await (await edit(id, { headline: "Two\u0000 lines", body: "The first line of the text.\r\nThe second\u0007 one.", revision: 1 })).json();
    expect(data).toMatchObject({ headline: "Two lines", body: "The first line of the text.\nThe second one." });
    expect(data.characterCount).toBe(data.body.length);
    expect((await edit(id, { ...TEXT, body: "\u0000".repeat(30), revision: 2 })).status).toBe(422);
    // Half of an emoji goes too; a whole one stays.
    const halves = await (await edit(id, { ...TEXT, body: `${TEXT.body}\ud83d 🙂`, revision: 2 })).json();
    expect(halves.data.body).toBe(`${TEXT.body} 🙂`);
  });

  it("answers 404 to a channel without a draft and 422 to what is out of range", async () => {
    const id = await create();
    expect((await edit(id, { ...TEXT, revision: 1 }, "threads")).status).toBe(404);
    expect((await edit("missing", { ...TEXT, revision: 1 })).status).toBe(404);
    for (const [name, body] of Object.entries({
      "no revision": TEXT,
      "blank headline": { ...TEXT, headline: "     ", revision: 1 },
      "short text": { ...TEXT, body: "n".repeat(19), revision: 1 },
      "long text": { ...TEXT, body: "n".repeat(2001), revision: 1 },
    })) {
      expect((await edit(id, body)).status, name).toBe(422);
    }
    expect((await edit(id, { ...TEXT, revision: 1 }, "mastodon")).status).toBe(422);
    expect(draftOf(await read(id), "linkedin").approvedRevision).toBe(1);
  });
});

describe("a decision is about the text on screen", () => {
  it("refuses it for the whole publication or one channel when a draft changed since, and changes nothing", async () => {
    const id = await create();
    const seen = { linkedin: 1, facebook: 1, x: 1 };
    await act(id, "request-approval");
    as("approver");
    await act(id, "reject");
    as("editor");
    await edit(id, { ...TEXT, revision: 1 });
    await act(id, "request-approval");

    // The first approver still has the old page open.
    as("approver");
    const before = await read(id);
    for (const action of ["approve", "reject"] as const) {
      for (const body of [{ revisions: seen }, { revisions: seen, channel: "linkedin" }]) {
        const response = await act(id, action, body);
        expect(response.status, action).toBe(409);
        expect((await response.json()).error).toBe("A draft changed after you opened this page. Reload and review it again.");
      }
    }
    expect(await read(id)).toEqual(before);

    const now = { ...seen, linkedin: 2 };
    expect((await act(id, "reject", { revisions: now })).status).toBe(200);
    await act(id, "request-approval");
    expect((await act(id, "approve", { revisions: now })).status).toBe(200);
  });

  it("sends from both pages the revisions they show, with each decision and only there", async () => {
    as("approver");
    const revisions = { linkedin: 2, facebook: 2, instagram: 1, x: 1 };
    const detail = (await import("@/app/(app)/publications/[id]/page")).default;
    const inbox = (await import("@/app/(app)/approvals/page")).default;
    for (const tree of [await detail({ params: Promise.resolve({ id: "task_001" }) }), await inbox()]) {
      expect(propsOf(tree, "ApprovalActions").map((props) => props.revisions)).toEqual([revisions]);
    }
    for (const action of ["approve", "reject"] as const) expect(actionBody(action, "Why.", revisions)).toEqual({ note: "Why.", revisions });
    for (const action of ["request-approval", "retry"] as const) expect(actionBody(action, undefined, revisions)).toEqual({ note: undefined });
  });

  it("sends from the editor the revision it was opened with", () => {
    const fields = new FormData();
    fields.set("headline", TEXT.headline);
    fields.set("body", TEXT.body);
    expect(draftBody(fields, { approvedRevision: 3 })).toEqual({ ...TEXT, revision: 3 });
  });
});

describe("a new text and the retry", () => {
  it("has its own publishing key, so a retry queues the new text and never the old one", async () => {
    const id = await create();
    await edit(id, { ...TEXT, revision: 1 });
    await act(id, "request-approval");
    as("approver");
    await act(id, "approve");

    // What the execution layer would leave: LinkedIn failed with the old text and with the new one.
    const keyOf = (approvedRevision: number, canonicalDate: string) =>
      buildPublishIdempotencyKey({ normalizedUrl: BODY.sourceUrl, canonicalDate, channel: "linkedin", accountId: "linkedin-main", approvedRevision });
    const keys = await updateState(visitor.id, (state) => {
      const { canonicalDate } = state.sourceAssets.find((asset) => asset.taskId === id)!;
      state.publicationTasks.find((task) => task.id === id)!.status = "failed";
      for (const revision of [1, 2]) {
        state.publishAttempts.push({
          id: `attempt_${revision}`,
          taskId: id,
          channel: "linkedin",
          accountId: "linkedin-main",
          idempotencyKey: keyOf(revision, canonicalDate),
          status: "failed",
        });
      }
      return [keyOf(1, canonicalDate), keyOf(2, canonicalDate)];
    });
    expect(keys[0]).not.toBe(keys[1]);

    await retryDemoPublication(visitor.id, id, "approver@example.com");
    const { attempts } = (await getDemoPublicationById(visitor.id, id))!;
    expect(attempts.filter((attempt) => attempt.channel === "linkedin").map(({ idempotencyKey, status }) => [idempotencyKey, status])).toEqual([
      [keys[0], "failed"],
      [keys[1], "queued"],
    ]);
  });
});

/** The props of every element of this component in the tree a page returns, without rendering it. */
function propsOf(node: ReactNode, name: string): Array<Record<string, unknown>> {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Record<string, unknown> & { children?: ReactNode }>(child)) return [];
    const own = typeof child.type === "function" && child.type.name === name ? [child.props] : [];
    return [...own, ...propsOf(child.props.children, name)];
  });
}

describe("with Supabase connected, where a draft cannot be edited yet", () => {
  const openPage = async (id: string) => {
    const page = (await import("@/app/(app)/publications/[id]/page")).default;
    return propsOf(await page({ params: Promise.resolve({ id }) }), "DraftEditor").map(({ canEdit }) => canEdit);
  };

  it("does not offer the editor, and the demo does", async () => {
    const id = await create();
    expect(await openPage(id)).toEqual([true, true, true]);

    // Same publication and same status, read by a page that believes Supabase is behind it.
    const publication = await read(id);
    vi.resetModules();
    vi.doMock("@/server/services/publications-service", async (original) => ({
      ...(await original<object>()),
      getPublicationById: async () => ({ ...publication, sourceAsset: null }),
    }));
    supabase.connected = true;
    expect(await openPage(id)).toEqual([false, false, false]);
    vi.doUnmock("@/server/services/publications-service");
    vi.resetModules();
  });

  it("says so in the API instead of failing in silence", async () => {
    supabase.connected = true;
    const response = await edit("task_001", { ...TEXT, revision: 1 });
    expect(response.status).toBe(501);
    expect((await response.json()).error).toBe("Editing a draft is not available with this database yet.");
  });
});
