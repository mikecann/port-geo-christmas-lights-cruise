import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createVoteTokens,
  fetchGeoToken,
  fetchGeoTokenWithRetries,
} from "./geoTokens";

describe("fetchGeoToken", () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(["", " ", "\t\r\n"])(
    "treats a blank token response as unavailable (%j)",
    async (token) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json({ token })),
      );
      expect(await fetchGeoToken()).toBeNull();
    },
  );
  it("keeps a nonempty token response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ token: "signed-token" })),
    );
    expect(await fetchGeoToken()).toBe("signed-token");
  });
});

// Hands back each answer in turn, like a connection that drops out
const answers = (...tokens: Array<string | null>) => {
  const fetchOnce = vi.fn(async () => tokens.shift() ?? null);
  return fetchOnce;
};

describe("fetchGeoTokenWithRetries", () => {
  const options = {
    retries: 3,
    wait: async () => {},
    isStopped: () => false,
  };

  it("keeps trying after a dropout instead of giving up", async () => {
    const fetchOnce = answers(null, null, "token");

    expect(await fetchGeoTokenWithRetries(fetchOnce, options)).toBe("token");
    expect(fetchOnce).toHaveBeenCalledTimes(3);
  });

  it("only says it failed once every retry has", async () => {
    const fetchOnce = answers();

    expect(await fetchGeoTokenWithRetries(fetchOnce, options)).toBeNull();
    expect(fetchOnce).toHaveBeenCalledTimes(4);
  });

  it("stops quietly when the page has moved on", async () => {
    let stopped = false;
    const fetchOnce = answers(null, "token");

    const result = fetchGeoTokenWithRetries(fetchOnce, {
      ...options,
      wait: async () => {
        stopped = true;
      },
      isStopped: () => stopped,
    });

    expect(await result).toBeUndefined();
    expect(fetchOnce).toHaveBeenCalledTimes(1);
  });
});

describe("createVoteTokens", () => {
  const noWait = { retries: 2, wait: async () => {} };

  it("fetches a new token for every vote", async () => {
    const tokens = createVoteTokens(
      answers("first", "second"),
      Date.now,
      noWait,
    );
    tokens.keepSpare("spare");

    expect(await tokens.forVote()).toBe("first");
    expect(await tokens.forVote()).toBe("second");
  });

  it("falls back to the spare once when the fetch fails", async () => {
    const fetchOnce = answers();
    const tokens = createVoteTokens(fetchOnce, Date.now, noWait);
    tokens.keepSpare("spare");

    expect(await tokens.forVote()).toBe("spare");
    // The spare saves waiting on retries
    expect(fetchOnce).toHaveBeenCalledTimes(1);
    expect(await tokens.forVote()).toBeNull();
  });

  it("tries again after a dropout when there's no spare", async () => {
    const fetchOnce = answers(null, null, "third");
    const wait = vi.fn(async () => {});
    const tokens = createVoteTokens(fetchOnce, Date.now, { retries: 2, wait });

    expect(await tokens.forVote()).toBe("third");
    expect(fetchOnce).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);
  });

  it("gives up after its retries", async () => {
    const fetchOnce = answers();
    const tokens = createVoteTokens(fetchOnce, Date.now, noWait);

    expect(await tokens.forVote()).toBeNull();
    expect(fetchOnce).toHaveBeenCalledTimes(3);
  });

  it("won't use a spare that's too old to be accepted", async () => {
    let now = 0;
    const tokens = createVoteTokens(answers(), () => now, noWait);
    tokens.keepSpare("spare");
    now = 9 * 60_000;

    expect(await tokens.forVote()).toBeNull();
  });
});

describe("ifQuick", () => {
  it("tries once, falls back to the spare, and never retries", async () => {
    let calls = 0;
    const tokens = createVoteTokens(async () => {
      calls++;
      return null;
    });
    tokens.keepSpare("spare");
    expect(await tokens.ifQuick()).toBe("spare");
    expect(await tokens.ifQuick()).toBeNull();
    expect(calls).toBe(2);
  });
});
