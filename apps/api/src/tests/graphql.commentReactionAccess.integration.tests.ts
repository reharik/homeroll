/**
 * Integration coverage for who may comment on and react to a photo, driven through the
 * GraphQL mutations against real Postgres so the resolver, the service and the uow
 * finalize path all run:
 *  - addComment: a reply's parent must be on the photo the command names,
 *  - toggleReaction (addReaction): the viewer must be able to view the photo, or for a
 *    reaction on a comment, the photo that comment is on.
 *
 * OWNER owns photo P1 and photo P2. MEMBER is given P1 but never P2. STRANGER is given nothing.
 *
 * A successful addComment also toggles a COMMENT reaction on the photo, so reaction
 * assertions are always about one user, compared before and after the call under test.
 *
 * There is no view-only case: no share mutation accepts an operation set, and
 * UserAuthorization.create always grants [comment].
 */
import { randomUUID } from 'node:crypto';

import { ContractError, MediaItemStatus } from '@packages/contracts';
import type { Knex } from 'knex';

import { createExecuteGraphQL } from './executeGQL';
import { setupGraphqlIntegrationTests } from './graphqlIntegrationTestSetup';
import {
  MINIMAL_PNG_1X1,
  presignMediaUpload,
  seedIntegrationTestUploadedObject,
} from './integrationMediaObjectTestHelper';
import type { IntegrationTestMediaStorage } from './integrationTestMediaStorage';
import { resetIntegrationTestDb } from './resetDb';
import { TEST_VIEWER_1_ID, TEST_VIEWER_A_ID, TEST_VIEWER_B_ID } from './testViewerIds';

const MEMBER_EMAIL = 'test-viewer-a@example.test';
const STRANGER_EMAIL = 'test-viewer-b@example.test';

type Actor = { id: string; context: Record<string, unknown> };

// Seeded, always-present test users (see ensureTestViewerUsers).
const OWNER: Actor = { id: TEST_VIEWER_1_ID, context: { isLoggedIn: true } };
const MEMBER: Actor = {
  id: TEST_VIEWER_A_ID,
  context: {
    isLoggedIn: true,
    user: { id: TEST_VIEWER_A_ID, firstName: 'Viewer', lastName: 'A', email: MEMBER_EMAIL },
  },
};
const STRANGER: Actor = {
  id: TEST_VIEWER_B_ID,
  context: {
    isLoggedIn: true,
    user: { id: TEST_VIEWER_B_ID, firstName: 'Viewer', lastName: 'B', email: STRANGER_EMAIL },
  },
};

const finalizeMediaUploadMutation = `
  mutation FinalizeMedia($id: ID!) {
    finalizeMediaUpload(input: { mediaItemId: $id }) {
      errors { code }
    }
  }
`;

const shareMediaItemsMutation = `
  mutation ShareMediaItems($input: GrantUserAuthorizationsForMediaItemsInput!) {
    grantUserAuthorizationsForMediaItems(input: $input) {
      errors { code }
    }
  }
`;

const createAlbumMutation = `
  mutation CreateAlbum($input: CreateAlbumInput!) {
    createAlbum(input: $input) {
      data { albumId }
      errors { code }
    }
  }
`;

const addMediaItemsToAlbumMutation = `
  mutation AddItems($input: AddMediaItemsToAlbumInput!) {
    AddMediaItemsToAlbum(input: $input) {
      errors { code }
    }
  }
`;

const shareAlbumMutation = `
  mutation ShareAlbum($input: GrantUserAuthorizationForAlbumInput!) {
    grantUserAuthorizationForAlbum(input: $input) {
      errors { code }
    }
  }
`;

const revokeShareMutation = `
  mutation Revoke($input: RevokeShareAuthenticationInput!) {
    RevokeShareAuthentication(input: $input) {
      errors { code }
    }
  }
`;

const addCommentMutation = `
  mutation AddComment($input: AddCommentInput!) {
    addComment(input: $input) {
      data { entityId }
      errors { code }
    }
  }
`;

const addReactionMutation = `
  mutation AddReaction($input: AddReactionInput!) {
    addReaction(input: $input) {
      data { targetType targetId }
      errors { code }
    }
  }
`;

