import { Logger, ScopedLogger } from './coreLogger';
type ScopedLoggerDeps = { logger: Logger; logContext: Record<string, unknown> };

/**
 * The request-scoped logger: the root singleton `logger` with this scope's `logContext` bound
 * as a winston child.
 *
 * - `logContext` is not registered by any factory. Each scope opener registers it into the child
 *   scope as a late-bound value: the api's open*Scope calls in useScopedContainer.ts (GraphQL) and
 *   apiRequestContextMiddleware.ts (REST). Resolving `scopedLogger` outside such a scope fails
 *   with "Could not resolve 'logContext'". Tests use `createTestScope` in apps/api/src/tests/testScope.ts.
 * - Scoped (through `ScopedLogger extends RequestScopeLifeCycle`), so each request gets its own child.
 *   Singletons can't inject it (the codegen lifetime check rejects that). They take the root
 *   `logger`, which has no request fields. That includes the whole media-worker, which opens no scopes.
 * - The bound fields are merged inside winston's child `write()`, after coreLogger's
 *   `logMessage` has run. They are never on the `meta` / `payload` object there. They first
 *   appear on winston's `info`, and so in formats and in the output.
 */
export const build__ScopedLogger = ({ logger, logContext }: ScopedLoggerDeps): ScopedLogger =>
  logger.child(logContext);
