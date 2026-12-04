import { ConvexError, v } from "convex/values";
import { competitionAdminMutation } from "../../features/common/auth";
import { competitions } from "../../features/competitions/model";
import { entries } from "../../features/entries/model";
import { signPickups } from "../../features/signs/model";

// Ticks an entry off as having collected this year's sign, or unticks it
export const setTaken = competitionAdminMutation
  .input({ entryId: v.id("entries"), isTaken: v.boolean() })
  .returns(v.null())
  .handler(async (context, input) => {
    const entry = await entries.query(context).forEntry(input.entryId).get();
    const competition = await competitions.query(context).current();
    if (entry.competitionId !== competition._id)
      throw new ConvexError(
        "Entries from past competitions are kept as history and can't be changed.",
      );
    await signPickups.setTaken(context, entry, input.isTaken);
    return null;
  })
  .public();
