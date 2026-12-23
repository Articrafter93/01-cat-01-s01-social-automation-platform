import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftOrigin } from "@/lib/draft-rules";
import { channelLabels, sourceLabel } from "@/lib/labels";
import { seedStore } from "@/server/repositories/demo-seed";
import {
  approveDemoPublication,
  createDemoPublication,
  getDemoDashboardData,
  getDemoPublicationById,
  listDemoExecutions,
  listDemoPrompts,
  listDemoPublications,
  MAX_DEMO_PUBLICATIONS,
  rejectDemoPublication,
  requestDemoApproval,
  updateDemoPrompt,
} from "@/server/repositories/demo-store";

const EDITOR = "editor@example.com";
const APPROVER = "approver@example.com";
const input = {
  sourceUrl: "https://example.com/insights/five-habits-of-calm-editorial-teams",
  sourceType: "article" as const,
  brand: "Quillstone Media",
  locale: "en-US",
  tone: "Friendly",
  editorialNotes: "Mention the spring campaign.",
  useAiImage: true,
  requestedChannels: ["linkedin" as const, "instagram" as const, "x" as const],
};

let visitor: string;
beforeEach(() => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  visitor = randomUUID();
});
afterEach(() => vi.unstubAllEnvs());

describe("creating a publication in the demo", () => {
  it("writes one simulated draft per channel, says so, and spends nothing", async () => {
    const created = await createDemoPublication(visitor, EDITOR, input, input.sourceUrl);
    const publication = (await getDemoPublicationById(visitor, created.id))!;

    expect(publication.title).toBe("Five habits of calm editorial teams");
    expect(publication.status).toBe("draft");
    expect(publication.editorialNotes).toBe("Mention the spring campaign.");
    expect(publication.drafts.map((draft) => draft.channel).sort()).toEqual(["instagram", "linkedin", "x"]);
    expect(publication.drafts.every((draft) => draft.simulated === true)).toBe(true);
    expect(publication.drafts.every((draft) => draft.characterCount === draft.body.length)).toBe(true);
    expect(publication.metrics.totalEstimatedCostUsd).toBe(0);
    expect(publication.events.reduce((sum, event) => sum + event.estimatedCostUsd, 0)).toBe(0);
    const messages = publication.events.map((event) => event.message).join(" ");
    expect(messages).toContain("the source was not downloaded");
    expect(messages).toContain("No AI model was called");
    // Direct channels wait for a review; X does not need one.
    expect(publication.approvals.map((approval) => approval.channel).sort()).toEqual(["instagram", "linkedin"]);
  });

  it("writes a single draft and a single review for a channel sent twice", async () => {
    const created = await createDemoPublication(visitor, EDITOR, { ...input, requestedChannels: ["linkedin", "linkedin"] }, input.sourceUrl);
    const publication = (await getDemoPublicationById(visitor, created.id))!;
    expect(publication.requestedChannels).toEqual(["linkedin"]);
    expect(publication.drafts).toHaveLength(1);
    expect(publication.approvals).toHaveLength(1);
  });

  it("stops at the per-visitor limit", async () => {
    const seeded = (await listDemoPublications(visitor)).length;
    for (let index = seeded; index < MAX_DEMO_PUBLICATIONS; index += 1) {
      await createDemoPublication(visitor, EDITOR, input, input.sourceUrl);
    }
    await expect(createDemoPublication(visitor, EDITOR, input, input.sourceUrl)).rejects.toMatchObject({ status: 409 });
  });
});

