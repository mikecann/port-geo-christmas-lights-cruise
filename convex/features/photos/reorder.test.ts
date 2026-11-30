import { describe, expect, it } from "vitest";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import {
  createConvexTest,
  createTestStorageId,
  createTestUser,
  signInAsTestUser,
} from "../common/tests/testingHelpers.vitest";
import type { ConvexTest } from "../common/tests/testingHelpers.vitest";
import { competitions } from "../competitions/model";

const setupEntryWithPhotos = async (
  t: ConvexTest,
  count: number,
  state: "draft" | "submitted" | "approved" = "draft",
) => {
  const user = await createTestUser(t);
  const { entryId, photoIds } = await t.run(async (ctx) => {
    const competition = await competitions.query(ctx).current();
    const houseAddress = {
      address: "12 Spinnaker Blvd, Geographe WA",
      placeId: "place-12",
      lat: -33.63,
      lng: 115.39,
    };
    const entryState =
      state === "approved"
        ? {
            kind: "approved" as const,
            name: "Winter Wonderland",
            entryNumber: 12,
            houseAddress,
            submittedAt: 1000,
            approvedAt: 2000,
          }
        : state === "submitted"
          ? {
              kind: "submitted" as const,
              name: "Winter Wonderland",
              entryNumber: 12,
              houseAddress,
              submittedAt: 1000,
            }
          : { kind: "draft" as const };

    const entryId = await ctx.db.insert("entries", {
      competitionId: competition._id,
      submittedByUserId: user._id,
      state: entryState,
      stateTimers: [],
    });

    const photoIds: Id<"photos">[] = [];
    for (let i = 0; i < count; i++) {
      const id = await ctx.db.insert("photos", {
        entryId,
        kind: "mock",
        mockPath: `${i + 1}.jpg`,
      });
      photoIds.push(id);
    }
    return { entryId, photoIds };
  });

  return { user, asUser: signInAsTestUser(t, user), entryId, photoIds };
};

describe("photo reorder", () => {
  it("reorders an entrant's photos and updates the public cover photo", async () => {
    const t = createConvexTest();
    const { asUser, entryId, photoIds } = await setupEntryWithPhotos(
      t,
      3,
      "approved",
    );
    const [p1, p2, p3] = photoIds;

    expect(
      (await asUser.query(api.my.photos.list, {})).map((p) => p._id),
    ).toEqual([p1, p2, p3]);

    await asUser.mutation(api.my.photos.reorder, { photoIds: [p3, p1, p2] });

    expect(
      (await asUser.query(api.my.photos.list, {})).map((p) => p._id),
    ).toEqual([p3, p1, p2]);
    expect(
      (await t.query(api.public.photos.listForEntry, { entryId })).map(
        (p) => p._id,
      ),
    ).toEqual([p3, p1, p2]);
    expect(
      (await t.query(api.public.photos.findFirstForEntry, { entryId }))?._id,
    ).toBe(p3);
  });

  it("appends newly uploaded photos at the end after legacy or reordered photos", async () => {
    const t = createConvexTest();
    const { asUser, photoIds } = await setupEntryWithPhotos(t, 2, "draft");
    const [p1, p2] = photoIds;

    // Upload a 3rd photo on top of legacy unordered photos
    const { photoId: p3 } = await asUser.mutation(
      api.my.photos.beginUpload,
      {},
    );
    const storage3 = await createTestStorageId(t);
    await asUser.mutation(api.my.photos.save, {
      photoId: p3,
      storageId: storage3,
    });
    expect(
      (await asUser.query(api.my.photos.list, {})).map((p) => p._id),
    ).toEqual([p1, p2, p3]);

    // Reorder so p3 is cover, then upload a 4th photo
    await asUser.mutation(api.my.photos.reorder, { photoIds: [p3, p1, p2] });
    const { photoId: p4 } = await asUser.mutation(
      api.my.photos.beginUpload,
      {},
    );
    expect(
      (await asUser.query(api.my.photos.list, {})).map((p) => p._id),
    ).toEqual([p3, p1, p2, p4]);
  });

  it("rejects duplicate, missing, or another entry's photo IDs", async () => {
    const t = createConvexTest();
    const { asUser, photoIds } = await setupEntryWithPhotos(t, 2, "draft");
    const { photoIds: otherPhotoIds } = await setupEntryWithPhotos(
      t,
      1,
      "draft",
    );
    const [p1, p2] = photoIds;
    const [otherId] = otherPhotoIds;

    await expect(
      asUser.mutation(api.my.photos.reorder, { photoIds: [p1, p1] }),
    ).rejects.toThrow("Refresh the page");

    await expect(
      asUser.mutation(api.my.photos.reorder, { photoIds: [p1] }),
    ).rejects.toThrow("Refresh the page");

    await expect(
      asUser.mutation(api.my.photos.reorder, { photoIds: [p1, otherId] }),
    ).rejects.toThrow("Refresh the page");

    // Neither entry's order was touched
    expect(
      (await asUser.query(api.my.photos.list, {})).map((p) => p._id),
    ).toEqual([p1, p2]);
    expect((await t.run((ctx) => ctx.db.get(otherId)))?.order).toBeUndefined();
  });

  it("refuses reordering on a submitted entry awaiting review", async () => {
    const t = createConvexTest();
    const { asUser, photoIds } = await setupEntryWithPhotos(t, 2, "submitted");

    await expect(
      asUser.mutation(api.my.photos.reorder, {
        photoIds: [photoIds[1], photoIds[0]],
      }),
    ).rejects.toThrow();
  });

  it("lets competition admins reorder an entry's photos", async () => {
    const t = createConvexTest();
    const { entryId, photoIds } = await setupEntryWithPhotos(t, 3, "submitted");
    const admin = await createTestUser(t, {
      user: { isCompetitionAdmin: true },
    });
    const asAdmin = signInAsTestUser(t, admin);

    await asAdmin.mutation(api.admin.competition.photos.reorder, {
      entryId,
      photoIds: [photoIds[2], photoIds[0], photoIds[1]],
    });

    const listed = await asAdmin.query(
      api.admin.competition.photos.listForEntry,
      { entryId },
    );
    expect(listed.map((p) => p._id)).toEqual([
      photoIds[2],
      photoIds[0],
      photoIds[1],
    ]);
  });
});
