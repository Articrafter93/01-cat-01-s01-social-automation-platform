import { beforeEach, describe, expect, it, vi } from "vitest";
import { DomainError } from "@/lib/api/errors";
import { buildPublishIdempotencyKey } from "@/lib/publishing/idempotency";

// retryPublication on the Supabase path, against a small in-memory fake of the query builder. The
// fake applies the filters each call sends (eq, in, lt) to its rows, so the conditional UPDATEs run
// for real here. It does not prove Postgres's own atomicity: that rests on a single UPDATE ... WHERE.
type Row = Record<string, unknown>;
type Filter = { op: "eq" | "in" | "lt"; column: string; value: unknown };

const TASK_ID = "7b1c5f0e-0000-4000-8000-000000000001";
const PROMPT_ID = "7b1c5f0e-0000-4000-8000-000000000002";
const UNKNOWN_ID = "7b1c5f0e-0000-4000-8000-000000000009";

const { db, failInsertInto, concurrentRetry, failAttemptRollback, rejectionAfterClaim, approvalAfterClaim, crossing, failClosing } = vi.hoisted(() => ({
  db: {} as Record<string, Row[]>,
  failInsertInto: { table: "" },
  // When set, another request bumps the task's retry_count just before this request's claim runs.
  concurrentRetry: { value: false },
  // When set, a rejection lands right after an approval claims the task.
  rejectionAfterClaim: { value: false },
  // When set, another approver decides on LinkedIn right after an approval claims the task.
  approvalAfterClaim: { value: false },
  // When set, what another request writes right after this one reads that table. It runs once.
  crossing: { table: "", write: () => {} },
  // When set, the UPDATE that closes an approved task fails.
  failClosing: { value: false },
  // When set, the UPDATE that puts a requeued attempt back fails, with this error code.
  failAttemptRollback: { value: false, code: "08006" },
}));

function matches(row: Row, filters: Filter[]) {
  return filters.every(({ op, column, value }) =>
    op === "eq" ? row[column] === value : op === "in" ? (value as unknown[]).includes(row[column]) : (row[column] as number) < (value as number),
  );
}

const isUuidColumn = (table: string, column: string) =>
  column === "task_id" || (column === "id" && ["publication_tasks", "prompt_templates"].includes(table));

