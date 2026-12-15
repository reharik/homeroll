import { MediaItemStatus, MediaKind } from '@packages/contracts';
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import styled, { css } from 'styled-components';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { useMediaViewerKeyboard } from '../../../hooks/useMediaViewerKeyboard';
import { useMobileViewerGestures } from '../../../hooks/useMobileViewerGestures';
import { MediaRenderer } from './MediaRenderer';
import { MediaViewerDesktopNav } from './MediaViewerDesktopNav';
import { MediaViewerMobile } from './MediaViewerMobile';
import { MediaViewerSingle } from './MediaViewerSingle';
import type { MobileViewerChrome, NavigateDirection, VideoControlsLink } from './mediaViewerTypes';
import { ZoomableImageViewport } from './ZoomableImageViewport';

export type { NavigateDirection } from './mediaViewerTypes';

export type MediaViewerProps = {
  kind: MediaKind;
  status: MediaItemStatus;
  mimeType: string;
  displayUrl: string;
  /** THUMBNAIL asset URL; the poster frame for video. */
  posterUrl: string;
  width?: number | null;
  height?: number | null;
  imageAlt: string;
  mediaItemId: string;
  /** When false, hides the stage close button on mobile. */
  showCloseButton?: boolean;
  onClose: () => void;
  onNavigate: (direction: NavigateDirection) => void;
  /** False on the first item of the gallery, or when there is no gallery to walk. */
  canPrevious: boolean;
  /** False on the last item of the gallery, or when there is no gallery to walk. */
  canNext: boolean;
  escapeConsumedRef?: MutableRefObject<(() => boolean) | null>;
  /** Window Escape — defaults to {@link onClose} when omitted. */
  onEscape?: () => void;
  /** Mobile layout: stage chrome + bottom sheets. */
  mobileChrome?: MobileViewerChrome;
};

const MOBILE_NAV_MEDIA = '(max-width: 968px)';

const isZoomableImage = (kind: MediaKind, mimeType: string): boolean => {
  const mt = mimeType.trim().toLowerCase();
  if (kind.equals(MediaKind.photo)) {
    return true;
  }
  return mt.startsWith('image/');
};

const isVideo = (kind: MediaKind, mimeType: string): boolean =>
  !isZoomableImage(kind, mimeType) &&
  (kind.equals(MediaKind.video) || mimeType.trim().toLowerCase().startsWith('video/'));

