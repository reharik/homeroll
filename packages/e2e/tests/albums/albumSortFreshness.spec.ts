import { expect as playwrightExpect, type Page } from '@playwright/test';
import { addMediaItemsToExistingAlbum, removeMediaItemsFromAlbum } from '../../fixtures/album';
import { createAlbumWithItems } from '../../fixtures/albumSetup';
import { ALBUM_SORT_FIELDS, expectAlbumGridOrder, pickSortField } from '../../fixtures/albumSort';
import {
  collectionInfoOf,
  expectRequestsSince,
  holdOperation,
  trackOperation,
  type OperationTracker,
} from '../../fixtures/graphqlRequests';
import { loadAllTiles, tileCount } from '../../fixtures/gridPaging';
import { mediaTile, selectMediaItems } from '../../fixtures/mediaSelection';
import { getModal } from '../../fixtures/modal';
import { expect, test } from '../../fixtures/test';
import { UPLOAD_TIMEOUT_MS } from '../../fixtures/upload';

/**
 * Cached album sorts stay correct after the changes that make them wrong. Each test first
 * caches two sorts of the album, changes the album, and then checks BOTH sorts.
 *
 * Moves between screens use in-app links and history (never `page.goto`), because a reload
 * empties the client cache and would make every check pass trivially.
 *
 * Where the album screen is re-entered, its ViewerAlbumDetail request is held at the network
 * first: what renders before the response is what the cache alone serves, so a stale list
 * left in the cache shows up as tiles on screen.
 */

const OPERATION = 'ViewerAlbumDetail';
const { fileName, takenAt } = ALBUM_SORT_FIELDS;

/** Caches File Name and then Taken At (each one request); Taken At is left active. */
const cacheTwoSorts = async (page: Page, requests: OperationTracker): Promise<void> => {
  let mark = requests.mark();
  await pickSortField(page, fileName);
  await expectRequestsSince(requests, mark, 1, 'caching File Name');
  mark = requests.mark();
  await pickSortField(page, takenAt);
  await expectRequestsSince(requests, mark, 1, 'caching Taken At');
};

/**
 * Re-enters the album through history with its request held: asserts the cache served no
 * list (the old one was evicted), then lets the request through and waits for the grid.
 */
