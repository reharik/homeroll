import { RefObject, useMemo, useRef, type ReactNode } from 'react';
import styled from 'styled-components';
import { PagingState } from '../../../hooks/getPaginatedQueryRenderState';
import { useInfiniteScroll } from '../../../hooks/useInfiniteScroll';
import { nodeHasOperation, type GalleryActionItems } from '../../../hooks/useMultiSelectGallery';
import type { ViewableItemVM } from '../../../viewModels/';
import { mediaGridColumnStyles, type MediaGridColumnCounts } from './gridColumns';
import { GroupResult } from './groupBy/groupByStrategyTypes';
import { MediaGridDateSection } from './MediaGridDateSection';
import { MediaGridSelectableItem } from './MediaGridSelectableItem';
import type { MultiSelectProps } from './types';
import { GridMediaItem } from './types';
import { useMediaGridScrollRestoration } from './useMediaGridScrollRestoration';

type MediaGridProps<T extends ViewableItemVM> = {
  nodes: T[];
  getMediaItem?: (item: T) => GridMediaItem | undefined;
  renderItem: (item: T) => ReactNode;
  multiSelectProps: MultiSelectProps;
  selectableActions?: GalleryActionItems[];
  selectable?: boolean;
  selectionActive: boolean;
  columnCounts: MediaGridColumnCounts;
  /** Date grouping uses `createdAt` from `getMediaItem(item)` when `groupBy` is `"date"`. */
  groupedSections?: GroupResult<T>[];
  /** When true, unselected tiles render subdued (e.g. after first selection in library). */
  dimUnselectedTiles?: boolean;
  /** When false, tiles hide the corner selection dot and become the selection control themselves. */
  showSelectionToggle?: boolean;
  /** Overrides the default grid gap (e.g. the picker packs tiles tighter). */
  tileGap?: string;
  paging?: PagingState;
  scrollRootRef?: RefObject<HTMLDivElement | null>;
  /**
   * Opt-in: when set, returning to this grid via history scrolls back to the tile that was
   * opened. Must be unique per gallery (e.g. `album:${id}`); pickers leave it unset.
   */
  scrollRestorationKey?: string;
};

export const MediaGrid = <T extends ViewableItemVM>({
  paging,
  nodes,
  getMediaItem = (item: T) => item,
  renderItem,
  multiSelectProps,
  selectableActions = [],
  selectable = true,
  selectionActive,
  columnCounts,
  groupedSections,
  dimUnselectedTiles = false,
  showSelectionToggle = true,
  tileGap,
  scrollRootRef,
  scrollRestorationKey,
}: MediaGridProps<T>) => {
  const gridRootRef = useRef<HTMLDivElement>(null);
  const { onGridClick } = useMediaGridScrollRestoration({
    restorationKey: scrollRestorationKey,
    scrollRootRef,
    gridRootRef,
    nodeCount: nodes.length,
    paging,
  });
  const { markerRef } = useInfiniteScroll({
    ...(paging
      ? paging
      : { hasMore: false, isLoadingMore: false, isSettled: true, loadMore: () => {} }),
    scrollRootRef,
    itemCount: nodes.length,
  });

  const indexById = useMemo(() => new Map(nodes.map((node, index) => [node.id, index])), [nodes]);
  // The next page loads when this marker, after the last tile on screen (under every date
  // section), comes within the look-ahead of the visible area — see useInfiniteScroll.
  const endMarker = <EndOfListMarker ref={markerRef} aria-hidden data-testid="media-grid-end" />;
  const renderTiles = (items: T[]) => (
    <TileGrid $columnCounts={columnCounts} $gap={tileGap}>
      {items.map((item) => {
        const selectionId = item.id;
        const globalIndex = indexById.get(selectionId) ?? 0;
        const hasActions = selectableActions.some(
          (action) => action.operation == null || nodeHasOperation(item, action.operation),
        );
        const mediaItem = getMediaItem(item);
        return (
          <MediaGridSelectableItem
            key={selectionId}
            // Albums return no media item; fall back to the item's own id.
            itemId={mediaItem?.id ?? item.id}
            selectable={selectable && hasActions}
            selectionActive={selectionActive}
            isSelected={multiSelectProps.isSelected(selectionId)}
            onToggle={() => multiSelectProps.toggleSelectAt(selectionId, globalIndex)}
            onEnterSelection={() => multiSelectProps.enterSelectionAt(selectionId, globalIndex)}
            onModifierClick={(event) =>
              multiSelectProps.handleModifierClick(event, selectionId, globalIndex)
            }
            selectableActions={selectableActions}
            dimUnselectedTiles={dimUnselectedTiles}
            showSelectionToggle={showSelectionToggle}
          >
            {renderItem(item)}
          </MediaGridSelectableItem>
        );
      })}
    </TileGrid>
  );

  if (groupedSections) {
    return (
      <GridRoot ref={gridRootRef} onClick={onGridClick}>
        {groupedSections.map((section) => (
          <MediaGridDateSection key={section.key} label={section.label} subtitle={section.subtitle}>
            {renderTiles(section.items)}
          </MediaGridDateSection>
        ))}
        {endMarker}
      </GridRoot>
    );
  }

  return (
    <GridRoot ref={gridRootRef} onClick={onGridClick}>
      {renderTiles(nodes)}
      {endMarker}
    </GridRoot>
  );
};

const GridRoot = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${({ theme }) => theme.spacing(4)};
  /* Positioning context for EndOfListMarker. */
  position: relative;
  width: 100%;
  max-width: 1400px;
  margin: 0 auto;
  box-sizing: border-box;
`;

/**
 * Pinned to the bottom edge of GridRoot. Absolutely positioned so it takes no space and adds
 * no flex gap; 1px tall because a zero-area target is unreliable for IntersectionObserver.
 */
const EndOfListMarker = styled.div`
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 1px;
  pointer-events: none;
`;

const TileGrid = styled.div<{ $columnCounts: MediaGridColumnCounts; $gap?: string }>`
  ${({ $columnCounts }) => mediaGridColumnStyles($columnCounts)}
  ${({ $gap }) => ($gap ? `gap: ${$gap};` : '')}
`;
