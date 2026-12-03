import { describe, expect, it } from "vitest";
import { api, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import {
  createConvexTest,
  createTestUser,
  ensureTestCompetitions,
  signInAsTestUser,
} from "../common/tests/testingHelpers.vitest";
import type { ConvexTest } from "../common/tests/testingHelpers.vitest";
import { email } from "../email/model";
import { entries } from "./model";
import {
  ensureValidEntryNumberRange,
  hasFreeNumber,
  isOutsideRange,
  pickEntryNumber,
} from "./numbers";

const houseAddress = (placeId: string) => ({
  address: `${placeId} Keel Retreat`,
  lat: -33.633,
  lng: 115.39,
  placeId,
});

const insertUser = (ctx: MutationCtx) => ctx.db.insert("users", {});

const insertApproved = (
  ctx: MutationCtx,
  args: {
    competitionId: Id<"competitions">;
    userId: Id<"users">;
    entryNumber: number;
    name?: string;
    house?: { address: string; placeId: string };
  },
) =>
  ctx.db.insert("entries", {
    competitionId: args.competitionId,
    submittedByUserId: args.userId,
    state: {
      kind: "approved",
      submittedAt: Date.now(),
      approvedAt: Date.now(),
      entryNumber: args.entryNumber,
      name: args.name ?? `Display ${args.entryNumber}`,
      houseAddress: {
        ...houseAddress(`${args.competitionId}-${args.entryNumber}`),
        ...args.house,
      },
    },
    stateTimers: [],
  });

const insertSubmitted = (
  ctx: MutationCtx,
  args: {
    competitionId: Id<"competitions">;
    userId: Id<"users">;
    house?: { address: string; placeId: string };
  },
) =>
  ctx.db.insert("entries", {
    competitionId: args.competitionId,
    submittedByUserId: args.userId,
    state: {
      kind: "submitted",
      submittedAt: Date.now(),
      name: "This year",
      houseAddress: {
        ...houseAddress(`submitted-${args.userId}`),
        ...args.house,
      },
    },
    stateTimers: [],
  });

const signInAsAdmin = async (t: ConvexTest) =>
  signInAsTestUser(
    t,
    await createTestUser(t, { user: { isCompetitionAdmin: true } }),
  );

// Approving checks the caller is an admin
const approve = async (t: ConvexTest, entryId: Id<"entries">) =>
  (await signInAsAdmin(t)).run((ctx) =>
    entries.mutate(ctx).forEntry(entryId).approve(),
  );

const getEntry = (t: ConvexTest, entryId: Id<"entries">) =>
  t.run((ctx) => entries.query(ctx).forEntry(entryId).get());

// Fills the current competition's numbers in the range, apart from `except`
const fillRange = async (
  ctx: MutationCtx,
  competitionId: Id<"competitions">,
  range: { min: number; max: number },
  except: number[] = [],
) => {
  for (let n = range.min; n <= range.max; n++)
    if (!except.includes(n))
      await insertApproved(ctx, {
        competitionId,
        userId: await insertUser(ctx),
        entryNumber: n,
      });
};

describe("pickEntryNumber", () => {
  it("picks a free number inside the range", () => {
    for (let i = 0; i < 20; i++) {
      const n = pickEntryNumber({ min: 1, max: 5 }, new Set([1, 2, 4]));
      expect([3, 5]).toContain(n);
    }
  });

  it("won't go past 9999, the biggest number the vote page takes", () => {
    expect(pickEntryNumber({ min: 9998, max: 9998 }, new Set([9998]))).toBe(
      9999,
    );
    expect(() =>
      pickEntryNumber({ min: 9999, max: 9999 }, new Set([9999])),
    ).toThrow("No entry number from 9999 to 9999 is free.");
    const allAbove = new Set<number>();
    for (let n = 9990; n <= 9999; n++) allAbove.add(n);
    expect(() => pickEntryNumber({ min: 9990, max: 9995 }, allAbove)).toThrow(
      "No entry number from 9990 to 9999 is free.",
    );
  });

  it("takes back a reserved number before going above a full range", () => {
    // 9 is outside the range, so there's no sign for it either
    expect(
      pickEntryNumber({ min: 1, max: 3 }, new Set([1, 2, 3, 9]), [9, 3, 2]),
    ).toBe(3);
    expect(
      pickEntryNumber({ min: 1, max: 3 }, new Set([1, 2, 3, 9]), [9]),
    ).toBe(4);
    // A free number still comes first
    expect(pickEntryNumber({ min: 1, max: 3 }, new Set([1, 2]), [2])).toBe(3);
  });

  it("knows when every number in the range is taken", () => {
    expect(hasFreeNumber({ min: 1, max: 3 }, new Set([1, 3]))).toBe(true);
    expect(hasFreeNumber({ min: 1, max: 3 }, new Set([1, 2, 3, 4]))).toBe(
      false,
    );
  });

  it("uses the lowest free number above the range once it's full", () => {
    expect(pickEntryNumber({ min: 1, max: 3 }, new Set([1, 2, 3]))).toBe(4);
    expect(pickEntryNumber({ min: 1, max: 3 }, new Set([1, 2, 3, 4, 6]))).toBe(
      5,
    );
  });

  it("flags numbers outside the range", () => {
    expect(isOutsideRange(0, { min: 1, max: 60 })).toBe(true);
    expect(isOutsideRange(1, { min: 1, max: 60 })).toBe(false);
    expect(isOutsideRange(60, { min: 1, max: 60 })).toBe(false);
    expect(isOutsideRange(61, { min: 1, max: 60 })).toBe(true);
  });

  it("rejects ranges that don't make sense", () => {
    expect(() => ensureValidEntryNumberRange({ min: 10, max: 5 })).toThrow(
      "no bigger than",
    );
    expect(() => ensureValidEntryNumberRange({ min: 1.5, max: 5 })).toThrow(
      "whole numbers",
    );
    expect(() => ensureValidEntryNumberRange({ min: -1, max: 5 })).toThrow(
      "whole numbers",
    );
  });
});

describe("new entrant numbers", () => {
  it("are drawn from 1 to 55 by default", async () => {
    const t = createConvexTest();
    const entryIds = await t.run(async (ctx) => {
      const { current } = await ensureTestCompetitions(ctx);
      const ids = [];
      for (let i = 0; i < 10; i++)
        ids.push(
          await insertSubmitted(ctx, {
            competitionId: current._id,
            userId: await insertUser(ctx),
          }),
        );
      return ids;
    });

    const numbers = [];
    for (const entryId of entryIds) numbers.push(await approve(t, entryId));

    expect(new Set(numbers).size).toBe(numbers.length);
    for (const n of numbers) {
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(55);
    }
  });

  it("are drawn from the competition's own range", async () => {
    const t = createConvexTest();
    const entryId = await t.run(async (ctx) => {
      const { current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 7, entryNumberMax: 8 });
      await insertApproved(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
        entryNumber: 7,
      });
      return await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
      });
    });

    expect(await approve(t, entryId)).toBe(8);
  });

  it("only get a number kept for last year's entrant once every printed number is taken", async () => {
    const t = createConvexTest();
    const entryIds = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 3 });
      await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 2,
      });
      await fillRange(ctx, current._id, { min: 1, max: 3 }, [2, 3]);
      const ids = [];
      for (let i = 0; i < 3; i++)
        ids.push(
          await insertSubmitted(ctx, {
            competitionId: current._id,
            userId: await insertUser(ctx),
          }),
        );
      return ids;
    });

    // 3 is free, so 2 stays kept
    expect(await approve(t, entryIds[0])).toBe(3);
    // No more signs can be printed, so 2 is taken back rather than giving out 4
    expect(await approve(t, entryIds[1])).toBe(2);
    // Nothing left to take back
    expect(await approve(t, entryIds[2])).toBe(4);
  });

  it("take back the number of last year's entrant with the fewest photos first", async () => {
    const t = createConvexTest();
    const entryIds = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 5 });
      // [number, photos, uploaded photos, uploads that never finished]
      for (const [entryNumber, photoCount, uploadedCount, unfinishedCount] of [
        [2, 3, 0, 0],
        [3, 0, 1, 0],
        [4, 0, 0, 2],
        [5, 1, 0, 0],
      ]) {
        const lastYearId = await insertApproved(ctx, {
          competitionId: past._id,
          userId: await insertUser(ctx),
          entryNumber,
        });
        for (let i = 1; i <= photoCount; i++)
          await ctx.db.insert("photos", {
            entryId: lastYearId,
            kind: "mock",
            mockPath: `${i}.jpg`,
          });
        for (let i = 0; i < uploadedCount; i++)
          await ctx.db.insert("photos", {
            entryId: lastYearId,
            kind: "convex_stored",
            uploadState: {
              status: "uploaded",
              storageId: await ctx.storage.store(new Blob(["photo"])),
              url: "https://example.com/photo.jpg",
            },
          });
        for (let i = 0; i < unfinishedCount; i++)
          await ctx.db.insert("photos", {
            entryId: lastYearId,
            kind: "convex_stored",
            uploadState: {
              status: "uploading",
              uploadStartedAt: Date.now(),
              uploadUrl: "https://example.com/upload",
            },
          });
      }
      await fillRange(ctx, current._id, { min: 1, max: 5 }, [2, 3, 4, 5]);
      const ids = [];
      for (let i = 0; i < 4; i++)
        ids.push(
          await insertSubmitted(ctx, {
            competitionId: current._id,
            userId: await insertUser(ctx),
          }),
        );
      return ids;
    });

    const numbers = [];
    for (const entryId of entryIds) numbers.push(await approve(t, entryId));
    // No photos first, then the fewest, with the lower number first in a tie
    expect(numbers).toEqual([4, 3, 5, 2]);
  });

  it.each([
    { account: "the same account", sameUser: true, linkedTo: "2025" },
    {
      account: "the same account, before entries were linked",
      sameUser: true,
      linkedTo: undefined,
    },
    {
      account: "another account an admin linked",
      sameUser: false,
      linkedTo: "2025",
    },
    {
      account: "another account an admin linked to an older entry",
      sameUser: false,
      linkedTo: "2024",
    },
  ] as const)(
    "don't take back the number of last year's entrant who's entered again on $account",
    async ({ sameUser, linkedTo }) => {
      const t = createConvexTest();
      const { returningId, newEntrantIds } = await t.run(async (ctx) => {
        const { past, current } = await ensureTestCompetitions(ctx);
        await ctx.db.patch(current._id, {
          entryNumberMin: 1,
          entryNumberMax: 3,
        });
        const lastYearUserId = await insertUser(ctx);
        const lastYearId = await insertApproved(ctx, {
          competitionId: past._id,
          userId: lastYearUserId,
          entryNumber: 2,
        });
        // They had 2 the year before as well
        const olderId = await insertApproved(ctx, {
          competitionId: await ctx.db.insert("competitions", {
            year: 2024,
            entriesOpen: false,
            votingOpen: false,
          }),
          userId: lastYearUserId,
          entryNumber: 2,
        });
        await insertApproved(ctx, {
          competitionId: past._id,
          userId: await insertUser(ctx),
          entryNumber: 3,
        });
        await fillRange(ctx, current._id, { min: 1, max: 3 }, [2, 3]);
        // Sent back for review after a rejection, so it holds no number yet
        const returningId = await insertSubmitted(ctx, {
          competitionId: current._id,
          userId: sameUser ? lastYearUserId : await insertUser(ctx),
        });
        if (linkedTo)
          await ctx.db.patch(returningId, {
            previousEntryId: linkedTo === "2024" ? olderId : lastYearId,
          });
        const newEntrantIds = [];
        for (let i = 0; i < 2; i++)
          newEntrantIds.push(
            await insertSubmitted(ctx, {
              competitionId: current._id,
              userId: await insertUser(ctx),
            }),
          );
        return { returningId, newEntrantIds };
      });

      expect(await approve(t, newEntrantIds[0])).toBe(3);
      // 2 isn't taken back even with nothing else left
      expect(await approve(t, newEntrantIds[1])).toBe(4);
      expect(await approve(t, returningId)).toBe(2);
    },
  );

  const lastYearHouse = {
    address: "4 Sample Cove, Geographe WA 6280, Australia",
    placeId: "sample-cove-4",
  };

  it.each([
    { by: "account", sameUser: true, house: undefined },
    {
      by: "Google place, when the address is written differently",
      sameUser: false,
      house: { ...lastYearHouse, address: "4 Sample Cove, Port Geographe" },
    },
    {
      by: "address, when the house's Google place changed",
      sameUser: false,
      house: {
        address: "4 sample  cove, geographe WA 6280, Australia ",
        placeId: "sample-cove-4-new",
      },
    },
  ])(
    "take back first a number kept for someone who has another one this year, matched by $by",
    async ({ sameUser, house }) => {
      const t = createConvexTest();
      const entryId = await t.run(async (ctx) => {
        const { past, current } = await ensureTestCompetitions(ctx);
        await ctx.db.patch(current._id, {
          entryNumberMin: 1,
          entryNumberMax: 3,
        });
        const lastYearUserId = await insertUser(ctx);
        const movedId = await insertApproved(ctx, {
          competitionId: past._id,
          userId: lastYearUserId,
          entryNumber: 2,
          house: lastYearHouse,
        });
        // They posted a photo and 3 didn't, so 2 would otherwise go second
        await ctx.db.insert("photos", {
          entryId: movedId,
          kind: "mock",
          mockPath: "1.jpg",
        });
        await insertApproved(ctx, {
          competitionId: past._id,
          userId: await insertUser(ctx),
          entryNumber: 3,
        });
        // They're on 1 this year, so nobody's waiting for 2
        await insertApproved(ctx, {
          competitionId: current._id,
          userId: sameUser ? lastYearUserId : await insertUser(ctx),
          entryNumber: 1,
          house,
        });
        return await insertSubmitted(ctx, {
          competitionId: current._id,
          userId: await insertUser(ctx),
        });
      });

      expect(await approve(t, entryId)).toBe(2);
    },
  );

  it("don't match units on different streets as one house", async () => {
    const t = createConvexTest();
    const entryId = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 3 });
      await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 2,
        house: {
          address: "Unit 1, 4 Sample Cove, Geographe WA 6280, Australia",
          placeId: "unit-1-sample-cove-4",
        },
      });
      const withPhotoId = await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 3,
      });
      await ctx.db.insert("photos", {
        entryId: withPhotoId,
        kind: "mock",
        mockPath: "1.jpg",
      });
      await fillRange(ctx, current._id, { min: 1, max: 3 }, [2, 3]);
      // Waiting for review at unit 1 on another street
      await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
        house: {
          address: "Unit 1, 8 Other Street, Geographe WA 6280, Australia",
          placeId: "unit-1-other-street-8",
        },
      });
      return await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
      });
    });

    // Nobody's waiting for 2, and it has no photos
    expect(await approve(t, entryId)).toBe(2);
  });

  it("ignore the address on a draft, which hasn't been checked yet", async () => {
    const t = createConvexTest();
    const entryId = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 3 });
      const withPhotoId = await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 2,
        house: lastYearHouse,
      });
      await ctx.db.insert("photos", {
        entryId: withPhotoId,
        kind: "mock",
        mockPath: "1.jpg",
      });
      await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 3,
      });
      await ctx.db.insert("entries", {
        competitionId: current._id,
        submittedByUserId: await insertUser(ctx),
        state: {
          kind: "draft",
          houseAddress: lastYearHouse,
          name: "Not sent in",
          entryNumber: 1,
        },
        stateTimers: [],
      });
      return await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
      });
    });

    expect(await approve(t, entryId)).toBe(3);
  });

  it("keep a house's number while its entry from a new account waits for review", async () => {
    const t = createConvexTest();
    const entryId = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 3 });
      await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 2,
        house: lastYearHouse,
      });
      const withPhotoId = await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 3,
      });
      await ctx.db.insert("photos", {
        entryId: withPhotoId,
        kind: "mock",
        mockPath: "1.jpg",
      });
      await fillRange(ctx, current._id, { min: 1, max: 3 }, [2, 3]);
      // Not linked to last year's entry, so it has no number yet
      await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
        house: lastYearHouse,
      });
      return await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
      });
    });

    // 2 has no photos, but it waits for its house
    expect(await approve(t, entryId)).toBe(3);
  });

  it("give a house its own number back when its entry from a new account is approved", async () => {
    const t = createConvexTest();
    const entryId = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 3 });
      await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 2,
      });
      const ownId = await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 3,
        house: lastYearHouse,
      });
      await ctx.db.insert("photos", {
        entryId: ownId,
        kind: "mock",
        mockPath: "1.jpg",
      });
      await fillRange(ctx, current._id, { min: 1, max: 3 }, [2, 3]);
      return await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
        house: lastYearHouse,
      });
    });

    // 2 has no photos, but 3 was this house's
    expect(await approve(t, entryId)).toBe(3);
  });

  it("can get an unclaimed reserved number once entries close", async () => {
    const t = createConvexTest();
    const entryId = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, {
        entryNumberMin: 1,
        entryNumberMax: 3,
        entriesOpen: false,
      });
      await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 2,
      });
      await fillRange(ctx, current._id, { min: 1, max: 3 }, [2]);
      return await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
      });
    });

    expect(await approve(t, entryId)).toBe(2);
  });

  it("go above the range when it's full, and admins see it flagged", async () => {
    const t = createConvexTest();
    const entryId = await t.run(async (ctx) => {
      const { current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 3 });
      await fillRange(ctx, current._id, { min: 1, max: 3 });
      return await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
      });
    });

    expect(await approve(t, entryId)).toBe(4);
    const approved = await (
      await signInAsAdmin(t)
    ).query(api.admin.competition.entries.list, { status: "approved" });
    expect(
      approved.map((entry) => [
        entry.state.entryNumber,
        entry.isNumberOutsideRange,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [3, false],
        [4, true],
      ]),
    );
  });

  it("stop at 9999: approving fails rather than give out a number nobody can type", async () => {
    const t = createConvexTest();
    const admin = await signInAsAdmin(t);
    await admin.mutation(
      api.admin.competition.competitions.setEntryNumberRange,
      { min: 9999, max: 9999 },
    );
    const entryId = await t.run(async (ctx) => {
      const { current } = await ensureTestCompetitions(ctx);
      await insertApproved(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
        entryNumber: 9999,
      });
      return await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
      });
    });

    await expect(
      admin.mutation(api.admin.competition.entries.approve, { entryId }),
    ).rejects.toThrow("No entry number from 9999 to 9999 is free.");
    expect((await getEntry(t, entryId)).state).toMatchObject({
      kind: "submitted",
    });
    expect((await getEntry(t, entryId)).state.entryNumber).toBeUndefined();
  });

  it("don't count numbers on rejected entries as taken", async () => {
    const t = createConvexTest();
    const entryId = await t.run(async (ctx) => {
      const { current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 2 });
      await insertApproved(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
        entryNumber: 1,
      });
      await ctx.db.insert("entries", {
        competitionId: current._id,
        submittedByUserId: await insertUser(ctx),
        state: {
          kind: "rejected",
          submittedAt: Date.now(),
          rejectedAt: Date.now(),
          rejectedReason: "Outside the area",
          entryNumber: 2,
          name: "Rejected",
          houseAddress: houseAddress("rejected"),
        },
        stateTimers: [],
      });
      return await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
      });
    });

    expect(await approve(t, entryId)).toBe(2);
  });
});

