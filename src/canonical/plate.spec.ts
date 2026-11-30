import { plateKey } from './plate';

describe('plateKey', () => {
  it('shares a key for LEA-1234 and lea 1234', () => {
    expect(plateKey('LEA-1234')).toBe('LEA1234');
    expect(plateKey('lea 1234')).toBe('LEA1234');
    expect(plateKey('LEA-1234')).toBe(plateKey('lea 1234'));
  });

  it('gives a walk-in a null key', () => {
    expect(plateKey('')).toBeNull();
    expect(plateKey('   ')).toBeNull();
    expect(plateKey(null)).toBeNull();
    expect(plateKey(undefined)).toBeNull();
  });
});
