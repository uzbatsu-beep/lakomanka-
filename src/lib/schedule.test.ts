import { describe, expect, it } from 'vitest';
import type { ClosedPeriod, Visit, WorkingDay } from '../db';
import {
  availableMinutesFrom,
  buildDayTimeline,
  checkSlot,
  computeFreeWindows,
  isVisitAffected,
} from './schedule';

const workDay: WorkingDay = { weekday: 2, isWorking: true, start: '09:00', end: '18:00' };
const offDay: WorkingDay = { weekday: 5, isWorking: false, start: '09:00', end: '18:00' };

const mkVisit = (id: string, start: string, durationMinutes: number, status: Visit['status'] = 'planned'): Visit => ({
  id,
  clientId: 'c1',
  start,
  durationMinutes,
  status,
  services: [],
  minBasePrice: 1000,
  maxBasePrice: 1000,
  agreedMinPrice: 1000,
  agreedMaxPrice: 1000,
  adjustment: { kind: 'none' },
  createdAt: '',
  updatedAt: '',
});

const lunch: ClosedPeriod = {
  id: 'b1',
  kind: 'break',
  start: '2026-12-09T13:00',
  end: '2026-12-09T14:00',
};

const vacation: ClosedPeriod = {
  id: 'vac1',
  kind: 'vacation',
  start: '2026-12-10T00:00',
  end: '2026-12-13T00:00',
};

describe('schedule', () => {
  it('QA-01: работа 09:00–18:00, перерыв 13:00–14:00, визит 10:00–11:00 → три свободных окна', () => {
    const visits = [mkVisit('v1', '2026-12-09T10:00', 60)];
    const windows = computeFreeWindows('2026-12-09', workDay, [lunch], visits);
    expect(windows).toEqual([
      { start: '2026-12-09T09:00', end: '2026-12-09T10:00' },
      { start: '2026-12-09T11:00', end: '2026-12-09T13:00' },
      { start: '2026-12-09T14:00', end: '2026-12-09T18:00' },
    ]);
  });

  it('QA-07: в отпуск окон нет; соседние визиты вплотную в рабочий день разрешены', () => {
    expect(computeFreeWindows('2026-12-11', workDay, [vacation], [])).toEqual([]);
    expect(checkSlot('2026-12-11T10:00', 60, workDay, [vacation], []).ok).toBe(false);

    const v1 = mkVisit('v1', '2026-12-09T10:00', 60);
    expect(checkSlot('2026-12-09T11:00', 120, workDay, [lunch], [v1]).ok).toBe(true);
    expect(checkSlot('2026-12-09T11:00', 125, workDay, [lunch], [v1]).ok).toBe(false);
  });

  it('выходной день не даёт окон и отклоняет запись', () => {
    expect(computeFreeWindows('2026-12-12', offDay, [], [])).toEqual([]);
    const res = checkSlot('2026-12-12T10:00', 60, offDay, [], []);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('dayoff');
  });

  it('availableMinutesFrom показывает доступную длительность от выбранного времени', () => {
    const visits = [mkVisit('v1', '2026-12-09T11:30', 60)];
    expect(availableMinutesFrom('2026-12-09T10:00', workDay, [], visits)).toBe(90);
    expect(availableMinutesFrom('2026-12-09T11:45', workDay, [], visits)).toBe(0);
  });

  it('помечает затронутые визиты при добавлении отпуска или сокращении рабочего дня', () => {
    const v = mkVisit('v1', '2026-12-11T10:00', 60);
    expect(isVisitAffected(v, workDay, [vacation])).toBe(true);
    expect(isVisitAffected(v, { ...workDay, end: '10:30' }, [])).toBe(true);
    expect(isVisitAffected(v, workDay, [])).toBe(false);

    const timeline = buildDayTimeline('2026-12-11', workDay, [vacation], [v]);
    expect(timeline).toHaveLength(1);
    expect(timeline[0]?.kind).toBe('visit');
    if (timeline[0]?.kind === 'visit') expect(timeline[0].conflict).toBe(true);
  });
});
