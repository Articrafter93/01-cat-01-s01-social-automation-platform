import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { PATCH } from "@/app/api/settings/prompts/[id]/route";
import { seedStore } from "@/server/repositories/demo-seed";
import { STORE_TIMEOUT_MS } from "@/server/repositories/persistence";

// The real Redis client against a real server that takes the request and never answers the command in `mute`.
const { captured } = vi.hoisted(() => ({ captured: [] as Error[] }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { email: "admin@example.com", role: "admin" } }) }));
vi.mock("@/server/demo/visitor", () => ({ getVisitorId: async () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("@sentry/nextjs", () => ({ captureException: (error: Error) => (captured.push(error), "report-id") }));

let server: Server;
let mute = "";
// Runs out the clock the app set for its last command. It has to happen once the request is in and not after some
// real time: on a busy machine a short wait can end before the request arrives. The server never closes the
// connection, so only an app that listens to its own clock gives up.
let runOutTheClock = () => {};
const received: string[] = [];

beforeAll(async () => {
  server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const parsed = JSON.parse(body) as string[] | string[][];
      const batch = Array.isArray(parsed[0]);
      const names = (batch ? (parsed as string[][]) : [parsed as string[]]).map(([name]) => String(name).toLowerCase());
      received.push(...names);
      if (names.includes(mute)) {
        runOutTheClock();
        return;
      }
      const answers = names.map(() => ({ result: Buffer.from(JSON.stringify(seedStore())).toString("base64") }));
      response.end(JSON.stringify(batch ? answers : answers[0]));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv("UPSTASH_REDIS_REST_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
  vi.unstubAllEnvs();
});
beforeEach(() => {
  captured.length = 0;
  received.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
});

for (const [command, sent] of [["get", ["get"]], ["eval", ["get", "eval"]]] as const) {
  it(`gives up when the store does not answer to ${command}, reports it, and does not send it again`, async () => {
    mute = command;
    const clock = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      runOutTheClock = () => controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
      return controller.signal;
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const request = new Request("https://demo.example.com/api", { method: "PATCH", body: JSON.stringify({ template: "One idea, one source, no hype." }) });

    const response = await PATCH(request, { params: Promise.resolve({ id: "prompt_002" }) });

    expect(response.status).toBe(500);
    expect(captured.map((error) => error.message)).toEqual(["The demo store failed: TimeoutError"]);
    // Before `eval` there is a read that does get its answer. Nothing is sent twice, and each command has its own clock.
    expect(received).toEqual(sent);
    expect(clock.mock.calls).toEqual(sent.map(() => [STORE_TIMEOUT_MS]));
  });
}
