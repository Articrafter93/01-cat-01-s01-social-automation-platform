import { mkdtempSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// The error-tracking SDK does more when it sees `next build` on Vercel, so a local build does not show it.
// This loads the real configuration under the same conditions, inside an empty project.
let project: string;
const args = process.argv;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "hosted-build-"));
  mkdirSync(join(project, "src", "app"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(project);
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("VERCEL_ENV", "production");
  process.argv = [...args, "build"];
  vi.resetModules();
});

afterEach(() => {
  process.argv = args;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(project, { recursive: true, force: true });
});

it("adds no route and no rewrite of its own in a hosted build", async () => {
  const { default: config } = await import("../../next.config");

  expect(readdirSync(join(project, "src", "app"))).toEqual([]);
  expect(JSON.stringify((await config.rewrites?.()) ?? [])).not.toContain("sentry");
});
