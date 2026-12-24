import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildPublishIdempotencyKey } from "@/lib/publishing/idempotency";

describe("buildPublishIdempotencyKey", () => {
  const identity = {
    normalizedUrl: "https://example.com/article",
    canonicalDate: "2026-04-09",
    channel: "linkedin",
    accountId: "linkedin-main",
    approvedRevision: 2,
  };

  it("is the SHA-256 of the publication's identity, so it is the same in every process", () => {
    expect(buildPublishIdempotencyKey(identity)).toBe(
      createHash("sha256").update("https://example.com/article:2026-04-09:linkedin:linkedin-main:2").digest("hex"),
    );
  });

  it("changes when any part of the identity changes", () => {
    const changes = [
      { normalizedUrl: "https://example.com/other" },
      { canonicalDate: "2026-04-10" },
      { channel: "facebook" },
      { accountId: "linkedin-second" },
      { approvedRevision: 3 },
    ];
    const keys = [identity, ...changes.map((change) => ({ ...identity, ...change }))].map(buildPublishIdempotencyKey);
    expect(new Set(keys).size).toBe(changes.length + 1);
  });
});
