import { AppErrorCollection, MediaAssetKind } from '@packages/contracts';
import { buildMediaAssetStorageKey } from '@packages/media-core';
import jwt from 'jsonwebtoken';
import type { Context, Next } from 'koa';
import type { Config } from '../config.js';
import type { MediaGrantService } from '../services/mediaGrantService.js';

export type MediaAuthMiddleware = (ctx: Context, next: Next) => Promise<void>;

type MediaAuthMiddlewareDeps = {
  mediaGrantService: MediaGrantService;
  config: Config;
};

export const build__MediaAuthMiddleware =
  ({ mediaGrantService, config }: MediaAuthMiddlewareDeps): MediaAuthMiddleware =>
  async (ctx: Context, next: Next): Promise<void> => {
    // Extract viewer identity from JWT — local verify, no DB hit
    const sessionToken = ctx.cookies.get('token');
    const publicToken = ctx.cookies.get('public');

    let viewerId: string | undefined;
    if (sessionToken) {
      try {
        viewerId = (jwt.verify(sessionToken, config.jwtSecret) as { userId?: string }).userId;
      } catch {
        // invalid/expired session: fall through to the public token, if any
      }
    }
    const { mediaId, variant } = ctx.params as { mediaId: string; variant: string };
    if (!viewerId && !publicToken) {
      ctx.throw(401);
    }

    const variantEnum = MediaAssetKind.tryFromKey(variant);
    if (!variantEnum || !variantEnum.viewable) {
      ctx.status = 404;
      return;
    }

    const decision = await mediaGrantService.authorizeView({
      mediaId,
      viewerId,
      token: publicToken,
    });
    if (!decision.success) {
      switch (decision.error) {
        case AppErrorCollection.mediaItem.MediaItemNotFound:
          ctx.throw(404, decision.error.display);
          return;
        case AppErrorCollection.mediaItem.InvalidMediaAssetKind:
          ctx.throw(400, decision.error.display);
          return;
        case AppErrorCollection.mediaItem.MediaItemNotAuthorized:
        default:
          ctx.throw(403, decision.error.display);
          return;
      }
    }

    const s3Url = buildMediaAssetStorageKey(decision.value, variantEnum);
    ctx.state.authorizedMediaPath = s3Url;
    await next();
  };
