import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// When Upstash answers with an HTTP error, its client throws a message that quotes the whole command,
// and the command carries the visitor's copy. This fake fails the same way, through the real route.
const NOTES = "Launch codename Bluebird";
const VISITOR = "11111111-1111-4111-8111-111111111111";

// `on`: the command that fails. `save`: how the save misbehaves without an error.
const { captured, failing } = vi.hoisted(() => ({
  captured: [] as Error[],
  failing: { on: "", save: "" as "" | "answer lost" | "never saves" },
}));

vi.mock("@upstash/redis", () => {
  class UpstashError extends Error {
    name = "UpstashError";
  }
  // Serialized, as in Redis: a reader never gets the object someone else is changing.
  const saved = new Map<string, string>();
  const run = async <T>(name: string, command: unknown[], result: () => T) => {
    if (failing.on === name) {
      throw new UpstashError(`ERR max requests limit exceeded, command was: ${JSON.stringify([command])}`);
    }
    return result();
  };
  return {
    Redis: class {
      get = (key: string) => run("get", ["get", key], () => (saved.has(key) ? JSON.parse(saved.get(key)!) : null));
      set = (key: string, value: unknown) => run("set", ["set", key, value], () => (saved.set(key, JSON.stringify(value)), "OK"));
      eval = (script: string, keys: string[], args: string[]) =>
        run("eval", ["eval", script, ...keys, ...args], () => {
          const current = JSON.parse(saved.get(keys[0])!) as { version: number };
          if (failing.save === "never saves" || current.version !== Number(args[0])) return 0;
          saved.set(keys[0], args[1]);
          if (failing.save !== "answer lost") return 1;
          // The client sent it twice: the first one was saved, and what comes back is the second one's refusal.
          failing.save = "";
          return 0;
        });
    },
  };
});
vi.mock("@/auth", () => ({ auth: async () => ({ user: { email: "admin@example.com", role: "admin" } }) }));
vi.mock("@/server/demo/visitor", () => ({ getVisitorId: async () => VISITOR }));
vi.mock("@sentry/nextjs", () => ({ captureException: (error: Error) => (captured.push(error), "report-id") }));

const { GET, POST } = await import("@/app/api/publications/route");
const { PATCH } = await import("@/app/api/settings/prompts/[id]/route");
const { scrubEvent } = await import("@/lib/observability/sentry-options");

const create = () =>
  POST(
    new Request("https://demo.example.com/api/publications", {
      method: "POST",
      body: JSON.stringify({
        sourceUrl: "https://example.com/insights/bluebird",
        sourceType: "article",
        brand: "Bluebird Inc",
        locale: "en-US",
        tone: "Bluebird tone",
        editorialNotes: NOTES,
        useAiImage: false,
        requestedChannels: ["linkedin"],
      }),
    }),
  );

beforeEach(() => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake.upstash.example");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
  captured.length = 0;
});
afterEach(() => {
  failing.on = "";
  failing.save = "";
  vi.unstubAllEnvs();
});

describe("a failure of the demo store", () => {
  for (const command of ["get", "set", "eval"]) {
    it(`on ${command}, reports the reason and nothing the visitor typed`, async () => {
      failing.on = command;
      const log = vi.spyOn(console, "error").mockImplementation(() => {});

      const response = await create();

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "Internal server error" });
      expect(captured).toHaveLength(1);
      const [error] = captured;
      expect(error.message).toBe("The demo store failed: ERR max requests limit exceeded");
      // Error tracking also reports `cause`, so the original error must not travel there either.
      expect(error.cause).toBeUndefined();

      const report = scrubEvent({ type: undefined, exception: { values: [{ type: error.name, value: `${error.message} ${error.stack}` }] } });
      const everything = JSON.stringify([report, log.mock.calls.map((call) => call.map(String))]);
      for (const secret of ["Bluebird", "bluebird", NOTES, VISITOR]) {
        expect(everything, secret).not.toContain(secret);
      }
      // The log line leads to the report.
      expect(log.mock.calls[0]).toContain("report-id");
      log.mockRestore();
    });
  }

  it("does not repeat a change that was saved but whose answer was lost", async () => {
    const titles = async () => ((await (await GET()).json()).data as Array<{ title: string }>).length;
    const before = await titles();
    failing.save = "answer lost";

    expect((await create()).status).toBe(201);
    expect(await titles()).toBe(before + 1);
    expect(captured).toEqual([]);
  });

  it("reports a store that refuses every write without anyone else writing", async () => {
    failing.save = "never saves";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    expect((await create()).status).toBe(500);
    expect(captured.map((error) => error.message)).toEqual(["The demo store failed: it refused every write although nobody else wrote"]);
    log.mockRestore();
  });

  it("while saving a template, reports the reason and not the template", async () => {
    failing.on = "eval";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const request = new Request("https://demo.example.com/api", { method: "PATCH", body: JSON.stringify({ template: `${NOTES}: write about it with care.` }) });

    expect((await PATCH(request, { params: Promise.resolve({ id: "prompt_002" }) })).status).toBe(500);

    expect(captured).toHaveLength(1);
    expect(JSON.stringify([captured[0].message, captured[0].stack, captured[0].cause, log.mock.calls.map((call) => call.map(String))])).not.toContain("Bluebird");
    log.mockRestore();
  });
});
