import { EntityId, ok, OperationResult } from '@packages/contracts';
import { parseEmail } from '@packages/infrastructure';
import { ShareContactRepository } from '../../../repositories';
import { WriteServiceBase } from '../writeServiceBaseType';

export interface DeleteShareContactService extends WriteServiceBase {
  (handle: string): Promise<OperationResult<{ handle: string }>>;
}

type DeleteShareContactServiceDeps = {
  viewerId: EntityId;
  shareContactRepository: ShareContactRepository;
};

export const build__DeleteShareContactService =
  ({
    viewerId,
    shareContactRepository,
  }: DeleteShareContactServiceDeps): DeleteShareContactService =>
  async (handle: string) => {
    const parsedEmail = parseEmail(handle);
    if (parsedEmail) {
      void (await shareContactRepository.deleteContact(parsedEmail, viewerId));
    }
    return ok({ handle });
  };
