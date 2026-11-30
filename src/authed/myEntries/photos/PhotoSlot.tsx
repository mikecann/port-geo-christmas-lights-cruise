import { useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  ActionIcon,
  AspectRatio,
  Center,
  Image,
  Loader,
  Stack,
  Text,
} from "@mantine/core";
import { IconGripVertical, IconStarFilled, IconX } from "@tabler/icons-react";
import type { PhotoDoc } from "../../../../convex/features/photos/schema";
import { ENTRY_PHOTO } from "../../../../shared/photoUrls";
import { usePhotoUrl } from "../../../common/hooks/usePhotoUrl";
import styles from "./PhotoManager.module.css";

interface PhotoSlotProps {
  photo: PhotoDoc;
  index: number;
  variant: "hero" | "thumb";
  isSelected: boolean;
  isDraggingSource: boolean;
  isDropTarget: boolean;
  canDrag: boolean;
  showQuickRemove: boolean;
  isRemoving: boolean;
  registerSlot: (index: number, el: HTMLElement | null) => void;
  onStartPointer: (
    index: number,
    event: ReactPointerEvent<HTMLElement>,
    options: { immediate: boolean },
  ) => void;
  onSelect: () => void;
  onDoubleClick?: () => void;
  onQuickRemove?: () => void;
}

export default function PhotoSlot({
  photo,
  index,
  variant,
  isSelected,
  isDraggingSource,
  isDropTarget,
  canDrag,
  showQuickRemove,
  isRemoving,
  registerSlot,
  onStartPointer,
  onSelect,
  onDoubleClick,
  onQuickRemove,
}: PhotoSlotProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageUrl = usePhotoUrl(photo, {
    size: variant === "hero" ? "md" : "sm",
  });

  const isUploading =
    photo.kind === "convex_stored" && photo.uploadState.status === "uploading";
  const didFailToLoad =
    (imageUrl !== null && failedUrl === imageUrl) ||
    (!imageUrl && !isUploading);

  const classNames = [
    styles.slot,
    variant === "thumb" ? styles.thumb : "",
    canDrag ? styles.slotInteractive : "",
    isSelected ? styles.slotSelected : "",
    isDraggingSource ? styles.slotDraggingSource : "",
    isDropTarget ? styles.slotDropTarget : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      ref={(el) => registerSlot(index, el)}
      className={classNames}
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      aria-label={index === 0 ? "Photo 1, cover photo" : `Photo ${index + 1}`}
      onPointerDown={(e) => {
        if (canDrag) onStartPointer(index, e, { immediate: false });
      }}
      onClick={onSelect}
      onDoubleClick={onDoubleClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <AspectRatio ratio={variant === "hero" ? ENTRY_PHOTO.aspectRatio : 4 / 3}>
        {isUploading ? (
          <Center h="100%">
            <Stack gap={4} align="center">
              <Loader size={variant === "hero" ? "sm" : "xs"} />
              <Text size="xs" c="dimmed">
                Uploading…
              </Text>
            </Stack>
          </Center>
        ) : didFailToLoad ? (
          <Center h="100%">
            <Text size="xs" c="dimmed">
              Couldn't load
            </Text>
          </Center>
        ) : (
          <Image
            src={imageUrl}
            alt={index === 0 ? "Cover entry photo" : `Entry photo ${index + 1}`}
            h="100%"
            w="100%"
            fit="cover"
            draggable={false}
            onError={() => setFailedUrl(imageUrl)}
          />
        )}
      </AspectRatio>

      {(variant === "thumb" || canDrag) && (
        <div className={styles.topLeftControls}>
          {canDrag ? (
            <span
              className={
                variant === "hero"
                  ? `${styles.gripPill} ${styles.gripPillIconOnly}`
                  : styles.gripPill
              }
              aria-hidden="true"
              title="Drag to reorder"
              onPointerDown={(e) => {
                e.stopPropagation();
                onStartPointer(index, e, { immediate: true });
              }}
            >
              <IconGripVertical size={variant === "hero" ? 14 : 12} />
              {variant === "thumb" ? index + 1 : null}
            </span>
          ) : (
            <span className={styles.posPill}>{index + 1}</span>
          )}
        </div>
      )}

      {variant === "hero" && (
        <div className={styles.heroOverlay}>
          <span className={styles.coverBadge}>
            <IconStarFilled size={11} />
            Cover photo
          </span>
          <span className={styles.heroCaption}>Shown on map &amp; gallery</span>
        </div>
      )}

      {showQuickRemove && onQuickRemove && (
        <ActionIcon
          size={32}
          radius="xl"
          variant="filled"
          pos="absolute"
          top={6}
          right={6}
          aria-label="Remove photo"
          loading={isRemoving}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onQuickRemove();
          }}
          style={{
            backgroundColor: "rgba(0, 0, 0, 0.55)",
            color: "var(--mantine-color-white)",
            zIndex: 2,
          }}
        >
          <IconX size={16} />
        </ActionIcon>
      )}

      {isDropTarget && (
        <div className={styles.dropOverlay}>
          <span className={styles.dropPill}>
            {index === 0 ? "Set as cover" : `Move to #${index + 1}`}
          </span>
        </div>
      )}
    </div>
  );
}
