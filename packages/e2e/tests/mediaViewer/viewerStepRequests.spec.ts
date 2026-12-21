import type { Page } from '@playwright/test';
import { createAlbumWithItems } from '../../fixtures/albumSetup';
import { expectRequestsSince, trackOperation } from '../../fixtures/graphqlRequests';
import { gridTileIds } from '../../fixtures/gridPaging';
import { expect, test } from '../../fixtures/test';

/**
 * Next/previous in the media viewer changes the item id in the URL, and that id is a query
 * variable. Each step must send at most one request per URL-driven query — one for an item not
 * yet shown, none for one already shown — and never alternate between the old and the new id
 * (the request loop a URL-driven variable change used to cause).
 *
 * Opened from an album, the viewer reads the item's detail from the album list already in the
 * cache (the `mediaItem` read policy), so `ViewerMediaItemDetail` sends nothing; the per-item
 * query that does go out is the item's comments, keyed by the same URL id.
 */

const currentItemId = (page: Page): string => {
  const match = /\/media\/([^/?]+)/.exec(new URL(page.url()).pathname);
  return match?.[1] ?? '';
};

test.describe('Media viewer step requests', () => {
  test('next/previous: one request per new item, none for an item already shown', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const album = await createAlbumWithItems({
      user: userA,
      grabTestImages,
      title: `e2e-viewer-steps-${uniqueSuffix}`,
      seeded: 5,
      suffix: uniqueSuffix,
    });
    await page.goto(`/albums/${album.albumId}`);
    await expect.poll(async () => (await gridTileIds(page)).length).toBe(album.total);
    const gridOrder = await gridTileIds(page);

    const comments = trackOperation(page, 'CommentsForViewerMediaItem');
    const details = trackOperation(page, 'ViewerMediaItemDetail');

    await page.getByTestId(`media-tile-${gridOrder[0]}`).getByRole('link').first().click();
    await expect(page).toHaveURL(new RegExp(`/media/${gridOrder[0]}\\?`));
    const [opened] = await expectRequestsSince(comments, 0, 1, 'opening the viewer');
    expect(opened.mediaItemId).toBe(gridOrder[0]);

    const visited = [gridOrder[0]];
    for (let step = 1; step <= 3; step += 1) {
      await test.step(`next → item ${step + 1} (not yet shown): one request`, async () => {
        const mark = comments.mark();
        await page.getByRole('button', { name: 'Next image' }).click();
        await expect(page).toHaveURL(new RegExp(`/media/${gridOrder[step]}\\?`));
        const sent = await expectRequestsSince(comments, mark, 1, `next to item ${step + 1}`);
        expect(sent[0].mediaItemId).toBe(gridOrder[step]);
        visited.push(currentItemId(page));
      });
    }

    for (let step = 2; step >= 0; step -= 1) {
      await test.step(`previous → item ${step + 1} (already shown): no request`, async () => {
        const mark = comments.mark();
        await page.getByRole('button', { name: 'Previous image' }).click();
        await expect(page).toHaveURL(new RegExp(`/media/${gridOrder[step]}\\?`));
        await expectRequestsSince(comments, mark, 0, `previous to item ${step + 1}`);
      });
    }

    // Each item was requested exactly once over the whole walk, in walk order: no alternation.
    expect(comments.all().map((variables) => variables.mediaItemId)).toEqual(visited);
    // The detail came from the album list in the cache every time.
    expect(details.all()).toEqual([]);
  });
});
