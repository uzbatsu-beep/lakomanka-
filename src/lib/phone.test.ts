import { describe, expect, it } from 'vitest';
import {
  findDuplicatePhoneClient,
  matchesClient,
  phoneDigits,
  telegramPhoneUrl,
  whatsappUrl,
} from './phone';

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

  it('находит дубликат номера независимо от +7 / 8 и формирует ссылки в мессенджеры', () => {
    const clients = [{ id: 'c1', name: 'Анна', phone: '+7 (912) 345-67-89', phoneDigits: '79123456789' }];
    expect(findDuplicatePhoneClient(clients, '8 912 345 67 89')?.id).toBe('c1');
    expect(findDuplicatePhoneClient(clients, '8 912 345 67 89', 'c1')).toBeUndefined();
    expect(whatsappUrl('8 (912) 345-67-89')).toBe('https://wa.me/79123456789');
    expect(telegramPhoneUrl('9123456789')).toBe('https://t.me/+79123456789');
    expect(whatsappUrl('123')).toBeNull();
  });
});
