import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { findDemoAccountByEmail, getRequiredRole } from "@/server/auth/policy";

describe("demo accounts", () => {
  it("use the reserved example.com domain, one per role", () => {
    expect(DEMO_ACCOUNTS.map((account) => account.role).sort()).toEqual(["admin", "approver", "editor"]);
    expect(DEMO_ACCOUNTS.every((account) => account.email.endsWith("@example.com"))).toBe(true);
  });

  it("are found by exact email only", () => {
    expect(findDemoAccountByEmail("admin@example.com")?.role).toBe("admin");
    for (const email of ["superadmin@example.com", "admin@example.com.evil.test", "", null, undefined]) {
      expect(findDemoAccountByEmail(email), String(email)).toBeNull();
    }
  });
});

describe("getRequiredRole", () => {
  it("protects editorial pages and action routes with the intended role", () => {
    expect(getRequiredRole("/dashboard")).toBe("editor");
    expect(getRequiredRole("/approvals")).toBe("approver");
    expect(getRequiredRole("/settings")).toBe("admin");
    expect(getRequiredRole("/api/publications/task-1/approve", "POST")).toBe("approver");
    expect(getRequiredRole("/api/publications/task-1/request-approval", "POST")).toBe("editor");
    expect(getRequiredRole("/api/settings/integrations")).toBe("admin");
  });

  it("asks for the approver only when a publication is decided, and leaves other paths alone", () => {
    for (const action of ["approve", "reject", "retry"]) {
      expect(getRequiredRole(`/api/publications/task-1/${action}`, "POST"), action).toBe("approver");
      expect(getRequiredRole(`/api/publications/task-1/${action}`), action).toBe("editor");
    }
    expect(getRequiredRole("/api/publications", "POST")).toBe("editor");
    expect(getRequiredRole("/api/executions")).toBe("approver");
    for (const path of ["/", "/login", "/privacy", "/api/auth/session", "/api/publications-export", "/api/settings"]) {
      expect(getRequiredRole(path, "POST"), path).toBeNull();
    }
  });
});
