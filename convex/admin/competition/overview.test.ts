import { describe, expect, it } from "vitest";
import { api, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import {
  createConvexTest,
  createTestUser,
  ensureTestCompetitions,
  insertTestVote,
  signInAsTestUser,
} from "../../features/common/tests/testingHelpers.vitest";
import type { ConvexTest } from "../../features/common/tests/testingHelpers.vitest";
import { competitions } from "../../features/competitions/model";
import { entries } from "../../features/entries/model";
import { ensure } from "../../../shared/ensure";
import { describeNumbers } from "../../features/entries/numbers";
import type { EntryState, EntryStateKind } from "../../features/entries/schema";

const houseAddress = (placeId: string) => ({
  address: `${placeId} Keel Retreat`,
  lat: -33.633,
  lng: 115.39,
  placeId,
});

const insertEntry = (
  ctx: MutationCtx,
  entry: {
    competitionId: Id<"competitions">;
    submittedByUserId: Id<"users">;
    previousEntryId?: Id<"entries">;
    state: Partial<EntryState> & { kind: EntryStateKind };
  },
) =>
  ctx.db.insert("entries", {
    ...entry,
    state: {
      submittedAt: Date.now(),
      name: "Twinkle Town",
      houseAddress: houseAddress("pid"),
      ...entry.state,
    } as EntryState,
    stateTimers: [],
  });

const asAdmin = async (t: ConvexTest, user: Partial<Doc<"users">> = {}) => {
  const admin = await createTestUser(t, {
    user: { isCompetitionAdmin: true, ...user },
  });
  return { admin, asAdmin: signInAsTestUser(t, admin) };
};

const getCompetition = (t: ConvexTest) =>
  t.run(async (ctx) => await competitions.query(ctx).current());

describe("admin overview", () => {
  it("counts entries by status and votes for each ranking", async () => {
    const t = createConvexTest();
    const { asAdmin: admin } = await asAdmin(t);
    await t.run(async (ctx) => {
      const { current } = await ensureTestCompetitions(ctx);
      const user = () => ctx.db.insert("users", {});
      const approvedId = await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: await user(),
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 1,
        },
      });
      await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: await user(),
        state: {
          kind: "submitted",
          houseAddress: houseAddress("b"),
        },
      });
      await ctx.db.insert("entries", {
        competitionId: current._id,
        submittedByUserId: await user(),
        state: { kind: "draft" },
        stateTimers: [],
      });
      const ballots = [
        { category: "best_display", inPerson: true },
        { category: "best_display", inPerson: false },
        { category: "best_display", inPerson: false },
        { category: "most_jolly", inPerson: true },
      ] as const;
      for (const { category, inPerson } of ballots)
        await insertTestVote(ctx, {
          competitionId: current._id,
          entryId: approvedId,
          votingUserId: await user(),
          category,
          inPerson,
          sawInPerson: inPerson,
          locationCheck: "ok",
          castAt: Date.now(),
        });
    });

    expect(
      await admin.query(api.admin.competition.competitions.overview, {}),
    ).toMatchObject({
      year: 2026,
      entriesOpen: true,
      votingOpen: false,
      entries: {
        totalSubmittedEntries: 1,
        totalApprovedEntries: 1,
        totalRejectedEntries: 0,
        totalUnsentEntries: 1,
      },
      votes: { inPerson: 1, online: 2, mostJolly: 1 },
    });
  });

  it("opens and closes entries and voting", async () => {
    const t = createConvexTest();
    const { asAdmin: admin } = await asAdmin(t);

    await admin.mutation(api.admin.competition.competitions.setEntriesOpen, {
      open: false,
    });
    await admin.mutation(api.admin.competition.competitions.setVotingOpen, {
      open: true,
    });

    expect(await getCompetition(t)).toMatchObject({
      entriesOpen: false,
      votingOpen: true,
    });
  });

  it("won't let people who aren't admins open voting", async () => {
    const t = createConvexTest();
    const user = await createTestUser(t);

    await expect(
      signInAsTestUser(t, user).mutation(
        api.admin.competition.competitions.setVotingOpen,
        { open: true },
      ),
    ).rejects.toThrow("permission");
    expect((await getCompetition(t)).votingOpen).toBe(false);
  });
});

