import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { holdsNumber } from "../entries/queries";

const findForEntry = (context: QueryCtx, entryId: Id<"entries">) =>
  context.db
    .query("signPickups")
    .withIndex("by_entryId", (q) => q.eq("entryId", entryId))
    .unique();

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
    // Only an entry holding a number has a sign to collect
    if (isTaken && !holdsNumber(entry.state))
      throw new ConvexError(
        "This entry doesn't have a number, so it has no sign.",
      );
    const existing = await findForEntry(context, entry._id);
    if (isTaken && !existing)
      await context.db.insert("signPickups", {
        competitionId: entry.competitionId,
        entryId: entry._id,
        takenAt: Date.now(),
      });
    if (!isTaken && existing)
      await context.db.delete("signPickups", existing._id);
  },

  // When the entry itself is deleted
  forget: async (context: MutationCtx, entryId: Id<"entries">) => {
    const existing = await findForEntry(context, entryId);
    if (existing) await context.db.delete("signPickups", existing._id);
  },
};
