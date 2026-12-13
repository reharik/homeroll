import {
  AppErrorCollection,
  MediaAssetKind,
  MediaItemStatus,
  MIME_TO_EXT,
  Operation,
} from '@packages/contracts';
import { RequestScopeLifeCycle } from '@packages/infrastructure';
import {
  buildMediaAssetStorageKey,
  buildMediaItemBaseStorageKey,
  MediaItemOperationsService,
  MediaItemReadRepository,
  UnitOfWork,
  type MediaStorage,
} from '@packages/media-core';
import type { Context } from 'koa';

export interface MediaDownloadController extends RequestScopeLifeCycle {
  download: (ctx: Context) => Promise<void>;
}

type MediaDownloadControllerDeps = {
  mediaStorage: MediaStorage;
  mediaItemOperationsService: MediaItemOperationsService;
  mediaItemReadRepository: MediaItemReadRepository;
  uow: UnitOfWork;
};

export const build__mediaDownloadController = ({
  mediaStorage,
  mediaItemOperationsService,
  mediaItemReadRepository,
  uow,
}: MediaDownloadControllerDeps): MediaDownloadController => ({
  download: async (ctx: Context): Promise<void> => {
    const viewer = ctx.state.user;
    if (!viewer) {
      ctx.status = 401;
      ctx.body = { error: 'Not authenticated' };
      return;
    }

    const { mediaId } = ctx.params as { mediaId: string };

    const mediaItem = await uow.inTransaction(() =>
      mediaItemReadRepository.getByIdForAuthorization({
        mediaItemId: mediaId,
      }),
    );
    console.log(`************mediaItem.status************`);
    console.log(mediaItem?.status);
    console.log(`********END mediaItem.status************`);
    if (!mediaItem || !mediaItem.status.equals(MediaItemStatus.ready)) {
      ctx.status = 404;
      ctx.body = { error: AppErrorCollection.mediaItem.MediaItemNotFound };
      return;
    }

    const operations = await uow.inTransaction(() =>
      mediaItemOperationsService.getOperationsByItem(viewer.id, [mediaItem]),
    );
    if (!operations.get(mediaId)?.includes(Operation.download)) {
      ctx.status = 403;
      ctx.body = { error: AppErrorCollection.mediaItem.MediaItemDownloadNotAvailable };
      return;
    }

    const baseStorageKey = buildMediaItemBaseStorageKey(mediaItem.ownerId, mediaItem.id);
    const storageKey = buildMediaAssetStorageKey(baseStorageKey, MediaAssetKind.original);
    const defaultName = `homeroll-${mediaItem.id.substring(0, 8)}`;
    const name = mediaItem.originalFileName || `${defaultName}.${MIME_TO_EXT[mediaItem.mimeType]}`;
    const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
    const ResponseContentDisposition = `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
    const ResponseContentType = mediaItem.mimeType;
    ctx.set('Cache-Control', 'no-store');
    ctx.redirect(
      await mediaStorage.getObjectDownloadUrl({
        storageKey,
        attachmentProperties: { ResponseContentDisposition, ResponseContentType },
      }),
    );
  },
});
