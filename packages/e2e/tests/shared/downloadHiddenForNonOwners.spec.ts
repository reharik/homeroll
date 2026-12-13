import { addMediaItemsToExistingAlbum, addMediaItemsToNewAlbum } from '../../fixtures/album';
import {
  expectMediaItemLoaded,
  expectMediaTileNotSelectable,
  selectMediaItems,
} from '../../fixtures/mediaSelection';
import { expectPublicMediaDetailUrl } from '../../fixtures/navigation';
import {
  closeShareAlbumModal,
  commitShareEmail,
  openShareAlbumModal,
} from '../../fixtures/shareAlbumModal';
import { expect, test } from '../../fixtures/test';
import { expectToast } from '../../fixtures/toast';
import { loginAndOpenLibrary } from '../../fixtures/upload';
import { setup } from '../../routines/setup';

/**
 * Operation.download is emitted for the item's owner only, and the UI offers Download
 * only when every item in play carries it. Everyone else must never see the control.
 */
test.describe('Download is hidden from non-owners', () => {
  test('shared-album grantee: no selection and no Download in the details view', async ({
    userA,
    userB,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const [ownerItem] = await setup(grabTestImages, userA, 1);
    const albumTitle = `e2e-download-grantee-${uniqueSuffix}`;
    const { albumId } = await addMediaItemsToNewAlbum(userA.page, albumTitle, [ownerItem.id]);
    const dialog = await openShareAlbumModal(userA.page);
    await commitShareEmail(dialog, userB.user.email);
    await closeShareAlbumModal(userA.page);

    await loginAndOpenLibrary(userB.page, userB.context, userB.user);
    await userB.page.goto(`/albums/${albumId}`);
    await expect(userB.page.getByRole('heading', { name: albumTitle })).toBeVisible();
    await expectMediaItemLoaded(userB.page, ownerItem.id);

    await test.step('album grid: the item cannot be selected, so no selection Download', async () => {
      await expectMediaTileNotSelectable(userB.page, ownerItem.id);
    });

    await test.step('details view: no Download button', async () => {
      await userB.page.getByTestId(`media-tile-${ownerItem.id}`).getByRole('link').first().click();
      await expect(userB.page).toHaveURL(new RegExp(`/media/${ownerItem.id}(\\?.*)?$`));
      // Settled signal (same as the share specs): the comment composer has rendered.
      await expect(userB.page.getByLabel('Add a comment…')).toBeVisible({ timeout: 30_000 });
      await expect(userB.page.getByRole('button', { name: 'Download' })).toHaveCount(0);
    });
  });

  test('public link viewer: no Download in the details view', async ({
    userA,
    anonPage,
    grabTestImages,
  }) => {
    const [item] = await setup(grabTestImages, userA, 1);

    const selection = await selectMediaItems(userA.page, [item.id]);
    await selection.clickAction('Share');
    const shareDialog = userA.page.getByRole('dialog', { name: 'Share item' });
    await shareDialog.getByRole('button', { name: 'Create shareable link' }).click();
    const shareUrl = await shareDialog.getByLabel('Share URL').inputValue();

    // A single-item link lands straight on the item.
    await anonPage.goto(shareUrl);
    await expectPublicMediaDetailUrl(anonPage, item.id);
    await expect(anonPage.getByLabel('Media viewer')).toBeVisible();
    await expectMediaItemLoaded(anonPage, item.id);

    await expect(anonPage.getByRole('button', { name: 'Download' })).toHaveCount(0);
  });

  test('mixed-ownership selection in a shared album hides Download', async ({
    userA,
    userB,
    grabTestImages,
    uniqueSuffix,
  }) => {
    // Same arrangement as contributorAddsToAlbum.spec.ts: A's album, B promoted to
    // contributor, B adds an item B owns. The album owner (A) can select every item
    // (removeItems), but owns only one of them.
    const [ownerItem] = await setup(grabTestImages, userA, 1);
    const albumTitle = `e2e-download-mixed-${uniqueSuffix}`;
    const { albumId } = await addMediaItemsToNewAlbum(userA.page, albumTitle, [ownerItem.id]);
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

    await test.step('USER B (contributor): adds their own item to the album', async () => {
      await userB.page.goto(`/albums/${albumId}`);
      await expect(userB.page.getByRole('button', { name: 'Add to album' })).toBeVisible();
      await addMediaItemsToExistingAlbum(userB.page, [contributorItem.id]);
    });

    await userA.page.goto(`/albums/${albumId}`);
    await expectMediaItemLoaded(userA.page, ownerItem.id);
    await expectMediaItemLoaded(userA.page, contributorItem.id);

    await test.step('USER A, own item only: Download is offered (control)', async () => {
      const own = await selectMediaItems(userA.page, [ownerItem.id], {
        toolbarVariant: 'album',
        expectActions: ['Remove from album', 'Download'],
      });
      await own.expectActionVisible('Download');
    });

    await test.step("USER A, adding B's item to the selection: Download is hidden", async () => {
      // ownerItem is already selected; this adds contributorItem.
      const mixed = await selectMediaItems(userA.page, [ownerItem.id, contributorItem.id], {
        toolbarVariant: 'album',
        expectActions: ['Remove from album'],
      });
      await mixed.expectActionHidden('Download');
    });
  });
});
