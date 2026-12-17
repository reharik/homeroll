import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** @type {typeof import('koa').default} */
const Application = require('koa/lib/application.js');
// Koa's own HttpError (koa's public `HttpError` export), so `instanceof` matches what
// ctx.throw creates; the root `http-errors` can be a different copy/version than koa's.
const { HttpError } = Application;

export default Application;
export { HttpError };
