export type DevicePermissionKey = 'camera' | 'notifications' | 'location';

export type DevicePermissionGrantMap = Record<DevicePermissionKey, boolean>;

export type PermissionQueryFn = (descriptor: { name: string }) => Promise<{ state: string }>;

export type DevicePermissionReadOptions = {
  notificationPermission?: string | null;
  query?: PermissionQueryFn;
};

async function queryGranted(name: string, query?: PermissionQueryFn): Promise<boolean> {
  if (!query) return false;
  try {
    const result = await query({ name });
    return result.state === 'granted';
  } catch {
    return false;
  }
}

export async function readDevicePermissionGrants(
  options: DevicePermissionReadOptions = {}
): Promise<DevicePermissionGrantMap> {
  const [camera, location] = await Promise.all([
    queryGranted('camera', options.query),
    queryGranted('geolocation', options.query),
  ]);

  return {
    camera,
    notifications: options.notificationPermission === 'granted',
    location,
  };
}

export function readBrowserPermissionQuery(): PermissionQueryFn | undefined {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return undefined;
  }

  return (descriptor) => navigator.permissions.query(descriptor as PermissionDescriptor);
}
