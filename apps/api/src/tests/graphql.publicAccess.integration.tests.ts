/**
 * Integration coverage for the `publicAccess` query — the unauthenticated share-link
 * read path — against real Postgres.
 *
 * Replaces the old `graphql.shareLink` suite, which was written against a design that
 * migration 0018 removed (a `share_link` / `share_link_grant` pair behind a
 * `shareLink(token:)` root field). Public access is now a single `access_grant` row
 * carrying `link_token`; its id IS the `publicLinkId` the request is scoped to.
 *
 * What this pins down:
 *  - the happy path resolves the grant, its album, and the album's items,
 *  - `mediaItem(id:)` is gated by the materialized `grant` rows — an item the link
 *    does not cover is NOT reachable through it,
 *  - revoked and expired links stop resolving,
 *  - the token → publicAccessId lookup (what the Koa layer does before GraphQL runs)
 *    honours the same revoked/expired filters.
 */
import { randomUUID } from 'node:crypto';

import { AlbumItemSortBy, SortDir } from '@packages/contracts';
import type { TokenAccessReadRepository } from '@packages/media-core';
import type { AwilixContainer } from 'awilix';
import type { Knex } from 'knex';

import type { AppCradle } from '../di/generated/ioc-composed.js';
import { createExecuteGraphQL } from './executeGQL';
import { setupGraphqlIntegrationTests } from './graphqlIntegrationTestSetup';
import type { IntegrationTestMediaStorage } from './integrationTestMediaStorage';
import {
  insertAlbumItem,
  insertAlbumWithMember,
  insertMaterializedGrant,
  insertPublicLinkGrant,
  insertReadyMediaItem,
} from './publicLinkFixtures';
import { resetIntegrationTestDb } from './resetDb';
import { TEST_VIEWER_1_ID } from './testViewerIds';

/** The context factory only enters public mode when this header is present. */
const PUBLIC_HEADERS = { 'X-Access-Mode': 'public' };

const publicAccessQuery = `
  query PublicAccess($collectionInfo: PublicAlbumItemCollectionInput!) {
    publicAccess {
      id
      albumId
      grantedBy
      album {
        id
        title
        itemCount
        items(input: { collectionInfo: $collectionInfo }) {
          totalCount
          nodes {
            id
            mediaItem {
              id
              status
            }
          }
        }
      }
    }
  }
`;

const publicMediaItemQuery = `
  query PublicMediaItem($id: ID!) {
    publicAccess {
      mediaItem(id: $id) {
        id
        kind
        status
      }
    }
  }
`;

const collectionInfo = {
  pageInfo: { limit: 10, offset: 0 },
  sortBy: AlbumItemSortBy.createdAt.value,
  sortDir: SortDir.asc.value,
};

