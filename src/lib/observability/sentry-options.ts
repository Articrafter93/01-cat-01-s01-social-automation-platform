import type { Breadcrumb, ErrorEvent, EventHint, init } from "@sentry/nextjs";
import { isRefusal } from "@/lib/api/errors";

// Error tracking goes to Better Stack Errors through the Sentry SDK (Better Stack ingests the Sentry
// protocol). One set of options is shared by the browser and the server so the two can
// never drift apart on what leaves the app.
//
// Visitors type source addresses, a brand, a tone and notes into the demo, and carry a random visitor
// id in a cookie. None of that may travel with an error report, so the event is stripped before it is
// sent: request body, cookies, query string, headers, user, extra data and any context the SDK did not
// fill itself. Console breadcrumbs go too, because a log line can quote a request. Click and input
// breadcrumbs keep only that they happened, because the SDK describes the element with its attributes.
// Messages lose addresses, emails, visitor ids and long numbers, because an error can quote its input.

const KEPT_HEADER_NAMES = ["user-agent"];
const KEPT_HEADERS = new Set(KEPT_HEADER_NAMES);

type SentryInitOptions = NonNullable<Parameters<typeof init>[0]>;

// What the SDK may collect on its own. Every key left out defaults to collecting, including the client
// IP. `Required` and `satisfies` make the build fail when an SDK upgrade renames, removes or adds a
// key, instead of silently ignoring it.
const DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: KEPT_HEADER_NAMES }, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  // Lines of source code around each stack frame: the app's own code, not visitor data.
  frameContextLines: 5,
} satisfies Required<NonNullable<SentryInitOptions["dataCollection"]>>;

// Contexts the SDK fills with facts about the environment. Any other was attached by code, possibly
// with visitor data in it. The culture context goes too: its time zone hints at where the visitor is.
const SAFE_CONTEXTS = new Set(["os", "browser", "runtime", "device", "trace", "app", "cloud_resource"]);

const WEB_ADDRESS = /\bhttps?:\/\/[^\s"'<>]+/gi;
const EMAIL_ADDRESS = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const VISITOR_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
// Seven or more digits, with the separators people type in phone numbers.
const LONG_NUMBER = /\+?\d(?:[\s().-]{0,2}\d){6,}/g;

// The Redis client quotes the command that failed. The store already removes it (persistence.ts); this
// keeps it out if another call forgets.
const QUOTED_COMMAND = /, command was:[\s\S]*$/;

export function maskVisitorData(text: string): string {
  return text
    .replace(QUOTED_COMMAND, "")
    .replace(WEB_ADDRESS, "[address]")
    .replace(EMAIL_ADDRESS, "[email]")
    .replace(VISITOR_ID, "[id]")
    .replace(LONG_NUMBER, "[number]");
}

function scrubRequest(request: NonNullable<ErrorEvent["request"]>) {
  delete request.data;
  delete request.cookies;
  delete request.query_string;
  // The page address keeps its path, never its query string.
  if (request.url) request.url = request.url.split("?")[0];
  if (request.headers) {
    request.headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => KEPT_HEADERS.has(name.toLowerCase())));
  }
}

function scrubException(exception: NonNullable<NonNullable<ErrorEvent["exception"]>["values"]>[number]) {
  if (exception.value) exception.value = maskVisitorData(exception.value);
  // Already off in DATA_COLLECTION; this keeps local variables out even if an integration adds them.
  for (const frame of exception.stacktrace?.frames ?? []) delete frame.vars;
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) scrubRequest(event.request);
  delete event.user;
  // The machine's name: useless on serverless, and the owner's computer on a local run.
  delete event.server_name;
  // Free-form extra data is where a caller would attach request values; it never leaves the app.
  delete event.extra;
  if (event.contexts) {
    event.contexts = Object.fromEntries(Object.entries(event.contexts).filter(([name]) => SAFE_CONTEXTS.has(name)));
  }
  for (const exception of event.exception?.values ?? []) scrubException(exception);
  if (typeof event.message === "string") event.message = maskVisitorData(event.message);
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb).filter((crumb) => crumb !== null);
  }
  return event;
}

// One rule for breadcrumbs, applied when they are recorded and again on the event.
export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  if (crumb.category === "console") return null;
  if (crumb.category?.startsWith("ui.")) {
    const { category, timestamp, type, level } = crumb;
    return { category, timestamp, type, level };
  }
  return typeof crumb.message === "string" ? { ...crumb, message: maskVisitorData(crumb.message) } : crumb;
}

// The last step before anything leaves, and the only one every report goes through: the SDK also catches
// page errors by itself, so a check where the app reports would miss those. A refusal, such as the request
// limit, is not an error, and reporting it would let a loop spend the error quota.
export function prepareReport(event: ErrorEvent, hint: EventHint): ErrorEvent | null {
  return isRefusal(hint.originalException) ? null : scrubEvent(event);
}

// The SDK also counts visits, and sends the count as soon as it knows which release is running. On the server it
// takes that from the hosting platform's commit by itself. The browser is given none today; its counter goes too,
// so that naming the release one day does not turn it on.
const VISIT_COUNTERS = new Set(["BrowserSession", "ProcessSession"]);

export function withoutVisitCounters<T extends { name: string }>(integrations: T[]): T[] {
  return integrations.filter(({ name }) => !VISIT_COUNTERS.has(name));
}

// The DSN is public by design (it ships in the browser bundle). Without it the SDK stays off, which is
// the case in tests and on a laptop that has none set.
export function sentryOptions(dsn: string | undefined, environment: string | undefined) {
  return {
    dsn,
    enabled: Boolean(dsn),
    environment: environment || "development",
    dataCollection: DATA_COLLECTION,
    // Errors only: no performance traces, no session replay, no count of visits and no notes from the SDK about
    // what it did not send. Those go out on every visit, and the privacy page says nothing leaves unless something fails.
    // A function and not a rate of zero: a rate gives way to a request whose header asks to be traced.
    tracesSampler: () => 0,
    sendClientReports: false,
    integrations: withoutVisitCounters,
    beforeSend: prepareReport,
    beforeBreadcrumb: scrubBreadcrumb,
  } satisfies SentryInitOptions;
}
