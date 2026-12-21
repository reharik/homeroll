import { expect, type Page } from '@playwright/test';
import { getMediaTileIds } from './upload';

/** Number of media tiles the grid currently renders (the grid is not virtualized). */
export const tileCount = async (page: Page): Promise<number> =>
  (await getMediaTileIds(page)).length;

/**
 * Scrolls the grid's scroll container down a step at a time, the way a user scrolls, until the
 * grid lists `atLeast` tiles. Steps, not a jump to the last tile: the infinite-scroll trigger
 * sits several tiles from the end, and a jump carries it from below the viewport to above it
 * in one frame without it ever intersecting. Stops as soon as the count is reached; the grid
 * may already have started one more page by then.
 */
export const scrollUntilTiles = async (page: Page, atLeast: number): Promise<number> => {
  await expect
    .poll(
      async () => {
        const count = await tileCount(page);
        if (count < atLeast) {
          await scrollGridBy(page, 500);
        }
        return count;
      },
      { message: `grid lists at least ${atLeast} tiles`, timeout: 90_000, intervals: [150] },
    )
    .toBeGreaterThanOrEqual(atLeast);
  return tileCount(page);
};

/** Scrolls the nearest scrollable ancestor of the first tile by `px` (clamped at the bottom). */
export const scrollGridBy = async (page: Page, px: number): Promise<void> => {
  await page.evaluate((delta) => {
    const tile = document.querySelector('[data-testid^="media-tile-"]');
    for (let node = tile?.parentElement ?? null; node != null; node = node.parentElement) {
      const overflowY = getComputedStyle(node).overflowY;
      if (
        (overflowY === 'auto' || overflowY === 'scroll') &&
        node.scrollHeight > node.clientHeight
      ) {
        node.scrollTop += delta;
        return;
      }
    }
    window.scrollBy(0, delta);
  }, px);
};

/**
 * Drags the grid's scrollbar thumb straight to the bottom. Headless Chromium hides scrollbars,
 * so the thumb cannot be grabbed; this does what one fast drag to the end does: sets the scroll
 * position to the bottom in a single step, with no smooth-scroll animation in between. (The End
 * key is different: it animates through the positions in between.) Asserts the container really
 * is at the bottom afterwards.
 */
export const dragScrollbarToBottom = async (page: Page): Promise<void> => {
  await scrollGridBy(page, 1_000_000);
  const atBottom = await page.evaluate(() => {
    const tile = document.querySelector('[data-testid^="media-tile-"]');
    for (let node = tile?.parentElement ?? null; node != null; node = node.parentElement) {
      const overflowY = getComputedStyle(node).overflowY;
      if (
        (overflowY === 'auto' || overflowY === 'scroll') &&
        node.scrollHeight > node.clientHeight
      ) {
        return node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
      }
    }
    return false;
  });
  expect(atBottom, 'grid scroll container is at the bottom').toBe(true);
};

/** Ids of the tiles the grid renders, in on-screen order. */
export { getMediaTileIds as gridTileIds } from './upload';

/** Pages the grid all the way to `total` tiles and asserts it stops there. */
export const loadAllTiles = async (page: Page, total: number): Promise<void> => {
  await scrollUntilTiles(page, total);
  await expect.poll(() => tileCount(page), { message: 'grid stops at the total' }).toBe(total);
};
