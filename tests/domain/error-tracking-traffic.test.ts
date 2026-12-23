import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import { afterAll, expect, it, vi } from "vitest";

// The real SDK with the real server configuration. A local server stands in for the error tracker.
const servers: Server[] = [];
async function listen(handler: RequestListener): Promise<number> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return (server.address() as AddressInfo).port;
}

afterAll(() => {
  servers.forEach((server) => server.close());
  vi.unstubAllEnvs();
});

it("sends nothing while nothing fails, and one report when something does", async () => {
  const received: string[] = [];
  const tracker = await listen((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks);
      const [, item] = (body[0] === 0x1f ? gunzipSync(body) : body).toString("utf8").split("\n");
      received.push((JSON.parse(item) as { type: string }).type);
      response.end("{}");
    });
  });
  // The hosting platform sets the commit, and the SDK takes it as the release. Only then does it count visits.
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "0123456789abcdef0123456789abcdef01234567");
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", `http://public@127.0.0.1:${tracker}/1`);
  const Sentry = await import("@sentry/nextjs");
  await import("@/sentry.server.config");
  expect(Sentry.getClient()?.getOptions().release).toBeTruthy();

  const app = await listen((_request, response) => response.end("fine"));
  for (let visit = 0; visit < 3; visit += 1) expect(await (await fetch(`http://127.0.0.1:${app}/`)).text()).toBe("fine");
  await Sentry.flush(2000);
  expect(received).toEqual([]);

  // A request can carry a header that asks for its trace to be recorded, and anybody can write one.
  const asked = { sentryTrace: "0123456789abcdef0123456789abcdef-0123456789abcdef-1", baggage: undefined };
  Sentry.continueTrace(asked, () => Sentry.startSpan({ name: "GET /" }, () => undefined));
  await Sentry.flush(2000);
  expect(received).toEqual([]);

  Sentry.captureException(new Error("boom"));
  await Sentry.flush(2000);
  expect(received).toEqual(["event"]);
});
