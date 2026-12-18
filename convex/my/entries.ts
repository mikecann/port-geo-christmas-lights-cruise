import {
  optionalUserQuery,
  userAction,
  userMutation,
} from "../features/common/auth";
import { entries } from "../features/entries/model";
import { ConvexError, v } from "convex/values";
import type { GooglePlace } from "../features/map/lib";
import { lookUpPlace } from "../features/map/lib";
import { internal } from "../../shared/api";
import { competitions } from "../features/competitions/model";
import { enforceUserRateLimit } from "../features/rateLimits/lib";
import { photos } from "../features/photos/model";

// Nobody signed in has no entry. Public pages ask this while signed in, and
// signing out re-runs it before they stop asking, so it mustn't throw.
export const find = optionalUserQuery
  .input({})
  .handler(async (context) => {
    if (!context.user) return null;
    const competition = await competitions.query(context).current();
    return await entries
      .query(context)
      .forUser(competition._id, context.user._id)
      .find();
  })
  .public();

// The entry to nudge about photos: approved this year but with none showing,
// so voters see "No photos". The site's header strip asks for this on every
// page, so like `find` it's null when signed out rather than throwing.
export const findApprovedWithoutPhotos = optionalUserQuery
  .input({})
  .handler(async (context) => {
    if (!context.user) return null;
    const competition = await competitions.query(context).current();
    const entry = await entries
      .query(context)
      .forUser(competition._id, context.user._id)
      .find();
    if (entry?.state.kind !== "approved") return null;
    // A photo still uploading isn't on the site yet, so it doesn't count
    const shown = await photos.forEntry(entry._id).findFirstPublic(context.db);
    if (shown) return null;
    return { entryId: entry._id, name: entry.state.name };
  })
  .public();

// A returning entrant's previous entry, shown read-only with its photos. Once
// they've started this year's entry it's the one that entry is linked to.
// Nobody signed in has none, as with `find`.
export const findPrevious = optionalUserQuery
  .input({})
  .handler(async (context) => {
    if (!context.user) return null;
    const competition = await competitions.query(context).current();
    const forUser = entries
      .query(context)
      .forUser(competition._id, context.user._id);
    const current = await forUser.find();
    const previous = current
      ? await entries.query(context).findPreviousOf(current)
      : await forUser.findPreviousApproved();
    if (!previous) return null;

    const previousCompetition = await competitions
      .query(context)
      .forCompetition(previous.competitionId)
      .get();
    return {
      year: previousCompetition.year,
      entry: {
        _id: previous._id,
        name: previous.state.name,
        entryNumber: previous.state.entryNumber,
        address: previous.state.houseAddress.address,
      },
      photos: await photos.forEntry(previous._id).list(context.db),
    };
  })
  .public();

export const enter = userMutation
  .input({})
  .returns(v.null())
  .handler(async (context) => {
    await enforceUserRateLimit(context, "enterCompetition", context.userId);
    const competition = await competitions.query(context).current();
    if (!competition.entriesOpen)
      throw new ConvexError("Competition entries are currently closed");
    await entries
      .mutate(context)
      .forUser(competition._id, context.userId)
      .create();
    return null;
  })
  .public();

export const updateDraft = userMutation
  .input({
    houseAddress: v.optional(
      v.object({ address: v.string(), placeId: v.string() }),
    ),
    name: v.optional(v.string()),
  })
  .returns(v.null())
  .handler(async (context, input) => {
    const competition = await competitions.query(context).current();
    await entries
      .mutate(context)
      .forUser(competition._id, context.userId)
      .updateBeforeSubmission(input);
    return null;
  })
  .public();

export const remove = userMutation
  .input({})
  .returns(v.null())
  .handler(async (context) => {
    const competition = await competitions.query(context).current();
    await entries
      .mutate(context)
      .forUser(competition._id, context.userId)
      .remove();
    return null;
  })
  .public();

export const updateApproved = userMutation
  .input({
    name: v.optional(v.string()),
  })
  .returns(v.null())
  .handler(async (context, input) => {
    const competition = await competitions.query(context).current();
    await entries
      .mutate(context)
      .forUser(competition._id, context.userId)
      .updateApproved(input);
    return null;
  })
  .public();

export const submit = userAction
  .input({})
  .returns(v.null())
  .handler(async (context) => {
    await enforceUserRateLimit(context, "submitEntry", context.userId);
    const entry = await context.runMutation(internal.entries.startSubmitting, {
      userId: context.userId,
    });

    if (entry.state.kind !== "submitting")
      throw new Error("Entry is not in submitting status");
    const { houseAddress } = entry.state;

    try {
      let place: GooglePlace;
      try {
        place = await lookUpPlace(houseAddress.placeId);
      } catch (error) {
        // Revert to draft if Google can't find the place the user picked
        await context.runMutation(internal.entries.revertToDraft, {
          userId: context.userId,
        });
        throw Object.assign(
          new ConvexError(
            `Unable to find your address "${houseAddress.address}". Please check the address and try again, or contact support if you believe this is an error.`,
          ),
          { cause: error },
        );
      }

      await context.runMutation(internal.entries.finalizeSubmission, {
        entryId: entry._id,
        lat: place.lat,
        lng: place.lng,
        placeId: place.placeId,
      });

      return null;
    } catch (error) {
      // Revert entry to draft state on any error during submission
      try {
        await context.runMutation(internal.entries.revertToDraft, {
          userId: context.userId,
        });
      } catch (revertError) {
        // Log but don't throw - we want to propagate the original error
        console.error("Failed to revert entry to draft:", revertError);
      }
      throw error;
    }
  })
  .public();
