import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";
import { beforeAll, beforeEach, expect, it } from "vitest";
import { seedStore, type Store } from "@/server/repositories/demo-seed";
import { loadState, REPLACE_IF_UNCHANGED, STATE_TTL_SECONDS, stateKey, updateState } from "@/server/repositories/persistence";

// The save script runs inside Redis, so only a real one can say whether it works: the other suites replace it
// with a fake. It writes and expires keys, so it refuses to run against anything but a local server.
const url = process.env.UPSTASH_REDIS_REST_URL ?? "";
const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? "";

let redis: Redis;
let visitor = "";
let key = "";

beforeAll(() => {
  if (!token || !URL.canParse(url) || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
    throw new Error("Set UPSTASH_REDIS_REST_URL to a local server, and UPSTASH_REDIS_REST_TOKEN");
  }
  redis = new Redis({ url, token });
});
beforeEach(() => {
  visitor = randomUUID();
  key = stateKey(visitor);
});

const replace = (expectedVersion: number, next: Store) =>
  redis.eval(REPLACE_IF_UNCHANGED, [key], [String(expectedVersion), JSON.stringify(next), String(STATE_TTL_SECONDS)]);

it("replaces the copy when nobody else wrote, and renews its 24 hours", async () => {
  const copy = seedStore();
  await redis.set(key, copy, { ex: 60 });

  expect(await replace(copy.version, { ...copy, version: copy.version + 1 })).toBe(1);

  expect((await redis.get<Store>(key))?.version).toBe(copy.version + 1);
  const ttl = await redis.ttl(key);
  expect(ttl).toBeGreaterThan(STATE_TTL_SECONDS - 60);
  expect(ttl).toBeLessThanOrEqual(STATE_TTL_SECONDS);
});

it("refuses to write over a newer version, and leaves that one as it was", async () => {
  const newer = { ...seedStore(), version: 5 };
  await redis.set(key, newer, { ex: 60 });

  expect(await replace(4, { ...newer, version: 5, executionEvents: [] })).toBe(0);

  expect(await redis.get<Store>(key)).toEqual(newer);
});

it("does not bring back a copy that has expired", async () => {
  expect(await replace(1, seedStore())).toBe(0);
  expect(await redis.exists(key)).toBe(0);
});

it("keeps every change when the same visitor makes several at once", async () => {
  const before = await loadState(visitor);

  await Promise.all(
    ["a", "b", "c"].map((mark) =>
      updateState(visitor, (state) => {
        state.promptTemplates[0].template += ` [${mark}]`;
        return mark;
      }),
    ),
  );

  const after = await redis.get<Store>(key);
  expect(after?.version).toBe(before.version + 3);
  for (const mark of ["[a]", "[b]", "[c]"]) {
    expect(after?.promptTemplates[0].template).toContain(mark);
  }
});

it("settles the first visits of one visitor on a single copy that expires", async () => {
  const copies = await Promise.all(Array.from({ length: 5 }, () => loadState(visitor)));

  const saved = await redis.get<Store>(key);
  for (const copy of copies) {
    expect(copy).toEqual(saved);
  }
  expect(await redis.ttl(key)).toBeGreaterThan(STATE_TTL_SECONDS - 60);
});
