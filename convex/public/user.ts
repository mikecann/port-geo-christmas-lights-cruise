import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { optionalUserQuery } from "../features/common/auth";
import { convex } from "../schema";

export const find = optionalUserQuery
  .input({})
  .handler(async (context): Promise<Me | null> => context.user)
  .public();

// A session can outlive its account, when an admin deletes the user (a wipe
// on Danger zone, or merging two accounts by hand) while they're still
// signed in somewhere. That browser signs itself out when this is true. It's
// worked out here rather than from `find`, which is null for both.
export const isAccountGone = convex
  .query()
  .input({})
  .returns(v.boolean())
  .handler(async (context) => {
    const userId = await getAuthUserId(context);
    return userId !== null && (await context.db.get("users", userId)) === null;
  })
  .public();

export type Me = Doc<"users">;
