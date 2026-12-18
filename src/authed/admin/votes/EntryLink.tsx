import { Anchor, Text } from "@mantine/core";
import type { Id } from "../../../../convex/_generated/dataModel";
import { routes } from "../../../routes";

// An entry's number and name, linking to its admin page. A vote whose entry
// has since been deleted has no id, so it shows as plain text.
export default function EntryLink({
  entryId,
  entryNumber,
  entryName,
}: {
  entryId?: Id<"entries">;
  entryNumber?: number;
  entryName?: string;
}) {
  const label = (
    <>
      <Text span c="dimmed" size="sm">
        #{entryNumber ?? "-"}
      </Text>{" "}
      {entryName}
    </>
  );
  if (!entryId) return label;
  return (
    <Anchor
      {...routes.adminEntry({ entryId }).link}
      c="inherit"
      underline="hover"
      inherit
    >
      {label}
    </Anchor>
  );
}