export const MediaViewer = ({
  kind,
  status,
  mimeType,
  displayUrl,
  posterUrl,
  width,
  height,
  imageAlt,
  mediaItemId,
  onClose,
  showCloseButton = true,
  onNavigate,
  canPrevious = false,
  canNext = false,
  escapeConsumedRef,
  onEscape,
  mobileChrome,
}: MediaViewerProps) => {
  const isMobileLayout = useMediaQuery(MOBILE_NAV_MEDIA);

  const [zoomActive, setZoomActive] = useState(false);
  const zoomActiveRef = useRef(false);
  const resetZoomRef = useRef<(() => void) | null>(null);

  // Not-ready items render a notice, not an image — nothing to zoom.
  const zoomLayerEnabled = isZoomableImage(kind, mimeType) && status.equals(MediaItemStatus.ready);
  const mobileGesturesEnabled = isMobileLayout && mobileChrome != null;

  useLayoutEffect(() => {
    zoomActiveRef.current = zoomActive;
  }, [zoomActive]);

  useLayoutEffect(() => {
    if (escapeConsumedRef == null) {
      return;
    }

    escapeConsumedRef.current = (): boolean => {
      if (!zoomActiveRef.current) {
        return false;
      }

      resetZoomRef.current?.();
      return true;
    };

    return (): void => {
      escapeConsumedRef.current = null;
    };
  }, [escapeConsumedRef]);

  useMediaViewerKeyboard({
    onNavigate,
    canPrevious,
    canNext,
    escapeConsumedRef,
    onEscape: onEscape ?? onClose,
  });

  // Mobile stage chrome (close button + action bar). On a photo a tap toggles the screen's
  // `photoChromeVisible`, which outlives this per-item component: hide it and the next photo
  // opens hidden too. On a playing video the player's controls are the only source of truth:
  // the chrome mirrors what the player reports, and a tap outside the player asks the player
  // to toggle. The photo setting is left untouched while a video is showing.
  const playerDrivesChrome = isVideo(kind, mimeType) && status.equals(MediaItemStatus.ready);
  const photoChromeVisible = mobileChrome?.photoChromeVisible ?? true;
  const onTogglePhotoChrome = mobileChrome?.onTogglePhotoChrome;
  const [videoControlsVisible, setVideoControlsVisible] = useState(true);
  const toggleVideoControlsRef = useRef<((forceShow?: boolean) => void) | null>(null);
  const videoControlsLink = useMemo<VideoControlsLink>(
    () => ({ onVisibleChange: setVideoControlsVisible, toggleRef: toggleVideoControlsRef }),
    [],
  );
  const chromeVisible = playerDrivesChrome ? videoControlsVisible : photoChromeVisible;

  const handleToggleChrome = useCallback((): void => {
    if (playerDrivesChrome) {
      toggleVideoControlsRef.current?.();
      return;
    }
    onTogglePhotoChrome?.();
  }, [onTogglePhotoChrome, playerDrivesChrome]);

  const handleStageMouseActivity = useCallback((): void => {
    toggleVideoControlsRef.current?.(true);
  }, []);

  const { gestureHandlers, cancelPendingTap } = useMobileViewerGestures({
    enabled: mobileGesturesEnabled && (mobileChrome?.activeSheet ?? 'none') === 'none',
    canPrevious,
    canNext,
    zoomActive,
    onNavigate,
    onDismiss: onClose,
    onToggleChrome: handleToggleChrome,
  });

  const media = (
    <MediaChrome
      $fillStage={mobileGesturesEnabled && zoomLayerEnabled}
      $fullWidth={isVideo(kind, mimeType) && status.equals(MediaItemStatus.ready)}
    >
      <ZoomableImageViewport
        key={displayUrl}
        enabled={zoomLayerEnabled}
        fillStage={mobileGesturesEnabled}
        onZoomActiveChange={setZoomActive}
        onDoubleTapRecognized={cancelPendingTap}
        resetZoomRef={resetZoomRef}
      >
        <MediaRenderer
          id={mediaItemId}
          kind={kind}
          status={status}
          mimeType={mimeType}
          displayUrl={displayUrl}
          posterUrl={posterUrl}
          width={width}
          height={height}
          imageAlt={imageAlt}
          videoControlsLink={mobileGesturesEnabled ? videoControlsLink : undefined}
        />
      </ZoomableImageViewport>
    </MediaChrome>
  );

  return (
    <ViewerRoot aria-label="Media viewer">
      <ViewerShell>
        {isMobileLayout && mobileChrome != null ? (
          <MediaViewerMobile
            media={media}
            onClose={onClose}
            chromeVisible={chromeVisible}
            showCloseButton={showCloseButton}
            showReactButton={mobileChrome.showReactButton}
            gestureHandlers={gestureHandlers}
            onMouseActivity={playerDrivesChrome ? handleStageMouseActivity : undefined}
            activeSheet={mobileChrome.activeSheet}
            onOpenInfoSheet={mobileChrome.onOpenInfoSheet}
            onOpenCommentSheet={mobileChrome.onOpenCommentSheet}
            download={mobileChrome.download}
          />
        ) : !canPrevious && !canNext ? (
          <MediaViewerSingle media={media} />
        ) : (
          <MediaViewerDesktopNav
            media={media}
            onNavigate={onNavigate}
            canPrevious={canPrevious}
            canNext={canNext}
          />
        )}
      </ViewerShell>
    </ViewerRoot>
  );
};

const ViewerRoot = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  overflow: hidden;

  @media (max-width: 968px) {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
`;

const ViewerShell = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: auto;

  @media (max-width: 968px) {
    flex: 1;
    min-height: 0;
    overflow: hidden;
    align-items: stretch;
    justify-content: stretch;
  }

  @media (min-width: 969px) {
    align-items: stretch;
    overflow: hidden;
    width: 100%;
  }
`;

/**
 * Desktop: sizes to the rendered media so zoom cursor / gestures apply only over the image.
 * Mobile zoomable photo ($fillStage): fills the stage so a zoomed photo can use all of it.
 * Video ($fullWidth): the player sizes itself as a share of this box, so it needs a real width.
 */
const MediaChrome = styled.div<{ $fillStage: boolean; $fullWidth: boolean }>`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: ${({ $fullWidth }) => ($fullWidth ? '100%' : 'fit-content')};
  max-width: 100%;
  min-height: 0;
  min-width: 0;

  ${({ $fillStage }) =>
    $fillStage
      ? css`
          flex: 1 1 auto;
          align-self: stretch;
          align-items: stretch;
          width: 100%;
        `
      : undefined}
`;
