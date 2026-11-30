import { useCallback, useState } from "react";
import { Text } from "@mantine/core";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { PhotoDoc } from "../../../../convex/features/photos/schema";
import { usePhotoUrl } from "../../../common/hooks/usePhotoUrl";
import { moveItem } from "../../../common/photos/photoOrder";
import PhotoActionBar from "./PhotoActionBar";
import PhotoLightbox from "./PhotoLightbox";
import PhotoSlot from "./PhotoSlot";
import { usePhotoDrag } from "./usePhotoDrag";
import styles from "./PhotoManager.module.css";

interface PhotoManagerProps {
  photos: PhotoDoc[];
  onReorder?: (photoIds: Id<"photos">[]) => void;
  onRemove?: (photo: PhotoDoc) => void | Promise<void>;
  canRemovePhoto?: (photo: PhotoDoc) => boolean;
  removingPhotoId?: Id<"photos"> | null;
}

function DragGhost({ photo, x, y }: { photo: PhotoDoc; x: number; y: number }) {
  const imageUrl = usePhotoUrl(photo, { size: "sm" });
  if (!imageUrl) return null;
  return (
    <div className={styles.dragGhost} style={{ left: x, top: y }}>
      <img src={imageUrl} alt="" />
    </div>
  );
}

/**
 * Featured Cover + Strip photo manager with both drag-and-drop (mouse & touch)
 * and tap-to-place controls. Photo #1 is rendered large so entrants can see
 * exactly which photo represents their display on the map and gallery.
 */
export default function PhotoManager({
  photos,
  onReorder,
  onRemove,
  canRemovePhoto,
  removingPhotoId = null,
}: PhotoManagerProps) {
  const [selectedId, setSelectedId] = useState<Id<"photos"> | null>(null);
  const [lightboxPhotoId, setLightboxPhotoId] = useState<Id<"photos"> | null>(
    null,
  );

  const canReorder = Boolean(onReorder) && photos.length > 1;

  const moveTo = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (!onReorder || fromIndex === toIndex) return;
      const reordered = moveItem(photos, fromIndex, toIndex);
      onReorder(reordered.map((photo) => photo._id));
    },
    [onReorder, photos],
  );

  const { activeDrag, registerSlot, startPointerTracking, shouldIgnoreClick } =
    usePhotoDrag({
      enabled: canReorder,
      onMove: moveTo,
    });

  const lightboxPhoto = lightboxPhotoId
    ? (photos.find((photo) => photo._id === lightboxPhotoId) ?? null)
    : null;
  const lightboxUrl = usePhotoUrl(lightboxPhoto, { size: "lg" });
  const lightboxFallbackUrl = usePhotoUrl(lightboxPhoto, { size: "md" });

  if (photos.length === 0) return null;

  const [cover, ...rest] = photos;
  const selectedIndex =
    photos.length > 1 && selectedId
      ? photos.findIndex((photo) => photo._id === selectedId)
      : -1;
  const selectedPhoto = selectedIndex >= 0 ? photos[selectedIndex] : null;
  const draggedPhoto = activeDrag
    ? (photos[activeDrag.fromIndex] ?? null)
    : null;

  const isUploadingPhoto = (photo: PhotoDoc) =>
    photo.kind === "convex_stored" && photo.uploadState.status === "uploading";

  const canOpenLightbox = (photo: PhotoDoc) => !isUploadingPhoto(photo);

  const handleSlotSelect = (photo: PhotoDoc) => {
    if (shouldIgnoreClick()) return;
    if (photos.length === 1) {
      if (canOpenLightbox(photo)) setLightboxPhotoId(photo._id);
      return;
    }
    setSelectedId((prev) => (prev === photo._id ? null : photo._id));
  };

  const isPhotoRemovable = (photo: PhotoDoc) =>
    Boolean(onRemove) && (canRemovePhoto ? canRemovePhoto(photo) : true);

  return (
    <div className={styles.root}>
      {canReorder && (
        <Text size="xs" c="dimmed">
          Drag photos to reorder, or tap one to move, view or remove it.
        </Text>
      )}

      <PhotoSlot
        photo={cover}
        index={0}
        variant="hero"
        isSelected={selectedPhoto?._id === cover._id}
        isDraggingSource={activeDrag?.fromIndex === 0}
        isDropTarget={
          activeDrag !== null &&
          activeDrag.overIndex === 0 &&
          activeDrag.fromIndex !== 0
        }
        canDrag={canReorder}
        showQuickRemove={
          isPhotoRemovable(cover) &&
          (photos.length === 1 || isUploadingPhoto(cover))
        }
        isRemoving={removingPhotoId === cover._id}
        registerSlot={registerSlot}
        onStartPointer={startPointerTracking}
        onSelect={() => handleSlotSelect(cover)}
        onDoubleClick={() => {
          if (canOpenLightbox(cover)) setLightboxPhotoId(cover._id);
        }}
        onQuickRemove={
          onRemove
            ? () => {
                void onRemove(cover);
              }
            : undefined
        }
      />

      {rest.length > 0 && (
        <div className={styles.thumbStrip}>
          {rest.map((photo, offset) => {
            const index = offset + 1;
            return (
              <PhotoSlot
                key={photo._id}
                photo={photo}
                index={index}
                variant="thumb"
                isSelected={selectedPhoto?._id === photo._id}
                isDraggingSource={activeDrag?.fromIndex === index}
                isDropTarget={
                  activeDrag !== null &&
                  activeDrag.overIndex === index &&
                  activeDrag.fromIndex !== index
                }
                canDrag={canReorder}
                showQuickRemove={
                  isPhotoRemovable(photo) && isUploadingPhoto(photo)
                }
                isRemoving={removingPhotoId === photo._id}
                registerSlot={registerSlot}
                onStartPointer={startPointerTracking}
                onSelect={() => handleSlotSelect(photo)}
                onDoubleClick={() => {
                  if (canOpenLightbox(photo)) setLightboxPhotoId(photo._id);
                }}
                onQuickRemove={
                  onRemove
                    ? () => {
                        void onRemove(photo);
                      }
                    : undefined
                }
              />
            );
          })}
        </div>
      )}

      {selectedPhoto && (
        <PhotoActionBar
          selectedIndex={selectedIndex}
          photoCount={photos.length}
          canReorder={canReorder}
          canViewFull={canOpenLightbox(selectedPhoto)}
          canRemove={isPhotoRemovable(selectedPhoto)}
          isRemoving={removingPhotoId === selectedPhoto._id}
          onMoveTo={(targetIndex) => moveTo(selectedIndex, targetIndex)}
          onViewFull={() => setLightboxPhotoId(selectedPhoto._id)}
          onRemove={() => {
            void onRemove?.(selectedPhoto);
          }}
        />
      )}

      {activeDrag && draggedPhoto && (
        <DragGhost photo={draggedPhoto} x={activeDrag.x} y={activeDrag.y} />
      )}

      <PhotoLightbox
        opened={lightboxPhoto !== null}
        onClose={() => setLightboxPhotoId(null)}
        imageUrl={lightboxUrl || lightboxFallbackUrl}
      />
    </div>
  );
}
