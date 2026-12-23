import { Context, Next } from 'koa';

export type RequestIdMiddleware = (ctx: Context, next: Next) => Promise<void>;

export const build__RequestIdMiddleware =
  (): RequestIdMiddleware => async (ctx: Context, next: Next) => {
    const inbound = ctx.get('x-request-id');
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const requestId = UUID.test(inbound) ? inbound : crypto.randomUUID();
    ctx.state.requestId = requestId;
    ctx.set('x-request-id', requestId);
    ctx.req.headers['x-request-id'] = requestId;

    await next();
  };
