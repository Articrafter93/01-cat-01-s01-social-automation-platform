import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The demo store against a fake Upstash that behaves like the real one where it matters: every call
// is asynchronous, so requests from several visitors really interleave inside one instance, and
// values are serialized on the way in and out. It also keeps what each write asked for.
const { redis, writes } = vi.hoisted(() => ({
  redis: new Map<string, string>(),
  writes: [] as Array<{ key: string; options?: { ex?: number; nx?: boolean } }>,
}));

const networkDelay = () => new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * 4)));

vi.mock("@upstash/redis", () => ({
  Redis: class {
    async get(key: string) {
      await networkDelay();
      const value = redis.get(key);
      return value === undefined ? null : JSON.parse(value);
    }
    async set(key: string, value: unknown, options?: { ex?: number; nx?: boolean }) {
      const serialized = JSON.stringify(value);
      await networkDelay();
      if (options?.nx && redis.has(key)) return null;
      redis.set(key, serialized);
      writes.push({ key, options });
      return "OK";
    }
    // What the script does on the server, in one step: replace only the version that was read.
    async eval(_script: string, [key]: string[], [expected, next, ttl]: string[]) {
      await networkDelay();
      const current = redis.get(key);
      if (current === undefined || JSON.parse(current).version !== Number(expected)) return 0;
      redis.set(key, next);
      writes.push({ key, options: { ex: Number(ttl) } });
      return 1;
    }
  },
}));

const ANA = "11111111-1111-4111-8111-111111111111";
const BEN = "22222222-2222-4222-8222-222222222222";

const input = (brand: string) => ({
  sourceUrl: "https://example.com/insights/calm-editorial-teams",
  sourceType: "article" as const,
  brand,
  locale: "en-US",
  tone: "Friendly",
  useAiImage: false,
  requestedChannels: ["linkedin" as const, "x" as const],
});

async function loadStore() {
  vi.resetModules();
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake.upstash.example");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
  return import("@/server/repositories/demo-store");
}

beforeEach(() => {
  redis.clear();
  writes.length = 0;
});

