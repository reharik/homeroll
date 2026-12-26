import { InAppNotification } from '@packages/media-core';

export type ViewerParent = {
  id: string;
  firstName?: string;
  lastName?: string;
  isAuthenticated: boolean;
  displayName: string;
  videoEnabled?: boolean;
};

export type InAppNotificationsParent = {
  getUnseen: () => Promise<InAppNotification[]>;
};
