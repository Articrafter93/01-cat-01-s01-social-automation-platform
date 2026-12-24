import { describe, expect, it } from "vitest";
import { transitionRefusal } from "@/lib/publication-transitions";
import type { PublicationStatus, UserRole } from "@/lib/types";
import { actionsFor, canEditDrafts } from "@/server/auth/publication-actions";

const names = (role: UserRole, status: PublicationStatus, blocked: string | null = null) =>
  actionsFor(role, status, blocked).map(({ action }) => action);

const ALL_STATUSES: PublicationStatus[] = [
  "draft",
  "processing",
  "needs_approval",
  "approved",
  "publishing",
  "partially_published",
  "published",
  "failed",
];

describe("actionsFor", () => {
  it("never offers the editor a decision that belongs to the approver", () => {
    for (const status of ALL_STATUSES) {
      expect(names("editor", status), status).toEqual(status === "draft" ? ["request-approval"] : []);
    }
  });

  it("offers approver and admin the decision, only while the publication waits for one", () => {
    for (const role of ["approver", "admin"] as const) {
      expect(names(role, "needs_approval")).toEqual(["approve", "reject"]);
      expect(names(role, "published")).toEqual([]);
      expect(names(role, "approved")).toEqual([]);
    }
  });

  it("offers the draft editor to every role, and only while the publication is a draft", () => {
    for (const role of ["editor", "approver", "admin"] as const) {
      expect(ALL_STATUSES.filter((status) => canEditDrafts(role, status)), role).toEqual(["draft"]);
    }
  });

  it("keeps Retry visible with its reason where the visitor expects it", () => {
    expect(actionsFor("approver", "partially_published", null)).toEqual([{ action: "retry", blockedReason: null }]);
    expect(actionsFor("approver", "processing", "Already queued.")).toEqual([{ action: "retry", blockedReason: "Already queued." }]);
  });

  it("offers no editorial action the API would answer with a 409", () => {
    for (const status of ALL_STATUSES) {
      for (const action of names("admin", status)) {
        if (action !== "retry") {
          expect(transitionRefusal(action, status), `${action} on ${status}`).toBeNull();
        }
      }
    }
  });
});
