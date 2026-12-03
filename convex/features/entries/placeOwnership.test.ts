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
