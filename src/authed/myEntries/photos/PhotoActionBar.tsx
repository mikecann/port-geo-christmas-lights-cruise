import { Button, Group, Paper, Stack, Text } from "@mantine/core";
import {
  IconArrowLeft,
  IconArrowRight,
  IconMaximize,
  IconStarFilled,
  IconTrash,
} from "@tabler/icons-react";

interface PhotoActionBarProps {
  selectedIndex: number;
  photoCount: number;
  canReorder: boolean;
  canViewFull: boolean;
  canRemove: boolean;
  isRemoving: boolean;
  onMoveTo: (targetIndex: number) => void;
  onViewFull: () => void;
  onRemove: () => void;
}

export default function PhotoActionBar({
  selectedIndex,
  photoCount,
  canReorder,
  canViewFull,
  canRemove,
  isRemoving,
  onMoveTo,
  onViewFull,
  onRemove,
}: PhotoActionBarProps) {
  const isCover = selectedIndex === 0;
  const isLast = selectedIndex === photoCount - 1;

  return (
    <Paper withBorder radius="md" p="sm" bg="dark.6">
      <Stack gap="xs">
        <Group justify="space-between" align="center" gap="xs" wrap="wrap">
          <Text size="sm" fw={600}>
            {isCover ? "Cover photo (#1)" : `Photo #${selectedIndex + 1}`}
          </Text>

          {canReorder && (
            <Group gap={4} align="center" wrap="wrap">
              <Text size="xs" c="dimmed" mr={2}>
                Move to:
              </Text>
              {Array.from({ length: photoCount }, (_, slotIndex) => {
                const isCurrent = slotIndex === selectedIndex;
                return (
                  <Button
                    key={slotIndex}
                    size="compact-xs"
                    variant={isCurrent ? "filled" : "default"}
                    color={isCurrent ? "blue" : undefined}
                    aria-label={
                      slotIndex === 0
                        ? "Move to cover position 1"
                        : `Move to position ${slotIndex + 1}`
                    }
                    aria-current={isCurrent ? "true" : undefined}
                    onClick={() => {
                      if (!isCurrent) onMoveTo(slotIndex);
                    }}
                  >
                    {slotIndex === 0 ? "★ 1" : slotIndex + 1}
                  </Button>
                );
              })}
            </Group>
          )}
        </Group>

        <Group gap="xs" wrap="wrap">
          {canReorder && (
            <>
              <Button
                size="xs"
                variant="light"
                color="yellow"
                leftSection={<IconStarFilled size={13} />}
                disabled={isCover}
                onClick={() => onMoveTo(0)}
              >
                Set as cover
              </Button>
              <Button
                size="xs"
                variant="default"
                leftSection={<IconArrowLeft size={14} />}
                disabled={isCover}
                onClick={() => onMoveTo(selectedIndex - 1)}
              >
                Earlier
              </Button>
              <Button
                size="xs"
                variant="default"
                rightSection={<IconArrowRight size={14} />}
                disabled={isLast}
                onClick={() => onMoveTo(selectedIndex + 1)}
              >
                Later
              </Button>
            </>
          )}

          {canViewFull && (
            <Button
              size="xs"
              variant="default"
              leftSection={<IconMaximize size={14} />}
              onClick={onViewFull}
            >
              View full
            </Button>
          )}

          {canRemove && (
            <Button
              size="xs"
              variant="light"
              color="red"
              leftSection={<IconTrash size={14} />}
              loading={isRemoving}
              ml="auto"
              onClick={onRemove}
            >
              Remove
            </Button>
          )}
        </Group>
      </Stack>
    </Paper>
  );
}
