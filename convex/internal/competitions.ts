import { competitions } from "../features/competitions/model";
import { convex, vv } from "../schema";
import { mutation } from "../features/common/lib";
import { ConvexError, v } from "convex/values";
import { entries } from "../features/entries/model";

export const current = convex
  .query()
  .input({})
  .returns(vv.doc("competitions"))
  .handler(async (ctx) => await competitions.query(ctx).current())
  .internal();

export const setCurrentEntriesOpen = mutation
  .input({ entriesOpen: v.boolean() })
  .returns(v.null())
  .handler(async (ctx, input) => {
    const competition = await competitions.query(ctx).current();
    await competitions
      .mutate(ctx)
      .setEntriesOpen(competition._id, input.entriesOpen);
    return null;
  })
  .internal();

// Lets a scheduled job open or close voting from the CLI, like entries above
export const setCurrentVotingOpen = mutation
  .input({ votingOpen: v.boolean() })
  .returns(v.null())
  .handler(async (ctx, input) => {
    const competition = await competitions.query(ctx).current();
    await competitions
      .mutate(ctx)
      .setVotingOpen(competition._id, input.votingOpen);
    return null;
  })
  .internal();

// Frees numbers kept for last year's entrants who've said they're not
// entering this year, e.g. `bunx convex run --prod
// internal/competitions:releaseKeptNumbers '{"entryNumbers":[37]}'`
export const releaseKeptNumbers = mutation
  .input({ entryNumbers: v.array(v.number()) })
  .returns(v.null())
  .handler(async (ctx, input) => {
    const competition = await competitions.query(ctx).current();
    // Only numbers that are kept, so a typo can't quietly do nothing
    const kept = await entries.query(ctx).listReservedNumbers(competition);
    const notKept = input.entryNumbers.filter((n) => !kept.has(n));
    if (notKept.length > 0)
      throw new ConvexError(
        `Not kept for anyone from last year: ${notKept.join(", ")}`,
      );
    await competitions
      .mutate(ctx)
      .releaseKeptNumbers(competition._id, input.entryNumbers);
    return null;
  })
  .internal();
