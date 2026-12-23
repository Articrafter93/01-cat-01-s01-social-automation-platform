import { describe, expect, it } from "vitest";
import { approvalActionSchema, publicationCreateSchema } from "@/lib/schemas";
import { handleRouteError } from "@/lib/api/responses";

// Pins the runtime behavior that the zod 3 -> 4 upgrade touched: z.url() (which in zod 4 also
// trims the value it returns) together with the protocol refinement, and the 422 validation
// payload shape.

const validPublication = {
  sourceUrl: "https://news.example.com/article",
  sourceType: "article",
  brand: "Acme",
  locale: "en",
  tone: "friendly",
  useAiImage: false,
  requestedChannels: ["linkedin"],
};

describe("publicationCreateSchema sourceUrl", () => {
  it("accepts an https url", () => {
    expect(publicationCreateSchema.safeParse(validPublication).success).toBe(true);
  });

  it("rejects a value that is not a url", () => {
    expect(publicationCreateSchema.safeParse({ ...validPublication, sourceUrl: "not a url" }).success).toBe(false);
  });

  it("returns the url trimmed, which is what gets stored and checked by the url policy", () => {
    const parsed = publicationCreateSchema.parse({ ...validPublication, sourceUrl: "  https://news.example.com/article\n" });
    expect(parsed.sourceUrl).toBe("https://news.example.com/article");
  });

  it("rejects a non-http(s) protocol through the refinement", () => {
    const result = publicationCreateSchema.safeParse({ ...validPublication, sourceUrl: "ftp://example.com/file" });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toContain("URL protocol must be HTTP or HTTPS");
  });
});

describe("publicationCreateSchema limits", () => {
  it("caps the length of the address and of the notes", () => {
    const urlOf = (length: number) => "https://example.com/".padEnd(length, "a");
    expect(publicationCreateSchema.safeParse({ ...validPublication, sourceUrl: urlOf(2048) }).success).toBe(true);
    expect(publicationCreateSchema.safeParse({ ...validPublication, sourceUrl: urlOf(2049) }).success).toBe(false);
    expect(publicationCreateSchema.safeParse({ ...validPublication, editorialNotes: "n".repeat(1000) }).success).toBe(true);
    expect(publicationCreateSchema.safeParse({ ...validPublication, editorialNotes: "n".repeat(1001) }).success).toBe(false);
  });
});

describe("approvalActionSchema note", () => {
  it("keeps what the reviewer wrote, and turns a blank note into no note", () => {
    expect(approvalActionSchema.parse({ note: "  Too long. " }).note).toBe("Too long.");
    for (const note of ["", "   ", "\n"]) {
      expect(approvalActionSchema.parse({ note }).note, JSON.stringify(note)).toBeUndefined();
    }
    expect(approvalActionSchema.safeParse({ note: "n".repeat(501) }).success).toBe(false);
  });
});

describe("handleRouteError with a validation error", () => {
  it("returns 422 with the flattened { formErrors, fieldErrors } details", async () => {
    const result = publicationCreateSchema.safeParse({ ...validPublication, brand: "" });
    expect(result.success).toBe(false);

    const response = handleRouteError(result.error);
    expect(response.status).toBe(422);

    const body = (await response.json()) as {
      error: string;
      details: { formErrors: string[]; fieldErrors: Record<string, string[]> };
    };
    expect(body.error).toBe("Validation error");
    expect(body.details.formErrors).toEqual([]);
    expect(Object.keys(body.details.fieldErrors)).toEqual(["brand"]);
  });
});
