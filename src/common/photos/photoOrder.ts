import type { Id } from "../../../convex/_generated/dataModel";
import type { PhotoDoc } from "../../../convex/features/photos/schema";

/** Returns a new array with the item at `fromIndex` moved to `toIndex`. */
export function moveItem<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  )
    return [...items];

  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Reorders a list of PhotoDocs to match `photoIds` for optimistic UI updates.
 * Returns the original list untouched if the IDs don't line up with `photos`.
 */
export function applyPhotoOrder(
  photos: PhotoDoc[],
  photoIds: Id<"photos">[],
): PhotoDoc[] {
  if (photoIds.length !== photos.length) return photos;
  const byId = new Map(photos.map((photo) => [photo._id, photo]));
  const ordered: PhotoDoc[] = [];
  for (const [index, id] of photoIds.entries()) {
    const photo = byId.get(id);
    if (!photo) return photos;
    ordered.push({ ...photo, order: index });
  }
  return ordered;
}
