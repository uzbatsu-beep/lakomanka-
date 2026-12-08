import { describe, expect, it } from 'vitest';
import type { Visit, VisitService } from '../db';
import { findConflict, summarize, validateService } from './visit';

const removal: VisitService = {
  serviceId: 'a',
  name: 'Снятие',
  price: 500,
  minMinutes: 15,
  maxMinutes: 20,
};
const manicure: VisitService = {
  serviceId: 'b',
  name: 'Маникюр',
  price: 1500,
  minMinutes: 60,
  maxMinutes: 90,
};

const visit = (id: string, start: string, durationMinutes: number, status: Visit['status'] = 'planned'): Visit => ({
  id,
  clientId: 'c',
  start,
  durationMinutes,
  status,
  services: [],
  basePrice: 0,
  agreedPrice: 0,
  adjustment: { kind: 'none' },
  createdAt: '',
  updatedAt: '',
});

describe('validateService', () => {
  it('принимает корректную и фиксированную длительность', () => {
    expect(validateService({ name: 'Маникюр', price: 1500, minMinutes: 60, maxMinutes: 90 })).toBeNull();
    expect(validateService({ name: 'Дизайн', price: 100, minMinutes: 10, maxMinutes: 10 })).toBeNull();
  });

  it('отклоняет минимум больше максимума и нулевую длительность', () => {
    expect(validateService({ name: 'X', price: 1, minMinutes: 90, maxMinutes: 60 })).not.toBeNull();
    expect(validateService({ name: 'X', price: 1, minMinutes: 0, maxMinutes: 60 })).not.toBeNull();
    expect(validateService({ name: ' ', price: 1, minMinutes: 10, maxMinutes: 60 })).not.toBeNull();
  });
});

describe('summarize', () => {
  it('складывает границы и цены (снятие + маникюр = 75–110 мин, 2 000 ₽)', () => {
    expect(summarize([removal, manicure])).toEqual({ minMinutes: 75, maxMinutes: 110, basePrice: 2000 });
  });
});

describe('findConflict', () => {
  const day = [visit('v1', '2026-12-09T10:00', 60), visit('v2', '2026-12-09T14:00', 60, 'cancelled')];

  it('находит пересечение', () => {
    expect(findConflict('2026-12-09T10:30', 60, day)?.id).toBe('v1');
    expect(findConflict('2026-12-09T09:30', 60, day)?.id).toBe('v1');
  });

  it('разрешает визиты вплотную (QA-07)', () => {
    expect(findConflict('2026-12-09T11:00', 60, day)).toBeUndefined();
    expect(findConflict('2026-12-09T09:00', 60, day)).toBeUndefined();
  });

  it('игнорирует отменённые визиты и исходный визит при переносе', () => {
    expect(findConflict('2026-12-09T14:00', 60, day)).toBeUndefined();
    expect(findConflict('2026-12-09T10:15', 30, day, 'v1')).toBeUndefined();
  });
});
