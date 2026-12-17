/**
 * HTTP-level coverage for `GET /api/media/:mediaId/:variant` — the cookie → mediaAuthMiddleware
 * → mediaGrantService → systemMediaGrantRepository path — through the real Koa app against
 * real Postgres.
 *
 * The session cookie (`token`) and the public-link cookie (`public`) are independent
 * credentials: either is enough. The regression this pins down is a signed-in non-member
 * opening a public album link and getting 403 on every image, because the middleware only
 * read the public cookie when there was no session, and hasActiveGrant never fell through to
 * the link-token check for a signed-in viewer.
 *
 * Success is a 302 to the storage URL (mediaServeController redirects), not a 200.
 */
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { AwilixContainer } from 'awilix';
import jwt from 'jsonwebtoken';
import type { Knex } from 'knex';

import type { AppCradle } from '../di/generated/ioc-composed.js';
import { setupGraphqlIntegrationTests } from './graphqlIntegrationTestSetup';
import type { IntegrationTestMediaStorage } from './integrationTestMediaStorage';
import {
  insertAlbumItem,
  insertAlbumMember,
  insertAlbumWithMember,
  insertMaterializedGrant,
  insertPublicLinkGrant,
  insertReadyMediaItem,
} from './publicLinkFixtures';
import { resetIntegrationTestDb } from './resetDb';
import { TEST_OWNER_1_ID, TEST_VIEWER_A_ID, TEST_VIEWER_B_ID } from './testViewerIds';

const OWNER_ID = TEST_OWNER_1_ID;
const MEMBER_ID = TEST_VIEWER_A_ID;
const NON_MEMBER_ID = TEST_VIEWER_B_ID;

