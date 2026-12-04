import {
  Anchor,
  Box,
  Card,
  Center,
  Checkbox,
  Chip,
  Group,
  Loader,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useQuery } from "convex/react";
import { Fragment, useState } from "react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { routes } from "../../../routes";
import { useErrorCatchingMutation } from "../../../common/errors";
import { InfoTip, PageHeader } from "../../PageHeader";
import EntryStatusBadge from "../../EntryStatusBadge";
import EntryNumberCell from "../entries/EntryNumberCell";
import {
  NUMBER_STATES as STATES,
  byTakeBackOrder,
  collapseRuns,
  isSignNotTaken,
  takeBackLabel,
  takeBackReason,
  needsAttention,
  stateOf,
  type NumberRow,
  type NumberState as State,
} from "./numberState";

type Filter = State | "noSign" | "signNotTaken";

const matchesFilter = (row: NumberRow, filter: Filter) =>
  filter === "noSign"
    ? needsAttention(row)
    : filter === "signNotTaken"
      ? isSignNotTaken(row)
      : stateOf(row) === filter;

const filterLabel = (filter: Filter) =>
  filter === "noSign"
    ? "No sign"
    : filter === "signNotTaken"
      ? "Sign not taken"
      : STATES[filter].label;

const filterColor = (filter: Filter) =>
  filter === "noSign"
    ? "orange"
    : filter === "signNotTaken"
      ? "yellow"
      : STATES[filter].color;

