export function resolveAccountPhotoUrl(
  memberPhoto: string | null | undefined,
  authPhoto: string | null | undefined
): string | null {
  const member = typeof memberPhoto === 'string' ? memberPhoto.trim() : '';
  if (member) return member;
  const auth = typeof authPhoto === 'string' ? authPhoto.trim() : '';
  return auth || null;
}
