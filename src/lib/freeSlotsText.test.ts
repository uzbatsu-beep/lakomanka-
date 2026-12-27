import { describe, expect, it } from 'vitest';
import { formatFreeWindowsForDay, formatFreeWindowsForWeek } from './freeSlotsText';

describe('freeSlotsText', () => {
  it('формирует текст свободных окон на день с фильтром минимальной длительности', () => {
    const windows = [
      { start: '2026-12-09T09:00', end: '2026-12-09T09:30' }, // 30 мин
      { start: '2026-12-09T11:00', end: '2026-12-09T13:00' }, // 120 мин
      { start: '2026-12-09T14:00', end: '2026-12-09T15:00' }, // 60 мин
    ];

    const text60 = formatFreeWindowsForDay('2026-12-09', windows, 60);
    expect(text60).not.toContain('09:00–09:30');
    expect(text60).toContain('• 11:00–13:00');
    expect(text60).toContain('• 14:00–15:00');

    const text30 = formatFreeWindowsForDay('2026-12-09', windows, 30);
    expect(text30).toContain('• 09:00–09:30');
  });

  it('формирует текст свободных окон на неделю, пропуская полностью занятые и выходные дни', () => {
    const text = formatFreeWindowsForWeek(
      [
        { date: '2026-12-09', windows: [{ start: '2026-12-09T10:00', end: '2026-12-09T12:00' }] },
        { date: '2026-12-10', windows: [] },
        { date: '2026-12-11', windows: [{ start: '2026-12-11T14:00', end: '2026-12-11T18:00' }] },
      ],
      60,
    );
    expect(text).toContain('Свободные окна на неделю:');
    expect(text).toContain('10:00–12:00');
    expect(text).toContain('14:00–18:00');
    expect(text.split('\n')).toHaveLength(3);
  });
});
