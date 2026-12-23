import { Menu } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useOutletContext } from 'react-router-dom';
import styled, { css } from 'styled-components';
import { useInAppNotification } from '../../hooks/useInAppNotification';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { HeroIllustration } from '../../ui/HeroIllustration';
import { UploadMediaIconButton } from '../media/UploadMediaIconButton';
import { UploadProgressPill } from '../uploadProgressBar/UploadProgressPill';
import { useUploadProgressPanel } from '../uploadProgressBar/useUploadProgressPanel';
import { Navigation, type NavigationItem } from './Navigation';
import { Profile } from './Profile';

const MOBILE_SHELL = '(max-width: 768px)';

const NAV_LINKS: NavigationItem[] = [
  // activePrefix keeps the top-level item selected when you drill into its detail routes
  // (/media/:id, /albums/:id). /albums/:id serves both owned and shared albums, so by the
  // "root wins" rule it activates "Albums" even for a shared album.
  { label: 'Recent', to: '/media', activePaths: ['/', '/media'], activePrefix: '/media' },
  { label: 'Albums', to: '/albums', activePrefix: '/albums' },
  // Flat, not a parent: the "Items" child is gone (sharing loose media now creates a
  // shadow album), so "Shared" has a single destination and a dropdown of one would be
  // noise. The legacy /shared/items and /shared-with-me paths redirect here.
  { label: 'Shared', to: '/shared/albums', activePaths: ['/shared/albums'] },
];

type OpenMenu = null | 'nav' | 'profile';

