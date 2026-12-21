import { expect, type Locator, type Page } from '@playwright/test';
import { minimizeUploadPanel } from './uploadPanel';

/** Toolbar shown when one or more `media-tile-*` items are selected in a gallery. */
export const selectionToolbar = (page: Page): Locator =>
  page.getByRole('toolbar', { name: 'Selected items' });

export type MediaSelectionHandle = {
  /** Number of items selected (matches toolbar label). */
  count: number;
  /** Media item ids that were selected. */
  mediaItemIds: string[];
  /** The top selection bar (`role="toolbar"`, name "Selected items"). */
  toolbar: Locator;
  /** Clicks an action button in the selection bar (e.g. "Share", "Add to album"). */
  clickAction: (buttonName: string) => Promise<void>;
  /** Asserts an action button is visible in the selection bar. */
  expectActionVisible: (buttonName: string) => Promise<void>;
  /** Asserts an action button is not present in the selection bar. */
  expectActionHidden: (buttonName: string) => Promise<void>;
  /** Clears the selection via Cancel (warm-light) or legacy ✕; toolbar hidden afterward. */
  clear: (buttonLabel?: ClearSelectionButtonLabel) => Promise<void>;
};

export type ClearSelectionButtonLabel = 'Cancel' | 'Clear selection';

export type SelectionToolbarVariant = 'legacy' | 'library' | 'album';

export type SelectMediaItemsOptions = {
  /**
   * When set, asserts each label appears as a button on the selection toolbar.
   * Use the visible button text (e.g. "Share", "Add to album", "Delete from library").
   */
  expectActions?: string[];
  /**
   * When set, tiles and the selection toolbar are resolved within this container
   * (e.g. an "Add album item" modal on the album screen).
   */
  scope?: Locator;
  /** Library and album grids use "{N} items selected"; pickers use "{N} selected". */
  toolbarVariant?: SelectionToolbarVariant;
  /** Warm-light toolbars use "Cancel"; legacy toolbars use "Clear selection". */
  clearButtonLabel?: ClearSelectionButtonLabel;
};

export const selectionToolbarName = (variant: SelectionToolbarVariant = 'library'): string =>
  variant === 'album' ? 'Selected album items' : 'Selected items';

export const selectionCountLabel = (
  count: number,
  variant: SelectionToolbarVariant = 'legacy',
): string =>
  variant === 'library' || variant === 'album'
    ? count === 1
      ? '1 item selected'
      : `${count} items selected`
    : count === 1
      ? '1 selected'
      : `${count} selected`;

export const mediaTile = (root: Page | Locator, mediaItemId: string): Locator =>
  root.getByTestId(`media-tile-${mediaItemId}`);

/**
 * The tile's selection control, resolved regardless of where the `checkbox` role
 * lives. Two shapes exist:
 *  - library / album grids render a descendant toggle button (`role="checkbox"`);
 *  - the picker's "bare tiles" put `role="checkbox"` on the tile element itself
 *    (no toggle button), so the whole tile is the accessible control.
 * `getByRole` only matches descendants, so we OR in the tile-as-checkbox case.
 */
export const mediaTileCheckbox = (root: Page | Locator, mediaItemId: string): Locator => {
  const tile = mediaTile(root, mediaItemId);
  return tile.getByRole('checkbox').or(tile.and(tile.page().getByRole('checkbox')));
};

const selectionToolbarIn = (
  root: Page | Locator,
  variant: SelectionToolbarVariant = 'library',
): Locator => root.getByRole('toolbar', { name: selectionToolbarName(variant) });

/**
 * Hovers a gallery tile and toggles its corner checkbox on if not already selected.
 * Works on any screen that renders `media-tile-{id}` (library, albums, shared albums,
 * public album, media picker, album list, etc.).
 */
export const selectMediaTile = async (
  page: Page,
  mediaItemId: string,
  scope?: Locator,
): Promise<void> => {
  const root = scope ?? page;
  const tile = mediaTile(root, mediaItemId);
  await tile.hover();

  const checkbox = mediaTileCheckbox(root, mediaItemId);
  const checkboxCount = await checkbox.count();
  if (checkboxCount === 0) {
    throw new Error(
      `No selection checkbox on media-tile-${mediaItemId}. ` +
        'The viewer may lack selectable operations on this screen, or the tile is not hoverable yet.',
    );
  }

  const pressed = await checkbox.getAttribute('aria-checked');
  if (pressed === 'true') {
    return;
  }

  await checkbox.click();
};

