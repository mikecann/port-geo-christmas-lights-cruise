import { ConvexError, v } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { photos } from "../../features/photos/model";
import { entries } from "../../features/entries/model";
import { competitions } from "../../features/competitions/model";
import {
  competitionAdminMutation,
  competitionAdminQuery,
} from "../../features/common/auth";

const requireCurrentEntry = async (ctx: QueryCtx, entryId: Id<"entries">) => {
  const entry = await entries.query(ctx).forEntry(entryId).get();
  const competition = await competitions.query(ctx).current();
  if (entry.competitionId !== competition._id)
    throw new ConvexError(
      "Entries from past competitions are kept as history and can't be changed.",
    );
};

/** Photos for admin review, including entries that are not public yet. */
export const listForEntry = competitionAdminQuery
  .input({ entryId: v.id("entries") })
  .handler(async (ctx, input) => {
    return await photos.forEntry(input.entryId).list(ctx.db);
  })
  .public();

export const beginUpload = competitionAdminMutation
  .input({ entryId: v.id("entries") })
  .handler(async (context, input) => {
    await requireCurrentEntry(context, input.entryId);
    const uploadStartedAt = Date.now();
    return await photos.forEntry(input.entryId).add(context, {
      uploadStartedAt,
    });
  })
  .public();

export const save = competitionAdminMutation
  .input({
    storageId: v.id("_storage"),
    photoId: v.id("photos"),
  })
  .returns(v.union(v.null(), v.object({ error: v.string() })))
  .handler(async (context, input) => {
    // eslint-disable-next-line @convex-dev/explicit-table-ids -- This is the photo model's lookup, whose argument is a database, not a database get call.
    const photo = await photos.forPhoto(input.photoId).get(context.db);
    await requireCurrentEntry(context, photo.entryId);
    return await photos.forPhoto(input.photoId).save(context, {
      storageId: input.storageId,
    });
  })
  .public();

export const remove = competitionAdminMutation
  .input({
    photoId: v.id("photos"),
  })
  .returns(v.null())
  .handler(async (context, input) => {
    const photo = await photos.forPhoto(input.photoId).find(context.db);
    if (!photo) return null;
    await requireCurrentEntry(context, photo.entryId);
    await photos.forPhoto(input.photoId).delete(context);
    return null;
  })
  .public();

export const reorder = competitionAdminMutation
  .input({
    entryId: v.id("entries"),
    photoIds: v.array(v.id("photos")),
  })
  .returns(v.null())
  .handler(async (context, input) => {
    await requireCurrentEntry(context, input.entryId);
    await photos.forEntry(input.entryId).reorder(context, input.photoIds);
    return null;
  })
  .public();