describe("admin entry review", () => {
  it("flags another entry at the same address and a returning entrant's lost number", async () => {
    const t = createConvexTest();
    const { asAdmin: admin } = await asAdmin(t);
    const { entryId, holderId, sameAddressId } = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      const entrantId = await ctx.db.insert("users", {});
      const previousId = await insertEntry(ctx, {
        competitionId: past._id,
        submittedByUserId: entrantId,
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 7,
        },
      });
      const holderId = await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 7,
          name: "Number Seven",
          houseAddress: houseAddress("other"),
        },
      });
      const sameAddressId = await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "submitted",
          name: "Next Door",
          houseAddress: houseAddress("shared"),
        },
      });
      const entryId = await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: entrantId,
        previousEntryId: previousId,
        state: {
          kind: "submitted",
          houseAddress: houseAddress("shared"),
        },
      });
      return { entryId, holderId, sameAddressId };
    });

    const queue = await admin.query(api.admin.competition.entries.list, {
      status: "submitted",
    });
    expect(queue.find((entry) => entry._id === entryId)?.checks).toEqual({
      isWithinBoundary: true,
      location: { lat: -33.633, lng: 115.39 },
      sameAddress: [{ _id: sameAddressId, name: "Next Door", isDraft: false }],
      // Their own entry from last year is the "Returning" line, not this
      lastYearAtAddress: null,
      previousNumberHeldBy: { _id: holderId, name: "Number Seven" },
    });
  });

  it.each([
    { holder: "an approved entry", withdrawn: false },
    { holder: "a withdrawn entry", withdrawn: true },
  ])(
    "finds $holder holding a returning entrant's number past rejected uses of it",
    async ({ withdrawn }) => {
      const t = createConvexTest();
      const { asAdmin: admin } = await asAdmin(t);
      const { entryId, holderId } = await t.run(async (ctx) => {
        const { past, current } = await ensureTestCompetitions(ctx);
        const entrantId = await ctx.db.insert("users", {});
        const previousId = await insertEntry(ctx, {
          competitionId: past._id,
          submittedByUserId: entrantId,
          state: { kind: "approved", approvedAt: Date.now(), entryNumber: 9 },
        });
        for (let i = 0; i < 10; i++)
          await insertEntry(ctx, {
            competitionId: current._id,
            submittedByUserId: await ctx.db.insert("users", {}),
            state: {
              kind: "rejected",
              rejectedAt: Date.now(),
              rejectedReason: "Not in Port Geographe",
              entryNumber: 9,
              houseAddress: houseAddress(`rejected-${i}`),
            },
          });
        const holderId = await insertEntry(ctx, {
          competitionId: current._id,
          submittedByUserId: await ctx.db.insert("users", {}),
          state: {
            ...(withdrawn
              ? {
                  kind: "rejected" as const,
                  rejectedAt: Date.now(),
                  rejectedReason: "The display has been taken down",
                }
              : { kind: "approved" as const }),
            approvedAt: Date.now(),
            entryNumber: 9,
            name: "Number Nine",
            houseAddress: houseAddress("holder"),
          },
        });
        const entryId = await insertEntry(ctx, {
          competitionId: current._id,
          submittedByUserId: entrantId,
          previousEntryId: previousId,
          state: { kind: "submitted", houseAddress: houseAddress("returning") },
        });
        return { entryId, holderId };
      });

      const queue = await admin.query(api.admin.competition.entries.list, {
        status: "submitted",
      });
      expect(
        queue.find((entry) => entry._id === entryId)?.checks
          .previousNumberHeldBy,
      ).toEqual({ _id: holderId, name: "Number Nine" });
    },
  );

  it("flags a house that entered last year from another account, and a draft at the address", async () => {
    const t = createConvexTest();
    const { asAdmin: admin } = await asAdmin(t);
    const { entryId, lastYearId, draftId } = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      const partnerId = await ctx.db.insert("users", { name: "Pat" });
      const lastYearId = await insertEntry(ctx, {
        competitionId: past._id,
        submittedByUserId: partnerId,
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 28,
          name: "Jingle Bell Dock",
          houseAddress: houseAddress("shared"),
        },
      });
      // The partner has started this year's entry but not sent it
      const draftId = await ctx.db.insert("entries", {
        competitionId: current._id,
        submittedByUserId: partnerId,
        previousEntryId: lastYearId,
        state: {
          kind: "draft",
          name: "Whoville",
          entryNumber: 28,
          // Drafts aren't geocoded yet
          houseAddress: { address: "shared Keel Retreat", placeId: "shared" },
        },
        stateTimers: [],
      });
      const entryId = await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "submitted",
          name: "Whoville",
          houseAddress: houseAddress("shared"),
        },
      });
      return { entryId, lastYearId, draftId };
    });

    const queue = await admin.query(api.admin.competition.entries.list, {
      status: "submitted",
    });
    const card = queue.find((entry) => entry._id === entryId);
    expect(card?.previous).toBeNull();
    expect(card?.checks).toMatchObject({
      sameAddress: [{ _id: draftId, name: "Whoville", isDraft: true }],
      lastYearAtAddress: {
        _id: lastYearId,
        entryNumber: 28,
        name: "Jingle Bell Dock",
        submitterName: "Pat",
      },
    });
  });

  it("lists every entry this year, drafts included", async () => {
    const t = createConvexTest();
    const { asAdmin: admin } = await asAdmin(t);
    await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.insert("entries", {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", { name: "Holly" }),
        state: { kind: "draft", name: "Half Done" },
        stateTimers: [],
      });
      await insertEntry(ctx, {
        competitionId: past._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 3,
        },
      });
    });

    expect(
      await admin.query(api.admin.competition.entries.listAll, {}),
    ).toEqual([
      expect.objectContaining({
        status: "draft",
        name: "Half Done",
        submitterName: "Holly",
        previous: null,
      }),
    ]);
  });

  it("shows the person's entries from earlier years on the entry", async () => {
    const t = createConvexTest();
    const { asAdmin: admin } = await asAdmin(t);
    const entryId = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      const entrantId = await ctx.db.insert("users", { email: "e@x.com" });
      await insertEntry(ctx, {
        competitionId: past._id,
        submittedByUserId: entrantId,
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 12,
          name: "Last Year",
        },
      });
      return await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: entrantId,
        state: {
          kind: "submitted",
        },
      });
    });

    expect(
      await admin.query(api.admin.competition.entries.get, { entryId }),
    ).toMatchObject({
      year: 2026,
      isCurrent: true,
      submitter: { email: "e@x.com" },
      previous: { year: 2025, entryNumber: 12, name: "Last Year" },
      earlierEntries: [
        { year: 2025, name: "Last Year", status: "approved", entryNumber: 12 },
      ],
    });
  });

  it("sends a rejected entry back for review without its old number", async () => {
    const t = createConvexTest();
    const { asAdmin: admin } = await asAdmin(t);
    const { rejectedId, approvedId } = await t.run(async (ctx) => {
      const { current } = await ensureTestCompetitions(ctx);
      const rejectedId = await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "rejected",
          rejectedAt: Date.now(),
          rejectedReason: "Photos don't show the lights",
          entryNumber: 5,
        },
      });
      const approvedId = await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 6,
          houseAddress: houseAddress("b"),
        },
      });
      return { rejectedId, approvedId };
    });

    await admin.mutation(api.admin.competition.entries.reopen, {
      entryId: rejectedId,
    });
    const reopened = await t.run((ctx) => ctx.db.get(rejectedId));
    expect(reopened).toMatchObject({
      state: { kind: "submitted", name: "Twinkle Town" },
    });
    expect(reopened).not.toHaveProperty("state.rejectedReason");
    expect(reopened).not.toHaveProperty("state.entryNumber");

    await expect(
      admin.mutation(api.admin.competition.entries.reopen, {
        entryId: approvedId,
      }),
    ).rejects.toThrow("Only rejected entries");
  });
});