/**
 * Selects one or more media items by id, then waits for the top selection toolbar
 * with the expected count and optional action buttons.
 */
export const selectMediaItems = async (
  page: Page,
  mediaItemIds: string[],
  options: SelectMediaItemsOptions = {},
): Promise<MediaSelectionHandle> => {
  if (mediaItemIds.length === 0) {
    throw new Error('selectMediaItems requires at least one media item id');
  }

  const root = options.scope ?? page;

  for (const mediaItemId of mediaItemIds) {
    await selectMediaTile(page, mediaItemId, options.scope);
  }

  const count = mediaItemIds.length;
  const toolbarVariant = options.toolbarVariant ?? 'library';
  const toolbar = selectionToolbarIn(root, toolbarVariant);

  await expect(toolbar).toBeVisible();
  await expect(toolbar).toContainText(selectionCountLabel(count, toolbarVariant));

  const overflowOnlyActions = new Set(['Delete from library']);

  if (options.expectActions != null) {
    for (const actionName of options.expectActions) {
      if (overflowOnlyActions.has(actionName)) {
        await toolbar.getByRole('button', { name: 'More actions' }).click();
        await expect(page.getByRole('menuitem', { name: actionName })).toBeVisible();
        await page.keyboard.press('Escape');
        continue;
      }
      await expect(toolbar.getByRole('button', { name: actionName })).toBeVisible();
    }
  }

  const clickAction = async (buttonName: string): Promise<void> => {
    await minimizeUploadPanel(page);
    await toolbar.getByRole('button', { name: buttonName }).click();
  };

  const expectActionVisible = async (buttonName: string): Promise<void> => {
    await expect(toolbar.getByRole('button', { name: buttonName })).toBeVisible();
  };

  const expectActionHidden = async (buttonName: string): Promise<void> => {
    await expect(toolbar.getByRole('button', { name: buttonName })).toHaveCount(0);
  };

  const clearButtonLabel = options.clearButtonLabel ?? 'Cancel';

  const clear = async (
    buttonLabel: ClearSelectionButtonLabel = clearButtonLabel,
  ): Promise<void> => {
    await toolbar.getByRole('button', { name: buttonLabel }).click();
    await expect(toolbar).toBeHidden();
  };

  return {
    count,
    mediaItemIds,
    toolbar,
    clickAction,
    expectActionVisible,
    expectActionHidden,
    clear,
  };
};

/** Asserts the selection toolbar is not shown (nothing selected). */
export const expectNoMediaSelection = async (page: Page): Promise<void> => {
  await expect(selectionToolbar(page)).toBeHidden();
};

/**
 * Asserts a tile's selection checkbox is not available (e.g. shared recipient
 * without grant operations).
 */
export const expectMediaTileNotSelectable = async (
  page: Page,
  mediaItemId: string,
): Promise<void> => {
  const tile = mediaTile(page, mediaItemId);
  await tile.hover();
  // Covers both the descendant toggle button and the tile-as-checkbox (picker) shapes.
  await expect(mediaTileCheckbox(page, mediaItemId)).toHaveCount(0);
};

export const toggleReaction = async (
  page: Page,
  mediaItemId: string,
  reaction: string,
): Promise<void> => {
  const tile = mediaTile(page, mediaItemId);
  await tile.hover();
  await tile.getByRole('button', { name: reaction }).click();
};

/**
 * Asserts the element carrying `id` as its testid is an image that actually
 * decoded. This is stronger than a visibility check on the same testid: both
 * `MediaGridTile` shapes (the `<img>` and the placeholder `<div>` it falls back
 * to on load error) carry it, so `toBeVisible()` passes on a broken image.
 *
 * `root` scopes the lookup — pass a modal locator when the same testid also
 * exists on the page behind it.
 */
export const expectMediaItemLoaded = async (page: Page, id: string, root?: Locator) => {
  const img = (root ?? page).getByTestId(id);
  await expect(img).toBeVisible();

  await expect
    .poll(async () => {
      const state = await img.evaluate((el: HTMLImageElement) => ({
        complete: el.complete,
        naturalWidth: el.naturalWidth,
        src: el.currentSrc || el.src,
      }));
      return state.complete && state.naturalWidth > 0;
    })
    .toBe(true);
};
