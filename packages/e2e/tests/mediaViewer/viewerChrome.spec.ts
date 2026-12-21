import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { loginViaApi } from '../../fixtures/auth';
import { getDb } from '../../fixtures/db';
import { expectMediaItemLoaded, selectMediaItems } from '../../fixtures/mediaSelection';
import { expectPublicMediaDetailUrl } from '../../fixtures/navigation';
import { expect, test, type UserSession } from '../../fixtures/test';
import { getMediaTileIds, loginAndOpenLibrary } from '../../fixtures/upload';
import {
  createTouchDriver,
  enableVideoUploads,
  uploadVideoBetweenPhotos,
  videoState,
  viewerVideo,
  waitForControls,
  waitForPaused,
  waitForPlaying,
  type TouchDriver,
} from '../../fixtures/videoViewer';
import { setup } from '../../routines/setup';

const MOBILE_VIEWPORT = { width: 390, height: 780 };
/** The player hides its controls 2s after the last activity during playback. */
const PLAYER_IDLE_MS = 2000;
/** Chrome fades over 200ms after the player flips; anything much longer is a real disagreement. */
const MAX_SYNC_LAG_MS = 600;

type ViewerCase = {
  name: string;
  /** Opens a phone-sized touch context for this viewer. */
  openContext: (browser: Browser) => Promise<BrowserContext>;
  /** From a fresh page, opens the gallery grid this viewer is reached from. */
  openGrid: (page: Page) => Promise<void>;
  /** On that open grid, opens the given item's tile in the viewer. */
  openTile: (page: Page, mediaItemId: string) => Promise<void>;
  /** The public viewer is read-only, so its action bar has no React button. */
  hasReactButton: boolean;
};

/** From a fresh page, opens the given item in the viewer. */
const openItem = async (viewer: ViewerCase, page: Page, mediaItemId: string): Promise<void> => {
  await viewer.openGrid(page);
  await viewer.openTile(page, mediaItemId);
};

/**
 * The given items in the order the viewer's grid lists them, and so the order the viewer
 * steps through them. The grid sorts by taken date (newest first, undated first) and the
 * test assets are picked at random, so upload order says nothing about which comes next.
 */
const gridOrderOf = async (page: Page, mediaItemIds: string[]): Promise<string[]> => {
  await expect
    .poll(async () => (await getMediaTileIds(page)).filter((id) => mediaItemIds.includes(id)))
    .toHaveLength(mediaItemIds.length);
  return (await getMediaTileIds(page)).filter((id) => mediaItemIds.includes(id));
};

/** Selects the items in the owner's library and returns a public share URL for them. */
const createPublicLink = async (page: Page, mediaItemIds: string[]): Promise<string> => {
  const selection = await selectMediaItems(page, mediaItemIds);
  await selection.clickAction('Share');
  const dialogName =
    mediaItemIds.length === 1 ? 'Share item' : `Share ${mediaItemIds.length} items`;
  const shareDialog = page.getByRole('dialog', { name: dialogName });
  await shareDialog.getByRole('button', { name: 'Create shareable link' }).click();
  return shareDialog.getByLabel('Share URL').inputValue();
};

/** The two viewers, each opening an item from its own gallery grid (so both have navigation). */
const viewerCases = (userA: UserSession, shareUrl: string): ViewerCase[] => [
  {
    name: 'signed-in viewer',
    openContext: async (browser) => {
      const context = await browser.newContext({ viewport: MOBILE_VIEWPORT, hasTouch: true });
      await loginViaApi(context, userA.user);
      return context;
    },
    openGrid: async (page) => {
      await page.goto('/media');
    },
    openTile: async (page, mediaItemId) => {
      await page.getByTestId(`media-tile-${mediaItemId}`).getByRole('link').first().click();
      await expect(page).toHaveURL(new RegExp(`/media/${mediaItemId}(\\?.*)?$`));
    },
    hasReactButton: true,
  },
  {
    name: 'public viewer',
    openContext: (browser) =>
      browser.newContext({ viewport: MOBILE_VIEWPORT, hasTouch: true, storageState: undefined }),
    openGrid: async (page) => {
      await page.goto(shareUrl);
    },
    openTile: async (page, mediaItemId) => {
      await page.getByTestId(`media-tile-${mediaItemId}`).getByRole('link').first().click();
      await expectPublicMediaDetailUrl(page, mediaItemId);
    },
    hasReactButton: false,
  },
];

