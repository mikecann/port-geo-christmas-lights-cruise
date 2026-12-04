import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

export const signPickups = {
  // Entries in this competition whose sign has been collected
  listTakenEntryIds: async (
    context: QueryCtx,
    competitionId: Id<"competitions">,
  ) => {
    // eslint-disable-next-line @convex-dev/no-collect-in-query -- one per entry, and a competition has under a hundred entries; a capped take() would silently untick the rest
    const pickups = await context.db
      .query("signPickups")
      .withIndex("by_competitionId", (q) =>
        q.eq("competitionId", competitionId),
      )
      .collect();
    return new Set(pickups.map((pickup) => pickup.entryId));
  },

  // Ticking an entry off twice keeps the first time it was ticked
  setTaken: async (
    context: MutationCtx,
    entry: Doc<"entries">,
    isTaken: boolean,
  ) => {
    const existing = await context.db
      .query("signPickups")
      .withIndex("by_entryId", (q) => q.eq("entryId", entry._id))
      .unique();
    if (isTaken && !existing)
      await context.db.insert("signPickups", {
        competitionId: entry.competitionId,
        entryId: entry._id,
        takenAt: Date.now(),
      });
    if (!isTaken && existing)
      await context.db.delete("signPickups", existing._id);
  },
};
