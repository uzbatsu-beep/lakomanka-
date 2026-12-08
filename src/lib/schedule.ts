import type { ClosedKind, ClosedPeriod, Visit, WorkingDay } from '../db';
import { addDays, addMinutes, combine, diffMinutes, weekdayOf } from './time';
import { overlaps, visitEnd } from './visit';

export interface TimeInterval {
  start: string;
  end: string;
}

export type DayBlock =
  | { kind: 'free'; start: string; end: string; minutes: number }
  | { kind: 'visit'; start: string; end: string; visit: Visit; conflict: boolean }
  | { kind: 'closed'; start: string; end: string; period: ClosedPeriod };

export const WEEKDAY_NAMES = [
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
  'Воскресенье',
] as const;

export const WEEKDAY_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const;

export const CLOSED_KIND_LABELS: Record<ClosedKind, string> = {
  break: 'Перерыв',
  dayoff: 'Выходной',
  vacation: 'Отпуск',
};

/** График по умолчанию: Пн–Пт 09:00–18:00, Сб–Вс выходные */
export function defaultWorkingDays(): WorkingDay[] {
  return Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    isWorking: weekday < 5,
    start: '09:00',
    end: '18:00',
  }));
}

export function workingDayFor(date: string, workingDays: readonly WorkingDay[]): WorkingDay {
  const wd = weekdayOf(date);
  return (
    workingDays.find((d) => d.weekday === wd) ?? {
      weekday: wd,
      isWorking: wd < 5,
      start: '09:00',
      end: '18:00',
    }
  );
}

/** Вычитает занятые интервалы из базового рабочего интервала */
export function subtractIntervals(base: TimeInterval, busy: readonly TimeInterval[]): TimeInterval[] {
  if (base.start >= base.end) return [];
  const clipped = busy
    .map((b) => ({
      start: b.start < base.start ? base.start : b.start,
      end: b.end > base.end ? base.end : b.end,
    }))
    .filter((b) => b.start < b.end)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));

  const free: TimeInterval[] = [];
  let cursor = base.start;
  for (const b of clipped) {
    if (b.start > cursor) {
      free.push({ start: cursor, end: b.start });
    }
    if (b.end > cursor) {
      cursor = b.end;
    }
  }
  if (cursor < base.end) {
    free.push({ start: cursor, end: base.end });
  }
  return free;
}

/** Свободные окна на дату с учётом рабочего дня, закрытых интервалов и запланированных визитов */
export function computeFreeWindows(
  date: string,
  workingDay: WorkingDay,
  closedPeriods: readonly ClosedPeriod[],
  visits: readonly Visit[],
  excludeVisitId?: string,
): TimeInterval[] {
  if (!workingDay.isWorking || workingDay.start >= workingDay.end) return [];
  const dayStart = combine(date, workingDay.start);
  const dayEnd = combine(date, workingDay.end);

  const busy: TimeInterval[] = [];
  for (const c of closedPeriods) {
    if (overlaps(dayStart, dayEnd, c.start, c.end)) {
      busy.push({ start: c.start, end: c.end });
    }
  }
  for (const v of visits) {
    if (v.status !== 'planned' || v.id === excludeVisitId) continue;
    const end = visitEnd(v);
    if (overlaps(dayStart, dayEnd, v.start, end)) {
      busy.push({ start: v.start, end });
    }
  }
  return subtractIntervals({ start: dayStart, end: dayEnd }, busy);
}

/** Закрывает ли какой-либо период весь рабочий день */
export function fullDayClosure(
  date: string,
  workingDay: WorkingDay,
  closedPeriods: readonly ClosedPeriod[],
): ClosedPeriod | undefined {
  const dayStart = workingDay.isWorking ? combine(date, workingDay.start) : combine(date, '00:00');
  const dayEnd = workingDay.isWorking ? combine(date, workingDay.end) : combine(addDays(date, 1), '00:00');
  return closedPeriods.find((c) => c.start <= dayStart && c.end >= dayEnd);
}

/** Проверяет, затронут ли визит изменением графика или закрытым периодом */
export function isVisitAffected(
  visit: Visit,
  workingDay: WorkingDay,
  closedPeriods: readonly ClosedPeriod[],
): boolean {
  if (visit.status !== 'planned') return false;
  const end = visitEnd(visit);
  const date = visit.start.slice(0, 10);
  if (!workingDay.isWorking) return true;
  const workStart = combine(date, workingDay.start);
  const workEnd = combine(date, workingDay.end);
  if (visit.start < workStart || end > workEnd) return true;
  return closedPeriods.some((c) => overlaps(visit.start, end, c.start, c.end));
}

