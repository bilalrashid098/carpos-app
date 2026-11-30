import { addKarachiMonths, karachiDay } from './karachi-day';

function karachiMidnight(day: string): Date {
  return new Date(`${day}T00:00:00+05:00`);
}

describe('karachiDay', () => {
  it('uses the Karachi day on both sides of midnight (19:00 UTC)', () => {
    expect(karachiDay(new Date('2026-06-15T18:59:59.999Z'))).toBe('2026-06-15');
    expect(karachiDay(new Date('2026-06-15T19:00:00.000Z'))).toBe('2026-06-16');
  });
});

describe('addKarachiMonths', () => {
  it('clamps to the end of the month', () => {
    expect(
      addKarachiMonths(karachiMidnight('2025-01-31'), 1).toISOString(),
    ).toBe(karachiMidnight('2025-02-28').toISOString());
    expect(
      addKarachiMonths(karachiMidnight('2024-01-31'), 1).toISOString(),
    ).toBe(karachiMidnight('2024-02-29').toISOString());
    expect(
      addKarachiMonths(karachiMidnight('2025-03-31'), 1).toISOString(),
    ).toBe(karachiMidnight('2025-04-30').toISOString());
    expect(
      addKarachiMonths(karachiMidnight('2025-01-31'), 12).toISOString(),
    ).toBe(karachiMidnight('2026-01-31').toISOString());
    expect(
      addKarachiMonths(new Date('2025-01-31T18:30:00.000Z'), 1).toISOString(),
    ).toBe('2025-02-28T18:30:00.000Z');
  });
});
