import {
  Box,
  Button,
  Card,
  Stack,
  Text,
  Group,
  TextInput,
  ActionIcon,
  Tooltip,
  List,
} from "@mantine/core";
import { IconPencil, IconCheck, IconX, IconShare } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import type { Doc } from "../../../convex/_generated/dataModel";
import { api } from "../../../convex/_generated/api";
import PhotoSection from "./photos/PhotoSection";
import { useErrorCatchingMutation } from "../../common/errors";
import { MAX_ENTRY_NAME_LENGTH } from "../../../shared/constants";
import { eventForYear } from "../../../shared/event";
import { routes, useRoute } from "../../routes";
import EntryCardHeader from "./EntryCardHeader";
import EntryStatusBadge from "../EntryStatusBadge";
import EntryNameLabel from "./EntryNameLabel";
import { approvedNextSteps } from "./nextSteps";
import { useShareEntry } from "../../entries/useShareEntry";

interface ApprovedEntryStateProps {
  entry: Doc<"entries">;
}

export default function ApprovedEntryState({ entry }: ApprovedEntryStateProps) {
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState(entry.state.name || "");
  const photos = useQuery(api.my.photos.list) ?? [];
  const route = useRoute();
  const photosRef = useRef<HTMLDivElement>(null);
  const showPhotos =
    route.name === "myEntries" && route.params.show === "photos";

  // The header strip's Add photos button lands here. ?show=photos is dropped
  // once used, so a reload doesn't jump down again. It waits a frame: the
  // router scrolls a pushed route to the top in its own effect, which runs
  // after this one when the page is already loaded.
  useEffect(() => {
    if (!showPhotos) return;
    const frame = requestAnimationFrame(() => {
      photosRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      routes.myEntries().replace();
    });
    return () => cancelAnimationFrame(frame);
  }, [showPhotos]);

  const competition = useQuery(api.public.competitions.current, {});
  const steps = approvedNextSteps(
    competition ? eventForYear(competition.year) : null,
  );

  // Entrants share their place from here, the same way as from its page
  const { share, modal } = useShareEntry(
    {
      name: entry.state.name || "Your entry",
      competitionId: entry.competitionId,
      entryNumber: entry.state.entryNumber ?? 0,
    },
    entry._id,
  );

  const [updateEntry, isSaving] = useErrorCatchingMutation(
    api.my.entries.updateApproved,
  );

  const handleSaveName = () => {
    // An approved entry is on the map by its name, so it can't go blank
    if (!editedName.trim() || editedName === entry.state.name) {
      cancelNameEdit();
      return;
    }

    updateEntry({ name: editedName });
    setIsEditingName(false);
  };

  const cancelNameEdit = () => {
    setEditedName(entry.state.name || "");
    setIsEditingName(false);
  };

  return (
    <Card shadow="sm" padding="lg" radius="md" withBorder>
      <Stack gap="md">
        <EntryCardHeader
          entry={entry}
          title={
            isEditingName ? (
              <Group gap="xs" align="flex-end" wrap="nowrap">
                <TextInput
                  label={<EntryNameLabel />}
                  value={editedName}
                  maxLength={MAX_ENTRY_NAME_LENGTH}
                  onChange={(e) => setEditedName(e.currentTarget.value)}
                  style={{ flex: 1 }}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSaveName();
                    if (e.key === "Escape") cancelNameEdit();
                  }}
                />
                <ActionIcon
                  variant="light"
                  size="lg"
                  loading={isSaving}
                  onClick={handleSaveName}
                  aria-label="Save name"
                >
                  <IconCheck size={16} />
                </ActionIcon>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  size="lg"
                  onClick={cancelNameEdit}
                  aria-label="Cancel"
                >
                  <IconX size={16} />
                </ActionIcon>
              </Group>
            ) : (
              <Group gap={6} wrap="nowrap" align="center">
                <Text
                  fw={600}
                  fz={20}
                  lh={1.25}
                  style={{ overflowWrap: "anywhere" }}
                >
                  {entry.state.name || "Your entry"}
                </Text>
                <Tooltip label="Change the name">
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="sm"
                    onClick={() => setIsEditingName(true)}
                    aria-label="Change the name"
                  >
                    <IconPencil size={14} />
                  </ActionIcon>
                </Tooltip>
              </Group>
            )
          }
          status={<EntryStatusBadge status="approved" />}
        />

        <Text size="sm" c="dimmed">
          {entry.state.houseAddress?.address}
        </Text>

        <Group gap="sm" wrap="nowrap">
          <Button
            leftSection={<IconShare size={16} />}
            flex={1}
            // eslint-disable-next-line mikecann-lint/click-shows-progress -- opens the share sheet or list at once
            onClick={() => void share()}
          >
            Share my entry
          </Button>
          <Button
            component="a"
            {...routes.entry({ entryId: entry._id }).link}
            variant="default"
          >
            View
          </Button>
        </Group>

        <Stack gap={6}>
          <Text size="sm" fw={500}>
            What happens next
          </Text>
          <List type="ordered" size="sm" spacing={4}>
            {steps.map((step) => (
              <List.Item key={step}>{step}</List.Item>
            ))}
          </List>
        </Stack>

        <Box ref={photosRef} style={{ scrollMarginTop: 76 }}>
          <PhotoSection photos={photos} canUpload={true} canRemove={true} />
        </Box>
      </Stack>
      {modal}
    </Card>
  );
}