describe("admin numbers", () => {
  it("shows used, kept and free numbers, and flags ones without a sign", async () => {
    const t = createConvexTest();
    const { asAdmin: admin } = await asAdmin(t);
    const { heldId } = await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 3 });
      await insertEntry(ctx, {
        competitionId: past._id,
        submittedByUserId: await ctx.db.insert("users", {
          email: "back@x.com",
        }),
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 2,
          name: "Coming Back",
          houseAddress: houseAddress("coming-back"),
        },
      });
      const heldId = await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 40,
          name: "Old Number",
        },
      });
      return { heldId };
    });

    const { numbers } = await admin.query(api.admin.competition.numbers.list);
    expect(numbers).toEqual([
      { entryNumber: 1, isOutsideRange: false },
      {
        entryNumber: 2,
        isOutsideRange: false,
        reservedFor: {
          name: "Coming Back",
          year: 2025,
          email: "back@x.com",
          takeBack: { position: 1, hasAnother: false, photoCount: 0 },
        },
      },
      { entryNumber: 3, isOutsideRange: false },
      {
        entryNumber: 40,
        isOutsideRange: true,
        holder: {
          entryId: heldId,
          name: "Old Number",
          status: "approved",
          isSignTaken: false,
        },
      },
    ]);

    await admin.mutation(api.admin.competition.competitions.setEntriesOpen, {
      open: false,
    });
    const closed = await admin.query(api.admin.competition.numbers.list);
    expect(closed.numbers[1]).toEqual({
      entryNumber: 2,
      isOutsideRange: false,
    });
  });

  it("frees a kept number once it's released", async () => {
    const t = createConvexTest();
    const { asAdmin: admin } = await asAdmin(t);
    await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 2 });
      for (const entryNumber of [1, 2])
        await insertEntry(ctx, {
          competitionId: past._id,
          submittedByUserId: await ctx.db.insert("users", {}),
          state: {
            kind: "approved",
            approvedAt: Date.now(),
            entryNumber,
            houseAddress: houseAddress(`house-${entryNumber}`),
          },
        });
    });

    await expect(
      t.mutation(internal.internal.competitions.releaseKeptNumbers, {
        entryNumbers: [3],
      }),
    ).rejects.toThrow("Not kept for anyone from last year: 3");
    await t.mutation(internal.internal.competitions.releaseKeptNumbers, {
      entryNumbers: [2],
    });

    const { numbers } = await admin.query(api.admin.competition.numbers.list);
    expect(numbers[1]).toEqual({ entryNumber: 2, isOutsideRange: false });
    expect(numbers[0].reservedFor).toBeDefined();
    // The released number is free, so a new entrant gets it rather than
    // taking back the one still kept
    const next = await t.run(async (ctx) =>
      entries.query(ctx).getNextAvailableEntryNumber(),
    );
    expect(next).toBe(2);

    // If they change their mind and enter while it's still free, it's theirs
    const keepable = await t.run(async (ctx) => {
      const competition = await competitions.query(ctx).current();
      const [previous] = await competitions
        .query(ctx)
        .listBeforeYear(competition.year, 1);
      const lastYear = await entries.query(ctx).listApproved(previous._id);
      const theirs = ensure(
        lastYear.find((e) => e.state.entryNumber === 2),
        "last year's #2",
      );
      return entries.query(ctx).findKeepableNumber(competition._id, theirs);
    });
    expect(keepable).toBe(2);
  });

  it("shows which kept numbers new entrants take back first, and why", async () => {
    const t = createConvexTest();
    const { asAdmin: admin } = await asAdmin(t);
    await t.run(async (ctx) => {
      const { past, current } = await ensureTestCompetitions(ctx);
      await ctx.db.patch(current._id, { entryNumberMin: 1, entryNumberMax: 3 });
      const movedUserId = await ctx.db.insert("users", {});
      const movedId = await insertEntry(ctx, {
        competitionId: past._id,
        submittedByUserId: movedUserId,
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 2,
          name: "Moved",
          houseAddress: houseAddress("moved-last-year"),
        },
      });
      await ctx.db.insert("photos", {
        entryId: movedId,
        kind: "mock",
        mockPath: "1.jpg",
      });
      await insertEntry(ctx, {
        competitionId: past._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 3,
          name: "No Photos",
          houseAddress: houseAddress("no-photos"),
        },
      });
      // Outside this year's signs, so never taken back even though its house
      // has 1 this year and it has no photos
      await insertEntry(ctx, {
        competitionId: past._id,
        submittedByUserId: await ctx.db.insert("users", {}),
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 4,
          name: "Outside",
          houseAddress: houseAddress("moved-this-year"),
        },
      });
      // On 1 this year, so their old 2 goes first
      await insertEntry(ctx, {
        competitionId: current._id,
        submittedByUserId: movedUserId,
        state: {
          kind: "approved",
          approvedAt: Date.now(),
          entryNumber: 1,
          name: "Moved",
          houseAddress: houseAddress("moved-this-year"),
        },
      });
    });

    const board = await admin.query(api.admin.competition.numbers.list);
    expect(board.isFull).toBe(true);
    expect(
      board.numbers.map((row) => [
        row.entryNumber,
        row.reservedFor?.takeBack ?? null,
      ]),
    ).toEqual([
      [1, null],
      [2, { position: 1, hasAnother: true, photoCount: 1 }],
      [3, { position: 2, hasAnother: false, photoCount: 0 }],
      [4, null],
    ]);
  });

  it("puts a number used this year ahead of last year's reservation", () => {
    expect(
      describeNumbers({
        range: { min: 1, max: 1 },
        holders: new Map([[1, "this year"]]),
        reserved: new Map([[1, "last year"]]),
      }),
    ).toEqual([{ entryNumber: 1, holder: "this year", isOutsideRange: false }]);
  });
});

