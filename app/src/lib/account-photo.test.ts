import { describe, expect, it } from 'vitest';

import { resolveAccountPhotoUrl } from './account-photo';

describe('resolveAccountPhotoUrl', () => {
  it('prefers the member photo over the Auth photo', () => {
    expect(
      resolveAccountPhotoUrl(' https://cdn.example/member.jpg ', 'https://cdn.example/auth.jpg')
    ).toBe('https://cdn.example/member.jpg');
  });

  it('falls back to the Auth photo when the member has none', () => {
    expect(resolveAccountPhotoUrl('', 'https://cdn.example/auth.jpg')).toBe(
      'https://cdn.example/auth.jpg'
    );
    expect(resolveAccountPhotoUrl(undefined, '  ')).toBeNull();
  });
});
