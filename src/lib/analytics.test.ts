import { describe, expect, it } from 'vitest';
import type { ClosedPeriod, Visit, WorkingDay } from '../db';
import {
  availableWorkingMinutesOnDate,
  computeMonthUtilization,
  computePopularServices,
  datesOfMonth,
} from './analytics';
import { defaultWorkingDays } from './schedule';

const mkVisit = (
  id: string,
  start: string,
  durationMinutes: number,
  services: Array<{ id: string; name: string; price: number }>,
  opts: { paidAmount?: number; status?: Visit['status'] } = {},
): Visit => {
  const total = services.reduce((s, x) => s + x.price, 0);
  return {
    id,
    clientId: 'c1',
    start,
    durationMinutes,
    status: opts.status ?? 'planned',
    services: services.map((s) => ({
      serviceId: s.id,
      name: s.name,
      minPrice: s.price,
      maxPrice: s.price,
      minMinutes: 30,
      maxMinutes: 60,
    })),
    minBasePrice: total,
    maxBasePrice: total,
    agreedMinPrice: total,
    agreedMaxPrice: total,
    adjustment: { kind: 'none' },
    paidAmount: opts.paidAmount,
    paidAt: opts.paidAmount !== undefined ? start : undefined,
    createdAt: start,
    updatedAt: start,
  };
};

describe('analytics', () => {
  it('возвращает все календарные даты месяца', () => {
    const febLeap = datesOfMonth('2024-02');
    expect(febLeap).toHaveLength(29);
    expect(febLeap[0]).toBe('2024-02-01');
    expect(febLeap[28]).toBe('2024-02-29');
  });

  it('считает рейтинг популярных услуг, долю визитов и пропорциональную выручку', () => {
    const visits: Visit[] = [
      mkVisit(
        'v1',
        '2026-12-05T10:00',
        90,
        [
          { id: 'manicure', name: 'Маникюр', price: 1500 },
          { id: 'removal', name: 'Снятие', price: 500 },
        ],
        { paidAmount: 1800 }, // со скидкой: 1350 + 450
      ),
      mkVisit(
        'v2',
        '2026-12-10T12:00',
        60,
        [{ id: 'manicure', name: 'Маникюр', price: 1500 }],
        { paidAmount: 1500 },
      ),
      mkVisit(
        'v3',
        '2026-12-12T10:00',
        90,
        [{ id: 'pedicure', name: 'Педикюр', price: 2500 }], // ещё не оплачен
      ),
      mkVisit(
        'v4',
        '2026-12-15T10:00',
        60,
        [{ id: 'pedicure', name: 'Педикюр', price: 2500 }],
        { status: 'cancelled', paidAmount: 2500 }, // отменён — не учитывается
      ),
      mkVisit(
        'v5',
        '2026-11-20T10:00',
        60,
        [{ id: 'pedicure', name: 'Педикюр', price: 2500 }],
        { paidAmount: 2500 },
      ),
    ];

    const dec = computePopularServices(visits, '2026-12');
    expect(dec.totalVisits).toBe(3);
    expect(dec.items).toEqual([
      {
        serviceId: 'manicure',
        name: 'Маникюр',
        count: 2,
        visitSharePercent: 67,
        paidRevenue: 2850, // 1350 + 1500
      },
      {
        serviceId: 'removal',
        name: 'Снятие',
        count: 1,
        visitSharePercent: 33,
        paidRevenue: 450,
      },
      {
        serviceId: 'pedicure',
        name: 'Педикюр',
        count: 1,
        visitSharePercent: 33,
        paidRevenue: 0,
      },
    ]);

    const all = computePopularServices(visits, 'all');
    expect(all.totalVisits).toBe(4);
    expect(all.items.find((i) => i.serviceId === 'pedicure')?.count).toBe(2);
  });

  it('считает загрузку расписания за месяц с учётом выходных, перерывов и отпуска', () => {
    const workDay: WorkingDay = { weekday: 2, isWorking: true, start: '09:00', end: '18:00' }; // 9 ч = 540 мин
    const lunch: ClosedPeriod = {
      id: 'b1',
      kind: 'break',
      start: '2026-12-09T13:00',
      end: '2026-12-09T14:00',
    };
    expect(availableWorkingMinutesOnDate('2026-12-09', workDay, [lunch])).toBe(480);

    // Сделаем рабочим только понедельник 10:00–14:00 (240 мин). В декабре 2026 четыре понедельника: 7, 14, 21, 28
    const onlyMondays: WorkingDay[] = defaultWorkingDays().map((d) =>
      d.weekday === 0
        ? { weekday: 0, isWorking: true, start: '10:00', end: '14:00' }
        : { ...d, isWorking: false },
    );
    // Один понедельник (28 декабря) закрываем отпуском → остаётся 3 рабочих дня = 720 мин
    const vacation: ClosedPeriod = {
      id: 'vac',
      kind: 'vacation',
      start: '2026-12-28T00:00',
      end: '2026-12-29T00:00',
    };
    // Бронируем 360 мин (ровно 50% от 720 мин)
    const visits = [
      mkVisit('v1', '2026-12-07T10:00', 180, [{ id: 's1', name: 'Маникюр', price: 1500 }]),
      mkVisit('v2', '2026-12-14T10:00', 180, [{ id: 's1', name: 'Маникюр', price: 1500 }]),
    ];

    const util = computeMonthUtilization('2026-12', visits, onlyMondays, [vacation]);
    expect(util.workingDaysCount).toBe(3);
    expect(util.availableMinutes).toBe(720);
    expect(util.bookedMinutes).toBe(360);
    expect(util.freeMinutes).toBe(360);
    expect(util.utilizationPercent).toBe(50);
    expect(util.byWeekday[0]?.utilizationPercent).toBe(50);
    expect(util.byWeekday[1]?.availableMinutes).toBe(0);
  });
});
