import { describe, expect, it } from 'vitest';
import type { Visit, VisitService } from '../db';
import { applyPriceAdjustment, findConflict, summarize, validateService } from './visit';

const removal: VisitService = {
  serviceId: 'a',
  name: 'Снятие',
  minPrice: 400,
  maxPrice: 500,
  minMinutes: 15,
  maxMinutes: 20,
};
const manicure: VisitService = {
  serviceId: 'b',
  name: 'Маникюр',
  minPrice: 1500,
  maxPrice: 2000,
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
  minBasePrice: 0,
  maxBasePrice: 0,
  agreedMinPrice: 0,
  agreedMaxPrice: 0,
  adjustment: { kind: 'none' },
  createdAt: '',
  updatedAt: '',
});

describe('validateService', () => {
  it('принимает диапазон и фиксированные значения цены и длительности', () => {
    expect(
      validateService({ name: 'Маникюр', minPrice: 1500, maxPrice: 2000, minMinutes: 60, maxMinutes: 90 }),
    ).toBeNull();
    expect(
      validateService({ name: 'Дизайн', minPrice: 100, maxPrice: 100, minMinutes: 10, maxMinutes: 10 }),
    ).toBeNull();
  });

  it('отклоняет некорректные границы цены и длительности', () => {
    expect(
      validateService({ name: 'X', minPrice: 2000, maxPrice: 1500, minMinutes: 60, maxMinutes: 90 }),
    ).not.toBeNull();
    expect(
      validateService({ name: 'X', minPrice: -10, maxPrice: 100, minMinutes: 60, maxMinutes: 90 }),
    ).not.toBeNull();
    expect(
      validateService({ name: 'X', minPrice: 1, maxPrice: 1, minMinutes: 90, maxMinutes: 60 }),
    ).not.toBeNull();
    expect(
      validateService({ name: 'X', minPrice: 1, maxPrice: 1, minMinutes: 0, maxMinutes: 60 }),
    ).not.toBeNull();
    expect(
      validateService({ name: ' ', minPrice: 1, maxPrice: 1, minMinutes: 10, maxMinutes: 60 }),
    ).not.toBeNull();
  });
});

describe('summarize', () => {
  it('складывает границы длительности и цен (снятие + маникюр = 75–110 мин, 1 900–2 500 ₽)', () => {
    expect(summarize([removal, manicure])).toEqual({
      minMinutes: 75,
      maxMinutes: 110,
      minBasePrice: 1900,
      maxBasePrice: 2500,
    });
  });
});

describe('applyPriceAdjustment', () => {
  it('QA-04: скидка 200 уменьшает базу 2 000 до 1 800, индивидуальная цена фиксирует 1 600', () => {
    expect(applyPriceAdjustment(2000, 2000, { kind: 'discount', amount: 200 })).toEqual({
      agreedMinPrice: 1800,
      agreedMaxPrice: 1800,
      error: null,
    });
    expect(applyPriceAdjustment(2000, 2000, { kind: 'custom', total: 1600 })).toEqual({
      agreedMinPrice: 1600,
      agreedMaxPrice: 1600,
      error: null,
    });
  });

  it('скидка на диапазон уменьшает обе границы не ниже 0 и отклоняет скидку больше максимума', () => {
    expect(applyPriceAdjustment(1900, 2500, { kind: 'discount', amount: 200 })).toEqual({
      agreedMinPrice: 1700,
      agreedMaxPrice: 2300,
      error: null,
    });
    expect(applyPriceAdjustment(500, 1000, { kind: 'discount', amount: 700 })).toEqual({
      agreedMinPrice: 0,
      agreedMaxPrice: 300,
      error: null,
    });
    expect(applyPriceAdjustment(500, 1000, { kind: 'discount', amount: 1100 }).error).not.toBeNull();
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