describe("admin people", () => {
  it("lets competition admins add other admins but not remove themselves", async () => {
    const t = createConvexTest();
    const { admin, asAdmin: asZaran } = await asAdmin(t, {
      name: "Zaran",
      email: "zoliver@aigleroyal.com.au",
    });
    const tracy = await createTestUser(t, {
      user: { name: "Tracy", email: "tjulian@aigleroyal.com.au" },
    });

    await asZaran.mutation(api.admin.competition.users.setCompetitionAdmin, {
      userId: tracy._id,
      enabled: true,
    });
    expect(
      (await asZaran.query(api.admin.competition.users.listAdmins, {})).map(
        (person) => person.name,
      ),
    ).toEqual(expect.arrayContaining(["Zaran", "Tracy"]));

    await expect(
      asZaran.mutation(api.admin.competition.users.setCompetitionAdmin, {
        userId: admin._id,
        enabled: false,
      }),
    ).rejects.toThrow("your own admin access");
  });

  it("finds people by name or email", async () => {
    const t = createConvexTest();
    // convex-test's search trips over users without a name or email
    const { asAdmin: admin } = await asAdmin(t, {
      name: "Admin",
      email: "admin@example.com",
    });
    await createTestUser(t, {
      user: { name: "Holly Ivy", email: "holly@example.com" },
    });
    await createTestUser(t, {
      user: { name: "Rudolph", email: "rudolph@north.pole" },
    });

    const search = (text: string) =>
      admin.query(api.admin.competition.users.search, { text });
    expect((await search("Holly")).map((person) => person.name)).toEqual([
      "Holly Ivy",
    ]);
    expect((await search("rudolph@north.pole")).map((p) => p.name)).toEqual([
      "Rudolph",
    ]);
    expect(await search("  ")).toEqual([]);
  });
});
