import { competitionAdminQuery } from "../../features/common/auth";
import { competitions } from "../../features/competitions/model";
import { entries } from "../../features/entries/model";
import { signPickups } from "../../features/signs/model";
import { holdsNumber } from "../../features/entries/queries";
import {
  describeNumbers,
  hasFreeNumber,
  isOutsideRange,
} from "../../features/entries/numbers";
import type { Id } from "../../_generated/dataModel";
import type { EntryStateKind } from "../../features/entries/schema";

// Which numbers this year's entries use, which are kept for last year's
// entrants, and which are free
export const list = competitionAdminQuery
  .input({})
  .handler(async (context) => {
    const competition = await competitions.query(context).current();
    const competitionEntries = await context.db
      .query("entries")
      .withIndex("by_competitionId_and_status", (q) =>
        q.eq("competitionId", competition._id),
      )
      .collect();

    const holders = new Map<
      number,
      {
        entryId: Id<"entries">;
        name: string;
        status: EntryStateKind;
        // So the page's search finds holders by email, like Entries does
        email?: string;
        isSignTaken: boolean;
      }
    >();
    const signTaken = await signPickups.listTakenEntryIds(
      context,
      competition._id,
    );
    for (const entry of competitionEntries)
      if (holdsNumber(entry.state) && entry.state.entryNumber !== undefined) {
        const submitter = await context.db.get(entry.submittedByUserId);
        holders.set(entry.state.entryNumber, {
          entryId: entry._id,
          name: entry.state.name ?? "",
          status: entry.state.kind,
          email: submitter?.email,
          isSignTaken: signTaken.has(entry._id),
        });
      }

    // Only while entries are open, so this is empty once they close
    const [previousCompetition] = await competitions
      .query(context)
      .listBeforeYear(competition.year, 1);
    const ownerByNumber = await entries
      .query(context)
      .listReservedNumbers(competition);
    // Once the range is full, new entrants take these back in this order.
    // Numbers outside the range have no sign, so they're never taken back.
    const range = competitions.entryNumberRange(competition);
    const held = new Set(holders.keys());
    const takeBackOrder = (
      await entries.query(context).listReclaimable(competition, held)
    ).filter(({ entryNumber }) => !isOutsideRange(entryNumber, range));
    const takeBack = new Map(
      takeBackOrder.map(({ entryNumber, hasAnother, photoCount }, i) => [
        entryNumber,
        { position: i + 1, hasAnother, photoCount },
      ]),
    );
    const reserved = new Map<
      number,
      {
        name: string;
        year: number;
        email?: string;
        takeBack?: {
          position: number;
          hasAnother: boolean;
          photoCount: number;
        };
      }
    >();
    for (const [entryNumber, userId] of ownerByNumber) {
      const lastEntry = previousCompetition
        ? await entries
            .query(context)
            .forUser(previousCompetition._id, userId)
            .find()
        : null;
      const owner = await context.db.get(userId);
      reserved.set(entryNumber, {
        name: lastEntry?.state.name ?? owner?.name ?? "",
        year: previousCompetition?.year ?? competition.year - 1,
        email: owner?.email,
        ...(takeBack.has(entryNumber)
          ? { takeBack: takeBack.get(entryNumber) }
          : {}),
      });
    }

    const unavailable = new Set([...held, ...ownerByNumber.keys()]);

    return {
      year: competition.year,
      range,
      entriesOpen: competition.entriesOpen,
      // New entrants are taking kept numbers back
      isFull: !hasFreeNumber(range, unavailable),
      numbers: describeNumbers({
        range,
        holders,
        reserved,
      }),
    };
  })
  .public();
