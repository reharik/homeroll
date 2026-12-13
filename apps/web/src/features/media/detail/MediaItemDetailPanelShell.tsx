import { Download, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { BottomSheet } from '../../../ui/BottomSheet';
import { Button } from '../../../ui/Button';
import type { MobileViewerSheet, ViewerDownload } from '../viewer/mediaViewerTypes';
import {
  ConversationMetadataZone,
  DescriptiveMetadataZone,
  DetailsPanelCloseButton,
  MetadataPanelStack,
  RailHeader,
  SheetContentZone,
} from './mobileMetadataLayout';

type MediaItemDetailPanelShellProps = {
  activeMobileSheet: MobileViewerSheet;
  onCloseMobileSheet: () => void;
  /** Desktop rail close button. */
  onClose: () => void;
  infoSheetAriaLabel: string;
  /** Desktop only: sits at the top of the rail, above {@link descriptive}. */
  railLead?: ReactNode;
  /** Title, description and photo details: the info sheet on mobile, the top of the rail on desktop. */
  descriptive: ReactNode;
  /** Reactions and comments as the mobile comment sheet shows them. */
  sheetConversation: ReactNode;
  /** Reactions and comments as the desktop rail shows them. */
  railConversation: ReactNode;
  /** Desktop rail Download button beside Close; omitted when the item can't be downloaded. */
  download?: ViewerDownload;
};

const MOBILE_LAYOUT_MEDIA = '(max-width: 968px)';

/**
 * Scaffolding shared by the signed-in and public detail panels: two bottom sheets (info,
 * comments) on mobile, one rail on desktop. The panels supply the content.
 */
export const MediaItemDetailPanelShell = ({
  activeMobileSheet,
  onCloseMobileSheet,
  onClose,
  infoSheetAriaLabel,
  railLead,
  descriptive,
  sheetConversation,
  railConversation,
  download,
}: MediaItemDetailPanelShellProps) => {
  const isMobileLayout = useMediaQuery(MOBILE_LAYOUT_MEDIA);

  if (isMobileLayout) {
    return (
      <>
        <BottomSheet
          open={activeMobileSheet === 'info'}
          onClose={onCloseMobileSheet}
          ariaLabel={infoSheetAriaLabel}
        >
          <SheetContentZone>{descriptive}</SheetContentZone>
        </BottomSheet>

        <BottomSheet
          open={activeMobileSheet === 'comment'}
          onClose={onCloseMobileSheet}
          ariaLabel="Comments"
        >
          <SheetContentZone>{sheetConversation}</SheetContentZone>
        </BottomSheet>
      </>
    );
  }

  return (
    <MetadataPanelStack>
      <DescriptiveMetadataZone>
        <RailHeader>
          {download != null ? (
            <Button
              type="button"
              variant="secondary"
              size="small"
              leadingIcon={<Download size={14} strokeWidth={2} />}
              onClick={download.onDownload}
            >
              {download.isPreparing ? 'Preparing…' : 'Download'}
            </Button>
          ) : null}
          <DetailsPanelCloseButton type="button" onClick={onClose} aria-label="Close">
            <X size={20} strokeWidth={2} aria-hidden />
          </DetailsPanelCloseButton>
        </RailHeader>

        {railLead}

        {descriptive}
      </DescriptiveMetadataZone>

      <ConversationMetadataZone>{railConversation}</ConversationMetadataZone>
    </MetadataPanelStack>
  );
};
