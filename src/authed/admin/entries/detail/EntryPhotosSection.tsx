import { useState } from "react";
import { Text, SimpleGrid, Stack } from "@mantine/core";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { api } from "../../../../../convex/_generated/api";
import { useQuery } from "convex/react";
import { useConfirmation } from "../../../../common/components/confirmation/useConfirmation";
import { useErrorCatchingMutation } from "../../../../common/errors";
import { applyPhotoOrder } from "../../../../common/photos/photoOrder";
import PhotoManager from "../../../myEntries/photos/PhotoManager";
import AdminPhotoCard from "./AdminPhotoCard";
import AdminPhotoUpload from "./AdminPhotoUpload";

// Past entries' photos are kept as they were
export default function EntryPhotosSection({
  entryId,
  canEdit,
}: {
  entryId: Id<"entries">;
  canEdit: boolean;
}) {
  const photos =
    useQuery(api.admin.competition.photos.listForEntry, { entryId }) ?? [];
  const [reorderPhotos] = useErrorCatchingMutation(
    api.admin.competition.photos.reorder,
  );
  const [removePhoto] = useErrorCatchingMutation(
    api.admin.competition.photos.remove,
  );
  const [removingPhotoId, setRemovingPhotoId] = useState<Id<"photos"> | null>(
    null,
  );
  const { confirm } = useConfirmation();

  const reorderOptimistically = reorderPhotos.withOptimisticUpdate(
    (localStore, { entryId: targetEntryId, photoIds }) => {
      const current = localStore.getQuery(
        api.admin.competition.photos.listForEntry,
        { entryId: targetEntryId },
      );
      if (current)
        localStore.setQuery(
          api.admin.competition.photos.listForEntry,
          { entryId: targetEntryId },
          applyPhotoOrder(current, photoIds),
        );
    },
  );

  return (
    <Stack gap="md">
      {photos.length > 0 ? (
        canEdit ? (
          <PhotoManager
            photos={photos}
            removingPhotoId={removingPhotoId}
            onReorder={(photoIds) => {
              void reorderOptimistically({ entryId, photoIds });
            }}
            onRemove={async (photo) => {
              const confirmed = await confirm({
                title: "Remove this photo?",
                content:
                  "It will be taken off the entry everywhere on the site. This can't be undone.",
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
          <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="md">
            {photos.map((photo) => (
              <AdminPhotoCard key={photo._id} photo={photo} canRemove={false} />
            ))}
          </SimpleGrid>
        )
      ) : (
        <Text size="sm" c="dimmed">
          No photos yet.
        </Text>
      )}

      {canEdit && (
        <AdminPhotoUpload entryId={entryId} currentPhotoCount={photos.length} />
      )}
    </Stack>
  );
}
