import { X } from 'lucide-react';
import { JSX, type PointerEvent, type ReactNode } from 'react';
import styled from 'styled-components';
import type { MobileViewerGestureHandlers } from '../../../hooks/useMobileViewerGestures';
import { StageImageCloseButton, ViewerCard } from './MediaViewerStyles';
import { MobileViewerActionBar } from './MobileViewerActionBar';
import type { MobileViewerSheet, ViewerDownload } from './mediaViewerTypes';
import { MOBILE_ACTION_BAR_HEIGHT, viewerChromeVisibility } from './viewerChromeVisibility';

type MediaViewerMobileProps = {
  media: ReactNode;
  onClose: () => void;
  chromeVisible: boolean;
  showCloseButton?: boolean;
  showReactButton: boolean;
  gestureHandlers: MobileViewerGestureHandlers;
  /** A mouse moving over the stage (a narrow desktop window, not a phone). */
  onMouseActivity?: () => void;
  activeSheet: MobileViewerSheet;
  onOpenInfoSheet: () => void;
  onOpenCommentSheet: () => void;
  download?: ViewerDownload;
};

export const MediaViewerMobile = ({
  media,
  onClose,
  chromeVisible,
  showCloseButton = true,
  showReactButton,
  gestureHandlers,
  onMouseActivity,
  activeSheet,
  onOpenInfoSheet,
  onOpenCommentSheet,
  download,
}: MediaViewerMobileProps): JSX.Element => {
  const handlePointerMove =
    onMouseActivity != null
      ? (e: PointerEvent<HTMLDivElement>): void => {
          if (e.pointerType === 'mouse') {
            onMouseActivity();
          }
        }
      : undefined;

  return (
    <MobileLayout>
      <MobileMediaStage {...gestureHandlers} onPointerMove={handlePointerMove}>
        <ViewerCardMobile>{media}</ViewerCardMobile>

        <ChromeLayer $visible={chromeVisible}>
          {showCloseButton ? (
            <StageImageCloseButton type="button" onClick={onClose} aria-label="Close viewer">
              <X size={20} strokeWidth={2} aria-hidden />
            </StageImageCloseButton>
          ) : null}
        </ChromeLayer>

        <MobileViewerActionBar
          chromeVisible={chromeVisible}
          activeSheet={activeSheet}
          // TODO: inline reaction picker — React opens Comment sheet for now.
          onReact={showReactButton ? onOpenCommentSheet : undefined}
          onComment={onOpenCommentSheet}
          onInfo={onOpenInfoSheet}
          onDownload={download?.onDownload}
          isDownloadPreparing={download?.isPreparing}
        />
      </MobileMediaStage>
    </MobileLayout>
  );
};

const MobileLayout = styled.div`
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  width: 100%;
  min-height: 0;
  flex: 1;
  height: 100%;
`;

const MobileMediaStage = styled.div`
  position: relative;
  container-type: inline-size;
  container-name: media-stage;
  flex: 1;
  min-height: 0;
  min-width: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  touch-action: none;
`;

const ChromeLayer = styled.div<{ $visible: boolean }>`
  ${viewerChromeVisibility}
`;

const ViewerCardMobile = styled(ViewerCard)`
  width: 100%;
  min-height: 0;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  /* Centre media in the area above the action bar rather than under it. */
  padding-bottom: ${MOBILE_ACTION_BAR_HEIGHT};
  background: transparent;
  border: none;
  border-radius: 0;
`;
