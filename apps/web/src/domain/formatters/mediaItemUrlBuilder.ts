import { MediaAssetKind } from '@packages/contracts';

export const buildMediaItemUrl = (mediaItemId: string, variant: MediaAssetKind) => {
  return `/api/media/${mediaItemId}/${variant.key}`;
};

/** Owner-only original download: 302s to a presigned S3 URL with the filename set. */
export const buildMediaItemDownloadUrl = (mediaItemId: string) => {
  return `/api/download/media/${mediaItemId}`;
};
