import { addMediaItemsToNewAlbum } from '../../fixtures/album';
import {
  ALBUM_SORT_FIELDS,
  expectAlbumGridOrder,
  pickSortField,
  toggleSortDirection,
  type SortDirection,
} from '../../fixtures/albumSort';
import {
  collectionInfoOf,
  expectRequestsSince,
  trackOperation,
} from '../../fixtures/graphqlRequests';
import { gridTileIds, loadAllTiles, scrollUntilTiles, tileCount } from '../../fixtures/gridPaging';
import { seedAlbumItems } from '../../fixtures/seedMedia';
import { expect, test, type UserSession } from '../../fixtures/test';
import { setup } from '../../routines/setup';

/**
 * Which ViewerAlbumDetail requests the album screen sends as the sort changes.
 *
 * Every count is exact: `expectRequestsSince` waits for the requests to stop and then
 * compares, so a request loop (the alternating-direction burst a sort change used to cause)
 * fails as an overshoot, and "served from cache" is asserted as zero requests.
 *
 * Albums past one page are built by uploading one real item through the UI and seeding the
 * rest as READY rows (fixtures/seedMedia.ts): uploading 130 files would take minutes and
 * prove nothing extra about the client.
 */

const OPERATION = 'ViewerAlbumDetail';
const { fileName, takenAt } = ALBUM_SORT_FIELDS;

/** One uploaded item in a new album, plus `seedCount` seeded ones. Returns the album id. */
const albumWithItems = async (
  user: UserSession,
  grabTestImages: Parameters<typeof setup>[0],
  uniqueSuffix: string,
  seedCount: number,
): Promise<string> => {
  const [item] = await setup(grabTestImages, user, 1);
  const { albumId } = await addMediaItemsToNewAlbum(
    user.page,
    `e2e-sort-requests-${uniqueSuffix}`,
    [item.id],
  );
  await seedAlbumItems({ ownerId: user.userId, albumId, count: seedCount, suffix: uniqueSuffix });
  return albumId;
};

const firstPageOf = (requests: Record<string, unknown>[]) => collectionInfoOf(requests[0]).pageInfo;

