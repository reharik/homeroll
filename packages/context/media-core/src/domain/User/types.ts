import { AuditRecord, EntityId, UserStatus } from '@packages/contracts';
import { Email } from '@packages/infrastructure';

export type UserProps = {
  email: Email;
  firstName: string;
  lastName: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  postalCode?: string;
  state?: string;
  country?: string;
  passwordHash?: string;
  lastLoginAt?: Date;
  userStatus: UserStatus;
};

export type UserRecord = {
  id: EntityId;
  email: Email;
  firstName: string;
  lastName: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  postalCode?: string;
  state?: string;
  country?: string;
  passwordHash?: string;
  lastLoginAt?: Date;
  userStatus: UserStatus;
} & AuditRecord;

export type CreateUserInput = {
  email: Email;
  firstName: string;
  lastName: string;
  phone?: string;
  passwordHash?: string;
};
