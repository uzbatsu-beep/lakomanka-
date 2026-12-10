import { describe, expect, it } from 'vitest';
import type { Expense, Material, Visit } from '../db';
import {
  findLowStockMaterials,
  isLowStock,
  isVisitPaid,
  summarizeDayFinance,
  summarizeMonthExpenses,
  summarizeMonthFinance,
} from './finance';

const mkVisit = (
  id: string,
  start: string,
  agreedMinPrice: number,
  agreedMaxPrice: number,
  opts: { paidAmount?: number; status?: Visit['status'] } = {},
): Visit => ({
  id,
  clientId: 'c1',
  start,
  durationMinutes: 60,
  status: opts.status ?? 'planned',
  services: [],
  minBasePrice: agreedMinPrice,
  maxBasePrice: agreedMaxPrice,
  agreedMinPrice,
  agreedMaxPrice,
  adjustment: { kind: 'none' },
  paidAmount: opts.paidAmount,
  paidAt: opts.paidAmount !== undefined ? start : undefined,
  createdAt: start,
  updatedAt: start,
});

describe('finance', () => {
  it('считает заработок и ожидаемый диапазон за день, игнорируя отменённые записи', () => {
    const visits = [
      mkVisit('v1', '2026-12-10T10:00', 1500, 2000, { paidAmount: 1800 }),
      mkVisit('v2', '2026-12-10T13:00', 2000, 2500), // ещё не оплачен
      mkVisit('v3', '2026-12-10T16:00', 1500, 1500, { paidAmount: 1500, status: 'cancelled' }),
      mkVisit('v4', '2026-12-11T10:00', 1000, 1000, { paidAmount: 1000 }), // другой день
    ];

    expect(isVisitPaid(visits[0]!)).toBe(true);
    expect(isVisitPaid(visits[1]!)).toBe(false);
    expect(isVisitPaid(visits[2]!)).toBe(false);

    const day = summarizeDayFinance(visits, '2026-12-10');
    expect(day).toEqual({
      date: '2026-12-10',
      earned: 1800,
      paidCount: 1,
      totalPlannedCount: 2,
      unpaidCount: 1,
      expectedMin: 3800,
      expectedMax: 4300,
    });
  });

  it('считает заработок за месяц, выделяет прошедшие неоплаченные визиты и группирует по дням', () => {
    const visits = [
      mkVisit('v1', '2026-12-05T10:00', 1500, 1500, { paidAmount: 1500 }),
      mkVisit('v2', '2026-12-08T12:00', 2000, 2500), // прошёл, не оплачен
      mkVisit('v3', '2026-12-10T10:00', 1800, 1800, { paidAmount: 2000 }), // доплатила за дизайн
      mkVisit('v4', '2026-12-15T14:00', 1500, 1500), // будущий визит — не считается забытым
      mkVisit('v5', '2026-11-30T10:00', 3000, 3000, { paidAmount: 3000 }), // прошлый месяц
    ];

    const month = summarizeMonthFinance(visits, '2026-12', '2026-12-10T18:00');
    expect(month.earned).toBe(3500);
    expect(month.paidCount).toBe(2);
    expect(month.totalPlannedCount).toBe(4);
    expect(month.unpaidPastVisits.map((v) => v.id)).toEqual(['v2']);
    expect(month.days.map((d) => ({ date: d.date, earned: d.earned }))).toEqual([
      { date: '2026-12-15', earned: 0 },
      { date: '2026-12-10', earned: 2000 },
      { date: '2026-12-08', earned: 0 },
      { date: '2026-12-05', earned: 1500 },
    ]);
  });

  it('DEV-12: считает расходы за месяц и находит заканчивающиеся материалы', () => {
    const expenses: Expense[] = [
      { id: 'e1', date: '2026-12-03', title: 'Пилки', amount: 600, createdAt: '2026-12-03T10:00' },
      { id: 'e2', date: '2026-12-10', title: 'База', amount: 1400, createdAt: '2026-12-10T12:00' },
      { id: 'e3', date: '2026-11-28', title: 'Перчатки', amount: 800, createdAt: '2026-11-28T10:00' },
    ];
    const expSummary = summarizeMonthExpenses(expenses, '2026-12');
    expect(expSummary.totalExpenses).toBe(2000);
    expect(expSummary.items.map((e) => e.id)).toEqual(['e2', 'e1']);

    const materials: Material[] = [
      { id: 'm1', name: 'Топ', unit: 'фл.', quantity: 1, minQuantity: 1, archived: false, updatedAt: '' },
      { id: 'm2', name: 'База', unit: 'фл.', quantity: 0, minQuantity: 2, archived: false, updatedAt: '' },
      { id: 'm3', name: 'Салфетки', unit: 'уп.', quantity: 5, minQuantity: 1, archived: false, updatedAt: '' },
      { id: 'm4', name: 'Старый лак', unit: 'фл.', quantity: 0, minQuantity: 1, archived: true, updatedAt: '' },
    ];
    expect(isLowStock(materials[0]!)).toBe(true);
    expect(isLowStock(materials[2]!)).toBe(false);
    expect(isLowStock(materials[3]!)).toBe(false);
    expect(findLowStockMaterials(materials).map((m) => m.name)).toEqual(['База', 'Топ']);
  });
});
