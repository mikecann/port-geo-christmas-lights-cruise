// How this year's entries stand. It reads production's tables but only counts them, so no
// entrant's details ever land in the panel.
const ADMIN = "https://portgeochristmascruise.com.au/admin";

const rows = (out) =>
  out
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line));

export async function read({ run }) {
  const [competitions, entries] = (
    await Promise.all([run("competitions"), run("entries")])
  ).map(rows);
  const latest = competitions.sort((a, b) => b.year - a.year)[0];
  // An entry's state is its machine's: an object whose `kind` says where it's up to.
  const states = {};
  for (const entry of entries)
    if (entry.competitionId === latest._id)
      states[entry.state.kind] = (states[entry.state.kind] ?? 0) + 1;
  const total = Object.values(states).reduce((a, b) => a + b, 0);
  const waiting = states.submitted ?? 0;
  return {
    // What's waiting on the organisers: an entry someone has submitted and nobody's approved.
    badge: waiting,
    items: [
      {
        title: `${total} ${total === 1 ? "entry" : "entries"} for ${latest.year}`,
        detail: `Entries ${latest.entriesOpen ? "open" : "closed"} · voting ${latest.votingOpen ? "open" : "closed"}`,
        icon: "house",
        url: ADMIN,
      },
      {
        title: `${waiting} waiting for approval`,
        icon: "clock",
        url: ADMIN,
        tone: waiting ? "attention" : "done",
      },
      ...Object.entries(states)
        .filter(([state]) => state !== "submitted")
        .sort(([, a], [, b]) => b - a)
        .map(([state, count]) => ({
          title: `${count} ${state}`,
          icon: "circle",
        })),
    ],
  };
}
