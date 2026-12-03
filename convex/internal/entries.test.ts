import { describe, expect, it } from "vitest";
import { asInternal } from "@convex-dev/state-machines/test";
import {
  createConvexTest,
  ensureTestCompetitions,
} from "../features/common/tests/testingHelpers.vitest";
import { internal } from "../_generated/api";
import { entry, machines } from "../machines";

describe("repairCurrentReturningEntryNumbers", () => {
  it("retries a repair after another returning entry frees its number", async () => {
    const t = createConvexTest();

    const { firstEntryId, secondEntryId } = await t.run(async (ctx) => {
      const { past: previousCompetition, current: currentCompetition } =
        await ensureTestCompetitions(ctx);
      const firstUserId = await ctx.db.insert("users", { name: "First" });
      const secondUserId = await ctx.db.insert("users", { name: "Second" });
      const approvedState = {
        kind: "approved" as const,
        submittedAt: Date.now() - 2,
        approvedAt: Date.now() - 1,
        houseAddress: {
          address: "Test Parade",
          lat: 0,
          lng: 0,
          placeId: "test-place",
        },
      };

      await ctx.db.insert("entries", {
        competitionId: previousCompetition._id,
        submittedByUserId: firstUserId,
        state: { ...approvedState, entryNumber: 2, name: "First previous" },
        stateTimers: [],
      });
      await ctx.db.insert("entries", {
        competitionId: previousCompetition._id,
        submittedByUserId: secondUserId,
        state: {
          ...approvedState,
          entryNumber: 3,
          name: "Second previous",
          houseAddress: {
            ...approvedState.houseAddress,
            placeId: "previous-2",
          },
        },
        stateTimers: [],
      });
      const firstEntryId = await ctx.db.insert("entries", {
        competitionId: currentCompetition._id,
        submittedByUserId: firstUserId,
        state: {
          ...approvedState,
          entryNumber: 1,
          name: "First current",
          houseAddress: { ...approvedState.houseAddress, placeId: "current-1" },
        },
        stateTimers: [],
      });
      const secondEntryId = await ctx.db.insert("entries", {
        competitionId: currentCompetition._id,
        submittedByUserId: secondUserId,
        state: {
          ...approvedState,
          entryNumber: 2,
          name: "Second current",
          houseAddress: { ...approvedState.houseAddress, placeId: "current-2" },
        },
        stateTimers: [],
      });

      return { firstEntryId, secondEntryId };
    });

    expect(
      await t.mutation(
        internal.internal.entries.repairCurrentReturningEntryNumbers,
        {},
      ),
    ).toEqual({
      repairedCount: 2,
      conflictCount: 0,
    });
    await t.run(async (ctx) => {
      expect(await ctx.db.get(firstEntryId)).toMatchObject({
        state: { entryNumber: 2 },
      });
      expect(await ctx.db.get(secondEntryId)).toMatchObject({
        state: { entryNumber: 3 },
      });
    });
  });
});

