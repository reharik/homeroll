import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { selectMediaItems } from '../../fixtures/mediaSelection';
import { gotoOwnerMediaDetail } from '../../fixtures/navigation';
import { expect, test } from '../../fixtures/test';
import { setup } from '../../routines/setup';

/**
 * Owner download of originals (GET /api/download/media/:id → 302 to presigned S3).
 *
 * One item navigates a hidden link, so the browser's download carries the server-set
 * filename (the uploaded file's name). Two or more are fetched and zipped client-side.
 */

/**
 * Playwright can't drive the File System Access save dialog, so the zip tests hide
 * `showSaveFilePicker` and take the module's Blob fallback, which fires an ordinary
 * download event. Must run before the first navigation.
 */
const withoutSaveFilePicker = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
};

test.describe('Owner downloads originals', () => {
  test('one item from the library downloads under its original file name', async ({
    userA,
    grabTestImages,
  }) => {
    const [item] = await setup(grabTestImages, userA, 1);

    const selection = await selectMediaItems(userA.page, [item.id], {
      expectActions: ['Download'],
    });
    const downloadPromise = userA.page.waitForEvent('download');
    await selection.clickAction('Download');
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe(item.fileName);
    expect(await download.failure()).toBeNull();
  });

  test('two items from the library download as one zip holding both files', async ({
    userA,
    grabTestImages,
  }) => {
    await withoutSaveFilePicker(userA.page);
    const [a, b] = await setup(grabTestImages, userA, 2);

    const selection = await selectMediaItems(userA.page, [a.id, b.id], {
      expectActions: ['Download'],
    });
    const downloadPromise = userA.page.waitForEvent('download');
    await selection.clickAction('Download');
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe('homeroll-2-items.zip');
    expect(await download.failure()).toBeNull();

    const zip = readFileSync(await download.path());
    // Local file header signature "PK\x03\x04".
    expect(zip.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    // Store-only zip: entry names appear verbatim (UTF-8) in the headers.
    expect(zip.includes(Buffer.from(a.fileName))).toBe(true);
    expect(zip.includes(Buffer.from(b.fileName))).toBe(true);
  });

  test('details view: Download in the rail saves the original', async ({
    userA,
    grabTestImages,
  }) => {
    const [item] = await setup(grabTestImages, userA, 1);
    await gotoOwnerMediaDetail(userA.page, item.id);

    const downloadButton = userA.page.getByRole('button', { name: 'Download', exact: true });
    await expect(downloadButton).toBeVisible();

    const downloadPromise = userA.page.waitForEvent('download');
    await downloadButton.click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe(item.fileName);
    expect(await download.failure()).toBeNull();
    // The single-item path never navigates the viewer away.
    await expect(userA.page).toHaveURL(new RegExp(`/media/${item.id}(\\?.*)?$`));
  });
});
