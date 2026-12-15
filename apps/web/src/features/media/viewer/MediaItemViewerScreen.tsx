import {
  MediaAssetKind,
  Operation,
  type MediaItemStatus,
  type MediaKind,
} from '@packages/contracts';
import type { DocumentNode } from 'graphql';
import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import styled from 'styled-components';
import { buildMediaItemUrl } from '../../../domain/formatters/mediaItemUrlBuilder';
import { useDownloadMedia } from '../../../hooks/useDownloadMedia';
import { usePollWhileProcessing, type PollableQuery } from '../../../hooks/usePollWhileProcessing';
import { Toast } from '../../../ui/Toast';
import type { GallerySource } from '../../gallery/gallerySource';
import { getGalleryNavigation } from '../../gallery/mediaItemGalleryNavigation';
import { NeighborDisplayPrefetch } from '../../gallery/NeighborDisplayPrefetch';
import { useGalleryIds } from '../../gallery/useGalleryIds';
import { useNeighborDetailPrefetch } from '../../gallery/useNeighborDetailPrefetch';
import { PUBLIC_OFFER_BAR_HEIGHT_PX, PublicAlbumOfferBar } from '../../public/PublicAlbumOfferBar';
import { MediaViewer } from './MediaViewer';
import type {
  MobileViewerSheet,
  NavigateDirection,
  ViewerDetailPanelHandle,
  ViewerDownload,
} from './mediaViewerTypes';

export type MediaItemLocationState = {
  mediaGalleryIds?: string[];
};

/** The viewer's mobile layout breakpoint (matches MediaViewer / the detail panel). */
const VIEWER_MOBILE_MAX_WIDTH_PX = 968;

/** What the screen itself reads off an item; each route's own item type carries the rest. */
type ViewerScreenItem = {
  id: string;
  kind: MediaKind;
  status: MediaItemStatus;
  mimeType: string;
  width?: number | null;
  height?: number | null;
  /** Download is offered only when this includes Operation.download (owner only). */
  operations: Operation[];
  /** Signed-in items only; a single-item download doesn't need them (the server names the file). */
  originalFileName?: string;
  sizeBytes?: number;
};

export type ViewerOffer = { albumId: string; ownerName: string };

export type ViewerDetailPanelSlotProps<TItem> = {
  mediaItem: TItem;
  /** Attach when the panel must intercept close requests (e.g. to cancel an edit first). */
  panelRef: Ref<ViewerDetailPanelHandle>;
  onDismissScreen: () => void;
  /** Report an edit in progress so gallery navigation is blocked while it lasts. */
  onEditingSessionChange: (isEditing: boolean) => void;
  activeMobileSheet: MobileViewerSheet;
  onCloseMobileSheet: () => void;
  onRequestOpenInfoSheet: () => void;
  /** Set when the signup offer is showing; the desktop rail carries its card. */
  offer: ViewerOffer | undefined;
  /** Set only when the item allows download; the desktop rail shows its button. */
  download: ViewerDownload | undefined;
};

export type MediaItemViewerScreenProps<TItem extends ViewerScreenItem> = {
  mediaId: string | undefined;
  /** The collection next/prev walk, derived by the route from its URL. */
  gallerySource: GallerySource;
  mediaItem: TItem | undefined;
  /** Shown instead of the viewer while there is no item: loading, error or not found. */
  unresolvedView: ReactNode;
  detail: {
    /** The current item's detail query, polled while the item is still processing. */
    query: PollableQuery;
    /** Its document and context, for warming gallery neighbours. */
    document: DocumentNode;
    context?: Record<string, unknown>;
    /** Cache type of the gallery's items — authed and public items normalize separately. */
    typename: 'MediaItem' | 'PublicMediaItem';
  };
  buildItemPath: (mediaItemId: string) => string;
  getImageAlt: (mediaItem: TItem) => string;
  /** When false, the mobile action bar has no React button (the public viewer is read-only). */
  canReact: boolean;
  /** Mobile stage close button: always, or only when there is an in-app page to go back to. */
  mobileCloseButton: 'always' | 'withGallery';
  /**
   * Signup offer, shown only when the viewer is the front door: a link to a single photo or
   * a direct load of a photo URL. Arriving from inside the app (the gallery) she has already
   * passed that page's offer, so the stage keeps its full height.
   */
  frontDoorOffer?: ViewerOffer;
  renderDetailPanel: (slot: ViewerDetailPanelSlotProps<TItem>) => ReactNode;
};

/**
 * The media item viewer shared by the signed-in and public routes: sheet and chrome state,
 * Escape handling, gallery navigation, neighbour prefetch and layout. Each route passes its
 * query, URL shape, detail panel and the few rules that genuinely differ.
 */