describe('GET /api/media/:mediaId/thumbnail authorization (HTTP integration)', () => {
  let container: AwilixContainer<AppCradle>;
  let database: Knex;
  let integrationTestMediaStorage: IntegrationTestMediaStorage;
  let server: Server;
  let baseUrl: string;
  let jwtSecret: string;

  /** Album A: owned by OWNER, MEMBER is a contributor, item A is covered by link A. */
  let itemA: string;
  let linkA: string;
  /** Album B: a different album with its own link covering its own item. */
  let linkB: string;

  beforeAll(async () => {
    const setup = await setupGraphqlIntegrationTests();
    container = setup.container;
    integrationTestMediaStorage = setup.integrationTestMediaStorage;
    database = container.resolve('database');
    jwtSecret = container.resolve('config').jwtSecret;
    server = container.resolve('koaServer');
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    const albumA = randomUUID();
    itemA = randomUUID();
    await insertAlbumWithMember(database, OWNER_ID, albumA, 'Album A');
    await insertAlbumMember(database, OWNER_ID, albumA, MEMBER_ID);
    await insertReadyMediaItem(database, OWNER_ID, itemA);
    await insertAlbumItem(database, OWNER_ID, albumA, itemA);
    const a = await insertPublicLinkGrant(database, OWNER_ID, albumA);
    await insertMaterializedGrant(database, a.accessGrantId, itemA);
    linkA = a.linkToken;

    const albumB = randomUUID();
    const itemB = randomUUID();
    await insertAlbumWithMember(database, OWNER_ID, albumB, 'Album B');
    await insertReadyMediaItem(database, OWNER_ID, itemB);
    await insertAlbumItem(database, OWNER_ID, albumB, itemB);
    const b = await insertPublicLinkGrant(database, OWNER_ID, albumB);
    await insertMaterializedGrant(database, b.accessGrantId, itemB);
    linkB = b.linkToken;
  });

  afterEach(async () => {
    await resetIntegrationTestDb(database, undefined, () => integrationTestMediaStorage.clear());
  });

  const sessionFor = (userId: string): string =>
    jwt.sign({ userId, email: `${userId}@example.test` }, jwtSecret);

  /** Correct signature, `exp` a minute in the past: jwt.verify throws TokenExpiredError. */
  const expiredSessionFor = (userId: string): string =>
    jwt.sign(
      { userId, email: `${userId}@example.test`, exp: Math.floor(Date.now() / 1000) - 60 },
      jwtSecret,
    );

  const getThumbnail = async (
    mediaId: string,
    cookies: { token?: string; public?: string },
  ): Promise<Response> => {
    const cookieHeader = Object.entries(cookies)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
    return fetch(`${baseUrl}/api/media/${mediaId}/thumbnail`, {
      redirect: 'manual',
      headers: cookieHeader ? { Cookie: cookieHeader } : {},
    });
  };

  const expectServed = (res: Response, mediaId: string): void => {
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain(encodeURIComponent(mediaId));
  };

  /**
   * A revoked link and an expired link on their own album (the canonical-public-link unique
   * index allows only one live OWNER link per album, so the expired one can't share album A).
   */
  const insertDeadLink = async (
    kind: 'revoked' | 'expired',
  ): Promise<{ item: string; link: string }> => {
    const album = randomUUID();
    const item = randomUUID();
    await insertAlbumWithMember(database, OWNER_ID, album, `Dead link (${kind})`);
    await insertReadyMediaItem(database, OWNER_ID, item);
    await insertAlbumItem(database, OWNER_ID, album, item);
    const dead = await insertPublicLinkGrant(
      database,
      OWNER_ID,
      album,
      kind === 'revoked' ? { revokedAt: new Date() } : { expiresAt: new Date(Date.now() - 60_000) },
    );
    await insertMaterializedGrant(database, dead.accessGrantId, item);
    return { item, link: dead.linkToken };
  };

  // Row 1
  it('no session, no public cookie -> 401', async () => {
    const res = await getThumbnail(itemA, {});
    expect(res.status).toBe(401);
  });

  // Row 2
  it('no session, valid link for this album -> 302', async () => {
    const res = await getThumbnail(itemA, { public: linkA });
    expectServed(res, itemA);
  });

  // Row 3
  it('owner session, no public cookie -> 302', async () => {
    const res = await getThumbnail(itemA, { token: sessionFor(OWNER_ID) });
    expectServed(res, itemA);
  });

  // Row 4
  it('album member session, no public cookie -> 302', async () => {
    const res = await getThumbnail(itemA, { token: sessionFor(MEMBER_ID) });
    expectServed(res, itemA);
  });

  // Row 5
  it('non-member session, no public cookie -> 403', async () => {
    const res = await getThumbnail(itemA, { token: sessionFor(NON_MEMBER_ID) });
    expect(res.status).toBe(403);
  });

  // Row 6 — the prod bug
  it('non-member session, valid link for this album -> 302', async () => {
    const res = await getThumbnail(itemA, { token: sessionFor(NON_MEMBER_ID), public: linkA });
    expectServed(res, itemA);
  });

  describe.each([
    ['garbage string', (): string => 'not-a-jwt'],
    ['JWT past its expiry', (): string => expiredSessionFor(NON_MEMBER_ID)],
  ])('invalid session cookie (%s)', (_label, badSession) => {
    // Row 7
    it('with a valid link for this album -> 302 (falls back to the public token)', async () => {
      const res = await getThumbnail(itemA, { token: badSession(), public: linkA });
      expectServed(res, itemA);
    });

    // Row 8
    it('with no public cookie -> 401', async () => {
      const res = await getThumbnail(itemA, { token: badSession() });
      expect(res.status).toBe(401);
    });
  });

  // Row 9
  it('no session, valid link for a different album -> 403', async () => {
    const res = await getThumbnail(itemA, { public: linkB });
    expect(res.status).toBe(403);
  });

  // Row 10
  describe.each([['revoked' as const], ['expired' as const]])('no session, %s link', (kind) => {
    it('-> 403', async () => {
      const dead = await insertDeadLink(kind);
      const res = await getThumbnail(dead.item, { public: dead.link });
      expect(res.status).toBe(403);
    });
  });

  // Extra: falling back to the token still applies the live filter.
  it('non-member session, revoked link -> 403', async () => {
    const dead = await insertDeadLink('revoked');
    const res = await getThumbnail(dead.item, {
      token: sessionFor(NON_MEMBER_ID),
      public: dead.link,
    });
    expect(res.status).toBe(403);
  });

  // Extra
  it('album member session, valid link for this album -> 302', async () => {
    const res = await getThumbnail(itemA, { token: sessionFor(MEMBER_ID), public: linkA });
    expectServed(res, itemA);
  });

  // Extra: a validly signed session with no userId is no identity, but the link still counts.
  it('valid session JWT with no userId, valid link for this album -> 302', async () => {
    const tokenWithoutUser = jwt.sign({ email: 'nobody@example.test' }, jwtSecret);
    const res = await getThumbnail(itemA, { token: tokenWithoutUser, public: linkA });
    expectServed(res, itemA);
  });
});
