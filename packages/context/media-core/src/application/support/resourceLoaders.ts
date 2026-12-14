import { AppErrorCollection, EntityId, fail, ok, OperationResult } from '@packages/contracts';
import {
  Album,
  AlbumRepository,
  DBMediaItemRow,
  MediaItem,
  MediaItemReadRepository,
  MediaItemRepository,
} from '../..';

export const loadRequiredAlbum = async (
  albumId: EntityId,
  albumRepository: AlbumRepository,
): Promise<OperationResult<Album>> => {
  const album = await albumRepository.getById(albumId);
  return album ? ok(album) : fail(AppErrorCollection.album.AlbumNotFound);
};

export const loadRequiredReadOnlyMediaItem = async (
  mediaItemId: EntityId,
  viewerId: EntityId,
  mediaItemReadRepository: MediaItemReadRepository,
): Promise<OperationResult<DBMediaItemRow>> => {
  const mediaItem = await mediaItemReadRepository.getForViewer({ mediaItemId, viewerId });
  if (!mediaItem) {
    return fail(AppErrorCollection.mediaItem.MediaItemNotFound);
  }

  return ok(mediaItem);
};
export const loadRequiredReadOnlyMediaItems = async (
  mediaItemIds: EntityId[],
  viewerId: EntityId,
  mediaItemReadRepository: MediaItemReadRepository,
): Promise<OperationResult<DBMediaItemRow[]>> => {
  const mediaItems = await mediaItemReadRepository.getManyForViewer({ mediaItemIds, viewerId });
  return ok(mediaItems);
};

export const loadRequiredMediaItem = async (
  mediaItemId: EntityId,
  mediaItemRepository: MediaItemRepository,
): Promise<OperationResult<MediaItem>> => {
  const mediaItem = await mediaItemRepository.getById(mediaItemId);
  return mediaItem ? ok(mediaItem) : fail(AppErrorCollection.mediaItem.MediaItemNotFound);
};
