import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { DatabaseReader } from "../../_generated/server";
import { ensure } from "../../../shared/ensure";
import { match } from "ts-pattern";
import { competitions } from "../competitions/model";
import { photos } from "../photos/model";
import {
  isInState,
  type ApprovedEntryDoc,
  type EntryStateKind,
} from "./schema";
import { hasFreeNumber, pickEntryNumber } from "./numbers";

// Reading entries, kept apart from the model so the entry machine's guards
// and effects can use it: the model sends the machine events, so the machine
// importing the model would be an import cycle.

// Whether an entry holds its number. A rejected one doesn't, unless it was
// withdrawn after approval: its sign and QR code are already out there.
export const holdsNumber = (state: Doc<"entries">["state"]) =>
  state.kind !== "rejected" || state.approvedAt !== undefined;

// A house can come back with a different Google place for the same address,
// so it's matched on either. The whole address has to match: units on
// different streets can share the part before the first comma.
const houseKeys = (houseAddress: { address: string; placeId: string }) => {
  const placeId = houseAddress.placeId.trim();
  const address = houseAddress.address
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  return [
    ...(placeId ? [`place:${placeId}`] : []),
    ...(address ? [`address:${address}`] : []),
  ];
};

// Whether an entry is at the house, by Google place or whole address
export const isAtHouse = (houseAddress: {
  address: string;
  placeId: string;
}) => {
  const house = houseKeys(houseAddress);
  return (entry: Doc<"entries">) => {
    const other = entry.state.houseAddress;
    return !!other && houseKeys(other).some((key) => house.includes(key));
  };
};

export const ENTRY_UNAVAILABLE_MESSAGE =
  "Sorry, that entry isn't available. It may have been removed from the competition.";

// What reading entries needs: queries, mutations and the machine's guards
// and effects all have it
type ReaderCtx = { db: DatabaseReader };

export function ensureIsModifiable(entry: Doc<"entries">) {
  if (entry.state.kind !== "draft" && entry.state.kind !== "approved")
    throw new ConvexError(
      "Your entry can only be changed while it's a draft or once it's been approved.",
    );
  return entry;
}

