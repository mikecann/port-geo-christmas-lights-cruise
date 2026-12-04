import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import {
  createConvexTest,
  createConvexTestWithUser,
  createTestEntry,
  createTestStorageId,
  ensureTestCompetitions,
} from "../features/common/tests/testingHelpers.vitest";

const noVotes = { best_display: null, most_jolly: null };

// Pages can still be asking for these as someone signs out, or with a
// leftover session whose account has gone, so they answer "nothing" rather
// than throwing
describe("my queries for nobody signed in", () => {
  it("find no votes or photos", async () => {
    const t = createConvexTest();
    await t.run(ensureTestCompetitions);
    const { t: entrant } = await createConvexTestWithUser();
    const entry = await createTestEntry(entrant);

    expect(await t.query(api.my.votes.mine, {})).toEqual(noVotes);
    expect(
      await t.query(api.my.votes.getForEntry, { entryId: entry._id }),
    ).toEqual({ isOwnEntry: false, votes: noVotes });
    expect(await t.query(api.my.photos.list, {})).toEqual([]);
  });

  it("find nothing for a deleted user, even though their entry is left", async () => {
    const { t, user } = await createConvexTestWithUser();
    const entry = await createTestEntry(t);
    const storageId = await createTestStorageId(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("photos", {
        entryId: entry._id,
        kind: "convex_stored",
        uploadState: { status: "uploaded", storageId, url: "https://x" },
      });
      await ctx.db.delete(user._id);
    });

    expect(await t.query(api.my.votes.mine, {})).toEqual(noVotes);
    expect(
      await t.query(api.my.votes.getForEntry, { entryId: entry._id }),
    ).toEqual({ isOwnEntry: false, votes: noVotes });
    expect(await t.query(api.my.photos.list, {})).toEqual([]);
  });
});

describe("public.user.isAccountGone", () => {
  it("is true only for a session whose user has been deleted", async () => {
    const anonymous = createConvexTest();
    expect(await anonymous.query(api.public.user.isAccountGone, {})).toBe(
      false,
    );

    const { t, user } = await createConvexTestWithUser();
    expect(await t.query(api.public.user.isAccountGone, {})).toBe(false);

    await t.run((ctx) => ctx.db.delete(user._id));
    expect(await t.query(api.public.user.isAccountGone, {})).toBe(true);
  });
});
