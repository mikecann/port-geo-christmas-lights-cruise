import { describe, expect, it } from "vitest";
import { api } from "../../_generated/api";
import {
  createConvexTest,
  createTestStorageId,
  createTestUser,
  ensureTestCompetitions,
  signInAsTestUser,
} from "../../features/common/tests/testingHelpers.vitest";

const setup = async () => {
  const t = createConvexTest();
  const admin = signInAsTestUser(
    t,
    await createTestUser(t, { user: { isCompetitionAdmin: true } }),
  );
  const storageId = await createTestStorageId(t);
  const ids = await t.run(async (ctx) => {
    const { past, current } = await ensureTestCompetitions(ctx);
    const owner = await ctx.db.insert("users", {});
    const pastEntryId = await ctx.db.insert("entries", {
      competitionId: past._id,
      submittedByUserId: owner,
      state: {
        kind: "approved",
        name: "Last year",
        entryNumber: 1,
        submittedAt: Date.now(),
        approvedAt: Date.now(),
        houseAddress: {
          address: "1 Synthetic Lane",
          placeId: "p",
          lat: -33.633,
          lng: 115.39,
        },
      },
      stateTimers: [],
    });
    const currentEntryId = await ctx.db.insert("entries", {
      competitionId: current._id,
      submittedByUserId: owner,
      state: { kind: "draft" },
      stateTimers: [],
    });
    const pastPhotoId = await ctx.db.insert("photos", {
      entryId: pastEntryId,
      kind: "convex_stored",
      uploadState: {
        status: "uploaded",
        storageId,
        url: "https://synthetic.invalid/previous.jpg",
      },
    });
    const pendingPhotoId = await ctx.db.insert("photos", {
      entryId: pastEntryId,
      kind: "convex_stored",
      uploadState: {
        status: "uploading",
        uploadStartedAt: Date.now(),
        uploadUrl: "https://synthetic.invalid/upload",
      },
    });
    const missingEntryId = await ctx.db.insert("entries", {
      competitionId: current._id,
      submittedByUserId: owner,
      state: { kind: "draft" },
      stateTimers: [],
    });
    await ctx.db.delete(missingEntryId);
    return {
      pastEntryId,
      currentEntryId,
      pastPhotoId,
      pendingPhotoId,
      missingEntryId,
    };
  });
  return { t, admin, storageId, ...ids };
};

describe("competition admin photo writes", () => {
  it("allows history reads but refuses upload, save, reorder and removal in a prior competition", async () => {
    const f = await setup();
    const before = await f.admin.query(
      api.admin.competition.photos.listForEntry,
      { entryId: f.pastEntryId },
    );
    const newStorageId = await createTestStorageId(f.t);
    await expect(
      f.admin.mutation(api.admin.competition.photos.beginUpload, {
        entryId: f.pastEntryId,
      }),
    ).rejects.toThrow("kept as history");
    await expect(
      f.admin.mutation(api.admin.competition.photos.save, {
        photoId: f.pendingPhotoId,
        storageId: newStorageId,
      }),
    ).rejects.toThrow("kept as history");
    await expect(
      f.admin.mutation(api.admin.competition.photos.remove, {
        photoId: f.pastPhotoId,
      }),
    ).rejects.toThrow("kept as history");
    await expect(
      f.admin.mutation(api.admin.competition.photos.reorder, {
        entryId: f.pastEntryId,
        photoIds: [f.pendingPhotoId, f.pastPhotoId],
      }),
    ).rejects.toThrow("kept as history");
    expect(
      await f.admin.query(api.admin.competition.photos.listForEntry, {
        entryId: f.pastEntryId,
      }),
    ).toEqual(before);
    expect(
      await f.t.run(
        async (ctx) => (await ctx.storage.get(f.storageId)) !== null,
      ),
    ).toBe(true);
    expect(
      await f.t.run(
        async (ctx) => (await ctx.storage.get(newStorageId)) !== null,
      ),
    ).toBe(true);
  });

  it("refuses a missing entry before creating an upload row", async () => {
    const f = await setup();
    await expect(
      f.admin.mutation(api.admin.competition.photos.beginUpload, {
        entryId: f.missingEntryId,
      }),
    ).rejects.toThrow("not found");
    expect(
      await f.admin.query(api.admin.competition.photos.listForEntry, {
        entryId: f.missingEntryId,
      }),
    ).toEqual([]);
  });

  it("can still upload, save and remove a current entry's photo", async () => {
    const f = await setup();
    const upload = await f.admin.mutation(
      api.admin.competition.photos.beginUpload,
      { entryId: f.currentEntryId },
    );
    const storageId = await createTestStorageId(f.t);
    expect(
      await f.admin.mutation(api.admin.competition.photos.save, {
        photoId: upload.photoId,
        storageId,
      }),
    ).toBeNull();
    expect(await f.t.run((ctx) => ctx.db.get(upload.photoId))).toMatchObject({
      uploadState: { status: "uploaded", storageId },
    });
    await f.admin.mutation(api.admin.competition.photos.remove, {
      photoId: upload.photoId,
    });
    expect(await f.t.run((ctx) => ctx.db.get(upload.photoId))).toBeNull();
    expect(
      await f.t.run(async (ctx) => (await ctx.storage.get(storageId)) !== null),
    ).toBe(false);
    await f.admin.mutation(api.admin.competition.photos.remove, {
      photoId: upload.photoId,
    });
  });

  it("does not give entrants the admin photo tools", async () => {
    const f = await setup();
    const entrant = signInAsTestUser(f.t, await createTestUser(f.t));
    for (const call of [
      () =>
        entrant.mutation(api.admin.competition.photos.beginUpload, {
          entryId: f.currentEntryId,
        }),
      () =>
        entrant.mutation(api.admin.competition.photos.save, {
          photoId: f.pendingPhotoId,
          storageId: f.storageId,
        }),
      () =>
        entrant.mutation(api.admin.competition.photos.remove, {
          photoId: f.pastPhotoId,
        }),
      () =>
        entrant.mutation(api.admin.competition.photos.reorder, {
          entryId: f.currentEntryId,
          photoIds: [],
        }),
      () =>
        entrant.query(api.admin.competition.photos.listForEntry, {
          entryId: f.currentEntryId,
        }),
    ])
      await expect(call()).rejects.toThrow("permission");
  });
});