export const MediaItemViewerScreen = <TItem extends ViewerScreenItem>({
  mediaId,
  gallerySource,
  mediaItem,
  unresolvedView,
  detail,
  buildItemPath,
  getImageAlt,
  canReact,
  mobileCloseButton,
  frontDoorOffer,
  renderDetailPanel,
}: MediaItemViewerScreenProps<TItem>) => {
  const location = useLocation();
  const navigate = useNavigate();
  const galleryIds = useGalleryIds(gallerySource);
  // Whether there is an in-app page behind this one (the same test handleDismissScreen uses).
  // The URL now always names a gallery, so "has navigation" no longer means "came from the
  // grid"; this is what decides the front-door offer and the public mobile close button.
  const openedFromInApp = ((window.history.state as { idx?: number } | undefined)?.idx ?? 0) > 0;

  usePollWhileProcessing(detail.query, mediaItem?.status);

  // Derived here, from the item itself, so both routes get it without a per-route prop:
  // only the owner's items carry Operation.download (never public ones).
  const {
    download: downloadItems,
    isLoading: isDownloading,
    error: downloadError,
    clearError: clearDownloadError,
  } = useDownloadMedia();
  const viewerDownload: ViewerDownload | undefined =
    mediaItem?.operations.includes(Operation.download) === true
      ? {
          onDownload: () => {
            if (!isDownloading) {
              void downloadItems([
                {
                  id: mediaItem.id,
                  originalFileName: mediaItem.originalFileName ?? '',
                  sizeBytes: mediaItem.sizeBytes ?? 0,
                },
              ]);
            }
          },
          isPreparing: isDownloading,
        }
      : undefined;

  /** Mirrors the detail panel's editing state so gallery navigation can respect it. */
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  /** Not reset per item: chrome the user hid stays hidden as she swipes through the gallery. */
  const [isPhotoChromeVisible, setIsPhotoChromeVisible] = useState(true);
  const [activeMobileSheet, setActiveMobileSheet] = useState<MobileViewerSheet>('none');
  const detailPanelRef = useRef<ViewerDetailPanelHandle>(null);

  /** Escape resets image zoom first (when {@link MediaViewer} reports zoom active), then closes. */
  const mediaViewerEscapeConsumedRef = useRef<(() => boolean) | null>(null);

  useEffect(() => {
    setActiveMobileSheet('none');
  }, [mediaItem?.id]);

  /** Terminal dismiss — {@link handleClose} ends here unless the panel intercepts it. */
  const handleDismissScreen = useCallback((): void => {
    const idx = (window.history.state as { idx?: number } | undefined)?.idx ?? 0;
    if (idx > 0) {
      void navigate(-1);
    } else {
      void navigate('/', { replace: true });
    }
  }, [navigate]);

  const handleClose = useCallback((): void => {
    const panel = detailPanelRef.current;
    if (panel != null) {
      panel.handleCloseRequest();
      return;
    }
    handleDismissScreen();
  }, [handleDismissScreen]);

  const handleTogglePhotoChrome = useCallback((): void => {
    setIsPhotoChromeVisible((visible) => !visible);
  }, []);

  const handleOpenInfoSheet = useCallback((): void => {
    setActiveMobileSheet('info');
  }, []);

  const handleOpenCommentSheet = useCallback((): void => {
    setActiveMobileSheet('comment');
  }, []);

  const handleCloseMobileSheet = useCallback((): void => {
    detailPanelRef.current?.handleSheetDismiss();
    setActiveMobileSheet('none');
  }, []);

  const handleEscape = useCallback((): void => {
    if (activeMobileSheet !== 'none') {
      handleCloseMobileSheet();
      return;
    }
    handleClose();
  }, [activeMobileSheet, handleClose, handleCloseMobileSheet]);

  const galleryNavigation = getGalleryNavigation({
    galleryIds,
    mediaId,
    isEditingDetails,
  });

  useNeighborDetailPrefetch({
    enabled: galleryNavigation.enabled && galleryIds != null,
    galleryNavigation,
    galleryIds: galleryIds ?? [],
    mediaId,
    mediaItemResolved: mediaItem != null,
    query: detail.document,
    queryContext: detail.context,
  });

  const offer = openedFromInApp ? undefined : frontDoorOffer;
  const canPrevious = galleryNavigation.enabled && galleryNavigation.previousId != null;
  const canNext = galleryNavigation.enabled && galleryNavigation.nextId != null;

  const handleMediaNavigate = useCallback(
    (direction: NavigateDirection) => {
      if (!galleryNavigation.enabled) {
        return;
      }

      const nextTarget =
        direction === 'next' ? galleryNavigation.nextId : galleryNavigation.previousId;
      if (!nextTarget) {
        return;
      }

      // Replace, so back/close still return to where the viewer was opened from. The search
      // params carry the gallery source (album + view), so they travel with every step.
      void navigate(
        { pathname: buildItemPath(nextTarget), search: location.search },
        {
          replace: true,
        },
      );
    },
    [buildItemPath, location.search, navigate, galleryNavigation],
  );

  const neighborPrefetch =
    galleryNavigation.enabled && galleryIds != null ? (
      <NeighborDisplayPrefetch
        galleryNavigation={galleryNavigation}
        galleryIds={galleryIds}
        typename={detail.typename}
      />
    ) : null;

  if (!mediaItem) {
    return (
      <>
        {neighborPrefetch}
        {unresolvedView}
      </>
    );
  }

  return (
    <Container>
      {/* Same Toast the library and album selection bars use for download errors. */}
      {downloadError != null ? (
        <Toast message={downloadError} onDismiss={clearDownloadError} />
      ) : null}
      {neighborPrefetch}
      <LayoutInner>
        <ViewerColumn $offerBar={offer != null}>
          <MediaViewer
            key={mediaItem.id}
            kind={mediaItem.kind}
            status={mediaItem.status}
            mimeType={mediaItem.mimeType}
            displayUrl={buildMediaItemUrl(mediaItem.id, MediaAssetKind.display)}
            posterUrl={buildMediaItemUrl(mediaItem.id, MediaAssetKind.thumbnail)}
            width={mediaItem.width}
            height={mediaItem.height}
            imageAlt={getImageAlt(mediaItem)}
            mediaItemId={mediaItem.id}
            onClose={handleClose}
            onEscape={handleEscape}
            showCloseButton={mobileCloseButton === 'always' || openedFromInApp}
            onNavigate={handleMediaNavigate}
            canPrevious={canPrevious}
            canNext={canNext}
            escapeConsumedRef={mediaViewerEscapeConsumedRef}
            mobileChrome={{
              onOpenInfoSheet: handleOpenInfoSheet,
              onOpenCommentSheet: handleOpenCommentSheet,
              activeSheet: activeMobileSheet,
              photoChromeVisible: isPhotoChromeVisible,
              onTogglePhotoChrome: handleTogglePhotoChrome,
              showReactButton: canReact,
              download: viewerDownload,
            }}
          />
        </ViewerColumn>

        {renderDetailPanel({
          mediaItem,
          panelRef: detailPanelRef,
          onDismissScreen: handleDismissScreen,
          onEditingSessionChange: setIsEditingDetails,
          activeMobileSheet,
          onCloseMobileSheet: handleCloseMobileSheet,
          onRequestOpenInfoSheet: handleOpenInfoSheet,
          offer,
          download: viewerDownload,
        })}
      </LayoutInner>
      {/* Mobile offer: pinned under the stage, which is shortened to end above it. The bar
          hides itself above the viewer's mobile breakpoint, where the rail carries the offer. */}
      {offer != null ? (
        <PublicAlbumOfferBar
          albumId={offer.albumId}
          ownerName={offer.ownerName}
          mobileMaxWidthPx={VIEWER_MOBILE_MAX_WIDTH_PX}
        />
      ) : null}
    </Container>
  );
};

