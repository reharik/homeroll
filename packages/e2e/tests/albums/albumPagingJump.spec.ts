import type { Page } from '@playwright/test';
import { createAlbumWithItems } from '../../fixtures/albumSetup';
import {
  collectionInfoOf,
  expectRequestsSince,
  trackOperation,
  type OperationTracker,
} from '../../fixtures/graphqlRequests';
import { dragScrollbarToBottom, gridTileIds, tileCount } from '../../fixtures/gridPaging';
import { expect, test, type UserSession } from '../../fixtures/test';
import type { GrabTestImagesResult } from '../../fixtures/testAssets';

/**
 * Reaching the bottom of the grid in one go loads the next page.
 *
 * The next page loads when a marker after the last tile comes within the look-ahead
 * (INFINITE_SCROLL_LOOKAHEAD in apps/web/src/hooks/useInfiniteScroll.tsx) of the visible part of
 * the grid. These used to fail when the trigger was a tile 8 from the end: at the bottom of the
 * list that tile sat above the visible area, so a scrollbar drag straight down loaded nothing.
 *
 * Both cases also check that the same page is never asked for twice (no second fetch while one
 * is in flight) and that a fully loaded grid asks for nothing when it reaches the bottom.
 */

const OPERATION = 'ViewerAlbumDetail';
const TOTAL = 60;

/** A 60-item album, opened on a fresh page; returns a tracker started before the first load. */
const openPagedAlbum = async (
  user: UserSession,
  grabTestImages: (count: number) => GrabTestImagesResult[],
  suffix: string,
): Promise<OperationTracker> => {
  const album = await createAlbumWithItems({
    user,
    grabTestImages,
    title: `e2e-paging-jump-${suffix}`,
    seeded: TOTAL - 1,
    suffix,
  });
  const requests = trackOperation(user.page, OPERATION);
  await user.page.goto(`/albums/${album.albumId}`);
  // Precondition: the first page alone does not reach the look-ahead at this viewport.
  await expect.poll(() => tileCount(user.page)).toBe(20);
  return requests;
};

/** Offsets of the paging requests (offset > 0) sent so far; first-page loads excluded. */
const pagingOffsets = (requests: OperationTracker): number[] =>
  requests
    .all()
    .map((variables) => collectionInfoOf(variables).pageInfo?.offset ?? 0)
    .filter((offset) => offset > 0);

/** After reaching the bottom: more tiles, then every page loaded once each, nothing more. */
const expectLoadsToTheEnd = async (
  page: Page,
  requests: OperationTracker,
  reachBottom: () => Promise<void>,
): Promise<void> => {
  await reachBottom();
  await expect
    .poll(() => tileCount(page), { message: 'next page loaded', timeout: 10_000 })
    .toBeGreaterThan(20);

  // Keep going to the end: each page is requested exactly once, in order.
  await expect
    .poll(
      async () => {
        await reachBottom();
        return tileCount(page);
      },
      { message: 'grid loads every page', timeout: 30_000 },
    )
    .toBe(TOTAL);
  expect(pagingOffsets(requests), 'each page asked for once').toEqual([20, 40]);
  expect(new Set(await gridTileIds(page)).size).toBe(TOTAL);

  // Fully loaded: reaching the bottom again asks for nothing.
  const mark = requests.mark();
  await reachBottom();
  await expectRequestsSince(requests, mark, 0, 'bottom of a fully loaded grid');
};

test.describe('Album grid paging', () => {
  test('dragging the scrollbar straight to the bottom loads the next page', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const requests = await openPagedAlbum(userA, grabTestImages, uniqueSuffix);
    await expectLoadsToTheEnd(userA.page, requests, () => dragScrollbarToBottom(userA.page));
    requests.stop();
  });

  test('the End key, with focus in the grid, loads the next page', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const requests = await openPagedAlbum(userA, grabTestImages, uniqueSuffix);
    // Keyboard scrolling goes to the scroll area holding the focus: focus the first tile's link.
    const [firstTileId] = await gridTileIds(page);
    await page.getByTestId(`media-tile-${firstTileId}`).getByRole('link').first().focus();
    await expectLoadsToTheEnd(userA.page, requests, () => page.keyboard.press('End'));
    requests.stop();
  });
});
