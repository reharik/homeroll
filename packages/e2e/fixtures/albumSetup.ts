import { addMediaItemsToNewAlbum } from './album';
import { seedAlbumItems } from './seedMedia';
import type { UserSession } from './test';
import type { GrabTestImagesResult } from './testAssets';
import { loginAndOpenLibrary, uploadMediaViaUi } from './upload';

export type AlbumWithItems = {
  albumId: string;
  albumTitle: string;
  /** Uploaded items that were put in the album. */
  albumItemIds: string[];
  /** Uploaded items left in the library only (for add-to-album steps). */
  libraryOnlyIds: string[];
  /** Total items in the album (uploaded + seeded). */
  total: number;
};

/**
 * Logs in, uploads `uploaded` real items, creates an album from the first `inAlbum` of them
 * through the UI, then seeds `seeded` READY items into it (fixtures/seedMedia.ts). Leaves the
 * page on the album (reached with `page.goto`, so the client cache starts empty).
 */
export const createAlbumWithItems = async ({
  user,
  grabTestImages,
  title,
  uploaded = 1,
  inAlbum = 1,
  seeded,
  suffix,
}: {
  user: UserSession;
  grabTestImages: (count: number) => GrabTestImagesResult[];
  title: string;
  uploaded?: number;
  inAlbum?: number;
  seeded: number;
  suffix: string;
}): Promise<AlbumWithItems> => {
  await loginAndOpenLibrary(user.page, user.context, user.user);
  const items = await uploadMediaViaUi(user.page, grabTestImages(uploaded));
  const ids = items.map((item) => item.id);
  const albumItemIds = ids.slice(0, inAlbum);
  const { albumId } = await addMediaItemsToNewAlbum(user.page, title, albumItemIds);
  if (seeded > 0) {
    await seedAlbumItems({ ownerId: user.userId, albumId, count: seeded, suffix });
  }
  return {
    albumId,
    albumTitle: title,
    albumItemIds,
    libraryOnlyIds: ids.slice(inAlbum),
    total: inAlbum + seeded,
  };
};
