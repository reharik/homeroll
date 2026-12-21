import { SortDir } from '@packages/contracts';
import type { StandardEnumItem } from '@reharik/smart-enum';
import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { styled } from 'styled-components';
import { AnchoredMenu } from './AnchoredMenu';

/** A sort-by enum member: its `display` is the menu label, `displayAsc`/`displayDesc` the toggle's. */
export type SortByItem = StandardEnumItem & { displayAsc: string; displayDesc: string };

type SortPickerProps<T extends SortByItem> = {
  /** The sort-by enum's members to offer, in menu order (e.g. `SomeSortBy.items()`). */
  options: readonly T[];
  sortBy: T;
  onSortByChange: (sortBy: T) => void;
  /** The direction toggle beside the menu. Omit it and the picker shows the menu alone. */
  direction?: {
    sortDir: SortDir;
    onSortDirChange: (sortDir: SortDir) => void;
  };
};

const sortDirLabel = (sortDir: SortDir, sortBy: SortByItem): string =>
  sortDir.equals(SortDir.desc) ? sortBy.displayDesc : sortBy.displayAsc;

/** "Sort by <field>" menu, plus an optional direction toggle. Labels come from the enum. */
export const SortPicker = <T extends SortByItem>({
  options,
  sortBy,
  onSortByChange,
  direction,
}: SortPickerProps<T>) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handleClick = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  return (
    <SortPickerRow>
      <SortByPickerWrap>
        <PickerTextControl
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          Sort by {sortBy.display}
          <ChevronDown size={14} strokeWidth={2} aria-hidden />
        </PickerTextControl>
        <AnchoredMenu open={menuOpen} anchorRef={triggerRef} menuRef={menuRef} aria-label="Sort by">
          {options.map((option) => (
            <SortByMenuItem
              key={option.value}
              type="button"
              role="menuitem"
              $selected={sortBy.equals(option)}
              onClick={() => {
                onSortByChange(option);
                setMenuOpen(false);
              }}
            >
              {option.display}
            </SortByMenuItem>
          ))}
        </AnchoredMenu>
      </SortByPickerWrap>
      {direction == null ? null : (
        <>
          <PickerDivider aria-hidden />
          <PickerTextControl
            type="button"
            aria-label={sortDirLabel(direction.sortDir, sortBy)}
            onClick={() =>
              direction.onSortDirChange(
                direction.sortDir.equals(SortDir.desc) ? SortDir.asc : SortDir.desc,
              )
            }
          >
            {direction.sortDir.equals(SortDir.desc) ? (
              <ArrowDown size={14} strokeWidth={2} aria-hidden />
            ) : (
              <ArrowUp size={14} strokeWidth={2} aria-hidden />
            )}
            {sortDirLabel(direction.sortDir, sortBy)}
          </PickerTextControl>
        </>
      )}
    </SortPickerRow>
  );
};

const SortPickerRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: ${({ theme }) => theme.spacing(1.5)};
  width: 100%;
  min-width: 0;
`;

const SortByPickerWrap = styled.div`
  position: relative;
  display: inline-flex;
  align-items: center;
`;

const PickerTextControl = styled.button`
  display: inline-flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing(0.25)};
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: ${({ theme }) => theme.fontSize._13};
  font-weight: ${({ theme }) => theme.weight.regular};
  color: ${({ theme }) => theme.color.bodyTextMuted};
  line-height: 1.4;
  transition: color 0.15s ease;

  &:hover {
    color: ${({ theme }) => theme.color.bodyText};
  }

  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.color.textAccent};
    outline-offset: 2px;
    border-radius: ${({ theme }) => theme.borderRadius.sm};
  }
`;

const PickerDivider = styled.span`
  width: 1px;
  height: 12px;
  background: ${({ theme }) => theme.color.border};
  flex-shrink: 0;
`;

const SortByMenuItem = styled.button<{ $selected: boolean }>`
  display: block;
  width: 100%;
  padding: ${({ theme }) => theme.spacing(0.75)} ${({ theme }) => theme.spacing(1.5)};
  border: none;
  border-radius: ${({ theme }) => theme.borderRadius.sm};
  background: transparent;
  color: ${({ theme }) => theme.color.bodyText};
  font-size: ${({ theme }) => theme.fontSize._13};
  font-weight: ${({ $selected, theme }) =>
    $selected ? theme.weight.medium : theme.weight.regular};
  text-align: left;
  cursor: pointer;
  transition: background 0.1s ease;

  &:hover {
    background: ${({ theme }) => theme.color.bodyElevated};
  }

  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.color.textAccent};
    outline-offset: 0;
  }
`;
