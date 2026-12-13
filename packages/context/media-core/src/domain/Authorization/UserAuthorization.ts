import {
  ActorId,
  AppErrorCollection,
  AuthorizationKind,
  AuthorizationOrigin,
  EntityId,
  fail,
  ok,
  Operation,
  OperationResult,
} from '@packages/contracts';
import { DomainEntity } from '../DomainEntity';
import { AuthorizationProps, AuthorizationRecord, CreateAuthorizationInput } from './Authorization';

export type UserAuthorizationProps = AuthorizationProps & {
  grantedToUser: EntityId;
  linkToken: undefined;
  kind: typeof AuthorizationKind.user;
  origin: typeof AuthorizationOrigin.owner;
};

export type UserAuthorizationRecord = AuthorizationRecord & {
  grantedToUser: EntityId;
  linkToken: undefined;
  kind: typeof AuthorizationKind.user;
  origin: typeof AuthorizationOrigin.owner;
};

export type CreateUserAuthorizationInput = CreateAuthorizationInput & {
  grantedToUser: EntityId;
};

export class UserAuthorization extends DomainEntity<UserAuthorizationRecord> {
  protected props: UserAuthorizationProps;

  private constructor(actorId: ActorId, props: UserAuthorizationProps, id?: EntityId) {
    super(id, actorId, 'access_grant');
    this.props = props;
  }

  static create(input: CreateUserAuthorizationInput, actorId: ActorId): UserAuthorization {
    return new UserAuthorization(actorId, {
      createdAt: new Date(),
      updatedAt: new Date(),
      createdBy: actorId,
      updatedBy: actorId,
      //TODO: EVENTUALLY ADD PERMS INTO THE FORM
      operations: [Operation.comment],
      grantedToUser: input.grantedToUser,
      grantedBy: actorId,
      label: input.label,
      albumId: input.albumId,
      linkToken: undefined,
      kind: AuthorizationKind.user,
      origin: AuthorizationOrigin.owner,
    });
  }

  static rehydrate(record: UserAuthorizationRecord): UserAuthorization {
    const asset = new UserAuthorization(record.createdBy, record, record.id);
    asset.rehydrateAudit(record);
    return asset;
  }
  grantedToUser(): EntityId {
    return this.props.grantedToUser;
  }

  operations(): Operation[] {
    return this.props.operations;
  }

  updateOperations(operations: Operation[], actorId: ActorId): OperationResult<undefined> {
    this.props.operations = operations;
    this.touch(actorId);
    return ok(undefined);
  }

  label(): string | undefined {
    return this.props.label;
  }
  updateLabel(label: string, actorId: ActorId): OperationResult<undefined> {
    this.props.label = label;
    this.touch(actorId);
    return ok(undefined);
  }

  updateExpireDate(expiredDate: Date, actorId: ActorId): OperationResult<undefined> {
    if (expiredDate < new Date()) {
      return fail(AppErrorCollection.authorization.ExpireDateCannotBeInPast);
    }
    if (this.props.revokedAt) {
      return fail(AppErrorCollection.authorization.CannotUpdateExpiredDateIfRevoked);
    }
    this.props.expiresAt = expiredDate;
    this.touch(actorId);
    return ok(undefined);
  }

  revokeAuthorization(actorId: ActorId): OperationResult<undefined> {
    if (this.props.expiresAt && this.props.expiresAt < new Date()) {
      return fail(AppErrorCollection.authorization.CannotRevokeAuthorizationIfAlreadyExpired);
    }
    this.props.revokedAt = new Date();
    this.touch(actorId);
    return ok(undefined);
  }

  albumId(): EntityId | undefined {
    return this.props.albumId;
  }
  expiresAt(): Date | undefined {
    return this.props.expiresAt;
  }
  revokedAt(): Date | undefined {
    return this.props.revokedAt;
  }
  createdAt(): Date | undefined {
    return this.props.createdAt;
  }
}