describe("returning entrants", () => {
  const setUpReturning = async (
    t: ConvexTest,
    options: { entryNumber?: number } = {},
  ) => {
    const user = await createTestUser(t);
    const previousEntryId = await t.run(async (ctx) => {
      const { past } = await ensureTestCompetitions(ctx);
      const id = await insertApproved(ctx, {
        competitionId: past._id,
        userId: user._id,
        entryNumber: options.entryNumber ?? 26,
        name: "Candy Cane Lane",
      });
      await ctx.db.insert("photos", {
        entryId: id,
        kind: "mock",
        mockPath: "1.jpg",
      });
      return id;
    });
    return { user, previousEntryId, asUser: signInAsTestUser(t, user) };
  };

  it("start with last year's name, address and number, but no photos", async () => {
    const t = createConvexTest();
    const { asUser, previousEntryId } = await setUpReturning(t);

    await asUser.mutation(api.my.entries.enter, {});

    const entry = await asUser.query(api.my.entries.find, {});
    expect(entry).toMatchObject({
      previousEntryId,
      state: {
        kind: "draft",
        name: "Candy Cane Lane",
        entryNumber: 26,
        houseAddress: {
          address: expect.stringContaining("Keel Retreat"),
          placeId: expect.any(String),
        },
      },
    });
    expect(await asUser.query(api.my.photos.list, {})).toEqual([]);
  });

  it("keep their number through approval", async () => {
    const t = createConvexTest();
    const { asUser } = await setUpReturning(t);
    await asUser.mutation(api.my.entries.enter, {});
    const entry = await asUser.query(api.my.entries.find, {});
    if (!entry) throw new Error("No entry");
    await t.run(async (ctx) => {
      await ctx.db.patch(entry._id, {
        state: {
          kind: "submitted",
          submittedAt: Date.now(),
          name: "Candy Cane Lane",
          houseAddress: houseAddress("this-year"),
          entryNumber: entry.state.entryNumber,
        },
      });
    });

    await (
      await signInAsAdmin(t)
    ).mutation(api.admin.competition.entries.approve, { entryId: entry._id });

    expect(await getEntry(t, entry._id)).toMatchObject({
      state: { kind: "approved", entryNumber: 26 },
    });
  });

  it("keep their number even when it's outside the range, flagged for admins", async () => {
    const t = createConvexTest();
    const { asUser } = await setUpReturning(t, { entryNumber: 0 });
    await asUser.mutation(api.my.entries.enter, {});
    const entry = await asUser.query(api.my.entries.find, {});
    if (!entry) throw new Error("No entry");
    await t.run((ctx) =>
      ctx.db.patch(entry._id, {
        state: {
          kind: "submitted",
          submittedAt: Date.now(),
          name: "Candy Cane Lane",
          houseAddress: houseAddress("this-year"),
          entryNumber: entry.state.entryNumber,
        },
      }),
    );

    const [listed] = await (
      await signInAsAdmin(t)
    ).query(api.admin.competition.entries.list, { status: "submitted" });
    expect(listed).toMatchObject({
      state: { entryNumber: 0 },
      isNumberOutsideRange: true,
      previous: { year: 2025, entryNumber: 0, name: "Candy Cane Lane" },
    });
  });

  it("don't reserve a number another entry already holds", async () => {
    const t = createConvexTest();
    const { asUser } = await setUpReturning(t);
    await t.run(async (ctx) => {
      const { current } = await ensureTestCompetitions(ctx);
      await insertApproved(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
        entryNumber: 26,
      });
    });

    await asUser.mutation(api.my.entries.enter, {});

    const entry = await asUser.query(api.my.entries.find, {});
    expect(entry?.previousEntryId).toBeDefined();
    expect(entry?.state.entryNumber).toBeUndefined();
  });

  it("get their number back from a year they skipped, if nobody had it last year", async () => {
    const t = createConvexTest();
    const user = await createTestUser(t);
    await t.run(async (ctx) => {
      const older = await ctx.db.insert("competitions", {
        year: 2024,
        entriesOpen: false,
        votingOpen: false,
      });
      await insertApproved(ctx, {
        competitionId: older,
        userId: user._id,
        entryNumber: 17,
      });
    });
    const asUser = signInAsTestUser(t, user);

    await asUser.mutation(api.my.entries.enter, {});

    expect(await asUser.query(api.my.entries.find, {})).toMatchObject({
      state: { entryNumber: 17 },
    });
  });

  it("don't take a skipped year's number from whoever had it last year", async () => {
    const t = createConvexTest();
    const user = await createTestUser(t);
    await t.run(async (ctx) => {
      const { past } = await ensureTestCompetitions(ctx);
      const older = await ctx.db.insert("competitions", {
        year: 2024,
        entriesOpen: false,
        votingOpen: false,
      });
      await insertApproved(ctx, {
        competitionId: older,
        userId: user._id,
        entryNumber: 17,
      });
      await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 17,
      });
    });
    const asUser = signInAsTestUser(t, user);

    await asUser.mutation(api.my.entries.enter, {});

    const entry = await asUser.query(api.my.entries.find, {});
    expect(entry?.previousEntryId).toBeDefined();
    expect(entry?.state.entryNumber).toBeUndefined();
  });

  it("see their previous entry with its photos", async () => {
    const t = createConvexTest();
    const { asUser, previousEntryId } = await setUpReturning(t);

    const beforeEntering = await asUser.query(api.my.entries.findPrevious, {});
    await asUser.mutation(api.my.entries.enter, {});
    const afterEntering = await asUser.query(api.my.entries.findPrevious, {});

    for (const previous of [beforeEntering, afterEntering])
      expect(previous).toMatchObject({
        year: 2025,
        entry: {
          _id: previousEntryId,
          name: "Candy Cane Lane",
          entryNumber: 26,
          address: expect.stringContaining("Keel Retreat"),
        },
        photos: [expect.objectContaining({ mockPath: "1.jpg" })],
      });
  });

  it("isn't shown to first-time entrants", async () => {
    const t = createConvexTest();
    const asUser = signInAsTestUser(t, await createTestUser(t));

    expect(await asUser.query(api.my.entries.findPrevious, {})).toBeNull();
  });
});

