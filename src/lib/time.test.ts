import { describe, expect, it } from 'vitest';
import { addDays, addMinutes, formatDuration, formatMoneyRange, formatRange } from './time';

describe('time', () => {
  it('прибавляет минуты с переходом через час и полночь', () => {
    expect(addMinutes('2026-12-09T10:00', 110)).toBe('2026-12-09T11:50');
    expect(addMinutes('2026-12-31T23:30', 45)).toBe('2027-01-01T00:15');
  });

  it('прибавляет дни через границу месяца', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('форматирует длительность и цену', () => {
    expect(formatDuration(45)).toBe('45 мин');
    expect(formatDuration(60)).toBe('1 ч');
    expect(formatDuration(110)).toBe('1 ч 50 мин');
    expect(formatRange(90, 90)).toBe('1 ч 30 мин');
    expect(formatMoneyRange(1500, 1500)).toMatch(/^1\s500 ₽$/);
    expect(formatMoneyRange(1500, 2000)).toMatch(/^1\s500 – 2\s000 ₽$/);
  });
});
