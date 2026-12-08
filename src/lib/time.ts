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