/** Хронологическая лента дня: свободные окна, перерывы и запланированные визиты */
export function buildDayTimeline(
  date: string,
  workingDay: WorkingDay,
  closedPeriods: readonly ClosedPeriod[],
  visits: readonly Visit[],
): DayBlock[] {
  const blocks: DayBlock[] = [];
  const planned = visits.filter((v) => v.status === 'planned');
  const fullClosure = fullDayClosure(date, workingDay, closedPeriods);

  if (workingDay.isWorking && !fullClosure) {
    const workStart = combine(date, workingDay.start);
    const workEnd = combine(date, workingDay.end);

    for (const w of computeFreeWindows(date, workingDay, closedPeriods, planned)) {
      blocks.push({ kind: 'free', start: w.start, end: w.end, minutes: diffMinutes(w.start, w.end) });
    }
    for (const c of closedPeriods) {
      if (overlaps(workStart, workEnd, c.start, c.end)) {
        const s = c.start < workStart ? workStart : c.start;
        const e = c.end > workEnd ? workEnd : c.end;
        blocks.push({ kind: 'closed', start: s, end: e, period: c });
      }
    }
  }

  for (const v of planned) {
    blocks.push({
      kind: 'visit',
      start: v.start,
      end: visitEnd(v),
      visit: v,
      conflict: isVisitAffected(v, workingDay, closedPeriods),
    });
  }

  const order = { visit: 0, closed: 1, free: 2 } as const;
  return blocks.sort((a, b) =>
    a.start < b.start ? -1 : a.start > b.start ? 1 : order[a.kind] - order[b.kind],
  );
}

/** Сколько минут подряд свободно начиная с указанного момента */
export function availableMinutesFrom(
  start: string,
  workingDay: WorkingDay,
  closedPeriods: readonly ClosedPeriod[],
  visits: readonly Visit[],
  excludeVisitId?: string,
): number {
  const date = start.slice(0, 10);
  const windows = computeFreeWindows(date, workingDay, closedPeriods, visits, excludeVisitId);
  const containing = windows.find((w) => w.start <= start && start < w.end);
  return containing ? diffMinutes(start, containing.end) : 0;
}

export type SlotCheck =
  | { ok: true }
  | { ok: false; reason: 'dayoff' | 'outside_hours' | 'closed' | 'visit'; message: string; visit?: Visit };

/** Проверка, помещается ли запись целиком в рабочее время без пересечений */
export function checkSlot(
  start: string,
  durationMinutes: number,
  workingDay: WorkingDay,
  closedPeriods: readonly ClosedPeriod[],
  visits: readonly Visit[],
  excludeVisitId?: string,
): SlotCheck {
  const date = start.slice(0, 10);
  const end = addMinutes(start, durationMinutes);

  const closure = closedPeriods.find((c) => overlaps(start, end, c.start, c.end));
  if (closure) {
    const label = CLOSED_KIND_LABELS[closure.kind].toLowerCase();
    return {
      ok: false,
      reason: 'closed',
      message:
        closure.kind === 'break'
          ? `Пересекается с перерывом ${closure.start.slice(11, 16)}–${closure.end.slice(11, 16)}`
          : `На это время задан ${label}`,
    };
  }

  if (!workingDay.isWorking) {
    return { ok: false, reason: 'dayoff', message: 'Этот день отмечен как выходной' };
  }

  const workStart = combine(date, workingDay.start);
  const workEnd = combine(date, workingDay.end);
  if (start < workStart || end > workEnd) {
    return {
      ok: false,
      reason: 'outside_hours',
      message: `Выходит за рабочие часы (${workingDay.start}–${workingDay.end})`,
    };
  }

  const visitConflict = visits.find(
    (v) => v.id !== excludeVisitId && v.status === 'planned' && overlaps(start, end, v.start, visitEnd(v)),
  );
  if (visitConflict) {
    return {
      ok: false,
      reason: 'visit',
      message: `Пересекается с записью ${visitConflict.start.slice(11, 16)}–${visitEnd(visitConflict).slice(11, 16)}`,
      visit: visitConflict,
    };
  }

  return { ok: true };
}
