import type { RefObject } from 'react';

export type NavigateDirection = 'previous' | 'next';

export type MobileViewerSheet = 'none' | 'info' | 'comment';

/** What a detail panel exposes so the viewer screen can route close requests through it. */
export type ViewerDetailPanelHandle = {
  /** Cancels an active edit, or dismisses the screen when not editing. */
  handleCloseRequest: () => void;
  /** Ends an active edit when a mobile sheet is dismissed (no navigation). */
  handleSheetDismiss: () => void;
};

/** Mobile layout: the stage's action bar and the bottom sheets it opens. */
export type MobileViewerChrome = {
  /**
   * Whether the chrome shows over a photo. Held by the screen so it carries from one item
   * to the next; a video ignores it and follows its player (see {@link VideoControlsLink}).
   */
  photoChromeVisible: boolean;
  onTogglePhotoChrome: () => void;
  onOpenInfoSheet: () => void;
  onOpenCommentSheet: () => void;
  activeSheet: MobileViewerSheet;
  /** When false, the action bar has no React button (a viewer who cannot react). */
  showReactButton: boolean;
};

/**
 * Ties the mobile stage chrome to the video player's controls. The player owns the
 * visibility: it reports each change, and the viewer asks it to toggle or show rather than
 * keeping a second copy of the state.
 */
export type VideoControlsLink = {
  onVisibleChange: (visible: boolean) => void;
  /** Set by the player while it is mounted; the player's own `toggleControls`. */
  toggleRef: RefObject<((forceShow?: boolean) => void) | null>;
};
