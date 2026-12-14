import { EntityId } from '@packages/contracts';
import { Email, RequestScopeLifeCycle } from '@packages/infrastructure';
import { UnitOfWork } from '../../infrastructure';

export type emailVerificationRow = {
  id: string;
  email: string;
  codeHash: string;
  expiresAt: string;
  consumedAt: string | null;
  attemptCount: number;
};

export interface EmailVerificationRepository extends RequestScopeLifeCycle {
  getValidVerification: (email: Email) => Promise<emailVerificationRow>;
  completeConsumption: (id: EntityId) => Promise<void>;
}

type EmailVerificationRepositoryDeps = { uow: UnitOfWork };

export const build__EmailVerificationRepository = ({
  uow,
}: EmailVerificationRepositoryDeps): EmailVerificationRepository => ({
  getValidVerification: async (email: string) => {
    return uow
      .db()('emailVerification')
      .where({ email, consumedAt: null })
      .andWhere('expiresAt', '>', uow.db().fn.now())
      .first<emailVerificationRow>();
  },
  completeConsumption: async (id: EntityId) => {
    return uow.db()('emailVerification').where({ id }).update({ consumedAt: uow.db().fn.now() });
  },
});
