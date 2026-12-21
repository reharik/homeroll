import { expect, type Page, type Request } from '@playwright/test';

/**
 * Counts the GraphQL requests a page ISSUES for one operation, by operationName.
 *
 * Listens on `request`, not `response`: a request Apollo starts and then cancels still
 * counts. That matters for the album-sort request loop this exists to catch, where every
 * other request was cancelled in flight.
 */

export type GraphqlVariables = Record<string, unknown>;

export type OperationTracker = {
  /** Variables of every request issued so far, in order. */
  all: () => GraphqlVariables[];
  /** A position to measure from: `since(mark())` is everything issued after this call. */
  mark: () => number;
  since: (mark: number) => GraphqlVariables[];
  stop: () => void;
};

type GraphqlBody = { operationName?: string; variables?: GraphqlVariables };

const readBody = (request: Request): GraphqlBody | undefined => {
  if (request.method() !== 'POST' || !request.url().includes('/graphql')) {
    return undefined;
  }
  try {
    return request.postDataJSON() as GraphqlBody | undefined;
  } catch {
    return undefined;
  }
};

export const trackOperation = (page: Page, operationName: string): OperationTracker => {
  const seen: GraphqlVariables[] = [];
  const listener = (request: Request): void => {
    const body = readBody(request);
    if (body?.operationName === operationName) {
      seen.push(body.variables ?? {});
    }
  };
  page.on('request', listener);
  return {
    all: () => [...seen],
    mark: () => seen.length,
    since: (mark) => seen.slice(mark),
    stop: () => page.off('request', listener),
  };
};

/** No new request for this long counts as settled. The request loop fired every ~40-80ms. */
const QUIET_MS = 2_000;

/**
 * Waits until at least `expected` requests were issued since `mark`, then until none has been
 * issued for {@link QUIET_MS}, and asserts the total is EXACTLY `expected`. A burst therefore
 * fails (the count overshoots); for `expected = 0` this waits out the quiet window and asserts
 * nothing was sent. Returns the requests' variables for further assertions.
 */
export const expectRequestsSince = async (
  tracker: OperationTracker,
  mark: number,
  expected: number,
  message: string,
): Promise<GraphqlVariables[]> => {
  if (expected > 0) {
    await expect
      .poll(() => tracker.since(mark).length, { message: `${message} (issued)`, timeout: 30_000 })
      .toBeGreaterThanOrEqual(expected);
  }
  let lastCount = -1;
  let lastChangeAt = Date.now();
  await expect
    .poll(
      () => {
        const count = tracker.since(mark).length;
        if (count !== lastCount) {
          lastCount = count;
          lastChangeAt = Date.now();
        }
        return Date.now() - lastChangeAt >= QUIET_MS;
      },
      { message: `${message} (settled)`, timeout: 30_000, intervals: [100] },
    )
    .toBe(true);
  const requests = tracker.since(mark);
  expect(requests, `${message}: ${JSON.stringify(requests)}`).toHaveLength(expected);
  return requests;
};

export type HeldOperation = {
  /** Lets every held request (and any later one) through. */
  release: () => void;
  /** Removes the route. */
  dispose: () => Promise<void>;
};

/**
 * Holds every request for `operationName` at the network until `release()`, so a test can
 * look at what the screen renders from the cache alone while the request is in flight.
 * Other operations pass straight through.
 */
export const holdOperation = async (page: Page, operationName: string): Promise<HeldOperation> => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pattern = '**/graphql';
  await page.route(pattern, async (route) => {
    if (readBody(route.request())?.operationName === operationName) {
      await released;
    }
    await route.fallback();
  });
  return { release, dispose: () => page.unroute(pattern) };
};

type CollectionInfoVariables = {
  pageInfo?: { limit?: number; offset?: number };
  sortBy?: string;
  sortDir?: string;
};

/** `collectionInfo` of a paginated query's variables (album, library and public album queries). */
export const collectionInfoOf = (variables: GraphqlVariables): CollectionInfoVariables =>
  variables.collectionInfo ?? {};
