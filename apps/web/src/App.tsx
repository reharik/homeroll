import { BrowserRouter } from 'react-router-dom';
import { AppErrorBoundary } from './app/AppErrorBoundary';
import { AppProviders } from './app/providers/AppProviders';
import { AppRouter } from './app/router/AppRouter';

export const App = () => {
  return (
    <AppProviders>
      {/* useTransitions={false}: apply location changes as normal updates, not inside
          startTransition. Apollo's useQuery reobserves during render when its variables
          change; with URL-driven variables (album sort, viewer mediaId) a transition render
          reobserved with the new URL, the resulting store update forced a sync re-render that
          still saw the committed (old) URL and reobserved back, and the transition restarted —
          a burst of alternating requests until the transition lane expired. Nothing here uses
          Suspense or lazy routes, so transitions bought nothing. */}
      <BrowserRouter useTransitions={false}>
        <AppErrorBoundary>
          <AppRouter />
        </AppErrorBoundary>
      </BrowserRouter>
    </AppProviders>
  );
};