const actionBarButton = (page: Page, name: string): Locator =>
  page.getByLabel('Media viewer').getByRole('button', { name, exact: true });

const closeButton = (page: Page): Locator => page.getByRole('button', { name: 'Close viewer' });

/** Stage chrome is the close button plus the action bar; they share one visibility. */
const expectChrome = async (page: Page, visible: boolean): Promise<void> => {
  // `includeHidden`: hidden chrome stays in the DOM (visibility: hidden) and so leaves the
  // accessibility tree; without it a hidden button would read as "not there" either way.
  const info = page.getByLabel('Media viewer').getByRole('button', {
    name: 'Info',
    exact: true,
    includeHidden: true,
  });
  const close = page.getByRole('button', { name: 'Close viewer', includeHidden: true });
  if (visible) {
    await expect(info).toBeVisible();
    await expect(close).toBeVisible();
  } else {
    await expect(info).toBeHidden();
    await expect(close).toBeHidden();
  }
};

const centreOf = async (locator: Locator): Promise<{ x: number; y: number }> => {
  const box = await locator.boundingBox();
  expect(box, 'element has no layout box').not.toBeNull();
  if (box == null) {
    throw new Error('element has no layout box');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

type SyncProbe = { worstLagMs: number; mismatchSince: number | null; stopped: boolean };

/**
 * Samples every frame whether the player's controls and the stage chrome agree, and records
 * the longest stretch they did not. A short lag is the chrome's fade; a long one means the
 * two have separate ideas of "visible".
 */
const startSyncProbe = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const probe: SyncProbe = { worstLagMs: 0, mismatchSince: null, stopped: false };
    const sample = (): void => {
      if (probe.stopped) {
        return;
      }
      const controls = document.querySelector('[data-video-controls]');
      const info = document.querySelector('button[aria-label="Info"]');
      if (controls != null && info != null) {
        const controlsVisible = controls.hasAttribute('data-visible');
        const chromeVisible = getComputedStyle(info).visibility === 'visible';
        const now = performance.now();
        if (controlsVisible === chromeVisible) {
          probe.mismatchSince = null;
        } else {
          probe.mismatchSince ??= now;
          probe.worstLagMs = Math.max(probe.worstLagMs, now - probe.mismatchSince);
        }
      }
      requestAnimationFrame(sample);
    };
    (window as unknown as { __chromeSyncProbe: SyncProbe }).__chromeSyncProbe = probe;
    requestAnimationFrame(sample);
  });
};

const stopSyncProbe = async (page: Page): Promise<number> =>
  page.evaluate(() => {
    const probe = (window as unknown as { __chromeSyncProbe: SyncProbe }).__chromeSyncProbe;
    probe.stopped = true;
    return probe.worstLagMs;
  });

const setMediaItemStatus = async (mediaItemId: string, status: string): Promise<void> => {
  await getDb()('media_item').where({ id: mediaItemId }).update({ status });
};

