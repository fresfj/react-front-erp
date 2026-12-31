/** SecureStore keys may only contain alphanumeric characters, ".", "-", and "_". */
export function toSecureStoreKey(key: string): string {
  const sanitized = key.replace(/[^A-Za-z0-9._-]/g, '_');
  return sanitized.length > 0 ? sanitized : 'empty_key';
}
