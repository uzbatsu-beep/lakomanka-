import type { TimeInterval } from './schedule';
import { diffMinutes, formatDateLong, formatDateShort, timePart } from './time';

/** Форматирует свободные окна одного дня в готовый текст для отправки клиенту */
export function formatFreeWindowsForDay(
  date: string,
  windows: readonly TimeInterval[],
  minMinutes = 60,
): string {
  const suitable = windows.filter((w) => diffMinutes(w.start, w.end) >= minMinutes);
  if (suitable.length === 0) return '';

  const lines = suitable.map((w) => `• ${timePart(w.start)}–${timePart(w.end)}`);
  return `Свободные окна (${formatDateLong(date)}):\n${lines.join('\n')}`;
}

/** Форматирует свободные окна недели в готовый текст для мессенджеров и соцсетей */
export function formatFreeWindowsForWeek(
  days: ReadonlyArray<{ date: string; windows: readonly TimeInterval[] }>,
  minMinutes = 60,
): string {
  const lines: string[] = [];
  for (const day of days) {
    const suitable = day.windows.filter((w) => diffMinutes(w.start, w.end) >= minMinutes);
    if (suitable.length === 0) continue;
    const slots = suitable.map((w) => `${timePart(w.start)}–${timePart(w.end)}`).join(', ');
    const label = formatDateShort(day.date);
    const capitalized = label.charAt(0).toUpperCase() + label.slice(1);
    lines.push(`• ${capitalized}: ${slots}`);
  }
  if (lines.length === 0) return '';
  return `Свободные окна на неделю:\n${lines.join('\n')}`;
}
