import { useCallback, useState } from 'react';
import { download as downloadItems, type DownloadableItem } from '../application/mediaDownload';

/**
 * Component-facing wrapper over application/mediaDownload (the same module + hook split
 * as installPrompt / useInstallPrompt). Adds `isLoading` (mirrors useAppMutationState) and
 * the last error message, e.g. the over-cap refusal, for the caller to show. A cancelled
 * save dialog leaves `error` unset.
 */
export const useDownloadMedia = (): {
  download: (items: DownloadableItem[]) => Promise<void>;
  isLoading: boolean;
  error: string | undefined;
  clearError: () => void;
} => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const download = useCallback(async (items: DownloadableItem[]): Promise<void> => {
    setError(undefined);
    setIsLoading(true);
    try {
      const result = await downloadItems(items);
      if (!result.success) {
        setError(result.error);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  const clearError = useCallback((): void => setError(undefined), []);

  return { download, isLoading, error, clearError };
};