export const AppShell = () => {
  const { viewer } = useOutletContext<{ viewer: { id: string; displayName: string } }>();
  const location = useLocation();
  const isMobileShell = useMediaQuery(MOBILE_SHELL);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const navRef = useRef<HTMLElement | null>(null);

  // Nav dots derive from the one viewer-level unseen-activity array, keyed on the
  // backend-computed `surface` — the nav destination the backend already resolved from
  // (kind + the recipient's ownership of the target). The FE no longer re-derives
  // owned-vs-shared from `kind`, which is what double-lit "Albums" and "Shared > Albums"
  // for a single shared album (itemAdded is always a shared album, never your own).
  // Each surface maps 1:1 to a nav item. Errors degrade to `false` (empty array) so a
  // failing query never breaks navigation.
  // AppShell wraps every authed screen (layout route) and stays mounted, so it drives the
  // single authoritative fetch of the unseen-activity array. Every other consumer reads
  // cache-first; clears refetch this query, updating all watchers.
  const { anyUnseenMatching } = useInAppNotification('cache-and-network');
  // const anySurface = (surface: ActivitySurface) =>
  //   anyUnseenMatching((r) => r.surface.equals(surface));
  // const recentUnseen = anySurface(ActivitySurface.recent);
  // const albumsUnseen = anySurface(ActivitySurface.albums);
  // // SHARED_ITEMS is gone from ActivitySurface along with the shared-items surface it fed.
  // // Shares of loose media land in a shadow album and arrive as sharedAlbums activity, as
  // // do replies on a photo you don't own — so this one dot covers both.
  // const sharedAlbumsUnseen = anySurface(ActivitySurface.sharedAlbums);

  // const navLinks = useMemo<NavigationItem[]>(() =>
  //   NAV_LINKS.map(
  //     (item) => {
  //       // if (isNavigationParent(item)) {
  //       return item;
  //     },
  //     //     if (item.to === '/shared/albums') {
  //     //       return { ...item, hasUnseen: sharedAlbumsUnseen };
  //     //     }
  //     //     if (item.to === '/albums') {
  //     //       return { ...item, hasUnseen: albumsUnseen };
  //     //     }
  //     //     if (item.to === '/media') {
  //     //       return { ...item, hasUnseen: recentUnseen };
  //     //     }
  //     //     return item;
  //     //   }),
  //     // [recentUnseen, albumsUnseen, sharedAlbumsUnseen],
  //     [],
  //   ),
  // );

  useEffect(() => {
    setOpenMenu(null);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!isMobileShell) {
      setOpenMenu(null);
    }
  }, [isMobileShell]);

  useEffect(() => {
    if (openMenu == null) {
      return;
    }
    const onDocPointerDown = (e: PointerEvent) => {
      const el = navRef.current;
      const t = e.target;
      if (el != null && t instanceof Node && !el.contains(t)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  // The upload panel is fixed over the page at z 9990, above the nav's own menus. Opening a
  // menu minimizes it and opening the panel closes the menus, so the two never overlap.
  const uploadProgress = useUploadProgressPanel();
  const { minimize: minimizeUploads, open: openUploads } = uploadProgress;

  const toggleNavMenu = (): void => {
    if (openMenu !== 'nav') {
      minimizeUploads();
    }
    setOpenMenu((m) => (m === 'nav' ? null : 'nav'));
  };

  const toggleProfileMenu = (): void => {
    if (openMenu !== 'profile') {
      minimizeUploads();
    }
    setOpenMenu((m) => (m === 'profile' ? null : 'profile'));
  };

  const openUploadPanel = (): void => {
    setOpenMenu(null);
    openUploads();
  };

  // Pill and panel replace each other: the pill exists only while the panel is minimized.
  const uploadPill =
    uploadProgress.isActive && uploadProgress.minimized ? (
      <UploadProgressPill
        counts={uploadProgress.counts}
        panelPhase={uploadProgress.panelPhase}
        sessionHadFailure={uploadProgress.sessionHadFailure}
        focusOnMount={uploadProgress.focusPillOnMount}
        onOpen={openUploadPanel}
      />
    ) : null;

  return (
    <SCShellContainer>
      {uploadProgress.panel}
      <SCNavigation ref={navRef}>
        {isMobileShell ? (
          <>
            <SCNavContent>
              <MobileNavLeading>
                <MobileNavMenuButton
                  type="button"
                  aria-expanded={openMenu === 'nav'}
                  aria-controls="app-shell-mobile-nav"
                  id="app-shell-nav-trigger"
                  aria-label="Open navigation menu"
                  onClick={toggleNavMenu}
                >
                  <Menu size={20} strokeWidth={2} aria-hidden />
                </MobileNavMenuButton>
                <Wordmark aria-hidden>
                  <HeroIllustration size={60} />
                  {/* Makes room for the upload pill: at 320px there isn't space for both. */}
                  {uploadPill == null ? <span>Homeroll</span> : null}
                </Wordmark>
              </MobileNavLeading>
              <NavActions>
                {uploadPill}
                <UploadMediaIconButton />
                <Profile
                  displayName={viewer.displayName}
                  variant="mobile"
                  mobileMenuOpen={openMenu === 'profile'}
                  onMobileMenuToggle={toggleProfileMenu}
                />
              </NavActions>
            </SCNavContent>
            {openMenu === 'nav' ? (
              <MobileNavPanel
                id="app-shell-mobile-nav"
                role="region"
                aria-labelledby="app-shell-nav-trigger"
              >
                <Navigation
                  links={NAV_LINKS}
                  variant="stacked"
                  onLinkClick={() => {
                    setOpenMenu(null);
                  }}
                />
              </MobileNavPanel>
            ) : null}
          </>
        ) : (
          <SCNavContent>
            <SCAppNavigation>
              <WordmarkLink to="/">
                <HeroIllustration size={65} />
                <span>Homeroll</span>
              </WordmarkLink>
              <Navigation links={NAV_LINKS} variant="inline" />
            </SCAppNavigation>
            <NavActions>
              {/* Search affordance deferred — see Zeta search PR */}
              {uploadPill}
              <UploadMediaIconButton />
              <Profile
                displayName={viewer.displayName}
                variant="desktop"
                mobileMenuOpen={openMenu === 'profile'}
                onMobileMenuToggle={toggleProfileMenu}
              />
            </NavActions>
          </SCNavContent>
        )}
      </SCNavigation>
      <MainContent>
        <Outlet />
      </MainContent>
    </SCShellContainer>
  );
};

const SCShellContainer = styled.div`
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: ${({ theme }) => theme.color.body};
`;

const SCNavigation = styled.nav`
  position: relative;
  z-index: 30;
  background: ${({ theme }) => theme.color.bodyRaised};
  border-bottom: 1px solid ${({ theme }) => theme.color.border};
  padding: 0 ${({ theme }) => theme.spacing(3)};
  flex-shrink: 0;

  @media (max-width: 768px) {
    padding: 0 ${({ theme }) => theme.spacing(1.5)};
  }

  @media (max-width: 375px) {
    padding: 0 ${({ theme }) => theme.spacing(1)};
  }
`;

const SCNavContent = styled.div`
  max-width: 1400px;
  margin: 0 auto;
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${({ theme }) => theme.spacing(2)};
  min-width: 0;

  @media (max-width: 768px) {
    height: 52px;
    gap: ${({ theme }) => theme.spacing(1)};
  }
`;

const MobileNavLeading = styled.div`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing(1)};
  min-width: 0;
  flex: 1;
`;

const NavActions = styled.div`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing(0.5)};
  flex-shrink: 0;

  @media (max-width: 375px) {
    gap: ${({ theme }) => theme.spacing(0.25)};
  }
`;

const wordmarkCss = css`
  font-family: ${({ theme }) => theme.font.serif};
  font-size: ${({ theme }) => theme.fontSize._17};
  font-weight: ${({ theme }) => theme.weight.regular};
  color: ${({ theme }) => theme.color.bodyText};
  letter-spacing: -0.02em;
  line-height: 1.2;
`;

const Wordmark = styled.span`
  ${wordmarkCss}
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: flex;
  align-items: center;
  font-size: ${({ theme }) => theme.fontSize._21};
`;

const WordmarkLink = styled(Link)`
  ${wordmarkCss}
  text-decoration: none;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  font-size: ${({ theme }) => theme.fontSize._21};
  &:hover {
    color: ${({ theme }) => theme.color.bodyText};
  }
`;

const MobileNavMenuButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: ${({ theme }) => theme.borderRadius.md};
  background: transparent;
  color: ${({ theme }) => theme.color.bodyText};
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s ease;

  @media (max-width: 375px) {
    width: 32px;
    height: 32px;
  }

  &:hover {
    background: ${({ theme }) => theme.color.body};
  }

  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.color.textAccent};
    outline-offset: 2px;
  }
`;

const MobileNavPanel = styled.div`
  border-top: 1px solid ${({ theme }) => theme.color.border};
  padding: ${({ theme }) => `${theme.spacing(1)} ${theme.spacing(2)} ${theme.spacing(1.5)}`};
  background: ${({ theme }) => theme.color.bodyRaised};
`;

const SCAppNavigation = styled.div`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing(6)};
  min-width: 0;
  flex: 1;

  @media (max-width: 768px) {
    gap: ${({ theme }) => theme.spacing(2)};
  }
`;

const MainContent = styled.main`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;