type MutationResult<T = unknown> = { data?: T | null; errors?: { code: string }[] | null };
type ReactionTarget = { targetType: 'MEDIA_ITEM' | 'COMMENT'; targetId: string };
type ReactionRow = { targetType: unknown; targetId: string; emoji: unknown };

describe('comment and reaction access (integration)', () => {
  let database: Knex;
  let executeGraphQL: ReturnType<typeof createExecuteGraphQL>;
  let integrationTestMediaStorage: IntegrationTestMediaStorage;
  let p1: string;
  let p2: string;

  /** Runs one mutation, fails on a GraphQL-level error, and returns its payload. */
  const mutate = async <T>(
    name: string,
    query: string,
    variables: Record<string, unknown>,
    actor: Actor,
  ): Promise<MutationResult<T>> => {
    const { json } = await executeGraphQL<Record<string, MutationResult<T>>>({
      query,
      variables,
      context: actor.context,
    });
    expect(json.errors).toBeUndefined();
    const result = json.data?.[name];
    if (!result) throw new Error(`expected a ${name} payload`);
    return result;
  };

  /** For setup steps, which must not fail quietly. */
  const mutateOk = async <T>(
    name: string,
    query: string,
    variables: Record<string, unknown>,
    actor: Actor,
  ): Promise<T | null | undefined> => {
    const result = await mutate<T>(name, query, variables, actor);
    expect(result.errors ?? []).toEqual([]);
    return result.data;
  };

  const createPhoto = async (): Promise<string> => {
    const { item } = await presignMediaUpload(executeGraphQL, OWNER.context);
    if (!item) throw new Error('expected a presigned media item');
    const { mediaItemId } = item;
    await seedIntegrationTestUploadedObject(
      database,
      integrationTestMediaStorage,
      mediaItemId,
      MINIMAL_PNG_1X1,
    );
    await mutateOk('finalizeMediaUpload', finalizeMediaUploadMutation, { id: mediaItemId }, OWNER);
    // The worker that advances PROCESSING → READY does not run here, and the share path
    // refuses non-READY items. Promote directly, as the worker would.
    await database('mediaItem')
      .where({ id: mediaItemId })
      .update({ status: MediaItemStatus.ready.value });
    return mediaItemId;
  };

  const shareP1WithMember = () =>
    mutateOk(
      'grantUserAuthorizationsForMediaItems',
      shareMediaItemsMutation,
      { input: { mediaItemIds: [p1], grantedToHandles: [MEMBER_EMAIL] } },
      OWNER,
    );

  const memberAccessGrant = async (): Promise<{ id: string; albumId: string }> => {
    const rows = await database('accessGrant')
      .where({ grantedToUser: MEMBER.id })
      .select<{ id: string; albumId: string }[]>(['id', 'albumId']);
    expect(rows).toHaveLength(1);
    return rows[0];
  };

  const revokeMemberShare = async (): Promise<void> => {
    const { id, albumId } = await memberAccessGrant();
    await mutateOk(
      'RevokeShareAuthentication',
      revokeShareMutation,
      { input: { albumId, authorizationId: id } },
      OWNER,
    );
  };

  const comment = (actor: Actor, targetId: string, parentCommentId?: string) =>
    mutate<{ entityId: string }>(
      'addComment',
      addCommentMutation,
      { input: { targetType: 'MEDIA_ITEM', targetId, parentCommentId, body: 'hello' } },
      actor,
    );

  const commentByOwner = async (targetId: string): Promise<string> => {
    const { data, errors } = await comment(OWNER, targetId);
    expect(errors ?? []).toEqual([]);
    if (!data) throw new Error('expected a comment id');
    return data.entityId;
  };

  const react = (actor: Actor, target: ReactionTarget) =>
    mutate<ReactionTarget>(
      'addReaction',
      addReactionMutation,
      { input: { ...target, emoji: 'HEART' } },
      actor,
    );

  const photo = (targetId: string): ReactionTarget => ({ targetType: 'MEDIA_ITEM', targetId });
  const onComment = (targetId: string): ReactionTarget => ({ targetType: 'COMMENT', targetId });

  const reactionsBy = (actor: Actor) =>
    database('reaction')
      .where({ userId: actor.id })
      .orderBy('id')
      .select<ReactionRow[]>(['targetType', 'targetId', 'emoji']);

  const heartsBy = (actor: Actor, { targetType, targetId }: ReactionTarget) =>
    database('reaction').where({ userId: actor.id, targetType, targetId, emoji: 'HEART' });

  const commentIds = async (): Promise<string[]> =>
    (await database('comment').orderBy('id').select<{ id: string }[]>('id')).map((r) => r.id);

  /** Sharing and commenting notify too; start the call under test from empty tables. */
  const clearNotifications = async (): Promise<void> => {
    await database('inAppNotification').del();
    await database('asyncNotification').del();
  };

  const notificationCounts = async () => ({
    inApp: (await database('inAppNotification').select('id')).length,
    async: (await database('asyncNotification').select('id')).length,
  });

  const expectReactionAccepted = async (actor: Actor, target: ReactionTarget): Promise<void> => {
    const result = await react(actor, target);
    expect(result.errors ?? []).toEqual([]);
    expect(result.data).toEqual(target);
    expect(await heartsBy(actor, target)).toHaveLength(1);
  };

  /**
   * Compared as one object, so a failure shows everything the call let through and not
   * only the first difference.
   */
  const expectReactionRefused = async (
    actor: Actor,
    target: ReactionTarget,
    error: ContractError = ContractError.InvalidReactionTarget,
  ): Promise<void> => {
    await clearNotifications();
    const reactionsBefore = await reactionsBy(actor);

    const result = await react(actor, target);

    expect({
      errorCodes: (result.errors ?? []).map((e) => e.code),
      reactions: await reactionsBy(actor),
      notifications: await notificationCounts(),
    }).toEqual({
      errorCodes: [error.code],
      reactions: reactionsBefore,
      notifications: { inApp: 0, async: 0 },
    });
  };

  const expectCommentRefused = async (
    actor: Actor,
    targetId: string,
    error: ContractError,
    parentCommentId?: string,
  ): Promise<void> => {
    await clearNotifications();
    const commentsBefore = await commentIds();
    const reactionsBefore = await reactionsBy(actor);

    const result = await comment(actor, targetId, parentCommentId);

    expect({
      errorCodes: (result.errors ?? []).map((e) => e.code),
      comments: await commentIds(),
      reactions: await reactionsBy(actor),
      notifications: await notificationCounts(),
    }).toEqual({
      errorCodes: [error.code],
      comments: commentsBefore,
      reactions: reactionsBefore,
      notifications: { inApp: 0, async: 0 },
    });
  };

  beforeAll(async () => {
    const setup = await setupGraphqlIntegrationTests();
    executeGraphQL = setup.executeGraphQL;
    database = setup.container.resolve('database');
    integrationTestMediaStorage = setup.integrationTestMediaStorage;
  });

  beforeEach(async () => {
    p1 = await createPhoto();
    p2 = await createPhoto();
  });

  afterEach(async () => {
    await resetIntegrationTestDb(database, undefined, () => integrationTestMediaStorage.clear());
  });

  describe('When commenting on a photo', () => {
    beforeEach(async () => {
      await shareP1WithMember();
    });

    it('should let MEMBER reply to a comment on P1 when naming P1', async () => {
      const parentCommentId = await commentByOwner(p1);

      const { data, errors } = await comment(MEMBER, p1, parentCommentId);

      expect(errors ?? []).toEqual([]);
      const row = await database('comment')
        .where({ id: data?.entityId })
        .first<{ targetId: string; parentCommentId: string; authorId: string }>();
      expect(row).toMatchObject({ targetId: p1, parentCommentId, authorId: MEMBER.id });
    });

    it('should refuse MEMBER naming P1 with a parent comment that is on P2', async () => {
      const parentOnP2 = await commentByOwner(p2);

      await expectCommentRefused(MEMBER, p1, ContractError.InvalidCommentTarget, parentOnP2);
    });

    it('should refuse MEMBER naming P2 with a parent comment that is on P2', async () => {
      const parentOnP2 = await commentByOwner(p2);

      await expectCommentRefused(MEMBER, p2, ContractError.MediaItemNotAuthorized, parentOnP2);
    });

    it('should refuse STRANGER commenting on P1', async () => {
      await expectCommentRefused(STRANGER, p1, ContractError.MediaItemNotAuthorized);
    });

    // Not hidden: a photo the viewer cannot see answers MediaItemNotAuthorized (above).
    it('should answer MediaItemNotFound when the photo does not exist', async () => {
      await expectCommentRefused(STRANGER, randomUUID(), ContractError.MediaItemNotFound);
    });
  });

  describe('When reacting to a photo', () => {
    beforeEach(async () => {
      await shareP1WithMember();
    });

    it('should let OWNER react to P1', async () => {
      await expectReactionAccepted(OWNER, photo(p1));
    });

    it('should let MEMBER react to P1 and notify OWNER', async () => {
      await clearNotifications();

      await expectReactionAccepted(MEMBER, photo(p1));

      // Shows the empty-table assertions on refusals can fail: an accepted reaction notifies.
      const notified =
        await database('inAppNotification').select<{ viewerId: string }[]>('viewerId');
      expect(notified.map((r) => r.viewerId)).toEqual([OWNER.id]);
    });

    it('should refuse MEMBER reacting to P2', async () => {
      await expectReactionRefused(MEMBER, photo(p2));
    });

    it('should refuse STRANGER reacting to P1', async () => {
      await expectReactionRefused(STRANGER, photo(p1));
    });

    // Not hidden: a photo the viewer cannot see answers InvalidReactionTarget (above).
    it('should answer ReactionTargetNotFound when the photo does not exist', async () => {
      await expectReactionRefused(
        STRANGER,
        photo(randomUUID()),
        ContractError.ReactionTargetNotFound,
      );
    });
  });

  describe('When reacting to a comment', () => {
    beforeEach(async () => {
      await shareP1WithMember();
    });

    it('should let MEMBER react to a comment on P1', async () => {
      await expectReactionAccepted(MEMBER, onComment(await commentByOwner(p1)));
    });

    it('should refuse MEMBER reacting to a comment on P2', async () => {
      await expectReactionRefused(MEMBER, onComment(await commentByOwner(p2)));
    });

    it('should answer ReactionTargetNotFound when the comment does not exist', async () => {
      await expectReactionRefused(
        MEMBER,
        onComment(randomUUID()),
        ContractError.ReactionTargetNotFound,
      );
    });
  });

  describe('When access to the photo changes', () => {
    it('should refuse MEMBER reacting to P1 after the share is revoked', async () => {
      await shareP1WithMember();
      await revokeMemberShare();

      await expectReactionRefused(MEMBER, photo(p1));
    });

    it('should refuse MEMBER reacting to P1 after the share has expired', async () => {
      await shareP1WithMember();
      // No user-share mutation takes an expiry, so age the grant directly.
      const { id } = await memberAccessGrant();
      await database('accessGrant')
        .where({ id })
        .update({ expiresAt: new Date(Date.now() - 60_000) });

      await expectReactionRefused(MEMBER, photo(p1));
    });

    describe('and the photo is reached through a shared album', () => {
      beforeEach(async () => {
        const album = await mutateOk<{ albumId: string }>(
          'createAlbum',
          createAlbumMutation,
          { input: { title: 'Shared album' } },
          OWNER,
        );
        const albumId = album?.albumId;
        await mutateOk(
          'AddMediaItemsToAlbum',
          addMediaItemsToAlbumMutation,
          { input: { albumId, mediaItemIds: [p1] } },
          OWNER,
        );
        await mutateOk(
          'grantUserAuthorizationForAlbum',
          shareAlbumMutation,
          { input: { albumId, grantedToHandles: [MEMBER_EMAIL] } },
          OWNER,
        );
      });

      it('should let MEMBER react while the album is shared', async () => {
        await expectReactionAccepted(MEMBER, photo(p1));
      });

      it('should refuse MEMBER after the album share is revoked', async () => {
        await revokeMemberShare();

        await expectReactionRefused(MEMBER, photo(p1));
      });
    });
  });
});
