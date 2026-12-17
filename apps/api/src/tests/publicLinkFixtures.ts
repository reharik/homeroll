/**
 * Direct-insert fixtures for public-link integration tests: an album with its owner
 * membership, ready media items, album items, the public-link `access_grant`, and its
 * materialized per-item `grant` rows. Moved out of graphql.publicAccess.integration.tests.ts
 * so the media-serve HTTP tests can seed the same shapes.
 *
 * `actorId` fills the audit columns (createdBy/updatedBy/grantedBy) and is the album owner.
 */
import { randomUUID } from 'node:crypto';

import { AlbumMemberRole, MediaItemStatus, MediaKind } from '@packages/contracts';
import type { Knex } from 'knex';

const now = () => new Date();

export const insertAlbumWithMember = async (
  database: Knex,
  actorId: string,
  albumId: string,
  title: string,
): Promise<void> => {
  const at = now();
  await database('album').insert({
    id: albumId,
    title,
    createdAt: at,
    updatedAt: at,
    createdBy: actorId,
    updatedBy: actorId,
  });
  await database('albumMember').insert({
    id: randomUUID(),
    albumId,
    userId: actorId,
    role: AlbumMemberRole.owner.value,
    createdAt: at,
    updatedAt: at,
    createdBy: actorId,
    updatedBy: actorId,
  });
};

/** A non-owner membership row for `userId`, added by `actorId`. */
export const insertAlbumMember = async (
  database: Knex,
  actorId: string,
  albumId: string,
  userId: string,
  role: AlbumMemberRole = AlbumMemberRole.contributor,
): Promise<void> => {
  const at = now();
  await database('albumMember').insert({
    id: randomUUID(),
    albumId,
    userId,
    role: role.value,
    createdAt: at,
    updatedAt: at,
    createdBy: actorId,
    updatedBy: actorId,
  });
};

/** `ownerId` defaults to the actor. */
export const insertReadyMediaItem = async (
  database: Knex,
  actorId: string,
  mediaItemId: string,
  ownerId: string = actorId,
): Promise<void> => {
  const at = now();
  await database('mediaItem').insert({
    id: mediaItemId,
    ownerId,
    kind: MediaKind.photo.value,
    mimeType: 'image/jpeg',
    sizeBytes: 1,
    width: 1,
    height: 1,
    status: MediaItemStatus.ready.value,
    createdAt: at,
    updatedAt: at,
    createdBy: actorId,
    updatedBy: actorId,
  });
};

export const insertAlbumItem = async (
  database: Knex,
  actorId: string,
  albumId: string,
  mediaItemId: string,
): Promise<string> => {
  const at = now();
  const id = randomUUID();
  await database('albumItem').insert({
    id,
    albumId,
    mediaItemId,
    orderIndex: '1000000000000',
    createdAt: at,
    updatedAt: at,
    createdBy: actorId,
    updatedBy: actorId,
  });
  return id;
};

/**
 * The public link itself: an album-scoped access_grant whose grantee is a token rather
 * than a user — kind 'PUBLIC' under the discriminator model (migration 0024:
 * granted_to_user NULL, link_token NOT NULL, kind NOT NULL with no default).
 */
export const insertPublicLinkGrant = async (
  database: Knex,
  actorId: string,
  albumId: string,
  overrides: { expiresAt?: Date; revokedAt?: Date } = {},
): Promise<{ accessGrantId: string; linkToken: string }> => {
  const at = now();
  const accessGrantId = randomUUID();
  const linkToken = `hashed-token-${randomUUID()}`;
  await database('accessGrant').insert({
    id: accessGrantId,
    albumId,
    mediaItemId: null,
    grantedBy: actorId,
    grantedToUser: null,
    linkToken,
    kind: 'PUBLIC',
    // OWNER: this seeds the canonical owner-minted link (0026 made origin NOT NULL).
    origin: 'OWNER',
    // COMMENT, not VIEW: the DB CHECK admits 'VIEW' but the domain Operation
    // smart-enum has no such member, so revival throws on read. Mirror the client.
    operations: ['COMMENT'],
    expiresAt: overrides.expiresAt ?? null,
    revokedAt: overrides.revokedAt ?? null,
    createdAt: at,
    updatedAt: at,
    createdBy: actorId,
    updatedBy: actorId,
  });
  return { accessGrantId, linkToken };
};

/**
 * Materialized per-item grant. `getPublicMediaItem` joins through this, so an album
 * item is only reachable as a single media item once its row exists. The `grant` table
 * has no audit columns, so there is no actorId here.
 */
export const insertMaterializedGrant = async (
  database: Knex,
  accessGrantId: string,
  mediaItemId: string,
): Promise<void> => {
  await database('grant').insert({
    id: randomUUID(),
    mediaItemId,
    accessGrantId,
    grantedToUser: null,
    // COMMENT, not VIEW — see insertPublicLinkGrant.
    operations: ['COMMENT'],
    createdAt: now(),
  });
};
