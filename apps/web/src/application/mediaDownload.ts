// Owner download of original files. One entry point, download(items):
//
// - 1 item: navigate a hidden anchor to the download endpoint. The server 302s to a
//   presigned S3 URL that carries Content-Disposition: attachment and the filename, so
//   the browser saves it without leaving the page. A same-origin fetch with
//   redirect: 'manual' checks the endpoint first, so an error (401/403/404) is returned
//   as a message instead of navigating the tab to it. Neither step needs S3 CORS.
// - 2+ items: fetch each endpoint, stream the responses into a store-only zip
//   (client-zip), and save one file. Uses showSaveFilePicker where the browser has it
//   and allows it (streams straight to disk), else buffers into a Blob and clicks an
//   object URL. Cancelling the save dialog cancels the download; any other refusal of
//   the dialog falls back to the Blob path.
//
// The bulk path follows the 302 to S3 with fetch, so the bucket's CORS rules must
// allow GET from the app origin. Credentials stay at the fetch default (same-origin):
// the session cookie goes to /api, and nothing is sent to S3.

import { MIME_TO_EXT } from '@packages/contracts';
import { downloadZip } from 'client-zip';
import { buildMediaItemDownloadUrl } from '../domain/formatters/mediaItemUrlBuilder';
import type { MediaItemSummaryVM } from '../viewModels';

export type DownloadableItem = Pick<MediaItemSummaryVM, 'id' | 'originalFileName' | 'sizeBytes'>;

/** Bulk (zip) downloads larger than this are refused before anything is fetched. */
export const BULK_DOWNLOAD_MAX_BYTES = 500 * 1024 * 1024;

export const BULK_DOWNLOAD_TOO_LARGE_MESSAGE =
  'This selection is over 500 MB. Select fewer items to download them together.';

// Not in lib.dom.d.ts — File System Access API, Chromium-only.
type SaveFilePickerWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
};

/**
 * Same success/error shape as ApiResult. A failure with no `error` means the user
 * cancelled the save dialog: there is nothing to report.
 */
export type DownloadResult = { success: true } | { success: false; error?: string };

const fallbackBaseName = (id: string): string => `homeroll-${id.substring(0, 8)}`;

const extensionForContentType = (contentType: string | null): string | undefined => {
  if (contentType == null) {
    return undefined;
  }
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return MIME_TO_EXT[mime];
};

/** "photo.jpg" → "photo (2).jpg"; "README" → "README (2)". */
const withNumber = (name: string, n: number): string => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
};

/**
 * Reserves a unique entry name. Compared case-insensitively so the zip extracts
 * cleanly on case-insensitive filesystems (macOS, Windows).
 */
const reserveName = (name: string, used: Set<string>): string => {
  let candidate = name;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    candidate = withNumber(name, n);
  }
  used.add(candidate.toLowerCase());
  return candidate;
};

const entryName = (item: DownloadableItem, response: Response): string => {
  if (item.originalFileName) {
    return item.originalFileName;
  }
  const ext = extensionForContentType(response.headers.get('content-type'));
  return ext ? `${fallbackBaseName(item.id)}.${ext}` : fallbackBaseName(item.id);
};

/** Fetches one item at a time, so only one response is in flight while the zip streams. */
async function* zipEntries(items: DownloadableItem[]) {
  const used = new Set<string>();
  for (const item of items) {
    const response = await fetch(buildMediaItemDownloadUrl(item.id));
    if (!response.ok) {
      throw new Error(`Download failed (HTTP ${response.status}).`);
    }
    yield { input: response, name: reserveName(entryName(item, response), used) };
  }
}

const clickAnchor = (href: string, fileName?: string): void => {
  const anchor = document.createElement('a');
  anchor.href = href;
  if (fileName != null) {
    anchor.download = fileName;
  }
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
};

const SINGLE_DOWNLOAD_FAILED_MESSAGE = 'Download failed. Please try again.';

/**
 * Plain message for a non-redirect answer from the download endpoint. The app has no
 * shared expired-session handling to route a 401 into, so it gets its own message.
 */
