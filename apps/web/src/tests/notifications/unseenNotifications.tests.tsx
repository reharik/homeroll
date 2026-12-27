import { ApolloClient, ApolloLink, InMemoryCache, Observable } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { smartEnumTypePolicies } from '../../graphql/generated/graphql-smart-enum-type-policies';
import { useMarkSeenOnNavigation } from '../../hooks/useMarkSeenOnNavigation';
import { useUnseenCommentsForVisit } from '../../hooks/useUnseenCommentsForVisit';
import { useUnseenNotifications } from '../../hooks/useUnseenNotifications';

type ServerRow = {
  id: string;
  kind: string;
  album?: string;
  photo?: string;
  comment?: string;
};

const FETCH = 'fetch';

/** Holds unseen rows and marks them the way the API does: by album id or by photo id. */
const createServer = (rows: ServerRow[]) => {
  const calls: string[] = [];
  const server = { rows, calls };
  const ref = (__typename: string, id: string | undefined) =>
    id == null ? null : { __typename, id };

  const link = new ApolloLink(
    (operation) =>
      new Observable((observer) => {
        const { albumId, mediaItemId } = operation.variables as Record<string, string>;
        const respond = (data: Record<string, unknown>) => {
          setTimeout(() => {
            observer.next({ data });
            observer.complete();
          }, 0);
        };
        const marked = { __typename: 'MarkSeenResponse', data: { success: true } };
        switch (operation.operationName) {
          case 'MarkAlbumNotificationsSeen':
            calls.push(`album:${albumId}`);
            server.rows = server.rows.filter((row) => row.album !== albumId);
            respond({ markAlbumNotificationsSeen: marked });
            break;
          case 'MarkMediaItemNotificationsSeen':
            calls.push(`photo:${mediaItemId}`);
            server.rows = server.rows.filter((row) => row.photo !== mediaItemId);
            respond({ markMediaItemNotificationsSeen: marked });
            break;
          default:
            calls.push(FETCH);
            respond({
              viewer: {
                __typename: 'Viewer',
                id: 'viewer',
                inAppNotifications: {
                  __typename: 'InAppNotifications',
                  unseen: server.rows.map((row) => ({
                    __typename: 'Notification',
                    id: row.id,
                    kind: row.kind,
                    comment: ref('CommentSummary', row.comment),
                    mediaItem: ref('MediaItemSummary', row.photo),
                    album: ref('AlbumSummary', row.album),
                  })),
                },
              },
            });
        }
      }),
  );
  return Object.assign(server, { link });
};

let navigate: NavigateFunction;

const Shell = () => {
  navigate = useNavigate();
  useMarkSeenOnNavigation();
  return <Probe />;
};

/** Prints which of a fixed set of ids are lit. */
const Probe = () => {
  const { isAlbumUnseen, isPhotoUnseen, isCommentUnseen } = useUnseenNotifications();
  const photoId = /^\/media\/(.+)$/.exec(useLocation().pathname)?.[1];
  const isUnseenThisVisit = useUnseenCommentsForVisit(photoId);
  const ids = ['1', '2'];
  const lit = [
    ...ids.filter((id) => isAlbumUnseen(`a${id}`)).map((id) => `a${id}`),
    ...ids.filter((id) => isPhotoUnseen(`p${id}`)).map((id) => `p${id}`),
    ...ids.filter((id) => isCommentUnseen(`c${id}`)).map((id) => `c${id}`),
  ];
  return (
    <>
      <div data-testid="lit">{lit.join(' ')}</div>
      <div data-testid="visit">{ids.filter((id) => isUnseenThisVisit(`c${id}`)).join(' ')}</div>
    </>
  );
};

const open = async (path: string, rows: ServerRow[]) => {
  const server = createServer(rows);
  const client = new ApolloClient({
    link: server.link,
    cache: new InMemoryCache({ typePolicies: smartEnumTypePolicies }),
  });
  render(
    <StrictMode>
      <ApolloProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Shell />
        </MemoryRouter>
      </ApolloProvider>
    </StrictMode>,
  );
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  await settle();
  const goTo = async (next: string) => {
    server.calls.length = 0;
    await act(async () => {
      await navigate(next);
    });
    await settle();
  };
  return { server, goTo };
};

const lit = () => screen.getByTestId('lit').textContent;
const visit = () => screen.getByTestId('visit').textContent;

