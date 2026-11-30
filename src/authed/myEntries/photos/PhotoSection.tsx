import { useState } from "react";
import { Box, Text } from "@mantine/core";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { PhotoDoc } from "../../../../convex/features/photos/schema";
import { MAX_PHOTOS_PER_ENTRY } from "../../../../shared/constants";
import { useConfirmation } from "../../../common/components/confirmation/useConfirmation";
import { useErrorCatchingMutation } from "../../../common/errors";
import { applyPhotoOrder } from "../../../common/photos/photoOrder";
import PhotoGallery from "./PhotoGallery";
import PhotoManager from "./PhotoManager";
import PhotoUpload from "./PhotoUpload";

interface PhotoSectionProps {
  photos: PhotoDoc[];
  canUpload?: boolean;
  canRemove?: boolean;
  // Only a draft can be sent in without photos, so only it says so
  showAddLaterHint?: boolean;
  onUploadStateChange?: (isUploading: boolean) => void;
}

export default function PhotoSection({
  photos,
  canUpload = false,
  canRemove = false,
  showAddLaterHint = false,
  onUploadStateChange,
}: PhotoSectionProps) {
  const [reorderPhotos] = useErrorCatchingMutation(api.my.photos.reorder);
  const [removePhoto] = useErrorCatchingMutation(api.my.photos.remove);
  const [removingPhotoId, setRemovingPhotoId] = useState<Id<"photos"> | null>(
    null,
  );
  const { confirm } = useConfirmation();

  const reorderOptimistically = reorderPhotos.withOptimisticUpdate(
    (localStore, { photoIds }) => {
      const current = localStore.getQuery(api.my.photos.list, {});
      if (current)
        localStore.setQuery(
          api.my.photos.list,
          {},
          applyPhotoOrder(current, photoIds),
        );
    },
  );

  return (
    <div>
      <Text size="sm" fw={500} mb={showAddLaterHint ? 0 : "xs"}>
        Photos
      </Text>

      {showAddLaterHint && (
        <Text size="sm" c="dimmed" mb="sm">
          No photos yet? You can add them once your entry is approved.
        </Text>
      )}

      {photos.length === 0 ? null : (
        <Box mb="sm">
          {canRemove ? (
            <PhotoManager
              photos={photos}
              removingPhotoId={removingPhotoId}
              // Only photos stored with us can be removed by the entrant
              canRemovePhoto={(photo) => photo.kind === "convex_stored"}
              onReorder={(photoIds) => {
                void reorderOptimistically({ photoIds });
              }}
              onRemove={async (photo) => {
                const confirmed = await confirm({
                  title: "Remove this photo?",
                  content: "It will be taken off your entry.",
                  confirmButton: "Remove photo",
                  confirmButtonColor: "red",
                });
                if (!confirmed) return;
                setRemovingPhotoId(photo._id);
                await removePhoto({ photoId: photo._id });
                setRemovingPhotoId(null);
              }}
            />
          ) : (
            <PhotoGallery photos={photos} canRemove={false} />
          )}
        </Box>
      )}

      {canUpload && (
        <PhotoUpload
          currentPhotoCount={photos.length}
          maxPhotos={MAX_PHOTOS_PER_ENTRY}
          onUploadStateChange={onUploadStateChange}
        />
      )}
    </div>
  );
}
