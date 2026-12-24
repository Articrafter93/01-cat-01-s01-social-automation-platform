import { describe, expect, it } from "vitest";
import { formatCurrency, formatPercent } from "@/lib/utils";

// The interface is in English, so its numbers are too: "$1.93", never "US$ 1,93".
describe("number formats", () => {
  it("use the en-US format", () => {
    expect(formatCurrency(1234.5)).toBe("$1,234.50");
    expect(formatPercent(0.255)).toBe("25.5%");
  });
});
