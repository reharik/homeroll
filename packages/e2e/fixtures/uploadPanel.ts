import { expect, type Page } from '@playwright/test';

/**
 * Gets the upload progress panel out of the way, the way a user does: by minimizing it. The
 * panel floats over the page and can cover toolbar buttons such as "Add to album"; Playwright
 * then retries the click until the test times out. No-op when the panel is not showing.
 *
 * The panel can also close on its own (a finished batch dismisses itself), so it may be gone
 * by the time the click lands; the final check is what matters: the panel is not showing.
 */
export const minimizeUploadPanel = async (page: Page): Promise<void> => {
  const minimize = page.getByRole('button', { name: 'Minimize uploads' });
  if (await minimize.isVisible()) {
    await minimize.click({ timeout: 5_000 }).catch(() => {
      // Closed on its own between the check and the click; asserted below.
    });
  }
  await expect(page.getByRole('region', { name: 'Upload progress' })).toBeHidden();
};
