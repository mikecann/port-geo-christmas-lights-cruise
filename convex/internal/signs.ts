import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation } from "../features/common/lib";
import { competitions } from "../features/competitions/model";
import { holdsNumber } from "../features/entries/queries";
import { signPickups } from "../features/signs/model";

// For ticking off a handwritten list of collected signs in one go:
// bunx convex run --prod internal/signs:markTakenByNumber '{"entryNumbers":[3,8]}'
// Nothing is ticked if any number isn't held by this year's entry.
export const markTakenByNumber = mutation
  .input({ entryNumbers: v.array(v.number()) })
  .returns(v.array(v.object({ entryNumber: v.number(), name: v.string() })))
  .handler(async (context, input) => {
    const competition = await competitions.query(context).current();
    const matched = [];
    for (const entryNumber of input.entryNumbers) {
      // Rejected entries can share the number, so look past them
      let entry: Doc<"entries"> | undefined;
      for await (const e of context.db
        .query("entries")
        .withIndex("by_competitionId_and_entryNumber", (q) =>
          q
            .eq("competitionId", competition._id)
            .eq("state.entryNumber", entryNumber),
        )) {
        if (!holdsNumber(e.state)) continue;
        entry = e;
        if (e.state.kind === "approved") break;
      }
      if (!entry)
        throw new ConvexError(
          `No ${competition.year} entry has number ${entryNumber}.`,
        );
      matched.push({ entryNumber, entry });
    }
    for (const { entry } of matched)
      await signPickups.setTaken(context, entry, true);
    return matched.map(({ entryNumber, entry }) => ({
      entryNumber,
      name: entry.state.name ?? "",
    }));
  })
  .internal();
