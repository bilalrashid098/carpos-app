import { formatPhone, InvalidPhoneError, phoneCanonical } from './phone';

describe('phoneCanonical', () => {
  const canonical = '923001234567';

  it('treats 03XXXXXXXXX and 923XXXXXXXXX as the same number', () => {
    expect(phoneCanonical('03001234567')).toBe(canonical);
    expect(phoneCanonical('923001234567')).toBe(canonical);
  });

  it('rejects a landline', () => {
    expect(() => phoneCanonical('02134322111')).toThrow(InvalidPhoneError);
    expect(() => phoneCanonical('922134567890')).toThrow(InvalidPhoneError);

    expect.assertions(4);
    try {
      phoneCanonical('021-34322111');
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidPhoneError);
      expect(error).toMatchObject({ code: 'PHONE_INVALID' });
    }
  });
});

describe('formatPhone', () => {
  it('formats the canonical value as 03XX XXXXXXX', () => {
    expect(formatPhone('923001234567')).toBe('0300 1234567');
    expect(formatPhone(phoneCanonical('03001234567'))).toBe('0300 1234567');
    expect(phoneCanonical(formatPhone('923001234567'))).toBe('923001234567');
  });
});