describe("repairCurrentReturningEntryNumbers and numbers held by entries that aren't approved", () => {
  const houseAddress = (placeId: string) => ({
    address: `${placeId} Keel Retreat`,
    lat: -33.633,
    lng: 115.39,
    placeId,
  });

  it.each([
    {
      holder: "a withdrawn entry, whose sign is out there",
      state: {
        kind: "rejected" as const,
        submittedAt: Date.now(),
        rejectedAt: Date.now(),
        rejectedReason: "The display has been taken down",
        approvedAt: Date.now(),
      },
    },
    {
      holder: "an entry waiting for review",
      state: { kind: "submitted" as const, submittedAt: Date.now() },
    },
  ])(
    "won't move a returning entrant onto a number held by $holder",
    async ({ state }) => {
      const t = createConvexTest();
      const { holderId, returningId } = await t.run(async (ctx) => {
        const { past, current } = await ensureTestCompetitions(ctx);
        const returningUserId = await ctx.db.insert("users", {});
        // They had 7 last year, but this year 7 went to another house first
        await ctx.db.insert("entries", {
          competitionId: past._id,
          submittedByUserId: returningUserId,
          state: {
            kind: "approved",
            submittedAt: Date.now(),
            approvedAt: Date.now(),
            entryNumber: 7,
            name: "Last year",
            houseAddress: houseAddress("returning"),
          },
          stateTimers: [],
        });
        const holderId = await ctx.db.insert("entries", {
          competitionId: current._id,
          submittedByUserId: await ctx.db.insert("users", {}),
          state: {
            ...state,
            entryNumber: 7,
            name: "Seven",
            houseAddress: houseAddress("holder"),
          },
          stateTimers: [],
        });
        const returningId = await ctx.db.insert("entries", {
          competitionId: current._id,
          submittedByUserId: returningUserId,
          state: {
            kind: "approved",
            submittedAt: Date.now(),
            approvedAt: Date.now(),
            entryNumber: 8,
            name: "This year",
            houseAddress: houseAddress("returning"),
          },
          stateTimers: [],
        });
        return { holderId, returningId };
      });

      expect(
        await t.mutation(
          internal.internal.entries.repairCurrentReturningEntryNumbers,
          {},
        ),
      ).toEqual({ repairedCount: 0, conflictCount: 1 });
      await t.run(async (ctx) => {
        expect((await ctx.db.get(returningId))?.state.entryNumber).toBe(8);
        expect((await ctx.db.get(holderId))?.state.entryNumber).toBe(7);
      });

      // The machine won't take it either
      const result = await t.run(async (ctx) =>
        entry.send(await asInternal(machines, ctx), returningId, {
          type: "RENUMBER",
          entryNumber: 7,
        }),
      );
      expect(result).toMatchObject({
        status: "rejected",
        code: "GUARD_BLOCKED",
      });
    },
  );

  it("counts a conflict when two entries already share the number, rather than failing the whole job", async () => {
    const t = createConvexTest();
    const { firstSevenId, secondSevenId, eightId } = await t.run(
      async (ctx) => {
        const { past, current } = await ensureTestCompetitions(ctx);
        const approved = (entryNumber: number, placeId: string) => ({
          kind: "approved" as const,
          submittedAt: Date.now(),
          approvedAt: Date.now(),
          entryNumber,
          name: placeId,
          houseAddress: houseAddress(placeId),
        });
        const secondSevenUserId = await ctx.db.insert("users", {});
        const eightUserId = await ctx.db.insert("users", {});
        await ctx.db.insert("entries", {
          competitionId: past._id,
          submittedByUserId: secondSevenUserId,
          state: approved(9, "second-seven-last-year"),
          stateTimers: [],
        });
        await ctx.db.insert("entries", {
          competitionId: past._id,
          submittedByUserId: eightUserId,
          state: approved(7, "eight-last-year"),
          stateTimers: [],
        });
        // Old data from before numbers were checked: two entries on 7
        const firstSevenId = await ctx.db.insert("entries", {
          competitionId: current._id,
          submittedByUserId: await ctx.db.insert("users", {}),
          state: approved(7, "first-seven"),
          stateTimers: [],
        });
        const secondSevenId = await ctx.db.insert("entries", {
          competitionId: current._id,
          submittedByUserId: secondSevenUserId,
          state: approved(7, "second-seven"),
          stateTimers: [],
        });
        const eightId = await ctx.db.insert("entries", {
          competitionId: current._id,
          submittedByUserId: eightUserId,
          state: approved(8, "eight"),
          stateTimers: [],
        });
        return { firstSevenId, secondSevenId, eightId };
      },
    );

    expect(
      await t.mutation(
        internal.internal.entries.repairCurrentReturningEntryNumbers,
        {},
      ),
    ).toEqual({ repairedCount: 1, conflictCount: 1 });
    await t.run(async (ctx) => {
      expect((await ctx.db.get(secondSevenId))?.state.entryNumber).toBe(9);
      expect((await ctx.db.get(firstSevenId))?.state.entryNumber).toBe(7);
      expect((await ctx.db.get(eightId))?.state.entryNumber).toBe(8);
    });
  });
});
