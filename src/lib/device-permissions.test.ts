import { it, expect, describe } from 'vitest';

import { readDevicePermissionGrants } from './device-permissions';

describe('readDevicePermissionGrants', () => {
  it('marks browser-granted camera, notifications and location as granted', async () => {
    await expect(
      readDevicePermissionGrants({
        notificationPermission: 'granted',
        query: async ({ name }) => ({
          state: name === 'camera' || name === 'geolocation' ? 'granted' : 'prompt',
        }),
      })
    ).resolves.toEqual({
      camera: true,
      notifications: true,
      location: true,
    });
  });

  it('keeps prompt and denied permissions visible', async () => {
    await expect(
      readDevicePermissionGrants({
        notificationPermission: 'default',
        query: async ({ name }) => ({
          state: name === 'camera' ? 'denied' : 'prompt',
        }),
      })
    ).resolves.toEqual({
      camera: false,
      notifications: false,
      location: false,
    });
  });

  it('treats a missing Permissions API as not granted for camera and location', async () => {
    await expect(
      readDevicePermissionGrants({
        notificationPermission: 'granted',
      })
    ).resolves.toEqual({
      camera: false,
      notifications: true,
      location: false,
    });
  });
});
