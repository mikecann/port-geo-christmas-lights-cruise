import { describe, expect, it } from "vitest";
import { api } from "../../_generated/api";
import {
  createConvexTest,
  createTestUser,
  ensureTestCompetitions,
  signInAsTestUser,
} from "../common/tests/testingHelpers.vitest";

const houseAddress = {
  address: "1 Synthetic Lane",
  placeId: "same-house",
  lat: -33.633,
  lng: 115.39,
};

describe("address ownership after many abandoned entries", () => {
  it.each(["draft", "rejected"] as const)(
    "finds a holder after 100 older %s rows, in submission and admin checks",
    async (kind) => {
      const t = createConvexTest();
      const holderId = await t.run(async (ctx) => {
        const { current } = await ensureTestCompetitions(ctx);
        for (let i = 0; i < 100; i++) {
          const state =
            kind === "draft"
              ? {
                  kind,
                  houseAddress: {
                    address: houseAddress.address,
                    placeId: houseAddress.placeId,
                  },
                }
              : {
                  kind,
                  submittedAt: Date.now(),
                  rejectedAt: Date.now(),
                  rejectedReason: "Wrong entry",
                  name: "Rejected",
                  houseAddress,
                };
          await ctx.db.insert("entries", {
            competitionId: current._id,
            submittedByUserId: await ctx.db.insert("users", {}),
            state,
            stateTimers: [],
          });
        }
        return ctx.db.insert("entries", {
          competitionId: current._id,
          submittedByUserId: await ctx.db.insert("users", {}),
          state: {
            kind: "approved",
            submittedAt: Date.now(),
            approvedAt: Date.now(),
            entryNumber: 7,
            name: "Existing holder",
            houseAddress,
          },
          stateTimers: [],
        });
      });
      const entrant = signInAsTestUser(t, await createTestUser(t));
      await entrant.mutation(api.my.entries.enter, {});
      await entrant.mutation(api.my.entries.updateDraft, {
        name: "Another entry",
        houseAddress: {
          address: houseAddress.address,
          placeId: houseAddress.placeId,
        },
      });
      const draft = await entrant.query(api.my.entries.find, {});
      if (!draft) throw new Error("Expected draft");
      await expect(entrant.action(api.my.entries.submit, {})).rejects.toThrow(
        "already used",
      );
      expect((await entrant.query(api.my.entries.find, {}))?.state.kind).toBe(
        "draft",
      );

      const admin = signInAsTestUser(
        t,
        await createTestUser(t, { user: { isCompetitionAdmin: true } }),
      );
      const detail = await admin.query(api.admin.competition.entries.get, {
        entryId: draft._id,
      });
      expect(detail?.checks.sameAddress).toContainEqual(
        expect.objectContaining({ _id: holderId, isDraft: false }),
      );
    },
  );
});