function query(table: string) {
  let op: "select" | "update" | "insert" | "delete" = "select";
  let payload: Row | null = null;
  let mode: "many" | "single" | "maybeSingle" = "many";
  const filters: Filter[] = [];
  const builder = {
    select: () => builder,
    order: () => builder,
    limit: () => builder,
    update: (values: Row) => ((op = "update"), (payload = values), builder),
    insert: (values: Row | Row[]) => ((op = "insert"), (payload = values as Row), builder),
    delete: () => ((op = "delete"), builder),
    eq: (column: string, value: unknown) => (filters.push({ op: "eq", column, value }), builder),
    in: (column: string, value: unknown[]) => (filters.push({ op: "in", column, value }), builder),
    lt: (column: string, value: number) => (filters.push({ op: "lt", column, value }), builder),
    single: () => ((mode = "single"), builder),
    maybeSingle: () => ((mode = "maybeSingle"), builder),
    then(resolve: (result: { data: unknown; error: { message: string } | null }) => unknown) {
      const rows = (db[table] ??= []);
      // What Postgres answers when a uuid column is compared with something else: an error, not zero rows.
      const badId = filters.find(({ op: test, column, value }) => test === "eq" && isUuidColumn(table, column) && !/^[0-9a-f-]{36}$/.test(String(value)));
      if (badId) {
        return resolve({ data: null, error: { message: `invalid input syntax for type uuid: "${badId.value}"`, code: "22P02" } as { message: string } });
      }
      if (op === "insert") {
        if (failInsertInto.table === table) return resolve({ data: null, error: { message: "insert failed" } });
        const values = (Array.isArray(payload) ? payload : [payload]) as Row[];
        // The unique index on the idempotency key, which covers every task.
        if (table === "publish_attempts" && values.some((value) => rows.some((row) => row.idempotency_key === value.idempotency_key))) {
          return resolve({ data: null, error: { message: "duplicate key value", code: "23505" } as { message: string } });
        }
        for (const value of values) rows.push({ ...value });
        return resolve({ data: null, error: null });
      }
      if (op === "delete") {
        db[table] = rows.filter((row) => !matches(row, filters));
        return resolve({ data: null, error: null });
      }
      if (op === "update" && table === "publish_attempts" && payload?.status !== "queued" && failAttemptRollback.value) {
        return resolve({ data: null, error: { message: "update failed", code: failAttemptRollback.code } as { message: string } });
      }
      if (op === "update" && table === "publication_tasks" && payload?.status === "processing" && concurrentRetry.value) {
        rows.forEach((row) => (row.retry_count = (row.retry_count as number) + 1));
      }
      if (op === "update" && table === "publication_tasks" && payload?.status === "approved" && failClosing.value) {
        return resolve({ data: null, error: { message: "update failed" } });
      }
      const hit = rows.filter((row) => matches(row, filters));
      if (op === "update") hit.forEach((row) => Object.assign(row, payload));
      const crossed = op === "update" && table === "publication_tasks" && payload?.status === "needs_approval" && rejectionAfterClaim.value;
      const data = mode === "many" ? hit.map((row) => ({ ...row })) : hit[0] ? { ...hit[0] } : null;
      if (crossed) hit.forEach((row) => (row.status = "draft"));
      if (op === "select" && table === crossing.table) {
        crossing.table = "";
        crossing.write();
      }
      if (op === "update" && table === "publication_tasks" && approvalAfterClaim.value) {
        Object.assign(db.approval_decisions[0], { status: "approved", reviewer_name: "first@example.com" });
      }
      // What PostgREST answers to single() without a row. The count is in the details, not in the message.
      if (mode === "single" && !data) {
        const error = { message: "Cannot coerce the result to a single JSON object", code: "PGRST116", details: "The result contains 0 rows" };
        return resolve({ data: null, error });
      }
      return resolve({ data, error: null });
    },
  };
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({
  hasSupabaseServerConfig: () => true,
  getSupabaseServerClient: () => ({ from: query }),
}));

const { approvePublication, getPublicationById, rejectPublication, requestApproval, retryPublication } = await import(
  "@/server/services/publications-service"
);
const { updatePrompt } = await import("@/server/services/settings-service");

const TASK = {
  id: TASK_ID,
  correlation_id: "corr_1",
  source_url: "https://news.example.com/a",
  normalized_url: "https://news.example.com/a",
  source_type: "article",
  title: "A",
  status: "partially_published",
  brand: "Acme",
  locale: "en-US",
  tone: "calm",
  use_ai_image: false,
  requested_channels: ["linkedin", "facebook"],
  total_estimated_cost_usd: 0,
  total_latency_ms: 0,
  retry_count: 0,
  last_run_stage: "publish-channel",
  created_at: "2026-11-10T00:00:00.000Z",
  updated_at: "2026-11-10T00:00:00.000Z",
};

// Real keys, as the publisher computes them, so the retry plan recognises each seeded attempt as the
// attempt of its channel's current draft.
const key = (channel: "linkedin" | "facebook" | "x", approvedRevision = 1) =>
  buildPublishIdempotencyKey({
    normalizedUrl: TASK.normalized_url,
    canonicalDate: "2026-11-09",
    channel,
    accountId: `${channel}-main`,
    approvedRevision,
  });

beforeEach(() => {
  failInsertInto.table = "";
  failAttemptRollback.value = false;
  failAttemptRollback.code = "08006";
  db.publication_tasks = [{ ...TASK }];
  db.source_assets = [{ id: "asset_1", task_id: TASK_ID, normalized_url: TASK.normalized_url, canonical_date: "2026-11-09" }];
  db.channel_drafts = [
    { id: "draft_li", task_id: TASK_ID, channel: "linkedin", approved_revision: 1, requires_approval: true },
    { id: "draft_fb", task_id: TASK_ID, channel: "facebook", approved_revision: 1, requires_approval: true },
  ];
  db.approval_decisions = [
    { task_id: TASK_ID, channel: "linkedin", status: "approved" },
    { task_id: TASK_ID, channel: "facebook", status: "approved" },
  ];
  db.publish_attempts = [
    { id: "att_li", task_id: TASK_ID, channel: "linkedin", status: "published", idempotency_key: key("linkedin"), last_error: null },
    { id: "att_fb", task_id: TASK_ID, channel: "facebook", status: "failed", idempotency_key: key("facebook"), last_error: "timeout" },
  ];
  db.execution_events = [];
  db.prompt_templates = [
    { id: PROMPT_ID, brand: "Acme", channel: "linkedin", locale: "en-US", content_type: "post", version: 3, status: "active", template: "The text it had before the edit." },
  ];
});

