import { createAlbumWithItems } from '../../fixtures/albumSetup';
import {
  ALBUM_SORT_FIELDS,
  DEFAULT_ALBUM_SORT,
  expectAlbumGridOrder,
  pickDefaultSort,
  pickSortField,
} from '../../fixtures/albumSort';
import {
  collectionInfoOf,
  expectRequestsSince,
  trackOperation,
} from '../../fixtures/graphqlRequests';
import { gridTileIds } from '../../fixtures/gridPaging';
import { expect, test } from '../../fixtures/test';

/**
 * The default album sort ("None") is one view, however you reach it: a bare album URL and
 * picking "None" from the "Sort by" menu must show the same order and ask the server the same
 * question (Created At, newest first).
 */

const OPERATION = 'ViewerAlbumDetail';
const { fileName } = ALBUM_SORT_FIELDS;

/** The sort half of a request's collectionInfo (the page size may differ between paths). */
const sortOf = (variables: Record<string, unknown>) => {
  const { sortBy, sortDir } = collectionInfoOf(variables);
  return { sortBy, sortDir };
};

test.describe('Album default sort', () => {
  test('first load and picking "None" from the menu give the same order and the same variables', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    const { albumId, total } = await createAlbumWithItems({
      user: userA,
      grabTestImages,
      title: `e2e-default-sort-${uniqueSuffix}`,
      seeded: 5,
      suffix: uniqueSuffix,
    });
    const requests = trackOperation(page, OPERATION);

    // 1. First load: a bare album URL.
    let mark = requests.mark();
    await page.goto(`/albums/${albumId}`);
    const [firstLoad] = await expectRequestsSince(requests, mark, 1, 'first load');
    await expect.poll(async () => (await gridTileIds(page)).length).toBe(total);
    await expectAlbumGridOrder(page, albumId, DEFAULT_ALBUM_SORT.column, DEFAULT_ALBUM_SORT.dir);
    expect(sortOf(firstLoad)).toEqual({ sortBy: 'CREATED_AT', sortDir: 'DESC' });
    const firstLoadOrder = await gridTileIds(page);

    // 2. Same page: another sort, then "None" from the menu. The default sort is still cached
    //    from the first load, so a matching key means NO request and the same list.
    mark = requests.mark();
    await pickSortField(page, fileName);
    await expectRequestsSince(requests, mark, 1, 'File Name (new sort)');
    mark = requests.mark();
    await pickDefaultSort(page);
    await expectRequestsSince(requests, mark, 0, '"None" after first load (cached)');
    await expect(page).toHaveURL(new RegExp(`/albums/${albumId}$`));
    await expect.poll(() => gridTileIds(page)).toEqual(firstLoadOrder);

    // 3. A page that starts on another sort, so "None" is fetched: its variables must match
    //    the first load's.
    mark = requests.mark();
    await page.goto(`/albums/${albumId}?sortBy=fileName`);
    await expectRequestsSince(requests, mark, 1, 'first load on File Name');
    mark = requests.mark();
    await pickDefaultSort(page);
    const [picked] = await expectRequestsSince(requests, mark, 1, '"None" from the menu');
    expect(collectionInfoOf(picked)).toEqual(collectionInfoOf(firstLoad));
    await expect(page).toHaveURL(new RegExp(`/albums/${albumId}$`));
    await expectAlbumGridOrder(page, albumId, DEFAULT_ALBUM_SORT.column, DEFAULT_ALBUM_SORT.dir);
    await expect.poll(() => gridTileIds(page)).toEqual(firstLoadOrder);

    requests.stop();
  });
});
