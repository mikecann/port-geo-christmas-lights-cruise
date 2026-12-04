import { describe, expect, it } from "vitest";
import { ensure } from "../../../shared/ensure";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import {
  createConvexTest,
  createTestUser,
  ensureTestCompetitions,
  signInAsTestUser,
} from "../../features/common/tests/testingHelpers.vitest";
import type { ConvexTest } from "../../features/common/tests/testingHelpers.vitest";

const insertApproved = (
  t: ConvexTest,
  competitionId: Id<"competitions">,
  userId: Id<"users">,
  entryNumber: number,
) =>
  t.run((ctx) =>
    ctx.db.insert("entries", {
      competitionId,
      submittedByUserId: userId,
      state: {
        kind: "approved",
        submittedAt: Date.now(),
        approvedAt: Date.now(),
        entryNumber,
        name: `Entry ${entryNumber}`,
        houseAddress: {
          address: `${entryNumber} Keel Retreat`,
          lat: -33.633,
          lng: 115.39,
          placeId: `pid-${entryNumber}`,
        },
      },
      stateTimers: [],
    }),
  );

// Rejected and never approved, so it holds no number even if it has one
const insertRejected = (t: ConvexTest, entryNumber: number) =>
  t.run(async (ctx) => {
    const entry = ensure(await ctx.db.query("entries").first());
    const userId = await ctx.db.insert("users", {});
    return ctx.db.insert("entries", {
      competitionId: entry.competitionId,
      submittedByUserId: userId,
      state: {
        kind: "rejected",
        rejectedAt: Date.now(),
        rejectedReason: "Outside the area",
        submittedAt: Date.now(),
        name: "Nope",
        entryNumber,
        houseAddress: {
          address: "1 Somewhere",
          lat: -33.6,
          lng: 115.4,
          placeId: `pid-rejected-${entryNumber}`,
        },
      },
      stateTimers: [],
    });
  });

const setup = async () => {
  const t = createConvexTest();
  const { current } = await t.run((ctx) => ensureTestCompetitions(ctx));
  const admin = await createTestUser(t, {
    user: { isCompetitionAdmin: true },
  });
  const entrant = await createTestUser(t);
  const entryId = await insertApproved(t, current._id, entrant._id, 7);
  return { t, asAdmin: signInAsTestUser(t, admin), entryId };
};

const signTakenFor = async (
  asAdmin: ReturnType<typeof signInAsTestUser>,
  entryNumber: number,
) => {
  const board = await asAdmin.query(api.admin.competition.numbers.list, {});
  return board.numbers.find((row) => row.entryNumber === entryNumber)?.holder
    ?.isSignTaken;
};

describe("sign taken", () => {
  it("ticks and unticks an entry's sign", async () => {
    const { asAdmin, entryId } = await setup();
    expect(await signTakenFor(asAdmin, 7)).toBe(false);

    await asAdmin.mutation(api.admin.competition.signs.setTaken, {
      entryId,
      isTaken: true,
    });
    // Ticking twice doesn't add a second record
    await asAdmin.mutation(api.admin.competition.signs.setTaken, {
      entryId,
      isTaken: true,
    });
    expect(await signTakenFor(asAdmin, 7)).toBe(true);

    await asAdmin.mutation(api.admin.competition.signs.setTaken, {
      entryId,
      isTaken: false,
    });
    expect(await signTakenFor(asAdmin, 7)).toBe(false);
  });

  it("won't tick a rejected entry that holds no number", async () => {
    const { t, asAdmin } = await setup();
    const rejectedId = await insertRejected(t, 99);
    await expect(
      asAdmin.mutation(api.admin.competition.signs.setTaken, {
        entryId: rejectedId,
        isTaken: true,
      }),
    ).rejects.toThrow("no sign");
  });

  it("ticks off a list of numbers, or none if one isn't in use", async () => {
    const { t, asAdmin } = await setup();
    // A rejected entry sharing #7 doesn't hide the entry that holds it
    await insertRejected(t, 7);
    await expect(
      t.mutation(internal.internal.signs.markTakenByNumber, {
        entryNumbers: [7, 8],
      }),
    ).rejects.toThrow("number 8");
    expect(await signTakenFor(asAdmin, 7)).toBe(false);

    const marked = await t.mutation(internal.internal.signs.markTakenByNumber, {
      entryNumbers: [7],
    });
    expect(marked).toEqual([{ entryNumber: 7, name: "Entry 7" }]);
    expect(await signTakenFor(asAdmin, 7)).toBe(true);
  });

  it("drops the tick when the entry is deleted", async () => {
    const { t, asAdmin, entryId } = await setup();
    await asAdmin.mutation(api.admin.competition.signs.setTaken, {
      entryId,
      isTaken: true,
    });
    const systemAdmin = await createTestUser(t, {
      user: { isSystemAdmin: true },
    });
    await signInAsTestUser(t, systemAdmin).mutation(
      api.admin.system.entries.deleteById,
      { entryId },
    );
    expect(await t.run((ctx) => ctx.db.query("signPickups").collect())).toEqual(
      [],
    );
  });
});
