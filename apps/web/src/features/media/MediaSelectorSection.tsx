import { useRef } from 'react';
import styled from 'styled-components';
import { PagingState } from '../../hooks/getPaginatedQueryRenderState';
import { useMultiSelectGallery } from '../../hooks/useMultiSelectGallery';
import { EmptyState } from '../../ui/EmptyState';
import { HeroIllustration } from '../../ui/HeroIllustration';
import { MediaItemSummaryVM } from '../../viewModels/';
import { PICKER_GRID_COLUMNS } from './grid/gridColumns';
import { MediaGrid } from './grid/MediaGrid';
import { MediaGridTile } from './grid/MediaGridTile';
import { MediaPickerSelectionBar } from './MediaPickerSelectionBar';

// Picker tiles fill each square edge-to-edge (no letterboxing). Flip to 'contain'
// here — single edit — to letterbox picker thumbnails instead.
const PICKER_IMAGE_FIT = 'cover' as const;

type MediaSelectorSectionProps = {
  nodes: MediaItemSummaryVM[];
  header: React.ReactNode;
  onAddToAlbum: (selectedIds: string[]) => void;
  paging: PagingState;
};

export const MediaSelectorSection = ({
  nodes,
  header,
  onAddToAlbum,
  paging,
}: MediaSelectorSectionProps) => {
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const selectableActions = [
    {
      label: 'Add to album',
      onAction: () => onAddToAlbum(Array.from(selectedIds)),
    },
  ];
  const { multiSelectProps, selectedIds, clearSelection, selectionCount } = useMultiSelectGallery({
    nodes,
    actions: selectableActions,
  });

  return (
    <Container>
      <HeaderSlot>
        {selectionCount > 0 ? (
          <MediaPickerSelectionBar
            count={selectionCount}
            onCancel={clearSelection}
            onAddToAlbum={() => onAddToAlbum(Array.from(selectedIds))}
          />
        ) : (
          <IdleHeader>{header}</IdleHeader>
        )}
      </HeaderSlot>

      <PickerScrollArea ref={scrollRootRef}>
        {nodes.length === 0 ? (
          <EmptyStateWrap>
            <EmptyState
              illustration={<HeroIllustration />}
              title="No media items to add"
              text="No media items to add"
            />
          </EmptyStateWrap>
        ) : (
          <GridWrap>
            <MediaGrid
              nodes={nodes}
              paging={paging}
              scrollRootRef={scrollRootRef}
              multiSelectProps={multiSelectProps}
              selectableActions={selectableActions}
              selectionActive
              showSelectionToggle={false}
              tileGap="3px"
              dimUnselectedTiles={selectionCount > 0}
              columnCounts={PICKER_GRID_COLUMNS}
              renderItem={(item) => (
                <MediaGridTile
                  item={item}
                  canReact={false}
                  showReactions={false}
                  showCardChrome={false}
                  tileFit={PICKER_IMAGE_FIT}
                  disableTileNavigation
                />
              )}
            />
          </GridWrap>
        )}
      </PickerScrollArea>
    </Container>
  );
};

const Container = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

const HeaderSlot = styled.div`
  flex-shrink: 0;
  width: 100%;
  background: ${({ theme }) => theme.color.bodyRaised};
  box-shadow: inset 0 -0.5px 0 ${({ theme }) => theme.color.borderSubtle};
`;

const IdleHeader = styled.div`
  padding: ${({ theme }) => `${theme.spacing(1.5)} ${theme.spacing(3)}`};

  @media (max-width: 768px) {
    padding: ${({ theme }) => `${theme.spacing(1.25)} ${theme.spacing(1.5)}`};
  }
`;

const PickerScrollArea = styled.div`
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
`;

const GridWrap = styled.div`
  padding: ${({ theme }) => theme.spacing(2)};

  @media (max-width: 768px) {
    padding: ${({ theme }) => theme.spacing(1.5)};
  }
`;

const EmptyStateWrap = styled.div`
  padding: ${({ theme }) => theme.spacing(2)};

  @media (max-width: 768px) {
    padding: ${({ theme }) => theme.spacing(1.5)};
  }
`;