describe('unseen notifications', () => {
  describe('When rows light dots', () => {
    it('should light everything a row names', async () => {
      await open('/albums', [
        { id: 'n1', kind: 'ITEM_ADDED', album: 'a1', photo: 'p1' },
        { id: 'n2', kind: 'COMMENT_POSTED', photo: 'p2', comment: 'c2' },
      ]);
      expect(lit()).toBe('a1 p1 p2 c2');
    });

    it('should light nothing for a reaction', async () => {
      await open('/albums', [{ id: 'n1', kind: 'REACTION_ADDED', photo: 'p1', comment: 'c1' }]);
      expect(lit()).toBe('');
    });
  });

  describe('When the viewer opens a photo', () => {
    it('should mark it seen, then refetch', async () => {
      const { server, goTo } = await open('/media', [
        { id: 'n1', kind: 'COMMENT_POSTED', photo: 'p1', comment: 'c1' },
        { id: 'n2', kind: 'COMMENT_POSTED', photo: 'p2', comment: 'c2' },
      ]);
      await goTo('/media/p1');
      expect(server.calls).toEqual(['photo:p1', FETCH]);
      expect(lit()).toBe('p2 c2');
    });

    it('should keep its comment dots until the viewer moves to another photo', async () => {
      const { goTo } = await open('/media', [
        { id: 'n1', kind: 'COMMENT_POSTED', photo: 'p1', comment: 'c1' },
        { id: 'n2', kind: 'REPLY_POSTED', photo: 'p2', comment: 'c2' },
      ]);
      await goTo('/media/p1');
      expect(visit()).toBe('1');
      await goTo('/media/p2');
      expect(visit()).toBe('2');
      await goTo('/media/p1');
      expect(visit()).toBe('');
    });

    it('should show its comment dots when the photo is the first page loaded', async () => {
      const { server } = await open('/media/p1', [
        { id: 'n1', kind: 'COMMENT_POSTED', photo: 'p1', comment: 'c1' },
      ]);
      expect(visit()).toBe('1');
      expect(lit()).toBe('');
      expect(server.calls).toEqual([FETCH, 'photo:p1', FETCH]);
    });
  });

  describe('When the viewer visits an album', () => {
    const rows = (): ServerRow[] => [
      { id: 'n1', kind: 'ITEM_ADDED', album: 'a1', photo: 'p1' },
      { id: 'n2', kind: 'ITEM_ADDED', album: 'a1', photo: 'p2' },
    ];

    it('should not mark it on open', async () => {
      const { server, goTo } = await open('/shared/albums', rows());
      await goTo('/albums/a1');
      expect(server.calls).toEqual([FETCH]);
      expect(lit()).toBe('a1 p1 p2');
    });

    it('should mark it on leaving, then refetch', async () => {
      const { server, goTo } = await open('/albums/a1', rows());
      await goTo('/shared/albums');
      expect(server.calls).toEqual(['album:a1', FETCH]);
      expect(lit()).toBe('');
    });

    it('should not count opening one of its photos as leaving', async () => {
      const { server, goTo } = await open('/albums/a1', rows());
      await goTo('/media/p1?album=a1');
      expect(server.calls).toEqual(['photo:p1', FETCH]);
      await goTo('/albums/a1');
      expect(lit()).toBe('a1 p2');
      await goTo('/media');
      expect(server.calls).toEqual(['album:a1', FETCH]);
    });

    it('should mark it when leaving from one of its photos', async () => {
      const { server, goTo } = await open('/albums/a1', rows());
      await goTo('/media/p1?album=a1');
      await goTo('/media');
      expect(server.calls).toEqual(['album:a1', FETCH]);
    });

    it('should not mark an album whose photo was opened from a link', async () => {
      const { server, goTo } = await open('/media/p1?album=a1', rows());
      await goTo('/media');
      expect(server.calls).toEqual([FETCH]);
      expect(lit()).toBe('a1 p2');
    });
  });

  describe('When navigation is quick or trivial', () => {
    it('should not refetch when only the sort changes', async () => {
      const { server, goTo } = await open('/albums/a1', []);
      await goTo('/albums/a1?sortBy=takenAt');
      expect(server.calls).toEqual([]);
    });

    it('should mark every photo swiped past but fetch once at the end', async () => {
      const { server } = await open('/media', []);
      server.calls.length = 0;
      await act(async () => {
        await navigate('/media/p1');
      });
      await act(async () => {
        await navigate('/media/p2');
      });
      await waitFor(() => expect(server.calls).toContain(FETCH));
      expect(server.calls).toEqual(['photo:p1', 'photo:p2', FETCH]);
    });
  });
});
