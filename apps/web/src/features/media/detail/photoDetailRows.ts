import type { DateTime } from 'luxon';
import { formatDuration } from '../../../domain/formatters/formatDuration';
import { formatActivityDate } from '../../../ui/dateDisplay';
import type { PhotoDetailsRow } from './PhotoDetailsDisclosure';

type PhotoDetailRowsInput = {
  /** Never passed by the public viewer: the original file name stays private. */
  originalFileName?: string | null;
  createdAt?: DateTime | null;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
};

/** The "details" rows for an item, one per field that has data. */
export const buildPhotoDetailRows = ({
  originalFileName,
  createdAt,
  width,
  height,
  durationMs,
}: PhotoDetailRowsInput): PhotoDetailsRow[] => {
  const fileName = originalFileName?.trim();
  const hasDimensions = width != null && height != null && width > 0 && height > 0;

  return [
    fileName ? { label: 'File name', value: fileName } : undefined,
    createdAt?.isValid ? { label: 'Date added', value: formatActivityDate(createdAt) } : undefined,
    hasDimensions ? { label: 'Dimensions', value: `${width} × ${height}` } : undefined,
    durationMs != null && durationMs > 0
      ? { label: 'Duration', value: formatDuration(durationMs) }
      : undefined,
  ].filter((row) => row != null);
};
