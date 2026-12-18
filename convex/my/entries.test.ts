import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConvexError } from "convex/values";
import { api } from "../_generated/api";
import {
  createConvexTest,
  createConvexTestWithUser,
  createTestEntry,
  ensureTestCompetitions,
  createTestStorageId,
  getTestUser,
  moveEntryToStatus,
} from "../features/common/tests/testingHelpers.vitest";
import { competitions } from "../features/competitions/model";

const inside = { latitude: -33.633, longitude: 115.39 };

// Answers Place Details for the given ids, and 404s for anything else
const stubGooglePlaces = (
  places: Record<
    string,
    { id: string; location: { latitude: number; longitude: number } }
  >,
) => {
  const fetch = vi.fn(async (url: string) => {
    const requestedId = decodeURIComponent(url.split("/places/")[1] ?? "");
    const place = places[requestedId];
    if (!place) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, json: async () => place };
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

describe("submit", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_MAPS_API_KEY", "test-key");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("looks up the place the user picked and stores Google's id and location", async () => {
    const { t } = await createConvexTestWithUser();
    await createTestEntry(t, {
      state: {
        kind: "draft",
        name: "Twinkle Town",
        houseAddress: { address: "35 Keel Retreat", placeId: "client-chosen" },
      },
    });
    const fetch = stubGooglePlaces({
      "client-chosen": { id: "google-place", location: inside },
    });

    await t.action(api.my.entries.submit, {});

    expect(fetch).toHaveBeenCalledWith(
      "https://places.googleapis.com/v1/places/client-chosen",
      expect.anything(),
    );
    const entry = await t.query(api.my.entries.find, {});
    expect(entry).toMatchObject({
      state: {
        kind: "submitted",
        houseAddress: {
          address: "35 Keel Retreat",
          placeId: "google-place",
          lat: inside.latitude,
          lng: inside.longitude,
        },
      },
    });
  });

  it("checks for duplicates using Google's place id", async () => {
    const { t } = await createConvexTestWithUser();
    const user = await getTestUser(t);
    await t.run(async (ctx) => {
      const competition = await competitions.query(ctx).current();
      const neighbour = await ctx.db.insert("users", {});
      await ctx.db.insert("entries", {
        competitionId: competition._id,
        submittedByUserId: neighbour,
        state: {
          kind: "approved",
          submittedAt: Date.now(),
          approvedAt: Date.now(),
          entryNumber: 1,
          name: "Already here",
          houseAddress: {
            address: "35 Keel Retreat",
            lat: -33.633,
            lng: 115.39,
            placeId: "google-place",
          },
        },
        stateTimers: [],
      });
    });
    await createTestEntry(t, {
      state: {
        kind: "draft",
        name: "Copycat",
        houseAddress: { address: "35 Keel Retreat", placeId: "old-id" },
      },
    });
    stubGooglePlaces({ "old-id": { id: "google-place", location: inside } });

    await expect(t.action(api.my.entries.submit, {})).rejects.toThrow(
      "Address 35 Keel Retreat is already used!",
    );

    const entry = await t.query(api.my.entries.find, {});
    expect(entry).toMatchObject({
      state: { kind: "draft" },
      submittedByUserId: user._id,
    });
  });

  it("lets a neighbour on the same street submit their own house", async () => {
    const { t } = await createConvexTestWithUser();
    await t.run(async (ctx) => {
      const competition = await competitions.query(ctx).current();
      const neighbour = await ctx.db.insert("users", {});
      await ctx.db.insert("entries", {
        competitionId: competition._id,
        submittedByUserId: neighbour,
        state: {
          kind: "approved",
          submittedAt: Date.now(),
          approvedAt: Date.now(),
          entryNumber: 1,
          name: "Number 35",
          houseAddress: {
            address: "35 Keel Retreat",
            lat: -33.633,
            lng: 115.39,
            placeId: "house-35",
          },
        },
        stateTimers: [],
      });
    });
    await createTestEntry(t, {
      state: {
        kind: "draft",
        name: "Number 37",
        houseAddress: { address: "37 Keel Retreat", placeId: "house-37" },
      },
    });
    stubGooglePlaces({
      "house-35": { id: "house-35", location: inside },
      "house-37": { id: "house-37", location: inside },
    });

    await t.action(api.my.entries.submit, {});

    const entry = await t.query(api.my.entries.find, {});
    expect(entry).toMatchObject({
      state: {
        kind: "submitted",
        houseAddress: { address: "37 Keel Retreat", placeId: "house-37" },
      },
    });
  });

  it("refuses a place Google doesn't return and puts the entry back to draft", async () => {
    const { t } = await createConvexTestWithUser();
    await createTestEntry(t, {
      state: {
        kind: "draft",
        name: "Twinkle Town",
        houseAddress: { address: "35 Keel Retreat", placeId: "made-up" },
      },
    });
    stubGooglePlaces({});

    const error = await t
      .action(api.my.entries.submit, {})
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConvexError);
    expect((error as ConvexError<string>).data).toContain(
      'Unable to find your address "35 Keel Retreat"',
    );
    const entry = await t.query(api.my.entries.find, {});
    expect(entry).toMatchObject({ state: { kind: "draft" } });
  });

  it("checks the boundary using Google's location", async () => {
    const { t } = await createConvexTestWithUser();
    await createTestEntry(t, {
      state: {
        kind: "draft",
        name: "Far Away",
        houseAddress: { address: "1 Hay Street, Perth", placeId: "perth" },
      },
    });
    stubGooglePlaces({
      perth: { id: "perth", location: { latitude: -31.95, longitude: 115.86 } },
    });

    await expect(t.action(api.my.entries.submit, {})).rejects.toThrow(
      "outside the competition area",
    );
    const entry = await t.query(api.my.entries.find, {});
    expect(entry).toMatchObject({ state: { kind: "draft" } });
  });
});

