/** Pakistan Standard Time is UTC+5 all year. Never the host zone. */
const KARACHI_OFFSET_MS = 5 * 60 * 60 * 1000;

function assertInstant(instant: Date): void {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime())) {
    throw new RangeError('Invalid instant');
  }
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

export function karachiDay(instant: Date): string {
  assertInstant(instant);

  const shifted = new Date(instant.getTime() + KARACHI_OFFSET_MS);
  const year = String(shifted.getUTCFullYear()).padStart(4, '0');
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addKarachiMonths(instant: Date, months: number): Date {
  assertInstant(instant);

  if (!Number.isInteger(months)) {
    throw new RangeError('Months must be an integer');
  }

  const shifted = new Date(instant.getTime() + KARACHI_OFFSET_MS);
  const totalMonths =
    shifted.getUTCFullYear() * 12 + shifted.getUTCMonth() + months;
  const year = Math.floor(totalMonths / 12);
  const monthIndex = totalMonths - year * 12;
  const day = Math.min(shifted.getUTCDate(), daysInMonth(year, monthIndex));
  const karachiAsUtc = Date.UTC(
    year,
    monthIndex,
    day,
    shifted.getUTCHours(),
    shifted.getUTCMinutes(),
    shifted.getUTCSeconds(),
    shifted.getUTCMilliseconds(),
  );

  return new Date(karachiAsUtc - KARACHI_OFFSET_MS);
}
