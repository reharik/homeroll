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
import crypto from 'crypto';
import { DomainEntity } from '../DomainEntity';
import { AuthorizationProps, AuthorizationRecord, CreateAuthorizationInput } from './Authorization';
import { PublicLinkAuthorization } from './PublicLinkAuthorization';
import { UserAuthorization } from './UserAuthorization';

export type PendingUserAuthorizationProps = AuthorizationProps & {
  grantedToUser: EntityId;
  linkToken: string;
  kind: typeof AuthorizationKind.pending;
  origin: typeof AuthorizationOrigin.owner;
};

export type PendingUserAuthorizationRecord = AuthorizationRecord & {
  grantedToUser: EntityId;
  linkToken: string;
  kind: typeof AuthorizationKind.pending;
  origin: typeof AuthorizationOrigin.owner;
};

export type CreatePendingUserAuthorizationInput = CreateAuthorizationInput & {
  grantedToUser: EntityId;
};

export class PendingUserAuthorization extends DomainEntity<PendingUserAuthorizationRecord> {
  protected props: PendingUserAuthorizationProps;

  private constructor(actorId: ActorId, props: PendingUserAuthorizationProps, id?: EntityId) {
    super(id, actorId, 'access_grant');
    this.props = props;
  }

  static create(
    input: CreatePendingUserAuthorizationInput,
    actorId: ActorId,
  ): PendingUserAuthorization {
    const linkToken = crypto.randomBytes(16).toString('hex');
    return new PendingUserAuthorization(actorId, {
      createdAt: new Date(),
      updatedAt: new Date(),
      createdBy: actorId,
      updatedBy: actorId,
      //TODO: EVENTUALLY ADD PERMS INTO THE FORM

      operations: [Operation.comment],
      grantedToUser: input.grantedToUser,
      linkToken,
      grantedBy: actorId,
      label: input.label,
      albumId: input.albumId,
      kind: AuthorizationKind.pending,
      origin: AuthorizationOrigin.owner,
    });
  }

  static rehydrate(record: PendingUserAuthorizationRecord): PendingUserAuthorization {
    const asset = new PendingUserAuthorization(record.createdBy, record, record.id);
    asset.rehydrateAudit(record);
    return asset;
  }
  grantedToUser(): EntityId {
    return this.props.grantedToUser;
  }

  grantedBy(): EntityId {
    return this.props.grantedBy;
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

  albumId(): EntityId {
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
  convertAndCreate(actorId: EntityId): {
    userAuthorization: UserAuthorization;
    publicLinkAuthorization: PublicLinkAuthorization;
  } {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { linkToken, kind: kindA, ...uaProps } = this.props;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { grantedToUser, kind: kindB, ...plaProps } = this.props;
    const publicLinkAuthProps = {
      ...plaProps,
      ...this.exportAudit(),
      grantedToUser: null,
      id: this.id(),
      kind: AuthorizationKind.public,
      origin: AuthorizationOrigin.converted,
    };
    const ua = UserAuthorization.create(uaProps, actorId);
    const pla = PublicLinkAuthorization.fromConverted(publicLinkAuthProps, actorId);
    return { userAuthorization: ua, publicLinkAuthorization: pla };
  }
}