describe("editorial transitions", () => {
  it("runs editor -> approver on the same visitor's data and records who decided", async () => {
    const { id } = await createDemoPublication(visitor, EDITOR, input, input.sourceUrl);
    await requestDemoApproval(visitor, id, EDITOR);
    await approveDemoPublication(visitor, id, APPROVER);

    const publication = (await getDemoPublicationById(visitor, id))!;
    expect(publication.status).toBe("approved");
    expect(publication.approvals.every((approval) => approval.status === "approved" && approval.reviewer === APPROVER)).toBe(true);
  });

  it("names the channel of a partial decision, and keeps who approved it when the rest is approved", async () => {
    const { id } = await createDemoPublication(visitor, EDITOR, input, input.sourceUrl);
    await requestDemoApproval(visitor, id, EDITOR);
    await approveDemoPublication(visitor, id, "first@example.com", "Good opening.", "linkedin");
    await approveDemoPublication(visitor, id, APPROVER);

    const { status, approvals, events } = (await getDemoPublicationById(visitor, id))!;
    expect(status).toBe("approved");
    expect(Object.fromEntries(approvals.map(({ channel, reviewer }) => [channel, reviewer]))).toEqual({ linkedin: "first@example.com", instagram: APPROVER });
    expect(approvals.find(({ channel }) => channel === "linkedin")?.note).toBe("Good opening.");
    const messages = events.map((event) => event.message);
    expect(messages).toContain("Partly approved by first@example.com: LinkedIn. Good opening.");
    expect(messages).toContain(`Approved by ${APPROVER}.`);
  });

  it("rejects every channel when the whole publication is rejected, and only one when it is named", async () => {
    const { id } = await createDemoPublication(visitor, EDITOR, input, input.sourceUrl);
    const statuses = async () => Object.fromEntries((await getDemoPublicationById(visitor, id))!.approvals.map(({ channel, status }) => [channel, status]));
    await requestDemoApproval(visitor, id, EDITOR);
    await approveDemoPublication(visitor, id, APPROVER, undefined, "linkedin");
    await rejectDemoPublication(visitor, id, APPROVER);
    expect(await statuses()).toEqual({ linkedin: "rejected", instagram: "rejected" });

    await requestDemoApproval(visitor, id, EDITOR);
    await rejectDemoPublication(visitor, id, APPROVER, undefined, "instagram");
    expect(await statuses()).toEqual({ linkedin: "pending", instagram: "rejected" });
    expect((await getDemoPublicationById(visitor, id))!.events.map((event) => event.message)).toContain(`Rejected by ${APPROVER}: Instagram.`);
  });

  it("asks for a new review after a rejection", async () => {
    const { id } = await createDemoPublication(visitor, EDITOR, input, input.sourceUrl);
    await requestDemoApproval(visitor, id, EDITOR);
    await rejectDemoPublication(visitor, id, APPROVER, "Too long.");
    expect((await getDemoPublicationById(visitor, id))?.status).toBe("draft");

    await requestDemoApproval(visitor, id, EDITOR);
    const resubmitted = (await getDemoPublicationById(visitor, id))!;
    expect(resubmitted.status).toBe("needs_approval");
    expect(resubmitted.approvals.every((approval) => approval.status === "pending" && approval.reviewedAt === undefined)).toBe(true);
  });

  it("keeps who rejected in the timeline after the draft is sent again", async () => {
    const { id } = await createDemoPublication(visitor, EDITOR, input, input.sourceUrl);
    await requestDemoApproval(visitor, id, EDITOR);
    await rejectDemoPublication(visitor, id, APPROVER, "Too long.");
    await requestDemoApproval(visitor, id, EDITOR);

    const { events } = (await getDemoPublicationById(visitor, id))!;
    expect(events.find((event) => event.stage === "reject")?.message).toBe(`Rejected by ${APPROVER}. Too long.`);
    // The steps a visitor runs are measured, never marked as simulated.
    expect(events.filter((event) => ["reject", "request-approval"].includes(event.stage)).every((event) => !event.simulated && event.latencyMs > 0)).toBe(true);
  });

  it("refuses with a 409 what the status does not allow, and changes nothing", async () => {
    // task_002 is published, task_003 partially published, and a new task is a draft nobody sent.
    const draft = await createDemoPublication(visitor, EDITOR, input, input.sourceUrl);
    const before = await listDemoPublications(visitor);

    for (const id of ["task_002", "task_003"]) {
      await expect(requestDemoApproval(visitor, id, EDITOR), id).rejects.toMatchObject({ status: 409 });
    }
    for (const id of ["task_002", "task_003", draft.id]) {
      await expect(approveDemoPublication(visitor, id, APPROVER), id).rejects.toMatchObject({ status: 409 });
      await expect(rejectDemoPublication(visitor, id, APPROVER), id).rejects.toMatchObject({ status: 409 });
    }

    expect(await listDemoPublications(visitor)).toEqual(before);
  });
});

describe("editing a template in the demo", () => {
  it("records every change with who made it, and nothing when nothing changes", async () => {
    // Only the visitor's own: the sample ones are marked as simulated.
    const edits = async () => (await listDemoExecutions(visitor)).filter((event) => event.stage === "edit-template" && !event.simulated).map((event) => event.message);
    const before = (await listDemoPrompts(visitor)).find((prompt) => prompt.channel === "linkedin")!;

    await updateDemoPrompt(visitor, before.id, "admin@example.com", { status: before.status, locale: before.locale, template: before.template });
    expect(await edits()).toEqual([]);

    await updateDemoPrompt(visitor, before.id, "admin@example.com", { status: "draft", locale: "es-CO" });
    expect(await edits()).toEqual(["LinkedIn template edited by admin@example.com. Its status is now draft. Its language is now es-CO."]);
    expect((await listDemoPrompts(visitor)).find(({ id }) => id === before.id)).toMatchObject({ status: "draft", locale: "es-CO", version: before.version });
  });
});

