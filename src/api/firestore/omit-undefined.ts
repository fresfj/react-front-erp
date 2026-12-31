// ----------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function omitUndefinedValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => omitUndefinedValue(item));
  }

  if (!isPlainObject(value)) {
    return value;
  }

  const result: Record<string, unknown> = {};

  Object.entries(value).forEach(([key, nested]) => {
    if (nested !== undefined) {
      result[key] = omitUndefinedValue(nested);
    }
  });

  return result;
}

/** Strip keys whose value is `undefined` (Firestore rejects them), including nested objects. */
export function omitUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return omitUndefinedValue(obj) as Partial<T>;
}
