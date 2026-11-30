import { describe, expect, it } from "vitest";
import type { Id } from "../../../convex/_generated/dataModel";
import type { PhotoDoc } from "../../../convex/features/photos/schema";
import { applyPhotoOrder, moveItem } from "./photoOrder";

const mockPhoto = (id: string, order?: number): PhotoDoc => ({
  _id: id as Id<"photos">,
  _creationTime: 1,
  entryId: "entry-1" as Id<"entries">,
  kind: "mock",
  mockPath: `${id}.jpg`,
  ...(order === undefined ? {} : { order }),
});

describe("moveItem", () => {
  it("moves an item earlier", () => {
    expect(moveItem(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
  });

  it("moves an item later", () => {
    expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
  });

  it("returns a copy when indices are equal or out of bounds", () => {
    const original = ["a", "b", "c"];
    expect(moveItem(original, 1, 1)).toEqual(original);
    expect(moveItem(original, -1, 1)).toEqual(original);
    expect(moveItem(original, 0, 5)).toEqual(original);
  });
});

describe("applyPhotoOrder", () => {
  it("reorders photos and updates their order indices", () => {
    const p1 = mockPhoto("p1", 0);
    const p2 = mockPhoto("p2", 1);
    const p3 = mockPhoto("p3", 2);

    const result = applyPhotoOrder([p1, p2, p3], [p3._id, p1._id, p2._id]);
    expect(result.map((p) => [p._id, p.order])).toEqual([
      [p3._id, 0],
      [p1._id, 1],
      [p2._id, 2],
    ]);
  });

  it("leaves the list unchanged if IDs don't match", () => {
    const list = [mockPhoto("p1"), mockPhoto("p2")];
    expect(applyPhotoOrder(list, [list[0]._id])).toBe(list);
    expect(
      applyPhotoOrder(list, [list[0]._id, "missing" as Id<"photos">]),
    ).toBe(list);
  });
});