const goBackToAlbumExpectingNoStaleList = async (
  page: Page,
  albumId: string,
  requests: OperationTracker,
): Promise<void> => {
  const held = await holdOperation(page, OPERATION);
  try {
    const mark = requests.mark();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/albums/${albumId}(\\?.*)?$`));
    await expect
      .poll(() => requests.since(mark).length, { message: 'album request issued' })
      .toBeGreaterThan(0);
    // A list served from the cache renders within a frame or two; watch for a while so a
    // late commit can't slip past.
    const deadline = Date.now() + 1_500;
    while (Date.now() < deadline) {
      expect(await tileCount(page), 'tiles rendered from the cache before the response').toBe(0);
      await page.waitForTimeout(100);
    }
    held.release();
    await expect.poll(() => tileCount(page), { timeout: UPLOAD_TIMEOUT_MS }).toBeGreaterThan(0);
  } finally {
    held.release();
    await held.dispose();
  }
};

test.describe('Album sort freshness', () => {
  test('adding and removing items on the album refreshes the active sort and every cached one', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const album = await createAlbumWithItems({
      user: userA,
      grabTestImages,
      title: `e2e-fresh-addremove-${uniqueSuffix}`,
      uploaded: 2,
      inAlbum: 1,
      seeded: 9,
      suffix: uniqueSuffix,
    });
    const [extraId] = album.libraryOnlyIds;
    const requests = trackOperation(page, OPERATION);
    await page.goto(`/albums/${album.albumId}`);
    await expectRequestsSince(requests, 0, 1, 'opening the album');
    await cacheTwoSorts(page, requests);

    await test.step('add: the active sort refetches once and shows the item', async () => {
      const mark = requests.mark();
      await addMediaItemsToExistingAlbum(page, [extraId]);
      await expectRequestsSince(requests, mark, 1, 'active sort after add');
      await expectAlbumGridOrder(page, album.albumId, takenAt.column, takenAt.initialDir);
    });

    await test.step('add: the other cached sort refetches when selected and shows it too', async () => {
      const mark = requests.mark();
      await pickSortField(page, fileName);
      await expectRequestsSince(requests, mark, 1, 'File Name after add');
      await expect(mediaTile(page, extraId)).toBeVisible();
      await expectAlbumGridOrder(page, album.albumId, fileName.column, fileName.initialDir);
    });

    await test.step('remove: the active sort refetches once and drops the item', async () => {
      const mark = requests.mark();
      await removeMediaItemsFromAlbum(page, [extraId]);
      await expectRequestsSince(requests, mark, 1, 'active sort after remove');
      await expectAlbumGridOrder(page, album.albumId, fileName.column, fileName.initialDir);
    });

    await test.step('remove: the other cached sort refetches when selected and drops it too', async () => {
      const mark = requests.mark();
      await pickSortField(page, takenAt);
      await expectRequestsSince(requests, mark, 1, 'Taken At after remove');
      await expect(mediaTile(page, extraId)).toHaveCount(0);
      await expectAlbumGridOrder(page, album.albumId, takenAt.column, takenAt.initialDir);
    });
  });

  test('adding to an album from Recent: the album shows the item in every cached sort', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const album = await createAlbumWithItems({
      user: userA,
      grabTestImages,
      title: `e2e-fresh-fromrecent-${uniqueSuffix}`,
      uploaded: 2,
      inAlbum: 1,
      seeded: 5,
      suffix: uniqueSuffix,
    });
    const [extraId] = album.libraryOnlyIds;
    const requests = trackOperation(page, OPERATION);
    await page.goto(`/albums/${album.albumId}`);
    await expectRequestsSince(requests, 0, 1, 'opening the album');
    await cacheTwoSorts(page, requests);

    await test.step('on Recent (reached in-app), add the item to the existing album', async () => {
      await page.getByRole('link', { name: 'Recent' }).click();
      await expect(mediaTile(page, extraId)).toBeVisible();
      const selection = await selectMediaItems(page, [extraId], {
        expectActions: ['Add to album'],
      });
      await selection.clickAction('Add to album');
      const modal = getModal(page);
      await expect(modal).toBeVisible();
      await modal.getByLabel('Album').fill(album.albumTitle);
      await page.getByRole('option', { name: album.albumTitle, exact: true }).click();
      await modal.getByRole('button', { name: 'Add to album' }).click();
      await expect(modal).toBeHidden({ timeout: UPLOAD_TIMEOUT_MS });
      await expect(page.getByText('Added 1 item to album')).toBeVisible();
    });

    await test.step('back to the album: no stale list from the cache, and the active sort has the item', async () => {
      await goBackToAlbumExpectingNoStaleList(page, album.albumId, requests);
      await expect(mediaTile(page, extraId)).toBeVisible();
      await expectAlbumGridOrder(page, album.albumId, takenAt.column, takenAt.initialDir);
    });

    await test.step('the other cached sort refetches when selected and has the item', async () => {
      const mark = requests.mark();
      await pickSortField(page, fileName);
      await expectRequestsSince(requests, mark, 1, 'File Name after add from Recent');
      await expect(mediaTile(page, extraId)).toBeVisible();
      await expectAlbumGridOrder(page, album.albumId, fileName.column, fileName.initialDir);
    });
  });

  test('deleting on Recent: Recent refetches, and no sort of an album holding the item still shows it', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const album = await createAlbumWithItems({
      user: userA,
      grabTestImages,
      title: `e2e-fresh-delete-${uniqueSuffix}`,
      uploaded: 2,
      inAlbum: 2,
      seeded: 5,
      suffix: uniqueSuffix,
    });
    const [keptId, deletedId] = album.albumItemIds;
    const requests = trackOperation(page, OPERATION);
    const recentRequests = trackOperation(page, 'ViewerLibrary');
    await page.goto(`/albums/${album.albumId}`);
    await expectRequestsSince(requests, 0, 1, 'opening the album');
    await cacheTwoSorts(page, requests);

    await test.step('on Recent (reached in-app), delete one album item: Recent refetches once', async () => {
      await page.getByRole('link', { name: 'Recent' }).click();
      await expect(mediaTile(page, deletedId)).toBeVisible();
      await expectRequestsSince(recentRequests, 0, 1, 'opening Recent');

      const selection = await selectMediaItems(page, [deletedId]);
      const mark = recentRequests.mark();
      await selection.toolbar.getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('menuitem', { name: 'Delete from library' }).click();
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(mediaTile(page, deletedId)).toBeHidden();
      await expectRequestsSince(recentRequests, mark, 1, 'Recent after delete');
      await expect(mediaTile(page, keptId)).toBeVisible();
    });

    await test.step('back to the album: no stale list from the cache, and the item is gone', async () => {
      await goBackToAlbumExpectingNoStaleList(page, album.albumId, requests);
      await expect(mediaTile(page, keptId)).toBeVisible();
      await expect(mediaTile(page, deletedId)).toHaveCount(0);
      await expectAlbumGridOrder(page, album.albumId, takenAt.column, takenAt.initialDir);
    });

    await test.step('the other cached sort refetches when selected and does not have it', async () => {
      const mark = requests.mark();
      await pickSortField(page, fileName);
      await expectRequestsSince(requests, mark, 1, 'File Name after delete');
      await expect(mediaTile(page, keptId)).toBeVisible();
      await expect(mediaTile(page, deletedId)).toHaveCount(0);
      await expectAlbumGridOrder(page, album.albumId, fileName.column, fileName.initialDir);
    });
  });

  test('uploading into the album: the active list keeps its length and gains the item; the other sort fetches fresh', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const album = await createAlbumWithItems({
      user: userA,
      grabTestImages,
      title: `e2e-fresh-upload-${uniqueSuffix}`,
      uploaded: 1,
      inAlbum: 1,
      seeded: 44,
      suffix: uniqueSuffix,
    });
    const requests = trackOperation(page, OPERATION);
    await page.goto(`/albums/${album.albumId}`);
    await expectRequestsSince(requests, 0, 1, 'opening the album');
    // Taken At cached first; File Name active and paged to the end (45 > one page of 20).
    let mark = requests.mark();
    await pickSortField(page, takenAt);
    await expectRequestsSince(requests, mark, 1, 'caching Taken At');
    mark = requests.mark();
    await pickSortField(page, fileName);
    await expectRequestsSince(requests, mark, 1, 'File Name');
    await loadAllTiles(page, album.total);
    await expectRequestsSince(requests, requests.mark(), 0, 'paging settled');

    const [upload] = grabTestImages(1);
    let newId = '';

    await test.step('upload from the album: once processed, one refetch covering the loaded list', async () => {
      const idsBefore = new Set(
        await page.evaluate(() =>
          Array.from(document.querySelectorAll('[data-testid^="media-tile-"]')).map(
            (el) => el.getAttribute('data-testid') ?? '',
          ),
        ),
      );
      mark = requests.mark();
      await page.getByRole('main').getByTestId('upload-media-input').setInputFiles(upload.path);
      // Uploaded asset names sort before every seeded `zz-seed-…` name, so A-Z puts it first.
      await playwrightExpect
        .poll(
          async () =>
            (
              await page.evaluate(() =>
                Array.from(document.querySelectorAll('[data-testid^="media-tile-"]')).map(
                  (el) => el.getAttribute('data-testid') ?? '',
                ),
              )
            ).filter((id) => !idsBefore.has(id)),
          { timeout: UPLOAD_TIMEOUT_MS, message: 'uploaded tile appears' },
        )
        .toHaveLength(1);
      const sent = await expectRequestsSince(requests, mark, 1, 'refresh after the upload settled');
      expect(collectionInfoOf(sent[0]).pageInfo).toEqual({ limit: album.total, offset: 0 });
      const ids = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-testid^="media-tile-"]')).map((el) =>
          (el.getAttribute('data-testid') ?? '').slice('media-tile-'.length),
        ),
      );
      newId = ids.find((id) => !idsBefore.has(`media-tile-${id}`)) ?? '';
      expect(newId).not.toBe('');
      // Kept its length (no collapse to one page): the refetch asked for all 45 loaded.
      expect(ids.length).toBeGreaterThanOrEqual(album.total);
    });

    await test.step('the other cached sort fetches fresh when selected and has the new item', async () => {
      mark = requests.mark();
      await pickSortField(page, takenAt);
      await expectRequestsSince(requests, mark, 1, 'Taken At after upload');
      await loadAllTiles(page, album.total + 1);
      await expect(mediaTile(page, newId)).toBeAttached();
      await expectAlbumGridOrder(page, album.albumId, takenAt.column, takenAt.initialDir);
    });
  });
});