const Container = styled.div`
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  /* Deepened to stageDeep so the photo's white print matte lifts off the stage. */
  background: ${({ theme }) => theme.color.stageDeep};
  z-index: 100;
`;

/** Cream chrome (rail / metadata card) layers on top of {@link Container}'s stageDeep backdrop. */
const LayoutInner = styled.div`
  display: flex;
  flex-direction: row;
  flex: 1;
  min-height: 0;
  min-width: 0;
  width: 100%;
  align-items: stretch;
  overflow: hidden;

  @media (max-width: ${VIEWER_MOBILE_MAX_WIDTH_PX}px) {
    flex-direction: column;
  }
`;

/** Wraps the viewer so the media stage fills the viewport on narrow layouts. */
const ViewerColumn = styled.div<{ $offerBar: boolean }>`
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-self: stretch;

  @media (max-width: ${VIEWER_MOBILE_MAX_WIDTH_PX}px) {
    overflow: hidden;
    width: 100%;
    /* The pinned offer bar is fixed to the viewport, so the stage ends above it (its height
       + 1px border) and the action bar pins to the top of the bar, not underneath it. */
    margin-bottom: ${({ $offerBar }) =>
      $offerBar
        ? `calc(${PUBLIC_OFFER_BAR_HEIGHT_PX + 1}px + env(safe-area-inset-bottom, 0px))`
        : '0'};
  }
`;
