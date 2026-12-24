import { describe, expect, it } from "vitest";
import { simulateContent, type SimulationInput } from "@/lib/simulated-drafts";

const input: SimulationInput = {
  sourceUrl: "https://www.example.com/blog/plan-a-quiet-launch.html",
  sourceType: "article",
  brand: "Quillstone Media",
  tone: "Friendly",
  useAiImage: false,
  requestedChannels: ["linkedin", "facebook", "instagram", "x", "threads"],
};

describe("simulateContent", () => {
  it("returns the same content for the same input", () => {
    expect(simulateContent(input)).toEqual(simulateContent({ ...input }));
  });

  it("writes a different draft for each channel, all about the source", () => {
    const { title, drafts } = simulateContent(input);
    expect(title).toBe("Plan a quiet launch");
    expect(drafts.map((draft) => draft.channel)).toEqual(input.requestedChannels);
    expect(new Set(drafts.map((draft) => draft.body)).size).toBe(drafts.length);
    expect(drafts.every((draft) => `${draft.headline} ${draft.body}`.includes(title))).toBe(true);
  });

  it("falls back to the host when the address says nothing", () => {
    const titleFor = (sourceUrl: string, sourceType: SimulationInput["sourceType"] = "article") =>
      simulateContent({ ...input, sourceUrl, sourceType }).title;
    expect(titleFor("https://www.example.com/")).toBe("Article from example.com");
    expect(titleFor("https://example.com/article")).toBe("Article from example.com");
    expect(titleFor("https://www.youtube.com/watch?v=abc", "youtube")).toBe("Video from youtube.com");
  });

  it("survives a malformed escape sequence and caps a very long title", () => {
    expect(() => simulateContent({ ...input, sourceUrl: "https://example.com/bad-%E0%A4%A" })).not.toThrow();
    const long = simulateContent({ ...input, sourceUrl: `https://example.com/${"long-title-".repeat(30)}` });
    expect(long.title.length).toBeLessThanOrEqual(90);
  });

  it("adds an image prompt only when it is asked for", () => {
    expect(simulateContent(input).drafts.every((draft) => draft.imagePrompt === undefined)).toBe(true);
    expect(simulateContent({ ...input, useAiImage: true }).drafts.every((draft) => draft.imagePrompt)).toBe(true);
  });
});
