import { createRequire } from "node:module";
import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { DomainError } from "@/lib/api/errors";
import { maskVisitorData, prepareReport, scrubBreadcrumb, scrubEvent, sentryOptions } from "@/lib/observability/sentry-options";

const VISITOR = "11111111-1111-4111-8111-111111111111";
const NOTES = "Launch codename Bluebird";
const SOURCE = "https://private.example.com/draft?token=abc";

// An event carrying everything a visitor types or is identified by, in every place the SDK could put it.
function eventWithVisitorData(): ErrorEvent {
  return {
    type: undefined,
    message: `Could not create ${SOURCE} for ${VISITOR}`,
    request: {
      url: `https://demo.example.com/publications/task_1?notes=${NOTES}`,
      method: "POST",
      data: { sourceUrl: SOURCE, brand: "Bluebird Inc", editorialNotes: NOTES },
      cookies: { "sap-visitor": VISITOR, "authjs.session-token": "session-secret" },
      query_string: `notes=${NOTES}`,
      headers: {
        "User-Agent": "Mozilla/5.0",
        Cookie: `sap-visitor=${VISITOR}; authjs.session-token=session-secret`,
        Referer: `https://demo.example.com/publications/new?notes=${NOTES}`,
        "x-forwarded-for": "203.0.113.7",
        "x-vercel-ip-city": "Bogota",
      },
    },
    user: { id: VISITOR, ip_address: "203.0.113.7" },
    server_name: "someones-laptop",
    extra: { body: { editorialNotes: NOTES } },
    contexts: {
      os: { name: "Linux" },
      culture: { timezone: "America/Bogota" },
      publication: { brand: "Bluebird Inc" },
    },
    exception: {
      values: [
        {
          type: "Error",
          value: `Rejected ${SOURCE} from visitor@example.com`,
          stacktrace: { frames: [{ function: "createPublication", vars: { editorialNotes: NOTES } }, { function: "POST" }] },
        },
      ],
    },
    breadcrumbs: [
      { category: "console", message: NOTES },
      { category: "navigation", data: { from: "/dashboard", to: "/publications/new" } },
      { category: "ui.input", timestamp: 1, message: `textarea[name="editorialNotes"][title="${NOTES}"]` },
    ],
  };
}

describe("scrubEvent", () => {
  it("lets nothing the visitor typed or is identified by leave the app", () => {
    const sent = JSON.stringify(scrubEvent(eventWithVisitorData()));
    for (const secret of [VISITOR, "session-secret", NOTES, "Bluebird", "private.example.com", "token=abc", "visitor@example.com", "203.0.113.7", "Bogota", "someones-laptop"]) {
      expect(sent, secret).not.toContain(secret);
    }
  });

  it("keeps what is needed to fix the error", () => {
    const event = scrubEvent(eventWithVisitorData());
    expect(event.message).toBe("Could not create [address] for [id]");
    expect(event.request).toEqual({
      url: "https://demo.example.com/publications/task_1",
      method: "POST",
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    expect(Object.keys(event.contexts ?? {})).toEqual(["os"]);
    expect(event.exception?.values?.[0]).toMatchObject({
      type: "Error",
      stacktrace: { frames: [{ function: "createPublication" }, { function: "POST" }] },
    });
    expect(event.breadcrumbs?.map((crumb) => crumb.category)).toEqual(["navigation", "ui.input"]);
  });

  it("leaves an event without visitor data as it was", () => {
    expect(scrubEvent({ type: undefined, message: "plain" })).toEqual({ type: undefined, message: "plain" });
  });
});

describe("prepareReport", () => {
  it("drops a refusal, and strips the visitor's data from anything else", () => {
    expect(prepareReport(eventWithVisitorData(), { originalException: new DomainError("Too many requests.", 429) })).toBeNull();
    expect(JSON.stringify(prepareReport(eventWithVisitorData(), { originalException: new Error("boom") }))).not.toContain(NOTES);
  });
});

describe("maskVisitorData", () => {
  it("masks addresses, emails, visitor ids and long numbers, and keeps short numbers", () => {
    expect(maskVisitorData(`GET ${SOURCE} by ${VISITOR}, a@example.com, +1 555 010 0199: status 500`)).toBe(
      "GET [address] by [id], [email], [number]: status 500",
    );
  });
});

describe("a message that quotes a failed command", () => {
  it("loses the command, which holds the visitor's copy", () => {
    const message = `ERR max requests limit exceeded, command was: [["set","key","{\"editorialNotes\":\"${NOTES}\"}"]]`;
    expect(maskVisitorData(message)).toBe("ERR max requests limit exceeded");
  });
});

describe("scrubBreadcrumb", () => {
  it("drops console lines, and keeps of a click only that it happened", () => {
    expect(scrubBreadcrumb({ category: "console", message: "x" })).toBeNull();
    expect(scrubBreadcrumb({ category: "ui.click", timestamp: 1, message: `a[title="${NOTES}"]`, data: { name: NOTES } })).toEqual({
      category: "ui.click",
      timestamp: 1,
    });
  });
});

describe("sentryOptions", () => {
  it("stays off without a DSN", () => {
    expect(sentryOptions(undefined, undefined)).toMatchObject({ enabled: false, environment: "development" });
  });

  it("with a DSN, collects no user data and sends no traces", () => {
    const options = sentryOptions("https://public@errors.example.com/1", "production");
    expect(options).toMatchObject({ enabled: true, environment: "production", sendClientReports: false });
    expect(options.tracesSampler()).toBe(0);
    expect(options.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
      httpHeaders: { request: { allow: ["user-agent"] }, response: false },
      stackFrameVariables: false,
    });
    expect(options.beforeSend).toBe(prepareReport);
    expect(options.beforeBreadcrumb).toBe(scrubBreadcrumb);
    expect(options).not.toHaveProperty("replaysSessionSampleRate");
  });

  it("counts no visits, and keeps the rest of what the SDK sets up", () => {
    // The browser's counter comes from the SDK itself, so an upgrade that renames it fails here. The server has its
    // own test, error-tracking-traffic.test.ts.
    const sdk = createRequire(createRequire(import.meta.url).resolve("@sentry/nextjs"));
    const { browserSessionIntegration, dedupeIntegration } = sdk("@sentry/browser") as Record<string, () => { name: string }>;
    const set = [browserSessionIntegration(), dedupeIntegration()];
    expect(sentryOptions("https://public@errors.example.com/1", "production").integrations(set)).toEqual([set[1]]);
  });
});
