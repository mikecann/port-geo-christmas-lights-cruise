import { defineTable } from "convex/server";
import { v } from "convex/values";

// An entrant collected their printed sign for this competition. Signs are
// reused, so each year starts with nobody ticked off.
export const signPickupTable = defineTable({
  competitionId: v.id("competitions"),
  entryId: v.id("entries"),
  takenAt: v.number(),
})
  .index("by_competitionId", ["competitionId"])
  .index("by_entryId", ["entryId"]);
