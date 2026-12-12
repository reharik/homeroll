import Router from '@koa/router';
import { requireAuth } from '../middleware/routeGuards.js';
import { invoke } from './invoker.js';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface MediaDownloadRouter extends Router {}

export const build__MediaDownloadRouter = (): MediaDownloadRouter => {
  const router = new Router();

  router.get(
    '/download/media/:mediaId',
    requireAuth(),
    invoke('mediaDownloadController', 'download'),
  );

  return router;
};