test.describe('Media Viewer', () => {
  test.describe('Mobile stage chrome', () => {
    test('photos: chrome shows on open and a tap toggles it, in both viewers', async ({
      userA,
      browser,
      grabTestImages,
    }) => {
      const uploaded = await setup(grabTestImages, userA, 2);
      const uploadedIds = uploaded.map((item) => item.id);
      const shareUrl = await createPublicLink(userA.page, uploadedIds);

      for (const viewer of viewerCases(userA, shareUrl)) {
        const context = await viewer.openContext(browser);
        try {
          const page = await context.newPage();
          // Start on the grid's first item, so the next item is the other one in grid order.
          await viewer.openGrid(page);
          const [first, second] = await gridOrderOf(page, uploadedIds);
          await viewer.openTile(page, first);
          await expectMediaItemLoaded(page, first);
          const touch = await createTouchDriver(page);
          const photo = await centreOf(page.getByTestId(first));

          await test.step(`${viewer.name}: chrome is visible on open`, async () => {
            await expectChrome(page, true);
            await expect(actionBarButton(page, 'Comment')).toBeVisible();
            await expect(actionBarButton(page, 'React')).toHaveCount(viewer.hasReactButton ? 1 : 0);
          });

          await test.step(`${viewer.name}: a tap hides the chrome, another shows it`, async () => {
            await touch.tap(photo.x, photo.y);
            await expectChrome(page, false);
            await touch.tap(photo.x, photo.y);
            await expectChrome(page, true);
          });

          const left = { x: photo.x - 110, y: photo.y };
          const right = { x: photo.x + 110, y: photo.y };

          await test.step(`${viewer.name}: hidden chrome stays hidden on the next item`, async () => {
            await touch.tap(photo.x, photo.y);
            await expectChrome(page, false);
            await touch.drag(right, left);
            await expectMediaItemLoaded(page, second);
            await expectChrome(page, false);
          });

          await test.step(`${viewer.name}: shown again, it stays shown on the way back`, async () => {
            await touch.tap(photo.x, photo.y);
            await expectChrome(page, true);
            await touch.drag(left, right);
            await expectMediaItemLoaded(page, first);
            await expectChrome(page, true);
          });
        } finally {
          await context.close();
        }
      }
    });

    test('videos: chrome follows the player controls, including the fade during playback, in both viewers', async ({
      userA,
      browser,
      uniqueSuffix,
    }) => {
      await enableVideoUploads(userA.userId);
      await loginAndOpenLibrary(userA.page, userA.context, userA.user);
      const gallery = await uploadVideoBetweenPhotos(userA.page, uniqueSuffix);
      const shareUrl = await createPublicLink(userA.page, [
        gallery.previousId,
        gallery.videoId,
        gallery.nextId,
      ]);

      for (const viewer of viewerCases(userA, shareUrl)) {
        const context = await viewer.openContext(browser);
        try {
          const page = await context.newPage();
          await openItem(viewer, page, gallery.videoId);
          await expect(viewerVideo(page)).toBeVisible();
          await waitForPlaying(page);
          await startSyncProbe(page);
          const touch: TouchDriver = await createTouchDriver(page);

          const box = await viewerVideo(page).boundingBox();
          expect(box, 'video has no layout box').not.toBeNull();
          if (box == null) {
            return;
          }
          const onVideo = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          // The stage above the player: outside it, clear of the close button in the corner.
          expect(box.y, 'no stage above the video to tap').toBeGreaterThan(80);
          const offVideo = { x: box.x + box.width / 2, y: box.y / 2 };

          await test.step(`${viewer.name}: both fade out together during playback`, async () => {
            await waitForControls(page, false);
            await expectChrome(page, false);
            expect((await videoState(page)).paused).toBe(false);
          });

          await test.step(`${viewer.name}: a tap on the video shows both, and both fade again untouched`, async () => {
            await touch.tap(onVideo.x, onVideo.y);
            await waitForControls(page, true);
            await expectChrome(page, true);
            await expect(actionBarButton(page, 'React')).toHaveCount(viewer.hasReactButton ? 1 : 0);

            await waitForControls(page, false);
            await expectChrome(page, false);
            expect((await videoState(page)).paused).toBe(false);
          });

          await test.step(`${viewer.name}: a second tap on the video hides both`, async () => {
            await touch.tap(onVideo.x, onVideo.y);
            await waitForControls(page, true);
            await expectChrome(page, true);
            await touch.tap(onVideo.x, onVideo.y);
            await waitForControls(page, false);
            await expectChrome(page, false);
          });

          await test.step(`${viewer.name}: a tap on the stage outside the player toggles both`, async () => {
            await touch.tap(offVideo.x, offVideo.y);
            await waitForControls(page, true);
            await expectChrome(page, true);
            await touch.tap(offVideo.x, offVideo.y);
            await waitForControls(page, false);
            await expectChrome(page, false);
            expect((await videoState(page)).paused).toBe(false);
          });

          await test.step(`${viewer.name}: paused, both stay visible past the idle delay`, async () => {
            await touch.tap(onVideo.x, onVideo.y);
            await waitForControls(page, true);
            const pause = await centreOf(
              page.getByLabel('Media viewer').getByRole('button', { name: 'Pause' }),
            );
            await touch.tap(pause.x, pause.y);
            await waitForPaused(page);
            const pausedAt = await page.evaluate(() => performance.now());
            // Outlast the idle delay that would have hidden them during playback.
            await page.waitForFunction(
              ({ since, idleMs }) => performance.now() - since > idleMs + 500,
              { since: pausedAt, idleMs: PLAYER_IDLE_MS },
            );
            expect((await videoState(page)).controlsVisible).toBe(true);
            await expectChrome(page, true);
            await expect(closeButton(page)).toBeVisible();
          });

          expect(
            await stopSyncProbe(page),
            `${viewer.name}: chrome and player controls disagreed for longer than the fade`,
          ).toBeLessThan(MAX_SYNC_LAG_MS);

          await test.step(`${viewer.name}: chrome hidden on a photo stays hidden across the video, which still follows its player`, async () => {
            const left = { x: onVideo.x - 110, y: onVideo.y };
            const right = { x: onVideo.x + 110, y: onVideo.y };

            await touch.drag(right, left);
            await expectMediaItemLoaded(page, gallery.nextId);
            await expectChrome(page, true);
            await touch.tap(onVideo.x, onVideo.y);
            await expectChrome(page, false);

            await touch.drag(left, right);
            await waitForPlaying(page);
            // Whatever the photo setting, the player decides here: idle hides, a tap shows.
            await waitForControls(page, false);
            await touch.tap(onVideo.x, onVideo.y);
            await waitForControls(page, true);
            await expectChrome(page, true);

            await touch.drag(right, left);
            await expectMediaItemLoaded(page, gallery.nextId);
            await expectChrome(page, false);
          });
        } finally {
          await context.close();
        }
      }
    });
  });

  test.describe('While an item is still processing', () => {
    test('both viewers poll the detail query and swap the notice for the photo once it is ready', async ({
      userA,
      anonPage,
      grabTestImages,
    }) => {
      const [item] = await setup(grabTestImages, userA, 1);
      const shareUrl = await createPublicLink(userA.page, [item.id]);

      // The share link only redirects to a ready item, so land on the public viewer first.
      await anonPage.goto(shareUrl);
      await expectPublicMediaDetailUrl(anonPage, item.id);
      await expectMediaItemLoaded(anonPage, item.id);

      // Arrange-only: put the processed item back to PROCESSING, then load both viewers
      // fresh. After that, nothing but each viewer's own polling can tell it the status
      // changed — no navigation and no reload below.
      await setMediaItemStatus(item.id, 'PROCESSING');
      await userA.page.goto(`/media/${item.id}`);
      await anonPage.reload();

      for (const page of [userA.page, anonPage]) {
        await expect(page.getByText('This photo is still processing')).toBeVisible();
      }

      await setMediaItemStatus(item.id, 'READY');

      for (const page of [userA.page, anonPage]) {
        await expectMediaItemLoaded(page, item.id);
        await expect(page.getByText('This photo is still processing')).toHaveCount(0);
      }
    });
  });
});
