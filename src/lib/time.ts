/**
 * Работа с локальными датами и временем в виде строк.
 * Дата — 'YYYY-MM-DD', время — 'HH:mm', момент — 'YYYY-MM-DDTHH:mm'.
 * Такие строки корректно сравниваются и сортируются как обычный текст.
 */

const pad = (n: number): string => String(n).padStart(2, '0');

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toDateTimeKey(d: Date): string {
  return `${toDateKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseDateTime(key: string): Date {
  const [date = '', time = '00:00'] = key.split('T');
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  const [h = 0, mi = 0] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi);
}

export function combine(date: string, time: string): string {
  return `${date}T${time}`;
}

export function datePart(key: string): string {
  return key.slice(0, 10);
}

export function timePart(key: string): string {
  return key.slice(11, 16);
}

export function addMinutes(key: string, minutes: number): string {
  const d = parseDateTime(key);
  d.setMinutes(d.getMinutes() + minutes);
  return toDateTimeKey(d);
}

export function addDays(date: string, days: number): string {
  const d = parseDateTime(`${date}T12:00`);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

export function today(): string {
  return toDateKey(new Date());
}

/** День недели: 0 — понедельник … 6 — воскресенье */
export function weekdayOf(date: string): number {
  const jsDay = parseDateTime(`${date}T12:00`).getDay();
  return (jsDay + 6) % 7;
}

/** 7 дат недели (Пн–Вс), содержащей указанную дату */
export function weekDatesOf(date: string): string[] {
  const monday = addDays(date, -weekdayOf(date));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Разница в минутах между двумя моментами 'YYYY-MM-DDTHH:mm' */
export function diffMinutes(start: string, end: string): number {
  return Math.round((parseDateTime(end).getTime() - parseDateTime(start).getTime()) / 60_000);
}

/** «Пн, 9 дек» */
export function formatDateShort(date: string): string {
  return parseDateTime(`${date}T12:00`).toLocaleDateString('ru-RU', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/** «45 мин», «1 ч», «1 ч 50 мин» */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} мин`;
  return m === 0 ? `${h} ч` : `${h} ч ${m} мин`;
}

/** «75–110 мин» или «90 мин», если границы совпадают */
export function formatRange(min: number, max: number): string {
  return min === max ? formatDuration(min) : `${formatDuration(min)} – ${formatDuration(max)}`;
}

export function formatDateLong(date: string): string {
  return parseDateTime(`${date}T12:00`).toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

export function formatMoney(rub: number): string {
  return `${rub.toLocaleString('ru-RU')} ₽`;
}

/** «1 500 – 2 000 ₽» или «1 500 ₽», если границы совпадают */
export function formatMoneyRange(min: number, max: number): string {
  return min === max
    ? formatMoney(min)
    : `${min.toLocaleString('ru-RU')} – ${max.toLocaleString('ru-RU')} ₽`;
}

/** Ключ месяца 'YYYY-MM' из даты или момента времени */
export function monthPart(key: string): string {
  return key.slice(0, 7);
}

/** Сдвигает месяц 'YYYY-MM' на delta месяцев */
export function addMonths(month: string, delta: number): string {
  const [y = 0, m = 1] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** «Декабрь 2026» */
export function formatMonthLong(month: string): string {
  const [y = 0, m = 1] = month.split('-').map(Number);
  const raw = new Date(y, m - 1, 1).toLocaleDateString('ru-RU', {
    month: 'long',
    year: 'numeric',
  });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}
