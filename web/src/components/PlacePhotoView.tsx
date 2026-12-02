import { type ReactNode, useCallback } from 'react';
import type { PlacePhoto } from '../api/generated/models/PlacePhoto';
import type { ReferenceApis } from '../client/referenceFlow';
import { loadAuthorizedStoryImageResource } from '../client/storyMediaLoader';
import { DestinationIcon } from './DestinationIcon';
import { MemoryPreview } from './MemoryPreview';
import './PlacePhotoView.css';

/**
 * The couple's own photo of a Place, or the pin. The server only ever selects
 * ready, non-sensitive photos of shared moments; the bytes are read through the
 * moment's authorized media route.
 */
export function PlacePhotoView({
  photo,
  spaceId,
  mediaApis,
  original = false,
  fallback,
}: {
  photo:
    | (Pick<PlacePhoto, 'kind' | 'momentId' | 'attachmentId' | 'hasThumbnail'> &
        Partial<PlacePhoto>)
    | null;
  spaceId: string;
  mediaApis: ReferenceApis | null;
  /** The large cover needs the full picture. */
  original?: boolean;
  /** Shown without a photo; the pin of a Place by default. */
  fallback?: ReactNode;
}) {
  const kind = photo?.kind;
  const loadImage = useCallback(
    (
      parentId: string,
      attachmentId: string,
      signal?: AbortSignal,
      variant?: 'original' | 'thumbnail',
    ) => {
      if (!mediaApis || !kind)
        return Promise.reject(new Error('Media is unavailable.'));
      return loadAuthorizedStoryImageResource(
        mediaApis,
        spaceId,
        kind,
        parentId,
        attachmentId,
        { signal, variant },
      );
    },
    [mediaApis, spaceId, kind],
  );
  const pin = fallback ?? <DestinationIcon icon="places" />;
  return (
    // The name beside it says which Place this is; the picture adds no text.
    <span className="place-photo" aria-hidden="true">
      {photo && mediaApis ? (
        <MemoryPreview
          key={photo.attachmentId}
          memoryId={photo.momentId}
          attachmentId={photo.attachmentId}
          hasThumbnail={photo.hasThumbnail && !original}
          isSensitive={false}
          loadImage={loadImage}
          loadingMode="near-viewport"
          resourceScopeKey={`place-photo:${spaceId}:${photo.kind}:${photo.momentId}`}
          fallback={pin}
        />
      ) : (
        pin
      )}
    </span>
  );
}
