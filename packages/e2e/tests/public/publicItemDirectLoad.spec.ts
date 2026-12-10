import { expectMediaItemLoaded, selectMediaItems } from '../../fixtures/mediaSelection';
import { expectPublicMediaDetailUrl } from '../../fixtures/navigation';
import { expect, test } from '../../fixtures/test';
import { setup } from '../../routines/setup';

/**
 * A public photo URL pasted into a browser that has never seen the album link. The
 * public-access cookie is set by the token handshake, so the photo route has to run it
 * itself rather than rely on a visit to the album page first.
 */
test.describe('Open a public media item URL directly', () => {
  test.describe('When the browser has never visited the share link', () => {
    test('should show the item, read-only, without going through the album page', async ({
      userA,
      anonPage,
      grabTestImages,
    }) => {
      // Two items, so the album page would show a grid rather than redirect to either one.
      const [a, b] = await setup(grabTestImages, userA, 2);

      const selection = await selectMediaItems(userA.page, [a.id, b.id]);
      await selection.clickAction('Share');
      const shareDialog = userA.page.getByRole('dialog', { name: 'Share 2 items' });
      await shareDialog.getByRole('button', { name: 'Create shareable link' }).click();
      const shareUrl = await shareDialog.getByLabel('Share URL').inputValue();
      expect(shareUrl).toMatch(/\/shared\/[A-Za-z0-9_-]+$/);

      // `anonPage` is a fresh context: no cookies, and this is its first navigation.
      await anonPage.goto(`${shareUrl}/media/${b.id}`);

      await expectPublicMediaDetailUrl(anonPage, b.id);
      await expect(anonPage.getByLabel('Media viewer')).toBeVisible();
      await expectMediaItemLoaded(anonPage, b.id);
      await expect(anonPage.getByText("This album isn't available")).toHaveCount(0);

      await expect(anonPage.getByLabel('Add a comment…')).toHaveCount(0);
      await expect(anonPage.getByRole('textbox', { name: 'Title' })).toHaveCount(0);
    });

    test('should show the unavailable page for a token that does not exist', async ({
      anonPage,
    }) => {
      await anonPage.goto('/shared/not-a-real-token/media/00000000-0000-0000-0000-000000000000');
      await expect(anonPage.getByText("This album isn't available")).toBeVisible();
    });
  });
});
