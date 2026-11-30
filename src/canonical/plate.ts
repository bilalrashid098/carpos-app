/** Letters and digits only. The job keeps the first typed form for display. */
export function plateKey(plate: string | null | undefined): string | null {
  if (plate == null) {
    return null;
  }

  const key = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return key.length === 0 ? null : key;
}
