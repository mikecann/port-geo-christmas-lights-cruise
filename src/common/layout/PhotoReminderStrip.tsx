import { ActionIcon, Box, Button, Container, Group, Text } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { IconCamera, IconX } from "@tabler/icons-react";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { routes } from "../../routes";
import { useEffect, useState } from "react";

const HIDE_FOR_MS = 24 * 60 * 60 * 1000;

// Under the header for an entrant whose approved entry has no photos showing,
// since voters browsing the entries just see "No photos". × hides it for a
// day, for that entry only.
//
// underSeeThroughHeader: the homepage's scene starts under its see-through
// header, so there the strip brings its own night sky down to below it.
export function PhotoReminderStrip({
  underSeeThroughHeader,
}: {
  underSeeThroughHeader: boolean;
}) {
  const { isAuthenticated } = useConvexAuth();
  const entry = useQuery(
    api.my.entries.findApprovedWithoutPhotos,
    isAuthenticated ? {} : "skip",
  );
  const [hiddenAt, setHiddenAt] = useLocalStorage<Record<string, number>>({
    key: "photoReminderHiddenAt",
    defaultValue: {},
  });

  // Ticks each minute, so a day's hide runs out without a reload
  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  if (!entry) return null;
  const hiddenAtMs = hiddenAt[entry.entryId];
  if (hiddenAtMs !== undefined && nowMs - hiddenAtMs < HIDE_FOR_MS) return null;

  const strip = (
    <Box
      bg="#3b2f0a"
      style={{ borderBottom: "1px solid #5c4a0f" }}
      role="region"
      aria-label="Add photos to your entry"
    >
      <Container size="lg" py="xs" px="md">
        <Group gap="sm" wrap="nowrap" px="md">
          <IconCamera
            size={20}
            color="#ffe8a3"
            style={{ flexShrink: 0 }}
            aria-hidden
          />
          <Text
            size="sm"
            c="#ffe8a3"
            // A long name wraps rather than pushing the button off a phone
            style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}
          >
            Your entry <b>{entry.name}</b> has no photos yet. Voters just see
            "No photos".
          </Text>
          <Button
            component="a"
            size="xs"
            color="yellow"
            {...routes.myEntries({ show: "photos" }).link}
          >
            Add photos
          </Button>
          <ActionIcon
            variant="subtle"
            color="yellow"
            aria-label="Hide for a day"
            onClick={() =>
              setHiddenAt((all) => ({ ...all, [entry.entryId]: Date.now() }))
            }
          >
            <IconX size={16} />
          </ActionIcon>
        </Group>
      </Container>
    </Box>
  );
  if (!underSeeThroughHeader) return strip;
  return (
    <Box pt={60} bg="#0b1c3b">
      {strip}
    </Box>
  );
}