test.describe('Album sort requests', () => {
  test('a sort change sends one request when the sort is new and none when it is cached; no request loop', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const albumId = await albumWithItems(userA, grabTestImages, uniqueSuffix, 9);
    const requests = trackOperation(page, OPERATION);

    await page.goto(`/albums/${albumId}`);
    await expectRequestsSince(requests, 0, 1, 'opening the album');
    await expect.poll(() => tileCount(page)).toBe(10);

    let dir: SortDirection = fileName.initialDir;
    await test.step('File Name (not cached): one request', async () => {
      const mark = requests.mark();
      await pickSortField(page, fileName);
      const [sent] = await expectRequestsSince(requests, mark, 1, 'first File Name');
      expect(collectionInfoOf(sent)).toMatchObject({ sortBy: 'FILE_NAME', sortDir: 'ASC' });
      await expectAlbumGridOrder(page, albumId, fileName.column, dir);
    });

    await test.step('direction toggle to a direction not cached: one request', async () => {
      const mark = requests.mark();
      dir = await toggleSortDirection(page, fileName, dir);
      const [sent] = await expectRequestsSince(requests, mark, 1, 'first File Name desc');
      expect(collectionInfoOf(sent)).toMatchObject({ sortBy: 'FILE_NAME', sortDir: 'DESC' });
      await expectAlbumGridOrder(page, albumId, fileName.column, dir);
    });

    await test.step('toggling between two cached directions: no requests', async () => {
      for (let i = 0; i < 4; i += 1) {
        const mark = requests.mark();
        dir = await toggleSortDirection(page, fileName, dir);
        await expectAlbumGridOrder(page, albumId, fileName.column, dir);
        await expectRequestsSince(requests, mark, 0, `cached toggle ${i + 1} (to ${dir})`);
      }
    });

    await test.step('another field (not cached): one request; back to the cached one: none', async () => {
      let mark = requests.mark();
      await pickSortField(page, takenAt);
      await expectRequestsSince(requests, mark, 1, 'first Taken At');
      await expectAlbumGridOrder(page, albumId, takenAt.column, takenAt.initialDir);

      mark = requests.mark();
      await pickSortField(page, fileName);
      await expectAlbumGridOrder(page, albumId, fileName.column, fileName.initialDir);
      await expectRequestsSince(requests, mark, 0, 'File Name again (cached)');
    });
  });

  test('past 100 items: a new sort starts from the loaded count, and a fully loaded sort comes back whole with no request', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const total = 130;
    const albumId = await albumWithItems(userA, grabTestImages, uniqueSuffix, total - 1);
    const requests = trackOperation(page, OPERATION);

    await page.goto(`/albums/${albumId}`);
    const [opened] = await expectRequestsSince(requests, 0, 1, 'opening the album');
    expect(firstPageOf([opened])).toEqual({ limit: 20, offset: 0 });

    await test.step('with more than one page loaded, a new sort asks for what is loaded', async () => {
      await scrollUntilTiles(page, 41);
      // Let any page already in flight land before reading the count the next request uses.
      await expectRequestsSince(requests, requests.mark(), 0, 'paging settled');
      const loaded = await tileCount(page);
      expect(loaded).toBeGreaterThan(20);
      expect(loaded).toBeLessThanOrEqual(100);

      const mark = requests.mark();
      await pickSortField(page, fileName);
      const sent = await expectRequestsSince(requests, mark, 1, 'File Name, seeded');
      expect(firstPageOf(sent)).toEqual({ limit: loaded, offset: 0 });
      await expect.poll(() => tileCount(page)).toBe(loaded);
    });

    await test.step('past 100 loaded, the seeded first page is clamped to 100', async () => {
      await loadAllTiles(page, total);
      await expectAlbumGridOrder(page, albumId, fileName.column, fileName.initialDir);

      const mark = requests.mark();
      await pickSortField(page, takenAt);
      const sent = await expectRequestsSince(requests, mark, 1, 'Taken At, seeded');
      expect(firstPageOf(sent)).toEqual({ limit: 100, offset: 0 });
      await expect.poll(() => tileCount(page)).toBe(100);
    });

    await test.step('back to the fully loaded File Name list: all 130, in order, no request', async () => {
      const mark = requests.mark();
      await pickSortField(page, fileName);
      await expect.poll(() => tileCount(page), { timeout: 2_000 }).toBe(total);
      await expectAlbumGridOrder(page, albumId, fileName.column, fileName.initialDir);
      await expectRequestsSince(requests, mark, 0, 'File Name again (cached, 130 items)');
    });
  });

  test('back from the viewer returns to the tile with no request, and the sort still works after', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const total = 130;
    const albumId = await albumWithItems(userA, grabTestImages, uniqueSuffix, total - 1);
    const requests = trackOperation(page, OPERATION);

    await page.goto(`/albums/${albumId}`);
    await expectRequestsSince(requests, 0, 1, 'opening the album');
    await loadAllTiles(page, total);

    const ids = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid^="media-tile-"]')).map((el) =>
        (el.getAttribute('data-testid') ?? '').slice('media-tile-'.length),
      ),
    );
    const deepId = ids[110];
    const deepTile = page.getByTestId(`media-tile-${deepId}`);

    await test.step('open a tile far down the grid, then go back', async () => {
      await deepTile.scrollIntoViewIfNeeded();
      await deepTile.getByRole('link').first().click();
      await expect(page).toHaveURL(new RegExp(`/media/${deepId}(\\?.*)?$`));

      const mark = requests.mark();
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`/albums/${albumId}(\\?.*)?$`));
      await expect(deepTile).toBeInViewport();
      expect(await tileCount(page)).toBe(total);
      await expectRequestsSince(requests, mark, 0, 'back to the album (served from cache)');
    });

    await test.step('after the restore, a new sort sends one request and orders correctly', async () => {
      const mark = requests.mark();
      await pickSortField(page, fileName);
      const sent = await expectRequestsSince(requests, mark, 1, 'File Name after restore');
      expect(collectionInfoOf(sent[0])).toMatchObject({ sortBy: 'FILE_NAME', sortDir: 'ASC' });
      await loadAllTiles(page, total);
      await expectAlbumGridOrder(page, albumId, fileName.column, fileName.initialDir);
    });
  });

  test('back to a partly loaded grid returns to the tile and fetches nothing extra', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const total = 130;
    const albumId = await albumWithItems(userA, grabTestImages, uniqueSuffix, total - 1);
    const requests = trackOperation(page, OPERATION);

    await page.goto(`/albums/${albumId}`);
    await expectRequestsSince(requests, 0, 1, 'opening the album');
    // Load a few pages but not all, then let paging settle.
    await scrollUntilTiles(page, 41);
    // Settled: no new request and no new tile for 2s (the look-ahead may fetch one more page).
    await expect
      .poll(
        async () => {
          const before = [requests.all().length, await tileCount(page)];
          await page.waitForTimeout(2_000);
          return before[0] === requests.all().length && before[1] === (await tileCount(page));
        },
        { message: 'paging settled', timeout: 30_000 },
      )
      .toBe(true);
    const loaded = await tileCount(page);
    expect(loaded, 'grid is only partly loaded').toBeLessThan(total);

    // An early tile: restoring it puts the grid far from its end, where nothing should load.
    const [earlyId] = (await gridTileIds(page)).slice(5, 6);
    const earlyTile = page.getByTestId(`media-tile-${earlyId}`);
    await earlyTile.scrollIntoViewIfNeeded();
    await earlyTile.getByRole('link').first().click();
    await expect(page).toHaveURL(new RegExp(`/media/${earlyId}(\\?.*)?$`));

    const mark = requests.mark();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/albums/${albumId}(\\?.*)?$`));
    await expect(earlyTile).toBeInViewport();
    await expectRequestsSince(requests, mark, 0, 'back to the partly loaded album');
    expect(await tileCount(page)).toBe(loaded);
  });
});
