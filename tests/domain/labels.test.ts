import { describe, expect, it } from "vitest";
import { channelOutcome, eventOutcome, latencyLabel, sourceLabel, stageLabel } from "@/lib/labels";
import { retryEventMessage } from "@/lib/retry-policy";
import { averageLatency, summarizeByStage } from "@/lib/stage-summary";
import type { ExecutionEvent } from "@/lib/types";
import { seedStore } from "@/server/repositories/demo-seed";

describe("names of stages and sources", () => {
  it("gives the action and the last stage of the same decision one name", () => {
    expect(stageLabel("request-approval")).toBe(stageLabel("editorial-gate"));
    expect(stageLabel("approve")).toBe(stageLabel("approval"));
    expect(stageLabel("reject")).toBe(stageLabel("revision"));
  });

  it("shows no raw identifier for anything the demo starts with", () => {
    const { executionEvents, publicationTasks, integrationBindings } = seedStore();
    const names = [...executionEvents.map((event) => event.stage), ...publicationTasks.map((task) => task.lastRunStage)].map(stageLabel);
    expect(names.filter((name) => /-|^[a-z]/.test(name))).toEqual([]);
    expect(integrationBindings.map((binding) => sourceLabel(binding.provider))).toEqual(expect.arrayContaining(["LinkedIn", "Facebook", "Instagram"]));
    expect(stageLabel("notify-ops")).toBe("Notify ops");
  });
});

describe("what happened on a channel", () => {
  it("says when it went out, why it failed, or that it did not start", () => {
    expect(channelOutcome({ status: "published", publishedAt: "2026-12-22T19:30:04.000Z" })).toBe("published Dec 22, 2026, 7:30 PM UTC");
    expect(channelOutcome({ status: "failed", lastError: "Facebook API answered 503." })).toBe("failed. Facebook API answered 503.");
    expect(channelOutcome({ status: "failed", statusAt: "2026-12-22T19:30:04.000Z", lastError: "Facebook API answered 503." })).toBe(
      "failed Dec 22, 2026, 7:30 PM UTC. Facebook API answered 503.",
    );
    expect(channelOutcome({ status: "queued", statusAt: "2026-12-22T19:30:04.000Z" })).toBe("queued Dec 22, 2026, 7:30 PM UTC");
    // Supabase does not keep that moment, and a copy saved before this field has none either.
    expect(channelOutcome({ status: "queued" })).toBe("queued");
    expect(channelOutcome(undefined)).toBe("not started");
  });
});

describe("retry message", () => {
  it("agrees in number and names only what was queued", () => {
    expect(retryEventMessage(1, 0)).toBe("Queued 1 existing attempt again, keeping its idempotency key.");
    expect(retryEventMessage(2, 0)).toBe("Queued 2 existing attempts again, keeping their idempotency keys.");
    expect(retryEventMessage(1, 2)).toBe("Queued 1 existing attempt again and 2 new ones, keeping their idempotency keys.");
    expect(retryEventMessage(0, 1)).toBe("Queued 1 new attempt, with its idempotency key.");
  });
});

describe("summarizeByStage", () => {
  const event = (stage: string, latencyMs: number, estimatedCostUsd: number, simulated?: boolean): ExecutionEvent => ({
    id: `${stage}-${latencyMs}`, taskId: "task", stage, status: "ok", message: "", createdAt: "2026-12-22T00:00:00.000Z", latencyMs, estimatedCostUsd, simulated,
  });

  it("adds up the runs of each stage once, and says how many were not measured", () => {
    const events = [event("retry", 6, 0), event("publish-channel", 300, 0.1, true), event("publish-channel", 101, 0.2), event("retry", 8, 0)];
    expect(summarizeByStage(events)).toEqual([
      { label: "Retry", runs: 2, averageLatencyMs: 7, totalCostUsd: 0, simulatedRuns: 0 },
      { label: "Publishing", runs: 2, averageLatencyMs: 201, totalCostUsd: expect.closeTo(0.3), simulatedRuns: 1 },
    ]);
    expect(summarizeByStage([])).toEqual([]);
  });

  it("leaves the steps nobody timed out of the average, and says so when there is no other", () => {
    const [drafts, download] = summarizeByStage([
      event("generate-social-copy", 0, 0, true),
      event("generate-social-copy", 3000, 0.1, true),
      event("fetch-source", 0, 0, true),
    ]);
    expect(drafts).toMatchObject({ runs: 2, averageLatencyMs: 3000 });
    expect(download).toMatchObject({ runs: 1, averageLatencyMs: null });
    expect(averageLatency([])).toBeNull();
    expect([latencyLabel(0), latencyLabel(7)]).toEqual(["Not measured", "7 ms"]);
  });
});

describe("how an event ended", () => {
  it("does not call a rejection ok, and keeps the rest as recorded", () => {
    expect(eventOutcome({ stage: "reject", status: "ok" })).toEqual({ label: "sent back", tone: "warning" });
    expect(eventOutcome({ stage: "approve", status: "ok" })).toEqual({ label: "ok", tone: "success" });
    expect(eventOutcome({ stage: "publish-channel", status: "retryable_error" })).toEqual({ label: "retryable error", tone: "warning" });
  });
});
