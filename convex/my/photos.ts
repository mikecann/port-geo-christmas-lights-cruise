import { optionalUserQuery, userMutation } from "../features/common/auth";
import { entries } from "../features/entries/model";
import { photos } from "../features/photos/model";
import { v } from "convex/values";
import { competitions } from "../features/competitions/model";
import { enforceUserRateLimit } from "../features/rateLimits/lib";

// Nobody signed in has no photos. My entry asks for these while signed in,
// and signing out (or a session whose account is gone) mustn't throw.
export const list = optionalUserQuery
  .input({})
  .handler(async (context) => {
    if (!context.user) return [];
    const competition = await competitions.query(context).current();
    const entry = await entries
      .query(context)
      .forUser(competition._id, context.user._id)
      .get();
    return await photos.forEntry(entry._id).list(context.db);
  })
  .public();

export const beginUpload = userMutation
  .input({})
  .handler(async (context) => {
    await enforceUserRateLimit(context, "beginPhotoUpload", context.userId);
    const competition = await competitions.query(context).current();
    const entry = await entries
      .query(context)
      .forUser(competition._id, context.userId)
      .getForModification();
    const uploadStartedAt = Date.now();
    return await photos.forEntry(entry._id).add(context, { uploadStartedAt });
  })
  .public();

export const save = userMutation
  .input({
    storageId: v.id("_storage"),
    photoId: v.id("photos"),
  })
  .returns(v.union(v.null(), v.object({ error: v.string() })))
  .handler(async (context, input) => {
    const competition = await competitions.query(context).current();
    const entry = await entries
      .query(context)
      .forUser(competition._id, context.userId)
      .getForModification();
    const photo = await photos.forPhoto(input.photoId).get(context.db);
    if (photo.entryId !== entry._id)
      throw new Error("Cannot modify another entry's photo");

    return await photos.forPhoto(input.photoId).save(context, {
      storageId: input.storageId,
    });
  })
  .public();

export const remove = userMutation
  .input({
    photoId: v.id("photos"),
  })
  .returns(v.null())
  .handler(async (context, input) => {
    const competition = await competitions.query(context).current();
    const entry = await entries
      .query(context)
      .forUser(competition._id, context.userId)
      .getForModification();
    const photo = await photos.forPhoto(input.photoId).get(context.db);
    if (photo.entryId !== entry._id)
      throw new Error("Cannot modify another entry's photo");
    await photos.forPhoto(input.photoId).delete(context);
    return null;
  })
  .public();

export const reorder = userMutation
  .input({
    photoIds: v.array(v.id("photos")),
  })
  .returns(v.null())
  .handler(async (context, input) => {
    const competition = await competitions.query(context).current();
    const entry = await entries
      .query(context)
      .forUser(competition._id, context.userId)
      .getForModification();
    await photos.forEntry(entry._id).reorder(context, input.photoIds);
    return null;
  })
  .public();
