import type { Expense, Material, Visit } from '../db';
import { datePart, monthPart } from './time';

export interface DayFinanceSummary {
  date: string;
  /** Сумма фактически оплаченных визитов за день */
  earned: number;
  paidCount: number;
  totalPlannedCount: number;
  unpaidCount: number;
  /** Ожидаемый итог за день (уже оплаченное + согласованные границы неоплаченных) */
  expectedMin: number;
  expectedMax: number;
}

export interface MonthDayEntry {
  date: string;
  earned: number;
  paidCount: number;
  unpaidCount: number;
  totalPlannedCount: number;
}

export interface MonthFinanceSummary {
  month: string;
  /** Сумма фактически оплаченных визитов за месяц */
  earned: number;
  paidCount: number;
  totalPlannedCount: number;
  /** Прошедшие (начавшиеся до или в nowKey) запланированные визиты месяца без отметки оплаты */
  unpaidPastVisits: Visit[];
  /** Дни месяца, в которые есть запланированные визиты (от новых к старым) */
  days: MonthDayEntry[];
}

/** Визит считается оплаченным, если он не отменён и зафиксирована фактическая сумма */
export function isVisitPaid(visit: Pick<Visit, 'status' | 'paidAmount'>): boolean {
  return visit.status === 'planned' && typeof visit.paidAmount === 'number';
}

/** Сводка заработка и ожиданий за конкретную дату ('YYYY-MM-DD') */
export function summarizeDayFinance(
  visits: readonly Visit[],
  date: string,
): DayFinanceSummary {
  const planned = visits.filter((v) => v.status === 'planned' && datePart(v.start) === date);

  let earned = 0;
  let paidCount = 0;
  let expectedMin = 0;
  let expectedMax = 0;

  for (const v of planned) {
    if (typeof v.paidAmount === 'number') {
      earned += v.paidAmount;
      paidCount += 1;
      expectedMin += v.paidAmount;
      expectedMax += v.paidAmount;
    } else {
      expectedMin += v.agreedMinPrice;
      expectedMax += v.agreedMaxPrice;
    }
  }

  return {
    date,
    earned,
    paidCount,
    totalPlannedCount: planned.length,
    unpaidCount: planned.length - paidCount,
    expectedMin,
    expectedMax,
  };
}

/** Сводка заработка за месяц ('YYYY-MM'), список неоплаченных прошедших визитов и разбивка по дням */
export function summarizeMonthFinance(
  visits: readonly Visit[],
  month: string,
  nowKey: string,
): MonthFinanceSummary {
  const planned = visits.filter((v) => v.status === 'planned' && monthPart(v.start) === month);

  let earned = 0;
  let paidCount = 0;
  const unpaidPastVisits: Visit[] = [];
  const byDate = new Map<string, MonthDayEntry>();

  for (const v of planned) {
    const d = datePart(v.start);
    const entry = byDate.get(d) ?? {
      date: d,
      earned: 0,
      paidCount: 0,
      unpaidCount: 0,
      totalPlannedCount: 0,
    };
    entry.totalPlannedCount += 1;

    if (typeof v.paidAmount === 'number') {
      earned += v.paidAmount;
      paidCount += 1;
      entry.earned += v.paidAmount;
      entry.paidCount += 1;
    } else {
      entry.unpaidCount += 1;
      if (v.start <= nowKey) {
        unpaidPastVisits.push(v);
      }
    }

    byDate.set(d, entry);
  }

  unpaidPastVisits.sort((a, b) => (a.start > b.start ? -1 : a.start < b.start ? 1 : 0));
  const days = [...byDate.values()].sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));

  return {
    month,
    earned,
    paidCount,
    totalPlannedCount: planned.length,
    unpaidPastVisits,
    days,
  };
}

export interface MonthExpenseSummary {
  month: string;
  totalExpenses: number;
  count: number;
  items: Expense[];
}

/** Расходы на материалы за выбранный месяц ('YYYY-MM'), от новых к старым */
export function summarizeMonthExpenses(
  expenses: readonly Expense[],
  month: string,
): MonthExpenseSummary {
  const items = expenses
    .filter((e) => monthPart(e.date) === month)
    .sort((a, b) =>
      a.date > b.date
        ? -1
        : a.date < b.date
          ? 1
          : a.createdAt > b.createdAt
            ? -1
            : a.createdAt < b.createdAt
              ? 1
              : 0,
    );

  const totalExpenses = items.reduce((sum, e) => sum + e.amount, 0);
  return {
    month,
    totalExpenses,
    count: items.length,
    items,
  };
}

/** Материал требует пополнения, если он не в архиве и остаток не превышает порог */
export function isLowStock(
  material: Pick<Material, 'archived' | 'quantity' | 'minQuantity'>,
): boolean {
  return !material.archived && material.quantity <= material.minQuantity;
}

/** Все активные материалы, у которых остаток достиг или ниже порога предупреждения */
export function findLowStockMaterials(materials: readonly Material[]): Material[] {
  return materials
    .filter(isLowStock)
    .sort((a, b) => {
      const diffA = a.quantity - a.minQuantity;
      const diffB = b.quantity - b.minQuantity;
      if (diffA !== diffB) return diffA - diffB;
      return a.name.localeCompare(b.name, 'ru');
    });
}