describe("address ownership when Google gives the house a new place", () => {
  const holderAddress = {
    address: "4 Sample Cove, Geographe WA 6280, Australia",
    placeId: "old-place",
    lat: -33.633,
    lng: 115.39,
  };
  // The same house typed with different spacing and case, under Google's
  // replacement place
  const samePlaceAgain = {
    address: "  4 sample cove,  Geographe WA 6280, Australia ",
    placeId: "new-place",
  };

  const setup = async () => {
    const t = createConvexTest();
    const ids = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      const approved = (name: string, entryNumber: number) => ({
        kind: "approved" as const,
        submittedAt: Date.now(),
        approvedAt: Date.now(),
        entryNumber,
        name,
        houseAddress: holderAddress,
      });
      const lastYearId = await ctx.db.insert("entries", {
        competitionId: past._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: approved("Last year", 12),
        stateTimers: [],
      });
      const holderId = await ctx.db.insert("entries", {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: approved("Existing holder", 7),
        stateTimers: [],
      });
      const waitingId = await ctx.db.insert("entries", {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "submitted",
          submittedAt: Date.now(),
          name: "Same house again",
          houseAddress: { ...holderAddress, ...samePlaceAgain },
        },
        stateTimers: [],
      });
      const elsewhereId = await ctx.db.insert("entries", {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "submitted",
          submittedAt: Date.now(),
          name: "Down the road",
          houseAddress: {
            ...holderAddress,
            address: "14 Sample Cove, Geographe WA 6280, Australia",
            placeId: "other-place",
          },
        },
        stateTimers: [],
      });
      const turnedDownId = await ctx.db.insert("entries", {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "rejected",
          submittedAt: Date.now(),
          rejectedAt: Date.now(),
          rejectedReason: "Sent in twice",
          name: "Turned down",
          houseAddress: {
            ...holderAddress,
            ...samePlaceAgain,
            placeId: "another-new-place",
          },
        },
        stateTimers: [],
      });
      const retypedId = await ctx.db.insert("entries", {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "submitted",
          submittedAt: Date.now(),
          name: "Typed differently",
          houseAddress: {
            ...holderAddress,
            address: "4 Sample Cv, Geographe",
          },
        },
        stateTimers: [],
      });
      return {
        lastYearId,
        holderId,
        waitingId,
        elsewhereId,
        turnedDownId,
        retypedId,
      };
    });
    const admin = signInAsTestUser(
      t,
      await createTestUser(t, { user: { isCompetitionAdmin: true } }),
    );
    return { t, admin, ...ids };
  };

  it("refuses to send in a draft for the same address", async () => {
    const { t } = await setup();
    const entrant = signInAsTestUser(t, await createTestUser(t));
    await entrant.mutation(api.my.entries.enter, {});
    await entrant.mutation(api.my.entries.updateDraft, {
      name: "Another entry",
      houseAddress: { ...samePlaceAgain, placeId: "newest-place" },
    });
    await expect(entrant.action(api.my.entries.submit, {})).rejects.toThrow(
      "already used",
    );
    expect((await entrant.query(api.my.entries.find, {}))?.state.kind).toBe(
      "draft",
    );
  });

  it("refuses approval and warns the reviewer about the holder", async () => {
    const f = await setup();
    await expect(
      f.admin.mutation(api.admin.competition.entries.approve, {
        entryId: f.waitingId,
      }),
    ).rejects.toThrow("Another entry holds this address");
    const detail = await f.admin.query(api.admin.competition.entries.get, {
      entryId: f.waitingId,
    });
    expect(detail?.checks.sameAddress).toEqual([
      expect.objectContaining({ _id: f.holderId, isDraft: false }),
    ]);
    expect(detail?.checks.lastYearAtAddress).toMatchObject({
      _id: f.lastYearId,
      entryNumber: 12,
    });
    const queue = await f.admin.query(api.admin.competition.entries.list, {
      status: "submitted",
    });
    expect(
      queue.find((card) => card._id === f.waitingId)?.checks.sameAddress,
    ).toEqual([expect.objectContaining({ _id: f.holderId })]);
  });

  it("refuses to send a turned-down entry back for review", async () => {
    const f = await setup();
    await expect(
      f.admin.mutation(api.admin.competition.entries.reopen, {
        entryId: f.turnedDownId,
      }),
    ).rejects.toThrow("Another entry holds this address");
    expect(
      (await f.t.run((ctx) => ctx.db.get(f.turnedDownId)))?.state.kind,
    ).toBe("rejected");
  });

  it("still matches the same place when the address is typed differently", async () => {
    const f = await setup();
    await expect(
      f.admin.mutation(api.admin.competition.entries.approve, {
        entryId: f.retypedId,
      }),
    ).rejects.toThrow("Another entry holds this address");
    const detail = await f.admin.query(api.admin.competition.entries.get, {
      entryId: f.retypedId,
    });
    expect(detail?.checks.sameAddress).toContainEqual(
      expect.objectContaining({ _id: f.holderId }),
    );
  });

  it("leaves a different house on the same street alone", async () => {
    const f = await setup();
    const detail = await f.admin.query(api.admin.competition.entries.get, {
      entryId: f.elsewhereId,
    });
    expect(detail?.checks.sameAddress).toEqual([]);
    expect(detail?.checks.lastYearAtAddress).toBeNull();
    await f.admin.mutation(api.admin.competition.entries.approve, {
      entryId: f.elsewhereId,
    });
    expect(
      (await f.t.run((ctx) => ctx.db.get(f.elsewhereId)))?.state.kind,
    ).toBe("approved");
  });
});
