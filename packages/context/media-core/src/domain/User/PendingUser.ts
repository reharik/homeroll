import type { ActorId, EntityId } from '@packages/contracts';
import { ContractError, fail, ok, OperationResult, UserStatus } from '@packages/contracts';
import { Email } from '@packages/infrastructure';
import { AggregateRoot } from '../AggregateRoot';
import { CreateUserInput, UserRecord } from './types';

type ActivateProps = { firstName: string; lastName: string; phone?: string; passwordHash: string };

export type PendingUserProps = {
  email: Email;
  firstName: string;
  lastName: string;
  phone?: string;
  passwordHash?: string;
  userStatus: UserStatus;
};

export class PendingUser extends AggregateRoot<UserRecord> {
  protected props: PendingUserProps;
  public readonly kind = 'pending' as const;

  #authorizationRefs: { authorizationId: EntityId; albumId: EntityId }[] = [];

  private constructor(actorId: ActorId, props: PendingUserProps, id?: EntityId) {
    super(id, actorId, 'user');
    this.props = props;
  }

  static create(input: CreateUserInput, actorId: ActorId): PendingUser {
    return new PendingUser(actorId, { ...input, userStatus: UserStatus.pending });
  }

  static rehydrate(
    record: UserRecord,
    authorizationRefs: { authorizationId: EntityId; albumId: EntityId }[],
  ): PendingUser {
    const pendingUser = new PendingUser(record.createdBy, record, record.id);
    pendingUser.rehydrateAudit(record);
    pendingUser.#authorizationRefs = authorizationRefs;

    return pendingUser;
  }

  activate(
    { firstName, lastName, phone, passwordHash }: ActivateProps,
    actorId: ActorId,
  ): OperationResult<void> {
    if (phone !== undefined) {
      const digits = phone.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 15) {
        return fail(ContractError.InvalidPhoneNumber);
      }
    }
    if (!firstName?.trim() || !lastName?.trim()) {
      return fail(ContractError.MissingFirstOrLastName);
    }

    this.props.firstName = firstName;
    this.props.lastName = lastName;
    this.props.phone = phone;
    this.props.passwordHash = passwordHash;
    this.props.userStatus = UserStatus.active;
    // Domain event is called in the album.activatePendingUserAuthorization
    this.touch(actorId);
    return ok(undefined);
  }

  firstName(): string {
    return this.props.firstName;
  }

  lastName(): string {
    return this.props.lastName;
  }

  email(): Email {
    return this.props.email;
  }

  userStatus(): UserStatus {
    return this.props.userStatus;
  }

  authorizationRefs(): { authorizationId: EntityId; albumId: EntityId }[] {
    return this.#authorizationRefs;
  }
}
