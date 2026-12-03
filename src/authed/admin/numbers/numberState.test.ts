import { describe, expect, it } from "vitest";
import {
  collapseRuns,
  ordinal,
  takeBackLabel,
  takeBackReason,
} from "./numberState";

describe("collapseRuns", () => {
  it("turns runs into ranges and leaves single numbers alone", () => {
    expect(collapseRuns([2, 4, 6, 10, 11, 14, 15, 16, 17])).toBe(
      "2, 4, 6, 10–11, 14–17",
    );
  });

  it("handles one number and none", () => {
    expect(collapseRuns([5])).toBe("5");
    expect(collapseRuns([])).toBe("");
  });
});

describe("take-back labels", () => {
  it("says where a kept number is in line", () => {
    expect(takeBackLabel(1)).toBe("Next in line");
    expect(takeBackLabel(2)).toBe("2nd in line");
    expect([3, 4, 11, 12, 13, 21, 22, 23].map(ordinal)).toEqual([
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "23rd",
    ]);
  });

  it("says why", () => {
    expect(takeBackReason({ hasAnother: true, photoCount: 3 })).toBe(
      "Already has another number this year",
    );
    expect(takeBackReason({ hasAnother: false, photoCount: 0 })).toBe(
      "No photos last year",
    );
    expect(takeBackReason({ hasAnother: false, photoCount: 1 })).toBe(
      "1 photo last year",
    );
    expect(takeBackReason({ hasAnother: false, photoCount: 4 })).toBe(
      "4 photos last year",
    );
  });
});