describe("retryPublication on Supabase", () => {
  it("queues again only the failed channel of a partially published task", async () => {
    const task = await retryPublication(TASK_ID, "approver@example.com");
    expect(task?.status).toBe("processing");
    expect(db.publication_tasks[0].retry_count).toBe(1);
    expect(db.publish_attempts.find((a) => a.id === "att_fb")!.status).toBe("queued");
    expect(db.publish_attempts.find((a) => a.id === "att_li")!.status).toBe("published");
    expect(db.publish_attempts).toHaveLength(2);
    expect(db.execution_events).toHaveLength(1);
  });

  it("answers 409 and changes nothing when every channel is already published", async () => {
    db.publish_attempts[1].status = "published";
    const error = await retryPublication(TASK_ID, "approver@example.com").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).status).toBe(409);
    expect(db.publication_tasks[0]).toMatchObject({ status: "partially_published", retry_count: 0 });
    expect(db.execution_events).toHaveLength(0);
  });

  it("answers 409 when the task changed between the read and the claim", async () => {
    concurrentRetry.value = true;
    const error = await retryPublication(TASK_ID, "approver@example.com").catch((caught: unknown) => caught);
    concurrentRetry.value = false;
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).status).toBe(409);
    expect(db.publish_attempts.find((a) => a.id === "att_fb")!.status).toBe("failed");
    expect(db.execution_events).toHaveLength(0);
  });

  it("puts the task and the requeued attempt back, error included, when a write after the claim fails", async () => {
    failInsertInto.table = "execution_events";
    await expect(retryPublication(TASK_ID, "approver@example.com")).rejects.toThrow(/insert failed/);
    expect(db.publication_tasks[0]).toMatchObject({ status: "partially_published", retry_count: 0 });
    expect(db.publish_attempts.find((a) => a.id === "att_fb")).toMatchObject({ status: "failed", last_error: "timeout" });
  });

  it("answers 409 and undoes the retry when another task already sent the same content to the channel", async () => {
    db.publish_attempts = [
      { id: "att_other", task_id: "task_2", channel: "facebook", status: "published", idempotency_key: key("facebook"), last_error: null },
    ];
    db.publication_tasks[0].status = "failed";
    await expect(retryPublication(TASK_ID, "approver@example.com")).rejects.toMatchObject({ status: 409 });
    expect(db.publication_tasks[0]).toMatchObject({ status: "failed", retry_count: 0 });
    expect(db.publish_attempts.map((a) => `${a.id}:${a.status}`)).toEqual(["att_other:published"]);
    expect(db.execution_events).toHaveLength(0);
  });

  it("removes the attempt it created when a later write fails", async () => {
    db.publish_attempts = [];
    db.publication_tasks[0].status = "failed";
    failInsertInto.table = "execution_events";
    await expect(retryPublication(TASK_ID, "approver@example.com")).rejects.toThrow(/insert failed/);
    expect(db.publish_attempts).toEqual([]);
    expect(db.publication_tasks[0]).toMatchObject({ status: "failed", retry_count: 0 });
  });

  it("logs a rollback write that fails, by its error code only, and still reports the original error", async () => {
    failInsertInto.table = "execution_events";
    failAttemptRollback.value = true;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(retryPublication(TASK_ID, "approver@example.com")).rejects.toThrow(/insert failed/);
    expect(errors).toHaveBeenCalledWith("[retry] rollback of a requeued attempt failed", "08006");
    // A network error can come back with an empty code: the log says "unknown" instead.
    failAttemptRollback.code = "";
    db.publication_tasks[0] = { ...TASK };
    db.publish_attempts[1].status = "failed";
    await expect(retryPublication(TASK_ID, "approver@example.com")).rejects.toThrow(/insert failed/);
    expect(errors).toHaveBeenLastCalledWith("[retry] rollback of a requeued attempt failed", "unknown");
    errors.mockRestore();
    // The task rollback still ran.
    expect(db.publication_tasks[0]).toMatchObject({ status: "partially_published", retry_count: 0 });
  });

  it("retries a channel without reviews when its draft does not require approval", async () => {
    // X gets no approval row: only the direct channels are reviewed. Its draft skips review.
    db.channel_drafts.push({ id: "draft_x", task_id: TASK_ID, channel: "x", approved_revision: 1, requires_approval: false });
    db.publish_attempts[1].status = "published";
    db.publish_attempts.push({ id: "att_x", task_id: TASK_ID, channel: "x", status: "failed", idempotency_key: key("x"), last_error: "rate limited" });
    await retryPublication(TASK_ID, "approver@example.com");
    expect(db.publish_attempts.find((a) => a.id === "att_x")).toMatchObject({ status: "queued", last_error: null });
  });

  it("keeps a channel without reviews out when its draft requires approval or does not say", async () => {
    db.publish_attempts[1].status = "published";
    db.publish_attempts.push({ id: "att_x", task_id: TASK_ID, channel: "x", status: "failed", idempotency_key: key("x"), last_error: null });
    for (const requires_approval of [true, null]) {
      db.channel_drafts = db.channel_drafts.filter((draft) => draft.channel !== "x");
      db.channel_drafts.push({ id: "draft_x", task_id: TASK_ID, channel: "x", approved_revision: 1, requires_approval });
      const error = await retryPublication(TASK_ID, "approver@example.com").catch((caught: unknown) => caught);
      expect((error as DomainError).status, String(requires_approval)).toBe(409);
      expect(db.publish_attempts.find((a) => a.id === "att_x")!.status).toBe("failed");
    }
  });

  it("never republishes a superseded revision or a channel that is not approved", async () => {
    // Facebook moved to revision 2 (already published) and LinkedIn's approval is still pending:
    // the failed revision-1 Facebook attempt and the LinkedIn channel are not retry targets.
    db.channel_drafts.push({ id: "draft_fb2", task_id: TASK_ID, channel: "facebook", approved_revision: 2, requires_approval: true });
    db.publish_attempts.push({
      id: "att_fb2",
      task_id: TASK_ID,
      channel: "facebook",
      status: "published",
      idempotency_key: buildPublishIdempotencyKey({
        normalizedUrl: TASK.normalized_url,
        canonicalDate: "2026-11-09",
        channel: "facebook",
        accountId: "facebook-main",
        approvedRevision: 2,
      }),
    });
    db.approval_decisions[0].status = "pending";
    db.publish_attempts[0].status = "failed";

    const error = await retryPublication(TASK_ID, "approver@example.com").catch((caught: unknown) => caught);
    expect((error as DomainError).status).toBe(409);
    expect(db.publish_attempts.map((a) => `${a.id}:${a.status}`)).toEqual(["att_li:failed", "att_fb:failed", "att_fb2:published"]);
    expect(db.publication_tasks[0]).toMatchObject({ status: "partially_published", retry_count: 0 });
  });

  it("reads a draft whose requires_approval is missing as gated, like the retry does", async () => {
    db.channel_drafts[0].requires_approval = null;
    const publication = await getPublicationById(TASK_ID);
    expect(publication?.drafts.find((draft) => draft.channel === "linkedin")?.requiresApproval).toBe(true);
  });
});

