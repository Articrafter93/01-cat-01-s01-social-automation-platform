import { expect, it } from "vitest";
import { DomainError, isRefusal, TOO_MANY_REQUESTS } from "@/lib/api/errors";

it("tells a refusal from an error by the digest, the only thing a page sends to the browser", () => {
  expect(new DomainError("Too many requests.", 429).digest).toBe(TOO_MANY_REQUESTS);
  expect(isRefusal(new DomainError("No session.", 401))).toBe(true);
  expect(isRefusal(new Error("boom"))).toBe(false);
  expect(isRefusal(Object.assign(new Error("boom"), { digest: "2338164870" }))).toBe(false);
  expect(isRefusal(null)).toBe(false);
});
