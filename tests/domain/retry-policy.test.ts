import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DomainError } from "@/lib/api/errors";
import { buildPublishIdempotencyKey } from "@/lib/publishing/idempotency";
import {
  MAX_PUBLICATION_RETRIES,
  NOTHING_TO_RETRY,
  planRetry,
  retryBlockedReason,
  retryRefusal,
  retryTargets,
  shouldRequeueAttempt,
} from "@/lib/retry-policy";
import type { Store } from "@/server/repositories/demo-seed";
import { getDemoPublicationById, retryDemoPublication } from "@/server/repositories/demo-store";
import { updateState } from "@/server/repositories/persistence";

const ASSET = { normalizedUrl: "https://news.example.com/a", canonicalDate: "2026-11-09" };
const key = (channel: "linkedin" | "facebook" | "instagram", approvedRevision: number) =>
  buildPublishIdempotencyKey({ ...ASSET, channel, accountId: `${channel}-main`, approvedRevision });

describe("retryRefusal", () => {
  it("allows a failed or partially published task under the retry limit", () => {
    expect(retryRefusal("failed", 0)).toBeNull();
    expect(retryRefusal("partially_published", MAX_PUBLICATION_RETRIES - 1)).toBeNull();
  });

  it("refuses every other status, and once the limit is used", () => {
    for (const status of ["draft", "processing", "needs_approval", "approved", "publishing", "published"] as const) {
      expect(retryRefusal(status, 0), status).toMatch(/Only failed or partially published/);
    }
    expect(retryRefusal("failed", MAX_PUBLICATION_RETRIES)).toMatch(/already used its/);
  });
});

describe("retryTargets", () => {
  it("targets the current revision of each approved channel only", () => {
    const targets = retryTargets({
      asset: ASSET,
      drafts: [
        { channel: "linkedin", approvedRevision: 1, requiresApproval: true },
        { channel: "linkedin", approvedRevision: 2, requiresApproval: true },
        { channel: "facebook", approvedRevision: 1, requiresApproval: true },
      ],
      approvals: [
        { channel: "linkedin", status: "approved" },
        { channel: "facebook", status: "pending" },
      ],
    });
    expect(targets.map((target) => target.idempotencyKey)).toEqual([key("linkedin", 2)]);
  });

  it("targets a channel without reviews only when its draft does not require approval", () => {
    // The app opens reviews for the direct channels only: X has no approval row.
    const targets = (requiresApproval: boolean) =>
      retryTargets({ asset: ASSET, drafts: [{ channel: "x", approvedRevision: 1, requiresApproval }], approvals: [] });
    expect(targets(false).map((target) => target.channel)).toEqual(["x"]);
    expect(targets(true)).toEqual([]);
  });

  it("needs every review of a channel approved, whatever its draft says", () => {
    const targets = (statuses: Array<"approved" | "pending" | "rejected">, requiresApproval = true) =>
      retryTargets({
        asset: ASSET,
        drafts: [{ channel: "linkedin", approvedRevision: 1, requiresApproval }],
        approvals: statuses.map((status) => ({ channel: "linkedin" as const, status })),
      });
    expect(targets(["approved", "approved"])).toHaveLength(1);
    expect(targets(["approved", "pending"])).toEqual([]);
    expect(targets(["rejected", "approved"])).toEqual([]);
    // A review row still gates the channel even if the draft says it skips approval.
    expect(targets(["pending"], false)).toEqual([]);
  });

  it("has no target without a source asset", () => {
    expect(retryTargets({ asset: null, drafts: [{ channel: "linkedin", approvedRevision: 1, requiresApproval: true }], approvals: [{ channel: "linkedin", status: "approved" }] })).toEqual([]);
  });
});

describe("planRetry", () => {
  const target = { channel: "linkedin" as const, accountId: "linkedin-main", idempotencyKey: key("linkedin", 2) };

  it("requeues the failed or draft attempts of current targets, never those of superseded revisions", () => {
    const plan = planRetry(
      [
        { id: "current", status: "failed", idempotencyKey: key("linkedin", 2) },
        { id: "superseded", status: "failed", idempotencyKey: key("linkedin", 1) },
        { id: "other-channel", status: "draft", idempotencyKey: key("facebook", 1) },
      ],
      [target],
    );
    expect(plan).toEqual({ requeueIds: ["current"], newAttempts: [] });
  });

  it("creates targets that never had an attempt, and returns null when there is nothing to do", () => {
    expect(planRetry([], [target])).toEqual({ requeueIds: [], newAttempts: [target] });
    expect(planRetry([{ id: "done", status: "published", idempotencyKey: target.idempotencyKey }], [target])).toBeNull();
    expect(planRetry([{ id: "waiting", status: "queued", idempotencyKey: target.idempotencyKey }], [target])).toBeNull();
    expect(planRetry([], [])).toBeNull();
  });

  it("gives the button the same answer as the API", () => {
    const publication = {
      status: "partially_published" as const,
      metrics: { retries: 0 },
      sourceAsset: ASSET,
      drafts: [{ channel: "linkedin" as const, approvedRevision: 2, requiresApproval: true }],
      approvals: [{ channel: "linkedin" as const, status: "approved" as const }],
      attempts: [{ id: "done", status: "published" as const, idempotencyKey: key("linkedin", 2) }],
    };
    expect(retryBlockedReason(publication)).toBe(NOTHING_TO_RETRY);
    expect(retryBlockedReason({ ...publication, attempts: [{ ...publication.attempts[0], status: "failed" }] })).toBeNull();
  });
});

