import { EntityId } from '@packages/contracts';
import {
  InAppNotification,
  InAppNotificationRepository,
} from '../../../repositories/readRepositories/inAppNotificationRepository';
import { ReadServiceBase } from '../readServiceBaseType';

export interface ViewerHasInAppNotificationService extends ReadServiceBase {
  getLatest: (count: number) => Promise<InAppNotification[]>;
  getUnseen: () => Promise<InAppNotification[]>;
}

type ViewerHasInAppNotificationServiceDeps = {
  viewerId: EntityId;
  inAppNotificationRepository: InAppNotificationRepository;
};

export const build__ViewerHasInAppNotificationService = ({
  viewerId,
  inAppNotificationRepository,
}: ViewerHasInAppNotificationServiceDeps): ViewerHasInAppNotificationService => ({
  getLatest: async (limit: number): Promise<InAppNotification[]> => {
    return inAppNotificationRepository.getLatest(viewerId, limit);
  },
  getUnseen: async (): Promise<InAppNotification[]> => {
    return inAppNotificationRepository.getUnseen(viewerId);
  },
});
