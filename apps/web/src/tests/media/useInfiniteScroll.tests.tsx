import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { INFINITE_SCROLL_LOOKAHEAD, useInfiniteScroll } from '../../hooks/useInfiniteScroll';

/** A controllable IntersectionObserver: tests fire entries by hand. */
type FakeObserver = {
  callback: IntersectionObserverCallback;
  options: IntersectionObserverInit | undefined;
  disconnected: boolean;
  fire: (isIntersecting: boolean) => void;
};

let observers: FakeObserver[] = [];

beforeEach(() => {
  observers = [];
  class FakeIntersectionObserver {
    private readonly record: FakeObserver;
    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      this.record = {
        callback,
        options,
        disconnected: false,
        fire: (isIntersecting) =>
          act(() => {
            callback(
              [{ isIntersecting } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
          }),
      };
      observers.push(this.record);
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {
      this.record.disconnected = true;
    }
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }
  (globalThis as { IntersectionObserver: unknown }).IntersectionObserver = FakeIntersectionObserver;
});

type Props = { hasMore: boolean; isLoadingMore: boolean; itemCount: number; loadMore: () => void };

const Grid = (props: Props) => {
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const { markerRef } = useInfiniteScroll({ ...props, scrollRootRef });
  return (
    <div ref={scrollRootRef} data-testid="scroll-root">
      <div ref={markerRef} />
    </div>
  );
};

/** The observer currently watching the marker. */
const live = (): FakeObserver => {
  const active = observers.filter((observer) => !observer.disconnected);
  expect(active).toHaveLength(1);
  return active[0];
};

const setup = (initial: Partial<Props> = {}) => {
  const loadMore = jest.fn();
  let props: Props = { hasMore: true, isLoadingMore: false, itemCount: 20, loadMore, ...initial };
  const view = render(<Grid {...props} />);
  const rerender = (next: Partial<Props>) => {
    props = { ...props, ...next };
    view.rerender(<Grid {...props} />);
  };
  return { loadMore, rerender, view };
};

describe('useInfiniteScroll', () => {
  it('watches the end marker against the scroll area with a two-screen look-ahead', () => {
    const { view } = setup();
    expect(INFINITE_SCROLL_LOOKAHEAD).toBe('200%');
    expect(live().options?.rootMargin).toBe('0px 0px 200% 0px');
    expect(live().options?.root).toBe(view.getByTestId('scroll-root'));
  });

  it('asks for the next page when the marker comes within reach', () => {
    const { loadMore } = setup();
    live().fire(false);
    expect(loadMore).not.toHaveBeenCalled();
    live().fire(true);
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it('does not ask again while that page is in flight, even before the loading flag renders', () => {
    const { loadMore, rerender } = setup();
    live().fire(true);
    live().fire(true); // same render: isLoadingMore is still false here
    expect(loadMore).toHaveBeenCalledTimes(1);

    rerender({ isLoadingMore: true });
    live().fire(true);
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it('never asks when everything is loaded', () => {
    const { loadMore } = setup({ hasMore: false, itemCount: 60 });
    live().fire(true);
    expect(loadMore).not.toHaveBeenCalled();
  });

  it('after a page arrives, watches again and asks for the next one', () => {
    const { loadMore, rerender } = setup();
    live().fire(true);
    rerender({ isLoadingMore: true });
    rerender({ isLoadingMore: false, itemCount: 40 });
    live().fire(true);
    expect(loadMore).toHaveBeenCalledTimes(2);
  });

  it('after a fetch ends without adding items (e.g. it failed), it can ask again', () => {
    const { loadMore, rerender } = setup();
    live().fire(true);
    rerender({ isLoadingMore: true });
    rerender({ isLoadingMore: false });
    live().fire(true);
    expect(loadMore).toHaveBeenCalledTimes(2);
  });
});
