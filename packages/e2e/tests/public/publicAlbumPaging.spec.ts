import { createAlbumWithItems } from '../../fixtures/albumSetup';
import { expectPublicAlbumOrder } from '../../fixtures/albumSort';
import {
  collectionInfoOf,
  expectRequestsSince,
  trackOperation,
} from '../../fixtures/graphqlRequests';
import { loadAllTiles } from '../../fixtures/gridPaging';
import { openShareAlbumModal } from '../../fixtures/shareAlbumModal';
import { expect, test } from '../../fixtures/test';

/**
 * A public album link still loads and pages after the album-screen caching changes (the
 * public screen shares the fetch-policy and first-page-limit hooks). The album is larger than
 * one page, so paging is exercised: one request per page, in order, and no extra requests.
 */
test.describe('Public album paging', () => {
  test('an anonymous link viewer pages through the whole album, one request per page', async ({
    userA,
    anonPage,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const album = await createAlbumWithItems({
      user: userA,
      grabTestImages,
      title: `e2e-public-paging-${uniqueSuffix}`,
      seeded: 44,
      suffix: uniqueSuffix,
    });
    const shareDialog = await openShareAlbumModal(userA.page);
    await shareDialog.getByRole('button', { name: 'Create a link anyone can view' }).click();
    const shareUrl = await shareDialog.getByLabel('Public link URL').inputValue();
    expect(shareUrl).toContain('/shared/');

    const requests = trackOperation(anonPage, 'PublicAlbumView');
    await anonPage.goto(shareUrl);
    await loadAllTiles(anonPage, album.total);
    await expectPublicAlbumOrder(anonPage, album.albumId);

    const pages = await expectRequestsSince(requests, 0, 3, 'pages of a 45-item public album');
    expect(pages.map((variables) => collectionInfoOf(variables).pageInfo)).toEqual([
      { limit: 20, offset: 0 },
      { limit: 20, offset: 20 },
      { limit: 20, offset: 40 },
    ]);
  });
});