export function entriesQuery(context: ReaderCtx) {
  const { db } = context;

  // The competition's entries with a number, oldest first. Rejected entries
  // keep theirs as a record, so any number of them can come before the one
  // that holds it: read on until it turns up rather than take a few.
  const withNumber = (competitionId: Id<"competitions">, entryNumber: number) =>
    db
      .query("entries")
      .withIndex("by_competitionId_and_entryNumber", (q) =>
        q
          .eq("competitionId", competitionId)
          .eq("state.entryNumber", entryNumber),
      );

  return {
    forEntry(entryId: Id<"entries">) {
      return {
        find() {
          return db.get(entryId);
        },

        async get() {
          const entry = await this.find();
          return ensure(entry, `Entry with id '${entryId}' not found`);
        },

        async findApproved() {
          const entry = await this.find();
          return entry && isInState("approved")(entry) ? entry : null;
        },

        async getApproved() {
          const entry = await this.findApproved();
          if (!entry) throw new ConvexError(ENTRY_UNAVAILABLE_MESSAGE);
          return entry;
        },
      };
    },

    forUser(competitionId: Id<"competitions">, userId: Id<"users">) {
      const findInCompetition = (id: Id<"competitions">) =>
        db
          .query("entries")
          .withIndex("by_competitionId_and_submittedByUserId", (q) =>
            q.eq("competitionId", id).eq("submittedByUserId", userId),
          )
          .unique();

      const listEarlierCompetitions = async (limit?: number) => {
        const competition = await competitions
          .query(context)
          .forCompetition(competitionId)
          .get();
        return await competitions
          .query(context)
          .listBeforeYear(competition.year, limit);
      };

      return {
        find() {
          return findInCompetition(competitionId);
        },

        async get() {
          const entry = await this.find();
          if (!entry)
            throw new ConvexError(
              "We couldn't find your entry. Please refresh the page and try again.",
            );
          return entry;
        },

        async getForModification() {
          const entry = await this.get();
          ensureIsModifiable(entry);
          return entry;
        },

        // Newest first, from competitions before this one
        async listPrevious() {
          const earlierCompetitions = await listEarlierCompetitions();
          const rows = await Promise.all(
            earlierCompetitions.map(async (competition) => ({
              competition,
              entry: await findInCompetition(competition._id),
            })),
          );
          return rows.filter(
            (row): row is typeof row & { entry: Doc<"entries"> } =>
              row.entry !== null,
          );
        },

        // Their most recent approved entry, even if they skipped a year
        async findPreviousApproved() {
          for (const earlier of await listEarlierCompetitions()) {
            const entry = await findInCompetition(earlier._id);
            if (entry && isInState("approved")(entry)) return entry;
          }
          return null;
        },
      };
    },

    // Entries started before previousEntryId existed fall back to looking
    // it up from the person's own earlier entries
    async findPreviousOf(entry: Doc<"entries">) {
      if (entry.previousEntryId === undefined)
        return await this.forUser(
          entry.competitionId,
          entry.submittedByUserId,
        ).findPreviousApproved();
      return await this.forEntry(entry.previousEntryId).findApproved();
    },

    async listInCompetition(competitionId: Id<"competitions">) {
      return await db
        .query("entries")
        .withIndex("by_competitionId_and_status", (q) =>
          q.eq("competitionId", competitionId),
        )
        .collect();
    },

    // Numbers held by the competition's entries, reserved ones included
    async listHeldNumbers(
      competitionId: Id<"competitions">,
      excludeEntryId?: Id<"entries">,
    ) {
      const held = new Set<number>();
      for (const entry of await this.listInCompetition(competitionId))
        if (
          entry._id !== excludeEntryId &&
          holdsNumber(entry.state) &&
          entry.state.entryNumber !== undefined
        )
          held.add(entry.state.entryNumber);
      return held;
    },

    // Last competition's approved entries, while entries are open: their
    // numbers are kept for them until entries close, unless they told us
    // they're not entering and an admin released the number
    async listKeptFor(competition: Doc<"competitions">) {
      if (!competition.entriesOpen) return [];
      const [previousCompetition] = await competitions
        .query(context)
        .listBeforeYear(competition.year, 1);
      if (!previousCompetition) return [];
      const released = new Set(competition.releasedEntryNumbers);
      return (await this.listApproved(previousCompetition._id)).filter(
        (entry) => !released.has(entry.state.entryNumber),
      );
    },

    // Last competition's numbers stay with the people who had them until
    // entries close, whether or not they've started an entry yet
    async listReservedNumbers(competition: Doc<"competitions">) {
      const ownerByNumber = new Map<number, Id<"users">>();
      for (const entry of await this.listKeptFor(competition))
        ownerByNumber.set(entry.state.entryNumber, entry.submittedByUserId);
      return ownerByNumber;
    },

    // Numbers kept for last year's entrants, in the order they're taken back
    // once there's no printed sign left: the number the house being approved
    // had last year, then ones whose account or house already has another
    // number this year, then the fewest photos of their lights, then the
    // lowest number. Never one an entry waiting for its number will get.
    async listReclaimableNumbers(
      competition: Doc<"competitions">,
      held: Set<number>,
      // The entry the number is for, when it's for one
      forEntryId?: Id<"entries">,
    ) {
      return (await this.listReclaimable(competition, held, forEntryId)).map(
        ({ entryNumber }) => entryNumber,
      );
    },

    // The same, with why each is where it is, for the admin Numbers page
    async listReclaimable(
      competition: Doc<"competitions">,
      held: Set<number>,
      forEntryId?: Id<"entries">,
    ) {
      const kept = await this.listKeptFor(competition);
      if (kept.length === 0) return [];

      const ownHouse = new Set<string>();
      const numberedUsers = new Set<Id<"users">>();
      const numberedHouses = new Set<string>();
      // Entries with no number yet keep their previous entry's number when
      // they're approved, and one sent in from a new account can be linked to
      // its house's
      const awaited = new Set<number>();
      const awaitingHouses = new Set<string>();
      for (const entry of await this.listInCompetition(competition._id)) {
        const { state } = entry;
        if (entry._id === forEntryId) {
          if (state.houseAddress)
            for (const key of houseKeys(state.houseAddress)) ownHouse.add(key);
          continue;
        }
        if (!holdsNumber(state)) continue;
        // A draft's address hasn't been checked yet
        const house =
          state.kind === "draft" ? [] : houseKeys(state.houseAddress);
        if (state.entryNumber === undefined) {
          const previous = await this.findPreviousOf(entry);
          const keepable =
            previous &&
            (await this.findKeepableNumber(
              competition._id,
              previous,
              entry._id,
            ));
          if (keepable !== null) awaited.add(keepable);
          for (const key of house) awaitingHouses.add(key);
          continue;
        }
        numberedUsers.add(entry.submittedByUserId);
        for (const key of house) numberedHouses.add(key);
      }

      const reclaimable = [];
      for (const entry of kept) {
        const { entryNumber } = entry.state;
        const house = houseKeys(entry.state.houseAddress);
        const isIn = (keys: Set<string>) => house.some((key) => keys.has(key));
        if (
          held.has(entryNumber) ||
          awaited.has(entryNumber) ||
          isIn(awaitingHouses)
        )
          continue;
        // Only photos people could see: an upload that never finished
        // doesn't count
        const shown = await photos.forEntry(entry._id).listPublic(db);
        reclaimable.push({
          entryNumber,
          isOwnHouse: isIn(ownHouse),
          hasAnother:
            numberedUsers.has(entry.submittedByUserId) || isIn(numberedHouses),
          photoCount: shown.length,
        });
      }
      return reclaimable.sort(
        (a, b) =>
          Number(b.isOwnHouse) - Number(a.isOwnHouse) ||
          Number(b.hasAnother) - Number(a.hasAnother) ||
          a.photoCount - b.photoCount ||
          a.entryNumber - b.entryNumber,
      );
    },

    // The previous entry's number, unless another entry holds it or it's
    // reserved for whoever had it last year
    async findKeepableNumber(
      competitionId: Id<"competitions">,
      previousEntry: ApprovedEntryDoc,
      excludeEntryId?: Id<"entries">,
    ) {
      const { entryNumber } = previousEntry.state;
      const held = await this.listHeldNumbers(competitionId, excludeEntryId);
      if (held.has(entryNumber)) return null;
      const competition = await competitions
        .query(context)
        .forCompetition(competitionId)
        .get();
      const owner = (await this.listReservedNumbers(competition)).get(
        entryNumber,
      );
      if (owner !== undefined && owner !== previousEntry.submittedByUserId)
        return null;
      return entryNumber;
    },

    // A new entrant's number: random within the competition's range, never
    // one that's held or reserved. Once every printed number is held or
    // reserved, it takes back one reserved for last year's entrant rather
    // than hand out a number with no sign.
    async getNextAvailableEntryNumber(
      competitionId?: Id<"competitions">,
      excludeEntryId?: Id<"entries">,
    ) {
      const competition = competitionId
        ? await competitions.query(context).forCompetition(competitionId).get()
        : await competitions.query(context).current();
      const held = await this.listHeldNumbers(competition._id, excludeEntryId);
      const unavailable = new Set(held);
      for (const reserved of (
        await this.listReservedNumbers(competition)
      ).keys())
        unavailable.add(reserved);
      const range = competitions.entryNumberRange(competition);
      // Numbers are only taken back once the range is full
      const reclaimable = hasFreeNumber(range, unavailable)
        ? []
        : await this.listReclaimableNumbers(competition, held, excludeEntryId);
      return pickEntryNumber(range, unavailable, reclaimable);
    },

    // This year's entry holding the number. Rejected ones don't, unless they
    // were withdrawn.
    async findHolderOfNumber(
      competitionId: Id<"competitions">,
      entryNumber: number,
      excludeEntryId?: Id<"entries">,
    ) {
      for await (const entry of withNumber(competitionId, entryNumber))
        if (entry._id !== excludeEntryId && holdsNumber(entry.state))
          return entry;
      return null;
    },

    // The number on a house sign. Reserved numbers on entries that aren't
    // approved yet don't count.
    async findApprovedByNumber(
      competitionId: Id<"competitions">,
      entryNumber: number,
    ) {
      for await (const entry of withNumber(competitionId, entryNumber))
        if (isInState("approved")(entry)) return entry;
      return null;
    },

    async listApproved(competitionId?: Id<"competitions">) {
      const resolvedCompetitionId =
        competitionId ?? (await competitions.query(context).current())._id;
      // The index only returns approved entries
      return (await db
        .query("entries")
        .withIndex("by_competitionId_and_status", (q) =>
          q
            .eq("competitionId", resolvedCompetitionId)
            .eq("state.kind", "approved"),
        )
        .collect()) as ApprovedEntryDoc[];
    },

    async countApproved(competitionId: Id<"competitions">) {
      return (await this.listApproved(competitionId)).length;
    },

    async listInState(competitionId: Id<"competitions">, kind: EntryStateKind) {
      return await db
        .query("entries")
        .withIndex("by_competitionId_and_status", (q) =>
          q.eq("competitionId", competitionId).eq("state.kind", kind),
        )
        .collect();
    },

    async getStats(competitionId: Id<"competitions">) {
      const allEntries = await db
        .query("entries")
        .withIndex("by_competitionId_and_status", (q) =>
          q.eq("competitionId", competitionId),
        )
        .collect();
      return {
        totalEntries: allEntries.length,
        totalSubmittedEntries: allEntries.filter(isInState("submitted")).length,
        totalApprovedEntries: allEntries.filter(isInState("approved")).length,
        totalRejectedEntries: allEntries.filter(isInState("rejected")).length,
        // Started but not sent in for review yet
        totalUnsentEntries: allEntries.filter(isInState("draft", "submitting"))
          .length,
      };
    },

    // Every entry at the house this competition, matched like
    // listReclaimableNumbers: on Google place or the whole address, as a
    // house can come back with a different place. Reads the competition's
    // entries in full, so old drafts or rejections can't hide a later holder,
    // and going over the read limit aborts rather than freeing the address.
    async findEntriesAtHouse(
      competitionId: Id<"competitions">,
      houseAddress: { address: string; placeId: string },
    ) {
      return (await this.listInCompetition(competitionId)).filter(
        isAtHouse(houseAddress),
      );
    },

    async hasHouseAlreadyBeenSubmitted(
      competitionId: Id<"competitions">,
      houseAddress: { address: string; placeId: string },
      excludeEntryId?: Id<"entries">,
    ) {
      const matchedEntries = await this.findEntriesAtHouse(
        competitionId,
        houseAddress,
      );

      const submitted = matchedEntries.filter((e) => {
        // Exclude the current entry if specified
        if (excludeEntryId && e._id === excludeEntryId) return false;

        return match(e.state.kind)
          .with("draft", () => false)
          .with("submitted", () => true)
          .with("approved", () => true)
          .with("rejected", () => false)
          .with("submitting", () => true)
          .exhaustive();
      });

      return submitted.length > 0;
    },
  };
}