describe("shouldRequeueAttempt", () => {
  it("requeues only failed or draft attempts", () => {
    expect(shouldRequeueAttempt("failed")).toBe(true);
    expect(shouldRequeueAttempt("draft")).toBe(true);
    expect(shouldRequeueAttempt("queued")).toBe(false);
    expect(shouldRequeueAttempt("published")).toBe(false);
  });
});

describe("retryDemoPublication (a visitor's copy)", () => {
  let visitor: string;
  beforeEach(() => {
    // Hermetic: never touch a real Upstash store, whatever the shell has.
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    visitor = randomUUID();
  });
  afterEach(() => vi.unstubAllEnvs());

  type AttemptInput = { id: string; channel: "linkedin" | "facebook" | "x"; revision: number; status: "failed" | "published" | "draft" };

  // Saves a copy where task_001 has linkedin approved (rev 2), facebook (rev 2) and instagram pending,
  // and an x draft that skips review. Its attempts are the ones each test lists.
  async function task001(attempts: AttemptInput[], adjust: (state: Store) => void = () => {}) {
    await updateState(visitor, (state) => {
      const asset = state.sourceAssets.find((entry) => entry.taskId === "task_001")!;
      const task = state.publicationTasks.find((entry) => entry.id === "task_001")!;
      task.status = "partially_published";
      task.metrics.retries = 0;
      state.approvals.find((entry) => entry.taskId === "task_001" && entry.channel === "linkedin")!.status = "approved";
      state.publishAttempts = attempts.map(({ id, channel, revision, status }) => ({
        id,
        taskId: "task_001",
        channel,
        accountId: `${channel}-main`,
        idempotencyKey: buildPublishIdempotencyKey({
          normalizedUrl: asset.normalizedUrl,
          canonicalDate: asset.canonicalDate,
          channel,
          accountId: `${channel}-main`,
          approvedRevision: revision,
        }),
        status,
      }));
      adjust(state);
    });
  }

  const retry = (id = "task_001") => retryDemoPublication(visitor, id, "approver@example.com");
  const read = async () => {
    const publication = (await getDemoPublicationById(visitor, "task_001"))!;
    return {
      status: publication.status,
      retries: publication.metrics.retries,
      attempts: publication.attempts.map((attempt) => `${attempt.id}:${attempt.status}`).sort(),
    };
  };
  const xDraft = (state: Store) => state.channelDrafts.find((entry) => entry.taskId === "task_001" && entry.channel === "x")!;

  it("refuses to retry a task that is already published", async () => {
    const error = await retry("task_002").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).status).toBe(409);
  });

  it("queues again only the current revision of an approved channel", async () => {
    await task001([
      { id: "li-current", channel: "linkedin", revision: 2, status: "failed" },
      { id: "li-superseded", channel: "linkedin", revision: 1, status: "failed" },
      { id: "fb-unapproved", channel: "facebook", revision: 2, status: "failed" },
      { id: "x-done", channel: "x", revision: 1, status: "published" },
    ]);
    await retry();
    expect(await read()).toEqual({
      status: "processing",
      retries: 1,
      attempts: ["fb-unapproved:failed", "li-current:queued", "li-superseded:failed", "x-done:published"],
    });
  });

  it("answers 409 and changes nothing when every approved channel is already published", async () => {
    await task001([
      { id: "li-current", channel: "linkedin", revision: 2, status: "published" },
      { id: "li-superseded", channel: "linkedin", revision: 1, status: "failed" },
      { id: "x-done", channel: "x", revision: 1, status: "published" },
    ]);
    const before = await read();
    await expect(retry()).rejects.toMatchObject({ status: 409 });
    expect(before).toMatchObject({ status: "partially_published", retries: 0 });
    expect(await read()).toEqual(before);
  });

  it("queues again a failed X attempt whose draft skips review, and keeps it out when the draft needs one", async () => {
    const attempts: AttemptInput[] = [
      { id: "li-current", channel: "linkedin", revision: 2, status: "published" },
      { id: "x-failed", channel: "x", revision: 1, status: "failed" },
    ];

    await task001(attempts, (state) => (xDraft(state).requiresApproval = true));
    await expect(retry()).rejects.toMatchObject({ status: 409 });

    await task001(attempts, (state) => (xDraft(state).requiresApproval = false));
    await retry();
    expect(await read()).toMatchObject({ status: "processing", attempts: ["li-current:published", "x-failed:queued"] });
  });

  it("stops at the retry limit", async () => {
    await task001([{ id: "li-current", channel: "linkedin", revision: 2, status: "failed" }], (state) => {
      const task = state.publicationTasks.find((entry) => entry.id === "task_001")!;
      task.status = "failed";
      task.metrics.retries = MAX_PUBLICATION_RETRIES;
    });
    await expect(retry()).rejects.toMatchObject({ status: 409 });
  });
});
