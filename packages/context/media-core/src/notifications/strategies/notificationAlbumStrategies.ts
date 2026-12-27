import { NotificationKind } from '@packages/contracts';
import { SystemAuthorizationRepository, SystemUserRepository } from '../../repositories';
import { NotificationStrategy, ResolvedNotification } from '../types';

type Deps = {
  systemAuthorizationRepository: SystemAuthorizationRepository;
  systemUserRepository: SystemUserRepository;
};

// Was resolveActivity + inAppNotificationHandler + asyncNotificationHandler.
// The 3-event switch stays isolated INSIDE this one strategy — genuinely three
// resolution algorithms, one place, exhaustive via assertNever.
export const build__NotificationAddedToAlbumStrategy = ({
  systemAuthorizationRepository,
  systemUserRepository,
}: Deps): NotificationStrategy<'mediaItemAddedToAlbum'> => ({
  name: 'NotificationAddedToAlbumStrategy',
  handles: ['mediaItemAddedToAlbum'],
  branches: ['inAppWriter', 'asyncWriter'],
  resolve: async (event): Promise<ResolvedNotification> => {
    const { userAuthorizations } = await systemAuthorizationRepository.getAuthorizationsByAlbumId([
      event.albumId,
    ]);
    const recipients = await systemUserRepository.getUserContacts(
      userAuthorizations.map((a) => a.grantedToUser),
    );
    return {
      recipients,
      actorId: event.actorId,
      kind: NotificationKind.itemAdded,
      eventId: event.eventId,
      correlationId: event.correlationId,
      albumId: event.albumId,
      mediaItemId: event.mediaItemId,
    };
  },
});

// Was resolveActivity + inAppNotificationHandler + asyncNotificationHandler.
// The 3-event switch stays isolated INSIDE this one strategy — genuinely three
// resolution algorithms, one place, exhaustive via assertNever.
export const build__NotificationAlbumSharedStrategy = ({
  systemUserRepository,
}: Deps): NotificationStrategy<'albumSharedWithUser'> => ({
  name: 'NotificationAlbumSharedStrategy',
  handles: ['albumSharedWithUser'],
  branches: ['inAppWriter', 'asyncWriter'],
  resolve: async (event): Promise<ResolvedNotification> => {
    const recipients = await systemUserRepository.getUserContacts([event.userId]);
    return {
      recipients,
      actorId: event.actorId,
      // The grant would otherwise be lost at the queue boundary: this is the only place
      // it exists.
      accessGrantId: event.authorizationId,
      kind: NotificationKind.albumShared,
      eventId: event.eventId,
      correlationId: event.correlationId,
      albumId: event.albumId,
    };
  },
});

export const build__NotificationGuestAlbumSharedStrategy = ({
  systemUserRepository,
}: Deps): NotificationStrategy<'albumSharedWithPendingUser'> => ({
  name: 'NotificationGuestAlbumSharedStrategy',
  handles: ['albumSharedWithPendingUser'],
  branches: ['asyncWriter'],
  resolve: async (event): Promise<ResolvedNotification> => {
    const recipients = await systemUserRepository.getUserContacts([event.userId]);
    return {
      recipients,
      actorId: event.actorId,
      // Required for this kind: the send path looks the invite's link token up by it.
      accessGrantId: event.authorizationId,
      kind: NotificationKind.guestAlbumShared,
      eventId: event.eventId,
      correlationId: event.correlationId,
      albumId: event.albumId,
    };
  },
});
