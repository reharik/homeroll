import { useEffect, useState } from 'react';
import { Outlet, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { BrandedLoading } from './public/BrandedLoading';
import { PublicUnavailable } from './public/PublicUnavailable';

type HandshakeStatus = 'pending' | 'success' | 'failure';

const HANDSHAKE_MIN_DISPLAY_MS = 1000;

/**
 * Layout for every `/shared/:token/...` route. The API only answers public queries for a
 * browser holding the public-access cookie, and the token handshake is what sets it — so it
 * has to run whichever public URL is opened first, the album or a single photo. It stays
 * mounted while she moves between the two, so the handshake runs once per visit.
 */
export const PublicAccessScreen = () => {
  const [status, setStatus] = useState<HandshakeStatus>('pending');
  const auth = useAuth();
  const { token } = useParams<{ token: string }>();

  useEffect(() => {
    if (!token) {
      setStatus('failure');
      return;
    }

    setStatus('pending');

    void (async () => {
      const [result] = await Promise.all([
        auth.publicAccess(token).catch(() => ({ success: false as const })),
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, HANDSHAKE_MIN_DISPLAY_MS);
        }),
      ]);

      if (!result.success) {
        setStatus('failure');
        return;
      }

      setStatus('success');
    })();
  }, [auth, token]);

  if (status === 'failure') {
    return <PublicUnavailable />;
  }

  if (status === 'success') {
    return <Outlet />;
  }

  return <BrandedLoading />;
};