describe('publicAccess query (integration)', () => {
  const viewerId = TEST_VIEWER_1_ID;

  let executeGraphQL: ReturnType<typeof createExecuteGraphQL>;
  let container: AwilixContainer<AppCradle>;
  let database: Knex;
  let tokenAccessReadRepository: TokenAccessReadRepository;
  let integrationTestMediaStorage: IntegrationTestMediaStorage;

  beforeAll(async () => {
    const setup = await setupGraphqlIntegrationTests();
    container = setup.container;
    executeGraphQL = setup.executeGraphQL;
    database = container.resolve('database');
    tokenAccessReadRepository = container.resolve('tokenAccessReadRepository');
    integrationTestMediaStorage = setup.integrationTestMediaStorage;
  });

  afterEach(async () => {
    await resetIntegrationTestDb(database, undefined, () => integrationTestMediaStorage.clear());
  });

  const queryPublicAccess = (publicAccessId: string) =>
    executeGraphQL({
      query: publicAccessQuery,
      variables: { collectionInfo },
      context: { isLoggedIn: false, publicAccessId },
      headers: PUBLIC_HEADERS,
    });

  describe('When the link is active', () => {
    it('should resolve the grant, its album, and the album items', async () => {
      const albumId = randomUUID();
      const mediaItemId = randomUUID();
      await insertAlbumWithMember(database, viewerId, albumId, 'Holiday');
      await insertReadyMediaItem(database, viewerId, mediaItemId);
      const albumItemId = await insertAlbumItem(database, viewerId, albumId, mediaItemId);
      const { accessGrantId } = await insertPublicLinkGrant(database, viewerId, albumId);

      const { response, json } = await queryPublicAccess(accessGrantId);

      expect(response.status).toBe(200);
      expect(json.errors).toBeUndefined();
      expect(json.data?.publicAccess).toEqual(
        expect.objectContaining({
          id: accessGrantId,
          albumId,
          grantedBy: viewerId,
        }),
      );
      expect(json.data?.publicAccess?.album).toEqual(
        expect.objectContaining({ id: albumId, title: 'Holiday' }),
      );
      expect(json.data?.publicAccess?.album?.items?.totalCount).toBe(1);
      expect(json.data?.publicAccess?.album?.items?.nodes).toEqual([
        expect.objectContaining({
          id: albumItemId,
          mediaItem: expect.objectContaining({ id: mediaItemId }),
        }),
      ]);
    });
  });

  describe('When the link has been revoked', () => {
    it('should not resolve public access', async () => {
      const albumId = randomUUID();
      await insertAlbumWithMember(database, viewerId, albumId, 'Revoked');
      const { accessGrantId } = await insertPublicLinkGrant(database, viewerId, albumId, {
        revokedAt: new Date(),
      });

      const { json } = await queryPublicAccess(accessGrantId);

      // The resolver throws rather than returning null, so this surfaces as a GraphQL error.
      expect(json.errors).toBeDefined();
      expect(json.data?.publicAccess ?? null).toBeNull();
    });
  });

  describe('When the link has expired', () => {
    it('should not resolve public access', async () => {
      const albumId = randomUUID();
      await insertAlbumWithMember(database, viewerId, albumId, 'Expired');
      const { accessGrantId } = await insertPublicLinkGrant(database, viewerId, albumId, {
        expiresAt: new Date(Date.now() - 60_000),
      });

      const { json } = await queryPublicAccess(accessGrantId);

      expect(json.errors).toBeDefined();
      expect(json.data?.publicAccess ?? null).toBeNull();
    });
  });

  describe('When public mode is requested with no publicAccessId', () => {
    it('should reject the request at the context boundary', async () => {
      const { json } = await executeGraphQL({
        query: publicAccessQuery,
        variables: { collectionInfo },
        context: { isLoggedIn: false },
        headers: PUBLIC_HEADERS,
      });

      expect(json.errors).toBeDefined();
      expect(json.data?.publicAccess ?? null).toBeNull();
    });
  });

  describe('mediaItem(id:) gating', () => {
    it('should return an item the link covers and reject one it does not', async () => {
      const albumId = randomUUID();
      const coveredId = randomUUID();
      const uncoveredId = randomUUID();
      await insertAlbumWithMember(database, viewerId, albumId, 'Gated');
      await insertReadyMediaItem(database, viewerId, coveredId);
      await insertReadyMediaItem(database, viewerId, uncoveredId);
      await insertAlbumItem(database, viewerId, albumId, coveredId);
      await insertAlbumItem(database, viewerId, albumId, uncoveredId);
      const { accessGrantId } = await insertPublicLinkGrant(database, viewerId, albumId);
      // Only the covered item gets a materialized grant row.
      await insertMaterializedGrant(database, accessGrantId, coveredId);

      const covered = await executeGraphQL({
        query: publicMediaItemQuery,
        variables: { id: coveredId },
        context: { isLoggedIn: false, publicAccessId: accessGrantId },
        headers: PUBLIC_HEADERS,
      });
      expect(covered.json.errors).toBeUndefined();
      expect(covered.json.data?.publicAccess?.mediaItem).toEqual(
        expect.objectContaining({ id: coveredId }),
      );

      const uncovered = await executeGraphQL({
        query: publicMediaItemQuery,
        variables: { id: uncoveredId },
        context: { isLoggedIn: false, publicAccessId: accessGrantId },
        headers: PUBLIC_HEADERS,
      });
      // Being in the album is not enough — the link must actually grant the item.
      expect(uncovered.json.errors).toBeDefined();
      expect(uncovered.json.data?.publicAccess?.mediaItem ?? null).toBeNull();
    });
  });

  describe('token lookup (the pre-GraphQL step the Koa layer performs)', () => {
    it('should resolve an active token to its grant id and drop it once revoked', async () => {
      const albumId = randomUUID();
      await insertAlbumWithMember(database, viewerId, albumId, 'Token');
      const { accessGrantId, linkToken } = await insertPublicLinkGrant(database, viewerId, albumId);

      await expect(tokenAccessReadRepository.getTokenAccessIdByToken(linkToken)).resolves.toEqual({
        tokenAccessId: accessGrantId,
      });

      await database('accessGrant').where({ id: accessGrantId }).update({ revokedAt: new Date() });

      await expect(
        tokenAccessReadRepository.getTokenAccessIdByToken(linkToken),
      ).resolves.toBeUndefined();
    });
  });
});
