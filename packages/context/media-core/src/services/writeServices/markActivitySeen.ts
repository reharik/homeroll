import { EntityId, ok, OperationResult } from '@packages/contracts';
import { InAppNotificationRepository } from '../../repositories/readRepositories/inAppNotificationRepository';
import { WriteServiceBase } from './writeServiceBaseType';

export interface MarkActivitySeen extends WriteServiceBase {
  markMediaItemSeen: (mediaItemId: EntityId) => Promise<OperationResult<{ success: boolean }>>;
  markAlbumSeen: (albumId: EntityId) => Promise<OperationResult<{ success: boolean }>>;
  markAllSeen: () => Promise<OperationResult<{ success: boolean }>>;
}

type MarkActivitySeenDeps = {
  viewerId: EntityId;
  inAppNotificationRepository: InAppNotificationRepository;
};

export const build__MarkActivitySeen = ({
  inAppNotificationRepository,
  viewerId,
}: MarkActivitySeenDeps): MarkActivitySeen => {
  return {
    // inAppNotificationService
    markMediaItemSeen: async (mediaItemId) => {
      await inAppNotificationRepository.markSeenWhere({ viewerId, mediaItemId });
      return ok({ success: true });
    },
    markAlbumSeen: async (albumId) => {
      await inAppNotificationRepository.markSeenWhere({ viewerId, albumId });
      return ok({ success: true });
    },

    markAllSeen: async () => {
      await inAppNotificationRepository.markAllSeen(viewerId);
      return ok({ success: true });
    },
  };
};