// Pages can still be asking for these as someone signs out, or with a
// leftover session whose account has gone, so they answer "nothing" rather
// than throwing
describe("for nobody signed in", () => {
  it("finds no entry or previous entry", async () => {
    const t = createConvexTest();
    await t.run(ensureTestCompetitions);

    expect(await t.query(api.my.entries.find, {})).toBeNull();
    expect(await t.query(api.my.entries.findPrevious, {})).toBeNull();
    expect(
      await t.query(api.my.entries.findApprovedWithoutPhotos, {}),
    ).toBeNull();
  });

  it("finds no entry for a deleted user, even though their entries are left", async () => {
    const { t, user } = await createConvexTestWithUser();
    await t.run(async (ctx) => {
      const { past } = await ensureTestCompetitions(ctx);
      await ctx.db.insert("entries", {
        competitionId: past._id,
        submittedByUserId: user._id,
        state: {
          kind: "approved",
          submittedAt: Date.now(),
          approvedAt: Date.now(),
          entryNumber: 26,
          name: "Last Year",
          houseAddress: {
            address: "35 Keel Retreat",
            placeId: "house-35",
            lat: inside.latitude,
            lng: inside.longitude,
          },
        },
        stateTimers: [],
      });
    });
    // Before the user goes, both are found, so a lookup that trusted the
    // session's user id would still find them below
    expect(await t.query(api.my.entries.findPrevious, {})).not.toBeNull();
    const leftBehind = await createTestEntry(t, {
      state: { kind: "draft", name: "Left Behind" },
    });
    expect(await t.query(api.my.entries.find, {})).not.toBeNull();
    await moveEntryToStatus(t, { entryId: leftBehind._id, status: "approved" });
    expect(
      await t.query(api.my.entries.findApprovedWithoutPhotos, {}),
    ).not.toBeNull();

    await t.run((ctx) => ctx.db.delete(user._id));

    expect(await t.query(api.my.entries.find, {})).toBeNull();
    expect(await t.query(api.my.entries.findPrevious, {})).toBeNull();
    expect(
      await t.query(api.my.entries.findApprovedWithoutPhotos, {}),
    ).toBeNull();
  });
});

// The header strip that asks approved entrants for a photo
describe("findApprovedWithoutPhotos", () => {
  it("finds an approved entry with no photos showing, until one is uploaded", async () => {
    const { t } = await createConvexTestWithUser();
    const entry = await createTestEntry(t);
    await moveEntryToStatus(t, {
      entryId: entry._id,
      status: "approved",
      overrides: { name: "Tinsel on the Tide" },
    });
    // Still uploading, so voters can't see it yet
    await t.run((ctx) =>
      ctx.db.insert("photos", {
        entryId: entry._id,
        kind: "convex_stored",
        uploadState: {
          status: "uploading",
          uploadStartedAt: Date.now(),
          uploadUrl: "https://upload",
        },
      }),
    );

    expect(await t.query(api.my.entries.findApprovedWithoutPhotos, {})).toEqual(
      { entryId: entry._id, name: "Tinsel on the Tide" },
    );

    const storageId = await createTestStorageId(t);
    await t.run((ctx) =>
      ctx.db.insert("photos", {
        entryId: entry._id,
        kind: "convex_stored",
        uploadState: { status: "uploaded", storageId, url: "https://x" },
      }),
    );

    expect(
      await t.query(api.my.entries.findApprovedWithoutPhotos, {}),
    ).toBeNull();
  });

  it("finds nothing for an entry that isn't approved, or no entry", async () => {
    const { t } = await createConvexTestWithUser();
    expect(
      await t.query(api.my.entries.findApprovedWithoutPhotos, {}),
    ).toBeNull();

    const entry = await createTestEntry(t);
    expect(
      await t.query(api.my.entries.findApprovedWithoutPhotos, {}),
    ).toBeNull();
    await moveEntryToStatus(t, { entryId: entry._id, status: "submitted" });
    expect(
      await t.query(api.my.entries.findApprovedWithoutPhotos, {}),
    ).toBeNull();
  });
});