describe("one private copy per visitor", () => {
  it("keeps two concurrent visitors apart, in the same instance", async () => {
    const store = await loadStore();

    // Each visitor runs a whole flow, and both flows overlap at every await.
    const flow = async (visitorId: string, brand: string) => {
      const created = await store.createDemoPublication(visitorId, "editor@example.com", input(brand), "https://example.com/a");
      await store.requestDemoApproval(visitorId, created.id, "editor@example.com");
      await store.approveDemoPublication(visitorId, created.id, "approver@example.com");
      return created.id;
    };

    for (let round = 0; round < 10; round += 1) {
      const [anaTask, benTask] = await Promise.all([flow(ANA, `Ana ${round}`), flow(BEN, `Ben ${round}`)]);
      const [anaList, benList] = await Promise.all([store.listDemoPublications(ANA), store.listDemoPublications(BEN)]);

      expect(anaList.find((task) => task.id === anaTask)?.status).toBe("approved");
      expect(benList.find((task) => task.id === benTask)?.status).toBe("approved");
      expect(anaList.some((task) => task.brand.startsWith("Ben"))).toBe(false);
      expect(benList.some((task) => task.brand.startsWith("Ana"))).toBe(false);
      expect(await store.getDemoPublicationById(BEN, anaTask)).toBeNull();
      // Three seeded publications plus one per round: nothing was lost or duplicated either.
      expect(anaList).toHaveLength(4 + round);
      expect(benList).toHaveLength(4 + round);
    }
  });

  it("gives every visitor a retry that works, whatever another visitor did with theirs", async () => {
    const store = await loadStore();
    await Promise.all([store.retryDemoPublication(ANA, "task_003", "approver@example.com"), store.listDemoPublications(BEN)]);

    expect((await store.getDemoPublicationById(ANA, "task_003"))?.status).toBe("processing");
    expect((await store.getDemoPublicationById(BEN, "task_003"))?.status).toBe("partially_published");
    await expect(store.retryDemoPublication(BEN, "task_003", "approver@example.com")).resolves.toMatchObject({ status: "processing" });
  });

  it("keeps both actions when the same visitor runs two at once", async () => {
    const store = await loadStore();
    const tasks = await Promise.all([1, 2, 3].map(() => store.createDemoPublication(ANA, "editor@example.com", input("Ana"), "https://example.com/a")));
    await Promise.all(tasks.map(({ id }) => store.requestDemoApproval(ANA, id, "editor@example.com")));
    await Promise.all(tasks.map(({ id }) => store.approveDemoPublication(ANA, id, "approver@example.com")));

    for (const { id } of tasks) {
      const publication = await store.getDemoPublicationById(ANA, id);
      expect(publication?.status).toBe("approved");
      expect(publication?.events.map((event) => event.stage)).toEqual(expect.arrayContaining(["request-approval", "approve"]));
    }
    // One click repeated is still one retry: the second one finds the task already queued.
    const retries = await Promise.allSettled([store.retryDemoPublication(ANA, "task_003", "approver@example.com"), store.retryDemoPublication(ANA, "task_003", "approver@example.com")]);
    expect(retries.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("lets several first requests of the same visitor settle on one copy", async () => {
    const store = await loadStore();
    const lists = await Promise.all(Array.from({ length: 5 }, () => store.listDemoPublications(ANA)));
    const settled = await store.listDemoPublications(ANA);
    for (const list of lists) {
      expect(list.map((task) => task.createdAt)).toEqual(settled.map((task) => task.createdAt));
    }
    expect(writes.filter(({ key }) => key.endsWith(ANA))).toHaveLength(1);
  });

  it("writes under the project's v2 prefix and always with a 24-hour expiry", async () => {
    const store = await loadStore();
    const created = await store.createDemoPublication(ANA, "editor@example.com", input("Ana"), "https://example.com/a");
    await store.requestDemoApproval(ANA, created.id, "editor@example.com");
    await store.updateDemoPrompt(ANA, "prompt_001", "admin@example.com", { status: "draft" });

    expect(writes.length).toBeGreaterThanOrEqual(4);
    for (const { key, options } of writes) {
      expect(key).toBe(`social-automation:demo-state:v2:${ANA}`);
      expect(options?.ex).toBe(60 * 60 * 24);
    }
  });
});

describe("without Upstash credentials", () => {
  it("isolates visitors too, and drops a copy after 24 hours", async () => {
    vi.resetModules();
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const store = await import("@/server/repositories/demo-store");
    vi.useFakeTimers();
    try {
      const created = await store.createDemoPublication(ANA, "editor@example.com", input("Ana"), "https://example.com/a");
      expect(await store.getDemoPublicationById(ANA, created.id)).not.toBeNull();
      expect(await store.getDemoPublicationById(BEN, created.id)).toBeNull();

      vi.advanceTimersByTime(1000 * 60 * 60 * 24 - 1000);
      expect(await store.getDemoPublicationById(ANA, created.id)).not.toBeNull();
      vi.advanceTimersByTime(2000);
      expect(await store.getDemoPublicationById(ANA, created.id)).toBeNull();
      expect(redis.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a bounded number of visitors in memory and drops the least recent first", async () => {
    vi.resetModules();
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const store = await import("@/server/repositories/demo-store");
    const { MAX_LOCAL_VISITORS } = await import("@/server/repositories/persistence");

    const anaTask = await store.createDemoPublication(ANA, "editor@example.com", input("Ana"), "https://example.com/a");
    const benTask = await store.createDemoPublication(BEN, "editor@example.com", input("Ben"), "https://example.com/a");
    for (let index = 0; index < MAX_LOCAL_VISITORS - 2; index += 1) {
      await store.listDemoPublications(randomUUID());
    }
    // Ana comes back and changes something, so Ben is now the one idle for longest.
    await store.requestDemoApproval(ANA, anaTask.id, "editor@example.com");
    await store.listDemoPublications(randomUUID());

    expect(await store.getDemoPublicationById(ANA, anaTask.id)).not.toBeNull();
    expect(await store.getDemoPublicationById(BEN, benTask.id)).toBeNull();
  });
});
