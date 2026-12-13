import { Operation } from '@packages/contracts';
import { useMemo } from 'react';
import { useMultiSelectIds } from './useMultiSelectIds';

export type GalleryActionItems = {
  operation?: Operation;
  label?: string;
  onAction: () => void;
};

/**
 * A selectable node: a media item, or an album item that wraps one. For album items an action
 * is offered when the operation is on either the album item or its media item (e.g. remove
 * lives on the album item, download on the media item).
 */
type SelectableNode = {
  id: string;
  operations?: Operation[];
  mediaItem?: { operations?: Operation[] };
};

/** Shared with MediaGrid's per-tile "is this selectable" check, so the two agree. */
export const nodeHasOperation = (node: SelectableNode, operation: Operation): boolean =>
  (node.operations?.includes(operation) ?? false) ||
  (node.mediaItem?.operations?.includes(operation) ?? false);

type MultiSelectGalleryProps<T extends SelectableNode> = {
  nodes: T[];
  actions: GalleryActionItems[];
};
export const useMultiSelectGallery = <T extends SelectableNode>({
  nodes,
  actions,
}: MultiSelectGalleryProps<T>) => {
  const ids = useMemo(() => nodes.map((x) => x.id), [nodes]);
  const multiSelect = useMultiSelectIds(ids);
  const selectedItems = useMemo(() => {
    return nodes.filter((x) => multiSelect.isSelected(x.id));
  }, [nodes, multiSelect]);

  const availableActions = useMemo(() => {
    return actions
      .filter((x) =>
        selectedItems.every((y) => x.operation == null || nodeHasOperation(y, x.operation)),
      )
      .map((x) => ({ ...x, label: x.label ?? x.operation?.display ?? '' }));
  }, [actions, selectedItems]);

  return {
    ...multiSelect,
    selectedItems,
    availableActions,
    multiSelectProps: multiSelect,
  };
};
