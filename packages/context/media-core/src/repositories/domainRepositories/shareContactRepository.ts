import { EntityId } from '@packages/contracts';
import { Email, RequestScopeLifeCycle } from '@packages/infrastructure';
import { UnitOfWork } from '../../infrastructure/repositories/unitOfWork';
import { ShareContactRow } from '../readRepositories/types';

export type ShareContactRepositoryDeps = {
  uow: UnitOfWork;
};

export interface ShareContactRepository extends RequestScopeLifeCycle {
  upsertContact: (handle: Email, userId: EntityId, contactUserId?: EntityId) => Promise<void>;
  deleteContact: (handle: Email, viewerId: EntityId) => Promise<void>;
}

export const build__ShareContactRepository = ({
  uow,
}: ShareContactRepositoryDeps): ShareContactRepository => ({
  upsertContact: async (
    handle: Email,
    userId: EntityId,
    contactUserId?: EntityId,
  ): Promise<void> => {
    await uow
      .db()<ShareContactRow>('shareContact')
      .insert({
        userId,
        contactUserId,
        handle,
        lastSharedAt: new Date(),
      })
      .onConflict(['user_id', 'handle'])
      .merge(['handle', 'lastSharedAt']);
  },
  deleteContact: async (handle: Email, viewerId: EntityId) => {
    await uow.db()('shareContact').delete().where({ userId: viewerId, handle: handle });
  },
});
