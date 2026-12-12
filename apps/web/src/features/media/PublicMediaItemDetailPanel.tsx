import { ReactionEmoji } from '@packages/contracts';
import styled from 'styled-components';
import type { PublicMediaItemSummaryVM } from '../../viewModels/';
import { PublicOfferRailCard } from '../public/PublicAlbumOffer';
import { hasRailSubstantiveContent } from './detail/hasRailSubstantiveContent';
import { MediaItemDetailPanelShell } from './detail/MediaItemDetailPanelShell';
import { MediaKindRailLabel } from './detail/MediaKindRailLabel';
import { CommentsSection } from './detail/mobileMetadataLayout';
import { buildPhotoDetailRows } from './detail/photoDetailRows';
import { PhotoDetailsDisclosure } from './detail/PhotoDetailsDisclosure';
import { PublicMediaItemDetailRailReactions } from './detail/PublicMediaItemDetailRailReactions';
import { PublicCommentsForMediaItemContainer } from './PublicCommentsForMediaItemContainer';
import type { MobileViewerSheet, ViewerDownload } from './viewer/mediaViewerTypes';

export type PublicMediaItemDetailPanelProps = {
  mediaItem: PublicMediaItemSummaryVM;
  onDismissScreen: () => void;
  activeMobileSheet: MobileViewerSheet;
  onCloseMobileSheet: () => void;
  /**
   * Desktop only: show the signup offer card at the top of the rail. Mobile hosts its own
   * pinned offer bar on the screen instead.
   */
  offer?: { albumId: string; ownerName: string };
  /** From the viewer screen's slot; public items never carry Operation.download today. */
  download?: ViewerDownload;
};

export const PublicMediaItemDetailPanel = ({
  mediaItem,
  onDismissScreen,
  activeMobileSheet,
  onCloseMobileSheet,
  offer,
  download,
}: PublicMediaItemDetailPanelProps) => {
  const titleText = mediaItem.title?.trim();
  const heartCount =
    mediaItem.reactionCounts.byEmoji.find((entry) => entry.emoji.equals(ReactionEmoji.heart))
      ?.count ?? 0;
  const showPublicReactions = heartCount > 0;

  // Field by field, not the whole item: the public rows must never gain the original file
  // name, even if the public query one day carries it.
  const photoDetailRows = buildPhotoDetailRows({
    width: mediaItem.width,
    height: mediaItem.height,
    durationMs: mediaItem.durationMs,
  });

  const expandPhotoDetailsByDefault = !hasRailSubstantiveContent({
    title: mediaItem.title,
    description: undefined,
    reactionTotal: mediaItem.reactionCounts.total,
    commentCount: mediaItem.comments.totalCount,
  });

  const reactions = showPublicReactions ? (
    <PublicMediaItemDetailRailReactions reactionCounts={mediaItem.reactionCounts} />
  ) : null;

  const conversation = (layout: 'default' | 'rail') => (
    <>
      {reactions}
      <CommentsSection $showTopRule={showPublicReactions}>
        <PublicCommentsForMediaItemContainer mediaItemId={mediaItem.id} layout={layout} />
      </CommentsSection>
    </>
  );

  return (
    <MediaItemDetailPanelShell
      activeMobileSheet={activeMobileSheet}
      onCloseMobileSheet={onCloseMobileSheet}
      onClose={onDismissScreen}
      download={download}
      infoSheetAriaLabel="Photo information"
      railLead={
        offer != null ? (
          <PublicOfferRailCard albumId={offer.albumId} ownerName={offer.ownerName} />
        ) : null
      }
      descriptive={
        <>
          {titleText ? (
            <TitleText>{titleText}</TitleText>
          ) : (
            <MediaKindRailLabel kind={mediaItem.kind} />
          )}
          <PhotoDetailsDisclosure
            key={mediaItem.id}
            rows={photoDetailRows}
            defaultExpanded={expandPhotoDetailsByDefault}
          />
        </>
      }
      // `default` layout, not `rail`: read-only with no comments shows "No comments yet."
      sheetConversation={conversation('default')}
      railConversation={conversation('rail')}
    />
  );
};

const TitleText = styled.h2`
  margin: 0;
  font-family: ${({ theme }) => theme.font.serif};
  font-size: ${({ theme }) => theme.fontSize._18};
  font-weight: ${({ theme }) => theme.weight.medium};
  color: ${({ theme }) => theme.color.textPrimary};
  line-height: 1.35;
`;
