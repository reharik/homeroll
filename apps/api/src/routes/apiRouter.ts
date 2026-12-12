import Router from '@koa/router';
import { AuthRouter } from './authRouter';
import { MediaDownloadRouter } from './mediaDownloadRouter';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface APIRouter extends Router {}
const mountRouter = (parent: Router, child: Router) => {
  parent.use(child.routes());
  parent.use(child.allowedMethods());
};

type ApiRoutesDeps = {
  authRouter: AuthRouter;
  mediaDownloadRouter: MediaDownloadRouter;
};

export const build__ApiRouter = ({ authRouter, mediaDownloadRouter }: ApiRoutesDeps): APIRouter => {
  const apiRouter = new Router({ prefix: '/api' });
  mountRouter(apiRouter, mediaDownloadRouter);
  mountRouter(apiRouter, authRouter);
  return apiRouter;
};
