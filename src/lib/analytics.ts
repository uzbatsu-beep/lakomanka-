import type { ClosedPeriod, Visit, WorkingDay } from '../db';
import { subtractIntervals, workingDayFor } from './schedule';
import { combine, datePart, diffMinutes, monthPart } from './time';

export interface PopularServiceItem {
  serviceId: string;
  name: string;
  /** В скольких запланированных визитах выбрана услуга */
  count: number;
  /** Доля визитов с этой услугой (0..100) */
  visitSharePercent: number;
  /** Фактическая выручка, пропорционально распределённая по оплаченным визитам */
  paidRevenue: number;
}

export interface WeekdayUtilization {
  weekday: number;
  availableMinutes: number;
  bookedMinutes: number;
  visitsCount: number;
  utilizationPercent: number;
}

export interface MonthUtilization {
  month: string;
  workingDaysCount: number;
  visitsCount: number;
  availableMinutes: number;
  bookedMinutes: number;
  freeMinutes: number;
  utilizationPercent: number;
  byWeekday: WeekdayUtilization[];
}

/** Все даты 'YYYY-MM-DD' указанного месяца 'YYYY-MM' */
export function datesOfMonth(month: string): string[] {
  const [y = 0, m = 1] = month.split('-').map(Number);
  const count = new Date(y, m, 0).getDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/**
 * Рейтинг популярности услуг по запланированным визитам (за месяц 'YYYY-MM' или 'all' за всё время).
 * Сортировка: по числу записей (убыв.), затем по оплаченной выручке (убыв.), затем по названию.
 */
export function computePopularServices(
  visits: readonly Visit[],
  scope: string | 'all' = 'all',
): { totalVisits: number; items: PopularServiceItem[] } {
  const matching = visits.filter(
    (v) => v.status === 'planned' && (scope === 'all' || monthPart(v.start) === scope),
  );

  const totalVisits = matching.length;
  if (totalVisits === 0) return { totalVisits: 0, items: [] };

  const map = new Map<string, { name: string; count: number; paidRevenue: number }>();

  for (const v of matching) {
    if (v.services.length === 0) continue;

    // Вес каждой услуги для пропорционального распределения фактической оплаты
    const weights = v.services.map((s) => (s.minPrice + s.maxPrice) / 2);
    const totalWeight = weights.reduce((acc, w) => acc + w, 0);
    const paid = typeof v.paidAmount === 'number' ? v.paidAmount : 0;

    // Если в одном визите одна и та же услуга встретилась один раз — увеличиваем счётчик визитов
    const seenInVisit = new Set<string>();

    v.services.forEach((s, idx) => {
      const entry = map.get(s.serviceId) ?? { name: s.name, count: 0, paidRevenue: 0 };
      entry.name = s.name;
      if (!seenInVisit.has(s.serviceId)) {
        entry.count += 1;
        seenInVisit.add(s.serviceId);
      }
      if (paid > 0) {
        const share =
          totalWeight > 0 ? (paid * (weights[idx] ?? 0)) / totalWeight : paid / v.services.length;
        entry.paidRevenue += share;
      }
      map.set(s.serviceId, entry);
    });
  }

  const items: PopularServiceItem[] = [...map.entries()]
    .map(([serviceId, v]) => ({
      serviceId,
      name: v.name,
      count: v.count,
      visitSharePercent: Math.round((v.count / totalVisits) * 100),
      paidRevenue: Math.round(v.paidRevenue),
    }))
    .sort((a, b) =>
      b.count !== a.count
        ? b.count - a.count
        : b.paidRevenue !== a.paidRevenue
          ? b.paidRevenue - a.paidRevenue
          : a.name.localeCompare(b.name, 'ru'),
    );

  return { totalVisits, items };
}

/** Доступные рабочие минуты на конкретную дату (за вычетом перерывов, выходных и отпуска) */
export function availableWorkingMinutesOnDate(
  date: string,
  workingDay: WorkingDay,
  closedPeriods: readonly ClosedPeriod[],
): number {
  if (!workingDay.isWorking || workingDay.start >= workingDay.end) return 0;
  const dayStart = combine(date, workingDay.start);
  const dayEnd = combine(date, workingDay.end);
  const busy = closedPeriods
    .filter((c) => dayStart < c.end && c.start < dayEnd)
    .map((c) => ({ start: c.start, end: c.end }));
  const open = subtractIntervals({ start: dayStart, end: dayEnd }, busy);
  return open.reduce((sum, interval) => sum + diffMinutes(interval.start, interval.end), 0);
}

/** Аналитика загрузки расписания за месяц ('YYYY-MM') и разбивка по дням недели (Пн–Вс) */
export function computeMonthUtilization(
  month: string,
  visits: readonly Visit[],
  workingDays: readonly WorkingDay[],
  closedPeriods: readonly ClosedPeriod[],
): MonthUtilization {
  const dates = datesOfMonth(month);
  const plannedInMonth = visits.filter((v) => v.status === 'planned' && monthPart(v.start) === month);

  const visitsByDate = new Map<string, Visit[]>();
  for (const v of plannedInMonth) {
    const d = datePart(v.start);
    const list = visitsByDate.get(d);
    if (list) list.push(v);
    else visitsByDate.set(d, [v]);
  }

  const weekdayStats: Array<{
    availableMinutes: number;
    bookedMinutes: number;
    visitsCount: number;
  }> = Array.from({ length: 7 }, () => ({
    availableMinutes: 0,
    bookedMinutes: 0,
    visitsCount: 0,
  }));

  let workingDaysCount = 0;
  let availableMinutes = 0;
  let bookedMinutes = 0;
  let freeMinutes = 0;

  for (const date of dates) {
    const wd = workingDayFor(date, workingDays);
    const dayAvail = availableWorkingMinutesOnDate(date, wd, closedPeriods);
    const dayVisits = visitsByDate.get(date) ?? [];
    const dayBooked = dayVisits.reduce((sum, v) => sum + v.durationMinutes, 0);

    if (dayAvail > 0) workingDaysCount += 1;
    availableMinutes += dayAvail;
    bookedMinutes += dayBooked;
    freeMinutes += Math.max(0, dayAvail - dayBooked);

    const bucket = weekdayStats[wd.weekday]!;
    bucket.availableMinutes += dayAvail;
    bucket.bookedMinutes += dayBooked;
    bucket.visitsCount += dayVisits.length;
  }

  const pct = (booked: number, avail: number) =>
    avail > 0 ? Math.round((booked / avail) * 100) : booked > 0 ? 100 : 0;

  const byWeekday: WeekdayUtilization[] = weekdayStats.map((b, weekday) => ({
    weekday,
    availableMinutes: b.availableMinutes,
    bookedMinutes: b.bookedMinutes,
    visitsCount: b.visitsCount,
    utilizationPercent: pct(b.bookedMinutes, b.availableMinutes),
  }));

  return {
    month,
    workingDaysCount,
    visitsCount: plannedInMonth.length,
    availableMinutes,
    bookedMinutes,
    freeMinutes,
    utilizationPercent: pct(bookedMinutes, availableMinutes),
    byWeekday,
  };
}