// A plain number finds just that number whatever the filter, which is also
// how tapping a tile in the grid works
const asNumber = (search: string) => {
  const text = search.trim().replace(/^#/, "");
  return /^\d+$/.test(text) ? Number(text) : null;
};

const matchesSearch = (row: NumberRow, search: string) => {
  const text = search.trim().toLowerCase();
  if (!text) return true;
  return [
    row.holder?.name,
    row.holder?.email,
    row.reservedFor?.name,
    row.reservedFor?.email,
  ]
    .filter(Boolean)
    .some((value) => value?.toLowerCase().includes(text));
};

export default function NumbersPage() {
  const board = useQuery(api.admin.competition.numbers.list);
  const [filter, setFilter] = useState<Filter>("inUse");
  const [search, setSearch] = useState("");

  if (!board)
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );

  const searchedNumber = asNumber(search);
  const searched =
    searchedNumber === null
      ? board.numbers.filter((row) => matchesSearch(row, search))
      : board.numbers.filter((row) => row.entryNumber === searchedNumber);
  // Counted within the search, so the chips describe what's listed
  const countFor = (f: Filter) =>
    searched.filter((row) => matchesFilter(row, f)).length;
  const shown =
    searchedNumber === null
      ? searched.filter((row) => matchesFilter(row, filter))
      : searched;
  // Kept numbers are listed in the order new entrants would take them back
  if (searchedNumber === null && filter === "kept") shown.sort(byTakeBackOrder);
  // The chip itself depends on the whole board, not the search, so it doesn't
  // come and go while typing
  const noSignCount = board.numbers.filter((row) =>
    matchesFilter(row, "noSign"),
  ).length;
  const filters: Filter[] = [
    "inUse",
    "kept",
    "free",
    "signNotTaken",
    // Only worth a chip when there's something to sort out
    ...(noSignCount > 0 ? (["noSign"] as const) : []),
  ];
  // Free numbers have nothing to show but the number, so they're one line
  const showFreeAsLine = searchedNumber === null && filter === "free";

  return (
    <Stack gap="md">
      <PageHeader
        title="Numbers"
        info={
          <Stack gap={6}>
            <Text size="sm">
              Every entrant has a number that matches their printed sign and QR
              code. Numbers stay with the same person every year, so signs can
              be reused.
            </Text>
            {board.entriesOpen && (
              <Text size="sm">
                Numbers are kept for last year's entrants while entries are
                open. Once every number from {board.range.min} to{" "}
                {board.range.max} is taken, a new entrant gets one of those back
                instead where it can, in the order shown under Kept: entrants or
                houses that already have another number this year first, then
                whoever posted the fewest photos last year.
              </Text>
            )}
            {!board.entriesOpen && (
              <Text size="sm">
                Entries are closed, so numbers kept for last year's entrants who
                didn't enter again are now free.
              </Text>
            )}
          </Stack>
        }
        actions={<RangeLink />}
      />

      <Card withBorder radius="md" padding="sm">
        <SimpleGrid cols={{ base: 8, xs: 12, md: 20 }} spacing={4}>
          {board.numbers.map((row) => (
            <NumberTile
              key={row.entryNumber}
              row={row}
              isPicked={searchedNumber === row.entryNumber}
              onPick={() =>
                setSearch(
                  searchedNumber === row.entryNumber
                    ? ""
                    : String(row.entryNumber),
                )
              }
            />
          ))}
        </SimpleGrid>
      </Card>

      <Group gap="sm" wrap="wrap">
        <TextInput
          placeholder="Number, name or email"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          aria-label="Search numbers"
          style={{ flex: "1 1 220px" }}
          maw={320}
        />
        {/* The chips' dots match the grid, so they're the legend too */}
        <Chip.Group
          multiple={false}
          value={filter}
          onChange={(value) => setFilter(value as Filter)}
        >
          <Group gap={6} align="center">
            {filters.map((f) => (
              <Chip key={f} value={f} variant="light" size="sm">
                <Group component="span" gap={6} wrap="nowrap">
                  <Dot color={filterColor(f)} />
                  {filterLabel(f)}
                  <Text span c="dimmed" size="sm">
                    {countFor(f)}
                  </Text>
                </Group>
              </Chip>
            ))}
            {noSignCount > 0 && (
              <InfoTip size={14}>
                These numbers are in use but outside the number range, so
                there's no printed sign for them. Give the entry a number inside
                the range, or print an extra sign.
              </InfoTip>
            )}
          </Group>
        </Chip.Group>
      </Group>

      {shown.length === 0 ? (
        <Card withBorder>
          <Text size="sm" c="dimmed" ta="center">
            No numbers match.
          </Text>
        </Card>
      ) : showFreeAsLine ? (
        <Text size="sm" c="dimmed">
          {/* Each run stays on one line, so "36–37" never splits */}
          {collapseRuns(shown.map((row) => row.entryNumber))
            .split(", ")
            .map((run, i) => (
              <Fragment key={run}>
                {i > 0 && ", "}
                <span style={{ whiteSpace: "nowrap" }}>{run}</span>
              </Fragment>
            ))}
        </Text>
      ) : (
        <Card withBorder radius="md" padding={0}>
          <Table highlightOnHover verticalSpacing="xs" horizontalSpacing="md">
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={70}>No.</Table.Th>
                <Table.Th>Who has it</Table.Th>
                <Table.Th>Status</Table.Th>
                <Table.Th w={110} ta="center" style={{ whiteSpace: "nowrap" }}>
                  {board.year} sign
                </Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {shown.map((row) => (
                <NumberTableRow key={row.entryNumber} row={row} />
              ))}
            </Table.Tbody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

function Dot({ color }: { color: string }) {
  return (
    <Box
      component="span"
      w={8}
      h={8}
      bg={`${color}.6`}
      display="inline-block"
      style={{ borderRadius: "50%", flexShrink: 0 }}
    />
  );
}

// Light fills, coloured text on a tinted background, so a page of them stays
// calm and the colour still says which is which
function NumberTile({
  row,
  isPicked,
  onPick,
}: {
  row: NumberRow;
  isPicked: boolean;
  onPick: () => void;
}) {
  const state = stateOf(row);
  const color = needsAttention(row) ? "orange" : STATES[state].color;
  const isFree = state === "free";
  const takeBack = row.reservedFor?.takeBack;
  const label = row.holder
    ? row.holder.name || "No name yet"
    : row.reservedFor
      ? `Kept for ${row.reservedFor.name || "last year's entrant"}${takeBack ? `, ${takeBackLabel(takeBack.position).toLowerCase()}` : ""}`
      : "Free";
  return (
    <UnstyledButton
      onClick={onPick}
      aria-label={`Number ${row.entryNumber}: ${label}${needsAttention(row) ? ", no printed sign" : ""}`}
      aria-pressed={isPicked}
      title={label}
      py={2}
      ta="center"
      style={{
        borderRadius: "var(--mantine-radius-sm)",
        background: isFree ? undefined : `var(--mantine-color-${color}-light)`,
        color: isFree
          ? "var(--mantine-color-dimmed)"
          : `var(--mantine-color-${color}-light-color)`,
        outline: isPicked
          ? "2px solid var(--mantine-color-white)"
          : isFree
            ? "1px solid var(--mantine-color-dark-4)"
            : undefined,
        outlineOffset: isPicked ? 1 : -1,
      }}
    >
      <Text size="xs" fw={600} inherit>
        {row.entryNumber}
      </Text>
    </UnstyledButton>
  );
}

function NumberTableRow({ row }: { row: NumberRow }) {
  const { holder, reservedFor } = row;
  const open = holder
    ? () => routes.adminEntry({ entryId: holder.entryId }).push()
    : undefined;
  return (
    <Table.Tr
      // Like the Entries table: the whole row opens the entry, the name is the
      // real link for keyboards and new tabs
      onClick={(event) => {
        if (!open) return;
        if ((event.target as HTMLElement).closest("a, input, label")) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        if (window.getSelection()?.toString()) return;
        open();
      }}
      style={{ cursor: open ? "pointer" : undefined }}
    >
      <Table.Td>
        <EntryNumberCell
          entryNumber={row.entryNumber}
          isOutsideRange={needsAttention(row)}
        />
      </Table.Td>
      <Table.Td>
        {holder ? (
          <Anchor
            {...routes.adminEntry({ entryId: holder.entryId }).link}
            c="inherit"
            fw={600}
            underline="hover"
          >
            {holder.name || "No name yet"}
          </Anchor>
        ) : reservedFor ? (
          <>
            <Text size="sm">
              Kept for {reservedFor.name || "last year's entrant"} (
              {reservedFor.year})
            </Text>
            {reservedFor.email && (
              <Text size="xs" c="dimmed" truncate maw={{ base: 170, sm: 260 }}>
                {reservedFor.email}
              </Text>
            )}
          </>
        ) : (
          <Text size="sm" c="dimmed">
            Free
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        {holder ? (
          <EntryStatusBadge status={holder.status} labelFrom="sm" />
        ) : reservedFor?.takeBack ? (
          <>
            <Text size="sm" style={{ whiteSpace: "nowrap" }}>
              {takeBackLabel(reservedFor.takeBack.position)}
            </Text>
            <Text size="xs" c="dimmed">
              {takeBackReason(reservedFor.takeBack)}
            </Text>
          </>
        ) : reservedFor ? (
          // The name cell already says it's kept, so phones skip this
          <Text
            size="sm"
            c="dimmed"
            style={{ whiteSpace: "nowrap" }}
            visibleFrom="sm"
          >
            Not entered yet
          </Text>
        ) : null}
      </Table.Td>
      <Table.Td ta="center">
        {holder && (
          <SignTakenCheckbox
            entryId={holder.entryId}
            entryNumber={row.entryNumber}
            isTaken={holder.isSignTaken}
          />
        )}
      </Table.Td>
    </Table.Tr>
  );
}

// Ticks at once; the list query catches up when the change lands
function SignTakenCheckbox({
  entryId,
  entryNumber,
  isTaken,
}: {
  entryId: Id<"entries">;
  entryNumber: number;
  isTaken: boolean;
}) {
  const [setTakenMutation] = useErrorCatchingMutation(
    api.admin.competition.signs.setTaken,
  );
  const setTaken = setTakenMutation.withOptimisticUpdate(
    (store, { entryId, isTaken }) => {
      const board = store.getQuery(api.admin.competition.numbers.list, {});
      if (!board) return;
      store.setQuery(
        api.admin.competition.numbers.list,
        {},
        {
          ...board,
          numbers: board.numbers.map((row) =>
            row.holder?.entryId === entryId
              ? { ...row, holder: { ...row.holder, isSignTaken: isTaken } }
              : row,
          ),
        },
      );
    },
  );
  return (
    <Checkbox
      checked={isTaken}
      onChange={(event) =>
        void setTaken({ entryId, isTaken: event.currentTarget.checked })
      }
      aria-label={`Sign ${entryNumber} taken`}
      style={{ display: "inline-block", verticalAlign: "middle" }}
    />
  );
}

// The range is set on Settings with the other competition settings; it's
// shown here because it decides which numbers have a sign
function RangeLink() {
  const range = useQuery(
    api.admin.competition.competitions.getEntryNumberRange,
  );
  if (!range) return null;
  return (
    <Text size="sm" c="dimmed">
      Signs printed for {range.min} to {range.max}.{" "}
      <Anchor {...routes.adminSettings().link}>Change</Anchor>
    </Text>
  );
}
