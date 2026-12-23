import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_TRACKED, NEW_COPY_LIMIT, REQUEST_LIMIT, withinLimit } from "@/server/demo/rate-limit";

const { address } = vi.hoisted(() => ({ address: { value: "" } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(address.value ? { "x-real-ip": address.value } : {}) }));

describe("withinLimit", () => {
  const limit = { max: 3, windowMs: 1000 };

  it("allows the limit, refuses the rest, and starts again with the next window", () => {
    const uses = [0, 1, 2, 3].map((offset) => withinLimit("a", limit, 10_000 + offset));
    expect(uses).toEqual([true, true, true, false]);
    expect(withinLimit("a", limit, 11_001)).toBe(true);
  });

  it("counts each address on its own", () => {
    for (let use = 0; use < 4; use += 1) withinLimit("b", limit, 20_000);
    expect(withinLimit("b", limit, 20_000)).toBe(false);
    expect(withinLimit("c", limit, 20_000)).toBe(true);
  });

  it("counts together what two copies of the module see", async () => {
    for (let use = 0; use < 3; use += 1) withinLimit("shared", limit, 40_000);
    vi.resetModules();
    const copy = await import("@/server/demo/rate-limit");
    expect(copy.withinLimit).not.toBe(withinLimit);
    expect(copy.withinLimit("shared", limit, 40_000)).toBe(false);
  });

  it("does not grow without end", () => {
    for (let index = 0; index < MAX_TRACKED + 50; index += 1) withinLimit(`many-${index}`, limit, 30_000);
    // The first ones were dropped, so they count from zero again instead of being refused.
    expect(withinLimit("many-0", limit, 30_001)).toBe(true);
  });
});

describe("limits on the demo", () => {
  beforeEach(() => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  });

  it("stops a loop that asks for a new copy each time, and leaves another network alone", async () => {
    const { loadState } = await import("@/server/repositories/persistence");
    address.value = "203.0.113.7";
    for (let copy = 0; copy < NEW_COPY_LIMIT.max; copy += 1) await loadState(crypto.randomUUID());
    await expect(loadState(crypto.randomUUID())).rejects.toMatchObject({ status: 429 });

    address.value = "203.0.113.8";
    await expect(loadState(crypto.randomUUID())).resolves.toBeDefined();
  });

  it("stops a request loop with a 429", async () => {
    const { assertRequestAllowed } = await import("@/server/demo/rate-limit");
    address.value = "203.0.113.9";
    for (let request = 0; request < REQUEST_LIMIT.max; request += 1) await assertRequestAllowed();
    await expect(assertRequestAllowed()).rejects.toMatchObject({ status: 429 });
  });
});
