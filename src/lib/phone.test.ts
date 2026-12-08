import { describe, expect, it } from 'vitest';
import { matchesClient, phoneDigits } from './phone';

describe('phoneDigits', () => {
  it('убирает пробелы, скобки, дефисы и плюс', () => {
    expect(phoneDigits('+7 (912) 345-67-89')).toBe('79123456789');
  });
});

describe('matchesClient', () => {
  const anna = { name: 'Анна Петрова', phoneDigits: '79123456789' };

  it('находит по части номера в любом формате', () => {
    expect(matchesClient(anna, '345-67')).toBe(true);
    expect(matchesClient(anna, '6789')).toBe(true);
  });

  it('находит по части имени без учёта регистра', () => {
    expect(matchesClient(anna, 'петр')).toBe(true);
  });

  it('не находит чужого клиента', () => {
    expect(matchesClient(anna, 'Ольга')).toBe(false);
    expect(matchesClient(anna, '000')).toBe(false);
  });
});