describe("editorial transitions on Supabase", () => {
  const setStatus = (status: string) => (db.publication_tasks[0].status = status);

  it("sends a draft for approval and clears earlier decisions", async () => {
    setStatus("draft");
    db.approval_decisions[0] = { task_id: TASK_ID, channel: "linkedin", status: "rejected", reviewer_name: "approver@example.com", note: "Too long." };
    expect((await requestApproval(TASK_ID, "editor@example.com"))?.status).toBe("needs_approval");
    expect(db.approval_decisions.every((row) => row.status === "pending" && row.reviewer_name === null)).toBe(true);
  });

  it("approves and rejects only what waits for a decision", async () => {
    setStatus("needs_approval");
    expect((await approvePublication(TASK_ID, "approver@example.com"))?.status).toBe("approved");
    setStatus("needs_approval");
    expect((await rejectPublication(TASK_ID, "approver@example.com"))?.status).toBe("draft");
  });

  it("approves the task when its last two channels are approved at the same time", async () => {
    setStatus("needs_approval");
    db.approval_decisions.forEach((row) => (row.status = "pending"));
    await Promise.all([
      approvePublication(TASK_ID, "approver@example.com", undefined, "linkedin"),
      approvePublication(TASK_ID, "approver@example.com", undefined, "facebook"),
    ]);
    expect(db.approval_decisions.every((row) => row.status === "approved")).toBe(true);
    expect(db.publication_tasks[0].status).toBe("approved");
  });

  it("lets a rejection that crosses an approval win, and announces no approval", async () => {
    setStatus("needs_approval");
    db.approval_decisions[1].status = "pending";
    rejectionAfterClaim.value = true;
    await expect(approvePublication(TASK_ID, "approver@example.com", undefined, "facebook")).rejects.toMatchObject({ status: 409 });
    rejectionAfterClaim.value = false;
    expect(db.publication_tasks[0].status).toBe("draft");
    expect(db.execution_events).toHaveLength(0);
  });

  it("answers 409 to a decision on a channel with no review waiting, and writes nothing", async () => {
    setStatus("needs_approval");
    db.approval_decisions[1].status = "pending";
    const before = structuredClone(db);
    // LinkedIn is already approved and X has no review.
    for (const channel of ["linkedin", "x"] as const) {
      await expect(approvePublication(TASK_ID, "approver@example.com", undefined, channel), channel).rejects.toMatchObject({ status: 409 });
      await expect(rejectPublication(TASK_ID, "approver@example.com", undefined, channel), channel).rejects.toMatchObject({ status: 409 });
    }
    expect(db).toEqual(before);
  });

  it("keeps the first of two approvals of one channel that cross, and refuses the second", async () => {
    setStatus("needs_approval");
    db.approval_decisions.forEach((row) => (row.status = "pending"));
    approvalAfterClaim.value = true;
    const second = approvePublication(TASK_ID, "second@example.com", undefined, "linkedin");
    await expect(second).rejects.toMatchObject({ status: 409 });
    approvalAfterClaim.value = false;
    expect(db.approval_decisions[0].reviewer_name).toBe("first@example.com");
    expect(db.execution_events).toHaveLength(0);
  });

  it("closes the task when the last approval is repeated after failing halfway, but only for who approved", async () => {
    setStatus("needs_approval");
    Object.assign(db.approval_decisions[0], { status: "pending" });
    failClosing.value = true;
    await expect(approvePublication(TASK_ID, "approver@example.com", undefined, "linkedin")).rejects.toThrow("update failed");
    failClosing.value = false;
    expect(db.publication_tasks[0].status).toBe("needs_approval");

    await expect(approvePublication(TASK_ID, "someone@example.com", undefined, "linkedin")).rejects.toMatchObject({ status: 409 });
    // Nor with a channel rejected: that one still needs a review.
    db.approval_decisions[1].status = "rejected";
    await expect(approvePublication(TASK_ID, "approver@example.com", undefined, "linkedin")).rejects.toMatchObject({ status: 409 });
    db.approval_decisions[1].status = "approved";
    expect((await approvePublication(TASK_ID, "approver@example.com", undefined, "linkedin"))?.status).toBe("approved");
    expect(db.approval_decisions[0]).toMatchObject({ status: "approved", reviewer_name: "approver@example.com" });
    expect(db.execution_events).toHaveLength(1);
  });

  it("does not close the task while a channel is still rejected", async () => {
    setStatus("needs_approval");
    db.approval_decisions[0].status = "pending";
    db.approval_decisions[1].status = "rejected";
    expect((await approvePublication(TASK_ID, "approver@example.com", undefined, "linkedin"))?.status).toBe("needs_approval");
    expect(db.publication_tasks[0].status).toBe("needs_approval");
  });

  it("lets a rejection win over an approval of the same channel that crossed it", async () => {
    setStatus("needs_approval");
    db.approval_decisions.forEach((row) => (row.status = "pending"));
    Object.assign(crossing, { table: "approval_decisions", write: () => (db.approval_decisions[0].status = "approved") });
    expect((await rejectPublication(TASK_ID, "approver@example.com", undefined, "linkedin"))?.status).toBe("draft");
    expect(db.approval_decisions[0].status).toBe("rejected");
    expect(db.execution_events.at(-1)?.message).toBe("Rejected by approver@example.com: LinkedIn.");
  });

  it("keeps the task waiting while a channel is still pending", async () => {
    setStatus("needs_approval");
    db.approval_decisions.forEach((row) => (row.status = "pending"));
    expect((await approvePublication(TASK_ID, "approver@example.com", undefined, "linkedin"))?.status).toBe("needs_approval");
  });

  it("names the channel of a partial decision, and keeps who approved it when the rest is approved", async () => {
    setStatus("needs_approval");
    db.approval_decisions.forEach((row) => (row.status = "pending"));
    await approvePublication(TASK_ID, "first@example.com", "Good opening.", "linkedin");
    await approvePublication(TASK_ID, "approver@example.com");
    expect(db.approval_decisions.map((row) => row.reviewer_name)).toEqual(["first@example.com", "approver@example.com"]);
    expect(db.execution_events.map((row) => row.message)).toEqual([
      "Partly approved by first@example.com: LinkedIn. Good opening.",
      "Approved by approver@example.com.",
    ]);
  });

  it("answers 409 to anything else and writes nothing", async () => {
    setStatus("published");
    const before = structuredClone(db);
    await expect(requestApproval(TASK_ID, "editor@example.com")).rejects.toMatchObject({ status: 409 });
    await expect(approvePublication(TASK_ID, "approver@example.com")).rejects.toMatchObject({ status: 409 });
    await expect(rejectPublication(TASK_ID, "approver@example.com")).rejects.toMatchObject({ status: 409 });
    expect(db).toEqual(before);
  });

  it("returns null for a publication that does not exist", async () => {
    // A made-up id is an error for Postgres, and still "not found" for the caller.
    for (const id of [UNKNOWN_ID, "missing"]) {
      expect(await approvePublication(id, "approver@example.com"), id).toBeNull();
      expect(await getPublicationById(id), id).toBeNull();
      expect(await retryPublication(id, "approver@example.com"), id).toBeNull();
      expect(await updatePrompt(id, { status: "draft" }, "admin@example.com"), id).toBeNull();
    }
  });
});