const singleDownloadErrorMessage = (status: number): string => {
  switch (status) {
    case 401:
      return 'Please sign in again to download.';
    case 403:
      return "You can't download this item.";
    case 404:
      return 'This item is no longer available.';
    default:
      return SINGLE_DOWNLOAD_FAILED_MESSAGE;
  }
};

/**
 * Checks the endpoint first with redirect: 'manual', so an error never navigates the tab
 * to the raw JSON body. The 302 to S3 comes back as an opaque redirect: that is the
 * server's yes, and only then does the hidden link navigate (the server-set filename
 * still applies). Nothing is read from S3 by the check.
 */
const downloadSingle = async (id: string): Promise<DownloadResult> => {
  const url = buildMediaItemDownloadUrl(id);
  let response: Response;
  try {
    response = await fetch(url, { redirect: 'manual' });
  } catch {
    return { success: false, error: SINGLE_DOWNLOAD_FAILED_MESSAGE };
  }
  if (response.type !== 'opaqueredirect') {
    return { success: false, error: singleDownloadErrorMessage(response.status) };
  }
  clickAnchor(url);
  return { success: true };
};

const zipFileName = (count: number): string => `homeroll-${count}-items.zip`;

const isAbortError = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'AbortError';

/** How long a zip's object URL stays alive after the click. */
const OBJECT_URL_LIFETIME_MS = 60_000;

/**
 * Opens the save dialog. Resolves to the chosen file, 'cancelled' when the user
 * dismisses it, or undefined when the dialog isn't available or the browser refuses it
 * (SecurityError without user activation, cross-origin iframe, …): the caller then
 * falls back to the Blob path.
 */
const pickSaveFile = async (
  suggestedName: string,
): Promise<FileSystemFileHandle | 'cancelled' | undefined> => {
  const picker = (window as SaveFilePickerWindow).showSaveFilePicker;
  if (picker == null) {
    return undefined;
  }
  try {
    return await picker({
      suggestedName,
      types: [{ description: 'Zip archive', accept: { 'application/zip': ['.zip'] } }],
    });
  } catch (error) {
    return isAbortError(error) ? 'cancelled' : undefined;
  }
};

const downloadZipFile = async (items: DownloadableItem[]): Promise<DownloadResult> => {
  const suggestedName = zipFileName(items.length);

  // Must run before any other await: the picker needs the click's user activation.
  const handle = await pickSaveFile(suggestedName);
  if (handle === 'cancelled') {
    return { success: false };
  }

  if (handle != null) {
    const writable = await handle.createWritable();
    const body = downloadZip(zipEntries(items)).body;
    if (body == null) {
      await writable.abort();
      return { success: false, error: 'Could not create the zip file.' };
    }
    // pipeTo closes the file on success and aborts it (discarding the partial
    // write) if any fetch fails.
    await body.pipeTo(writable);
    return { success: true };
  }

  const blob = await downloadZip(zipEntries(items)).blob();
  const url = URL.createObjectURL(blob);
  clickAnchor(url, suggestedName);
  // Not revoked straight away: Chrome can hold the download behind its "download
  // multiple files" prompt, and it reads the URL only once the user allows it.
  setTimeout(() => URL.revokeObjectURL(url), OBJECT_URL_LIFETIME_MS);
  return { success: true };
};

/**
 * Downloads the originals of `items`. Callers only offer this when every item has
 * Operation.download; the server enforces it regardless.
 */
export const download = async (items: DownloadableItem[]): Promise<DownloadResult> => {
  if (items.length === 0) {
    return { success: true };
  }

  if (items.length === 1) {
    return downloadSingle(items[0].id);
  }

  const totalBytes = items.reduce((sum, item) => sum + item.sizeBytes, 0);
  if (totalBytes > BULK_DOWNLOAD_MAX_BYTES) {
    return { success: false, error: BULK_DOWNLOAD_TOO_LARGE_MESSAGE };
  }

  try {
    return await downloadZipFile(items);
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Download failed.',
    };
  }
};
