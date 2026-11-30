export function idOf(doc: { _id: unknown }): string {
  const id = hexId(doc._id);
  if (!id) {
    throw new Error('Document id is missing');
  }
  return id;
}

export function shopIdOf(shopId: unknown): string | null {
  return hexId(shopId);
}

function hexId(value: unknown): string | null {
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toHexString' in value &&
    typeof value.toHexString === 'function'
  ) {
    const hex: unknown = (value.toHexString as () => unknown)();
    return typeof hex === 'string' ? hex : null;
  }
  return null;
}
