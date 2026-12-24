import { describe, expect, it } from "vitest";
import { ANSWER_LOST, creationFailureMessage, failureMessage } from "@/lib/api/client-messages";

describe("creationFailureMessage", () => {
  it("never asks to repeat what may already exist, and keeps a refusal's own words", () => {
    expect(ANSWER_LOST).toMatch(/may already exist.*Check History before/);
    // The server saved it, but the page could not read the answer.
    expect(creationFailureMessage(201, undefined)).toBe(ANSWER_LOST);
    expect(creationFailureMessage(500, "Internal server error")).toContain("check before trying again");
    expect(creationFailureMessage(409, "This demo keeps up to 25 publications per visitor.")).toBe("This demo keeps up to 25 publications per visitor.");
    expect(creationFailureMessage(404, undefined)).toBe("Could not create the task.");
  });
});

describe("failureMessage", () => {
  it("replaces the API's generic text for an unexpected error, and keeps a refusal's own words", () => {
    expect(failureMessage(500, "Internal server error", "Failed.")).toContain("may not have been saved");
    expect(failureMessage(409, "Only a draft can be sent for approval.", "Failed.")).toBe("Only a draft can be sent for approval.");
    expect(failureMessage(404, undefined, "Failed.")).toBe("Failed.");
  });
});
