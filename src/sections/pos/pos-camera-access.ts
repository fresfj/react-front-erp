export type PosCameraAccessEnv = {
  isSecureContext: boolean;
  mediaDevices?: { getUserMedia?: unknown };
};

export type PosCameraErrorKey =
  | 'pos.scanCameraInsecure'
  | 'pos.scanCameraDenied'
  | 'pos.scanCameraError';

export function canRequestPosCamera(env: PosCameraAccessEnv): boolean {
  return Boolean(env.isSecureContext && env.mediaDevices?.getUserMedia);
}

export function resolvePosCameraErrorKey(
  error: unknown,
  env: Pick<PosCameraAccessEnv, 'isSecureContext'>
): PosCameraErrorKey {
  if (!env.isSecureContext) return 'pos.scanCameraInsecure';

  const name =
    error && typeof error === 'object' && 'name' in error
      ? String((error as { name?: unknown }).name)
      : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'pos.scanCameraDenied';
  }

  return 'pos.scanCameraError';
}

export async function requestPosCameraStream(): Promise<MediaStream> {
  const {mediaDevices} = navigator;
  if (!window.isSecureContext || !mediaDevices?.getUserMedia) {
    throw Object.assign(new Error('insecure'), { name: 'SecurityError' });
  }

  try {
    return await mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
  } catch (error) {
    const name =
      error && typeof error === 'object' && 'name' in error
        ? String((error as { name?: unknown }).name)
        : '';
    if (
      name === 'OverconstrainedError' ||
      name === 'NotFoundError' ||
      name === 'ConstraintNotSatisfiedError'
    ) {
      return mediaDevices.getUserMedia({ video: true, audio: false });
    }
    throw error;
  }
}
