import type { EntityId } from '@packages/contracts';
import { UserStatus } from '@packages/contracts';
import { Email } from '@packages/infrastructure';
import { withEnumRevival } from '@reharik/smart-enum-knex';
import { UserRow } from '../../services';
import type { ReadRepositoryDeps, UserReadRepository } from './types';

export const build__UserReadRepository = ({ uow }: ReadRepositoryDeps): UserReadRepository => ({
  getById: async (userId: EntityId): Promise<UserRow | undefined> => {
    return await withEnumRevival(uow.db()<UserRow>('User').where({ id: userId }).first(), {
      userStatus: UserStatus,
    });
  },
  getByIds: async (userIds: EntityId[]): Promise<UserRow[]> => {
    return await withEnumRevival(uow.db()<UserRow>('User').whereIn('id', userIds), {
      userStatus: UserStatus,
    });
  },
  getByEmails: async (emails: Email[]): Promise<UserRow[]> => {
    return await withEnumRevival(uow.db()<UserRow>('User').whereIn('email', emails), {
      userStatus: UserStatus,
    });
  },
});