describe("seeded demo data", () => {
  it("backs every claim it makes: drafts, reviews and attempts match the status", async () => {
    for (const { id } of await listDemoPublications(visitor)) {
      const publication = (await getDemoPublicationById(visitor, id))!;
      expect(publication.drafts.map((draft) => draft.channel).sort(), id).toEqual([...publication.requestedChannels].sort());
      expect(publication.drafts.every((draft) => draft.characterCount === draft.body.length), id).toBe(true);
      if (publication.status === "published") {
        expect(publication.attempts.map((attempt) => attempt.channel).sort(), id).toEqual([...publication.requestedChannels].sort());
        expect(publication.attempts.every((attempt) => attempt.status === "published"), id).toBe(true);
        expect(publication.approvals.every((approval) => approval.status === "approved"), id).toBe(true);
      }
      expect(publication.drafts.every((draft) => draft.simulated === true), id).toBe(true);
      // An approved channel has the event that approved it, at that time and by that reviewer.
      for (const { reviewer, reviewedAt } of publication.approvals.filter((approval) => approval.status === "approved")) {
        expect(publication.events.some((event) => event.stage === "approve" && event.createdAt === reviewedAt && event.message.includes(reviewer)), id).toBe(true);
      }
      // Who created it and who asked for the approval, and one recorded change for each revision after the first.
      const messages = publication.events.map((event) => event.message);
      expect(messages, id).toEqual(expect.arrayContaining([`Created by ${EDITOR} from the panel.`, `Approval requested by ${EDITOR}.`]));
      expect(publication.events.at(-1)?.createdAt, id).toBe(publication.createdAt);
      for (const { channel, approvedRevision } of publication.drafts) {
        const changes = messages.filter((message) => message.startsWith(`${channelLabels[channel]} draft edited by`));
        expect(changes, `${id} ${channel}`).toHaveLength(approvedRevision - 1);
        // And its label agrees: a text somebody changed is not shown as the demo's own.
        expect(draftOrigin(publication.drafts.find((draft) => draft.channel === channel)!)).toBe(approvedRevision > 1 ? "Edited" : "Simulated");
      }
      expect(publication.events.reduce((sum, event) => sum + event.latencyMs, 0), id).toBe(publication.metrics.totalLatencyMs);
      const eventCost = publication.events.reduce((sum, event) => sum + event.estimatedCostUsd, 0);
      expect(eventCost, id).toBeCloseTo(publication.metrics.totalEstimatedCostUsd, 2);
    }
  });

  it("has an event for the version and the date every template shows", async () => {
    const events = (await listDemoExecutions(visitor)).filter((event) => event.taskId === null);
    // Stored newest first: past the limit, what is cut is the end of the list.
    const stored = seedStore().executionEvents.map((event) => event.createdAt);
    expect(stored).toEqual([...stored].sort().reverse());
    const prompts = await listDemoPrompts(visitor);
    expect(events).toHaveLength(prompts.length);
    for (const { channel, version, updatedAt } of prompts) {
      expect(events, channel).toContainEqual(
        expect.objectContaining({
          stage: "edit-template",
          createdAt: updatedAt,
          message: `${sourceLabel(channel)} template edited by admin@example.com. It is now version ${version}.`,
        }),
      );
    }
  });

  it("gives the history what went out on each channel and when", async () => {
    const seeded = (await listDemoPublications(visitor)).find(({ id }) => id === "task_003")!;
    expect(seeded.attempts.map(({ channel, status }) => `${channel} ${status}`).sort()).toEqual(["facebook failed", "linkedin published"]);
    expect(seeded.attempts.find(({ status }) => status === "published")?.publishedAt).toBeTruthy();
    expect(seeded.attempts.find(({ status }) => status === "failed")?.statusAt).toBe(seeded.updatedAt);
  });

  it("labels as simulated every cost that comes with the sample data", async () => {
    await createDemoPublication(visitor, EDITOR, input, input.sourceUrl);
    for (const { id, metrics } of await listDemoPublications(visitor)) {
      expect(metrics.simulated === true, id).toBe(metrics.totalEstimatedCostUsd > 0);
    }
  });

  it("counts the dashboard metrics from the visitor's own publications", async () => {
    await createDemoPublication(visitor, EDITOR, input, input.sourceUrl);
    const { metrics } = await getDemoDashboardData(visitor);
    expect(metrics).toMatchObject({ processed: 4, pending: 2, published: 1, failed: 1, failureRate: 0.25 });
  });
});
