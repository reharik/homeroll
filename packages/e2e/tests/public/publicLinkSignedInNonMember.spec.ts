import { addMediaItemsToNewAlbum } from '../../fixtures/album';
import { loginViaApi } from '../../fixtures/auth';
import { expectMediaItemLoaded } from '../../fixtures/mediaSelection';
import { openShareAlbumModal } from '../../fixtures/shareAlbumModal';
import { expect, test } from '../../fixtures/test';
import { setup } from '../../routines/setup';

/**
 * A public album link opened by someone who is signed in but is neither the owner nor a
 * member. The session and the public-link cookie are independent credentials: the link
 * must still grant its access. Regression: the media route only read the public cookie
 * when there was no session, so every image 403'd for this viewer while signed-out
 * visitors with the same link saw them fine.
 */
test.describe('Open a public album link while signed in as a non-member', () => {
  test('should load the album media through the link', async ({
    userA,
    userB,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const [a] = await setup(grabTestImages, userA, 1);
    await addMediaItemsToNewAlbum(userA.page, `e2e-public-signed-in-${uniqueSuffix}`, [a.id]);

    const dialog = await openShareAlbumModal(userA.page);
    await dialog.getByRole('button', { name: 'Create a link anyone can view' }).click();
    const shareUrl = await dialog.getByLabel('Public link URL').inputValue();
    expect(shareUrl).toContain('/shared/');

    // userB has a real session cookie and no relationship to the album.
    await loginViaApi(userB.context, userB.user);

    await userB.page.goto(shareUrl);
    await expectMediaItemLoaded(userB.page, a.id);
  });
});