describe("entries started before the link existed", () => {
  const setUp = async (t: ConvexTest) =>
    await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      const userId = await insertUser(ctx);
      const previousEntryId = await insertApproved(ctx, {
        competitionId: past._id,
        userId,
        entryNumber: 26,
      });
      const entryId = await insertSubmitted(ctx, {
        competitionId: current._id,
        userId,
      });
      return { previousEntryId, entryId };
    });

  it("still keep the person's number on approval", async () => {
    const t = createConvexTest();
    const { entryId } = await setUp(t);

    expect(await approve(t, entryId)).toBe(26);
  });

  it("get linked and their number reserved by the backfill", async () => {
    const t = createConvexTest();
    const { entryId, previousEntryId } = await setUp(t);

    const result = await t.mutation(
      internal.internal.entries.linkReturningEntrants,
      {},
    );

    expect(result).toEqual({ linkedCount: 1 });
    expect(await getEntry(t, entryId)).toMatchObject({
      previousEntryId,
      state: { entryNumber: 26 },
    });
  });
});

describe("admin number tools", () => {
  it("can give out a number again after ten rejections, and its sign still finds the approved entry", async () => {
    const t = createConvexTest();
    const admin = await signInAsAdmin(t);
    const submit = () =>
      t.run(async (ctx) => {
        const { current } = await ensureTestCompetitions(ctx);
        return await insertSubmitted(ctx, {
          competitionId: current._id,
          userId: await insertUser(ctx),
        });
      });
    const setNine = (entryId: Id<"entries">) =>
      admin.mutation(api.admin.competition.entries.setEntryNumber, {
        entryId,
        entryNumber: 9,
      });
    for (let i = 0; i < 10; i++) {
      const entryId = await submit();
      await setNine(entryId);
      await admin.mutation(api.admin.competition.entries.reject, {
        entryId,
        rejectedReason: "Not in Port Geographe",
      });
    }
    const entryId = await submit();
    await setNine(entryId);
    await admin.mutation(api.admin.competition.entries.approve, { entryId });

    expect(
      (
        await t.query(api.public.entries.findByNumberWithPhotos, {
          entryNumber: 9,
        })
      )?.entry._id,
    ).toBe(entryId);
    // And nobody else can be given it now
    const another = await submit();
    await expect(setNine(another)).rejects.toThrow("already used");
  });

  it("override an entry's number, keeping numbers unique", async () => {
    const t = createConvexTest();
    const { entryId, otherEntryId } = await t.run(async (ctx) => {
      const { current } = await ensureTestCompetitions(ctx);
      return {
        entryId: await insertSubmitted(ctx, {
          competitionId: current._id,
          userId: await insertUser(ctx),
        }),
        otherEntryId: await insertApproved(ctx, {
          competitionId: current._id,
          userId: await insertUser(ctx),
          entryNumber: 5,
        }),
      };
    });
    const admin = await signInAsAdmin(t);

    await expect(
      admin.mutation(api.admin.competition.entries.setEntryNumber, {
        entryId,
        entryNumber: 5,
      }),
    ).rejects.toThrow("already used");
    await admin.mutation(api.admin.competition.entries.setEntryNumber, {
      entryId,
      entryNumber: 61,
    });
    await admin.mutation(api.admin.competition.entries.setEntryNumber, {
      entryId: otherEntryId,
      entryNumber: 5,
    });

    expect((await getEntry(t, entryId)).state.entryNumber).toBe(61);
    expect(await approve(t, entryId)).toBe(61);
  });

  it("can't change entries from past competitions", async () => {
    const t = createConvexTest();
    const pastEntryId = await t.run(async (ctx) => {
      const { past } = await ensureTestCompetitions(ctx);
      return await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 3,
      });
    });

    await expect(
      (await signInAsAdmin(t)).mutation(
        api.admin.competition.entries.setEntryNumber,
        { entryId: pastEntryId, entryNumber: 4 },
      ),
    ).rejects.toThrow("kept as history");
  });

  it("aren't available to entrants", async () => {
    const t = createConvexTest();
    const user = await createTestUser(t);
    const entryId = await t.run(async (ctx) =>
      insertSubmitted(ctx, {
        competitionId: (await ensureTestCompetitions(ctx)).current._id,
        userId: user._id,
      }),
    );
    const asUser = signInAsTestUser(t, user);

    await expect(
      asUser.mutation(api.admin.competition.entries.setEntryNumber, {
        entryId,
        entryNumber: 1,
      }),
    ).rejects.toThrow("permission");
    await expect(
      asUser.mutation(api.admin.competition.competitions.setEntryNumberRange, {
        min: 1,
        max: 2,
      }),
    ).rejects.toThrow("permission");
  });

  it("link an entry to a previous one, which gives it that number", async () => {
    const t = createConvexTest();
    const { entryId, previousEntryId } = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      return {
        previousEntryId: await insertApproved(ctx, {
          competitionId: past._id,
          userId: await insertUser(ctx),
          entryNumber: 26,
        }),
        entryId: await insertSubmitted(ctx, {
          competitionId: current._id,
          userId: await insertUser(ctx),
        }),
      };
    });
    const admin = await signInAsAdmin(t);

    const linkable = await admin.query(
      api.admin.competition.entries.listLinkablePreviousEntries,
      {},
    );
    expect(linkable).toEqual([
      expect.objectContaining({
        _id: previousEntryId,
        year: 2025,
        entryNumber: 26,
      }),
    ]);

    await admin.mutation(api.admin.competition.entries.linkPreviousEntry, {
      entryId,
      previousEntryId,
    });

    expect(await getEntry(t, entryId)).toMatchObject({
      previousEntryId,
      state: { entryNumber: 26 },
    });
    expect(
      await admin.query(api.admin.competition.entries.get, { entryId }),
    ).toMatchObject({ previous: { _id: previousEntryId, entryNumber: 26 } });
    expect(await approve(t, entryId)).toBe(26);
  });

  it("won't link to an entry that wasn't approved in an earlier year, or whose number is taken", async () => {
    const t = createConvexTest();
    const ids = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      const sameYearId = await insertApproved(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
        entryNumber: 9,
      });
      const pastId = await insertApproved(ctx, {
        competitionId: past._id,
        userId: await insertUser(ctx),
        entryNumber: 9,
      });
      const rejectedId = await ctx.db.insert("entries", {
        competitionId: past._id,
        submittedByUserId: await insertUser(ctx),
        state: {
          kind: "rejected",
          submittedAt: Date.now(),
          rejectedAt: Date.now(),
          rejectedReason: "Outside the area",
          name: "Rejected",
          houseAddress: houseAddress("past-rejected"),
        },
        stateTimers: [],
      });
      const entryId = await insertSubmitted(ctx, {
        competitionId: current._id,
        userId: await insertUser(ctx),
      });
      return { sameYearId, pastId, rejectedId, entryId };
    });
    const admin = await signInAsAdmin(t);
    const link = (previousEntryId: Id<"entries">) =>
      admin.mutation(api.admin.competition.entries.linkPreviousEntry, {
        entryId: ids.entryId,
        previousEntryId,
      });

    await expect(link(ids.sameYearId)).rejects.toThrow("earlier year");
    await expect(link(ids.rejectedId)).rejects.toThrow("earlier year");
    await expect(link(ids.pastId)).rejects.toThrow("already used");
    expect((await getEntry(t, ids.entryId)).previousEntryId).toBeUndefined();
  });

  it("set the competition's number range", async () => {
    const t = createConvexTest();
    const admin = await signInAsAdmin(t);

    expect(
      await admin.query(api.admin.competition.competitions.getEntryNumberRange),
    ).toEqual({ min: 1, max: 55 });
    await admin.mutation(
      api.admin.competition.competitions.setEntryNumberRange,
      { min: 0, max: 80 },
    );
    expect(
      await admin.query(api.admin.competition.competitions.getEntryNumberRange),
    ).toEqual({ min: 0, max: 80 });
    await expect(
      admin.mutation(api.admin.competition.competitions.setEntryNumberRange, {
        min: 50,
        max: 40,
      }),
    ).rejects.toThrow("no bigger than");
  });
});

describe("admin new entry email", () => {
  it("shows a returning entrant's reserved number", () => {
    const draft = (entryNumber?: number) =>
      ({
        state: {
          kind: "draft",
          name: "Candy Cane Lane",
          houseAddress: { address: "1 Keel Retreat", placeId: "pid" },
          entryNumber,
        },
      }) as Doc<"entries">;

    expect(email.newEntryNotificationHtml({ entry: draft(26) })).toContain(
      "Reserved entry number:</strong> 26",
    );
    expect(
      email.newEntryNotificationHtml({ entry: draft(undefined) }),
    ).not.toContain("Reserved entry number");
  });
});
