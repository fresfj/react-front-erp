import { it, expect, describe } from 'vitest';

import { canRequestPosCamera, resolvePosCameraErrorKey } from './pos-camera-access';

describe('canRequestPosCamera', () => {
  it('returns false when the page is not a secure context', () => {
    expect(
      canRequestPosCamera({
        isSecureContext: false,
        mediaDevices: { getUserMedia: () => undefined },
      })
    ).toBe(false);
  });

  it('returns false when mediaDevices.getUserMedia is missing', () => {
    expect(canRequestPosCamera({ isSecureContext: true, mediaDevices: undefined })).toBe(false);
  });

  it('returns true on HTTPS or localhost with getUserMedia', () => {
    expect(
      canRequestPosCamera({
        isSecureContext: true,
        mediaDevices: { getUserMedia: () => undefined },
      })
    ).toBe(true);
  });
});

describe('resolvePosCameraErrorKey', () => {
  it('maps insecure context to the HTTPS message', () => {
    expect(resolvePosCameraErrorKey(new Error('fail'), { isSecureContext: false })).toBe(
      'pos.scanCameraInsecure'
    );
  });

  it('maps NotAllowedError to the permission message', () => {
    const error = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    expect(resolvePosCameraErrorKey(error, { isSecureContext: true })).toBe('pos.scanCameraDenied');
  });

  it('maps other failures to the generic camera message', () => {
    expect(resolvePosCameraErrorKey(new Error('boom'), { isSecureContext: true })).toBe(
      'pos.scanCameraError'
    );
  });
});
