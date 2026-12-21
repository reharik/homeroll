import { addMediaItemsToExistingAlbum } from '../../fixtures/album';
import { createAlbumWithItems } from '../../fixtures/albumSetup';
import { ALBUM_SORT_FIELDS, expectAlbumGridOrder, pickSortField } from '../../fixtures/albumSort';
import { expectRequestsSince, trackOperation } from '../../fixtures/graphqlRequests';
import { mediaTile } from '../../fixtures/mediaSelection';
import {
  closeShareAlbumModal,
  commitShareEmail,
  openShareAlbumModal,
} from '../../fixtures/shareAlbumModal';
import { expect, test } from '../../fixtures/test';
import { expectToast } from '../../fixtures/toast';
import { setup } from '../../routines/setup';

/**
 * A change someone ELSE makes to a shared album reaches every sort the owner has cached.
 *
 * The owner caches two sorts, leaves the album in-app (so the client cache survives), the
 * contributor adds an item, and the owner comes back through an in-app link. That return is a
 * normal mount: the active sort refreshes itself, and the other cached sorts must not be
 * served from the cache as they were before the contributor's change — selecting each one
 * must send a request and show the new item.
 */
test.describe('Contributor changes and cached album sorts', () => {
  test('after a contributor adds an item, every cached sort of the owner shows it', async ({
    userA,
    userB,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { fileName, takenAt } = ALBUM_SORT_FIELDS;
    const album = await createAlbumWithItems({
      user: userA,
      grabTestImages,
      title: `e2e-contrib-sorts-${uniqueSuffix}`,
      seeded: 5,
      suffix: uniqueSuffix,
    });
    const dialog = await openShareAlbumModal(userA.page);
    await commitShareEmail(dialog, userB.user.email);
    const [contributorItem] = await setup(grabTestImages, userB, 1);

    await test.step('USER A: promote the share to contributor', async () => {
      await dialog
        .getByRole('button', { name: `Access level for ${userB.user.email.toLowerCase()}` })
        .click();
      await userA.page.getByRole('menuitem', { name: 'Contributor' }).click();
      await userA.page.getByRole('button', { name: 'Make contributor' }).click();
      await expectToast(userA.page, 'Added as a member');
      await closeShareAlbumModal(userA.page);
    });

    const page = userA.page;
    const requests = trackOperation(page, 'ViewerAlbumDetail');

    await test.step('USER A: cache two sorts, then leave the album in-app', async () => {
      await page.goto(`/albums/${album.albumId}`);
      await expectRequestsSince(requests, 0, 1, 'opening the album');
      let mark = requests.mark();
      await pickSortField(page, fileName);
      await expectRequestsSince(requests, mark, 1, 'caching File Name');
      mark = requests.mark();
      await pickSortField(page, takenAt);
      await expectRequestsSince(requests, mark, 1, 'caching Taken At');
      await page.getByRole('link', { name: 'Albums' }).click();
      await expect(page.getByTestId(`album-tile-${album.albumId}`)).toBeVisible();
    });

    await test.step('USER B (contributor): adds their own item to the album', async () => {
      await userB.page.goto(`/albums/${album.albumId}`);
      await expect(userB.page.getByRole('button', { name: 'Add to album' })).toBeVisible();
      await addMediaItemsToExistingAlbum(userB.page, [contributorItem.id]);
    });

    await test.step('USER A: back to the album in-app: the active sort shows the new item', async () => {
      await page.getByTestId(`album-tile-${album.albumId}`).getByRole('link').first().click();
      await expect(page.getByRole('heading', { name: album.albumTitle })).toBeVisible();
      await expect(mediaTile(page, contributorItem.id)).toBeVisible();
    });

    for (const field of [takenAt, fileName]) {
      await test.step(`USER A: cached ${field.label} sends a request and shows the new item`, async () => {
        const mark = requests.mark();
        await pickSortField(page, field);
        await expectRequestsSince(requests, mark, 1, `${field.label} after the contributor's add`);
        await expect(mediaTile(page, contributorItem.id)).toBeVisible();
        await expectAlbumGridOrder(page, album.albumId, field.column, field.initialDir);
      });
    }
  });
});