describe("editing a template on Supabase", () => {
  const text = "One idea, one source, no hype.";

  it("raises the version with a new text, and only then", async () => {
    expect(await updatePrompt(PROMPT_ID, { template: text, version: 3 }, "admin@example.com")).toMatchObject({ template: text, version: 4 });
    for (const same of [{ template: text }, { status: "draft" }, {}]) {
      expect(await updatePrompt(PROMPT_ID, same, "admin@example.com")).toMatchObject({ template: text, version: 4 });
    }
    expect(db.prompt_templates[0]).toMatchObject({ template: text, version: 4, status: "draft" });
  });

  it("answers 409 to a text written on an older version, and keeps the newer one", async () => {
    await updatePrompt(PROMPT_ID, { template: text, version: 3 }, "admin@example.com");
    await expect(updatePrompt(PROMPT_ID, { template: "Written in another tab meanwhile.", version: 3 }, "admin@example.com")).rejects.toMatchObject({ status: 409 });
    expect(db.prompt_templates[0]).toMatchObject({ template: text, version: 4 });
  });

  it("does not write over an edit that lands between its read and its write", async () => {
    Object.assign(crossing, { table: "prompt_templates", write: () => Object.assign(db.prompt_templates[0], { template: text, version: 4 }) });
    await expect(updatePrompt(PROMPT_ID, { template: "Read at version three, like the other.", version: 3 }, "admin@example.com")).rejects.toMatchObject({ status: 409 });
    expect(db.prompt_templates[0]).toMatchObject({ template: text, version: 4 });
  });
});
