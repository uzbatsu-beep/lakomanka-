import { describe, expect, it } from 'vitest';
import type { Client, Service, Visit } from '../db';
import { findRepeatCandidates, splitUpcomingVisits } from './reminders';

const mkClient = (id: string, name: string): Client => ({
  id,
  name,
  phone: '',
  phoneDigits: '',
  createdAt: '',
});

const mkService = (id: string, name: string, repeatDays?: number): Service => ({
  id,
  name,
  minPrice: 1500,
  maxPrice: 1500,
  minMinutes: 60,
  maxMinutes: 60,
  repeatDays,
  archived: false,
});

const mkVisit = (
  id: string,
  clientId: string,
  start: string,
  serviceIds: string[],
  status: Visit['status'] = 'planned',
): Visit => ({
  id,
  clientId,
  start,
  durationMinutes: 60,
  status,
  services: serviceIds.map((serviceId) => ({
    serviceId,
    name: serviceId,
    minPrice: 1500,
    maxPrice: 1500,
    minMinutes: 60,
    maxMinutes: 60,
  })),
  minBasePrice: 1500,
  maxBasePrice: 1500,
  agreedMinPrice: 1500,
  agreedMaxPrice: 1500,
  adjustment: { kind: 'none' },
  createdAt: '',
  updatedAt: '',
});

describe('reminders', () => {
  it('разделяет оставшиеся записи на сегодня и записи на завтра', () => {
    const visits = [
      mkVisit('v1', 'c1', '2026-12-09T09:00', ['s1']), // уже прошла
      mkVisit('v2', 'c2', '2026-12-09T14:00', ['s1']), // сегодня позже
      mkVisit('v3', 'c3', '2026-12-10T10:00', ['s1']), // завтра
      mkVisit('v4', 'c4', '2026-12-10T12:00', ['s1'], 'cancelled'), // отменённая
    ];
    const { todayVisits, tomorrowVisits } = splitUpcomingVisits(visits, '2026-12-09T11:00');
    expect(todayVisits.map((v) => v.id)).toEqual(['v2']);
    expect(tomorrowVisits.map((v) => v.id)).toEqual(['v3']);
  });

  it('находит клиентов на повторный визит с учётом индивидуального интервала услуги', () => {
    const clients = [mkClient('c1', 'Анна'), mkClient('c2', 'Ольга'), mkClient('c3', 'Мария')];
    const services = [
      mkService('manicure', 'Маникюр', 21),
      mkService('pedicure', 'Педикюр', 35),
    ];
    const visits = [
      // Анна: маникюр 25 дней назад → пора (просрочка 4 дня)
      mkVisit('v1', 'c1', '2026-11-14T10:00', ['manicure']),
      // Ольга: педикюр 25 дней назад, но интервал 35 дней → ещё рано
      mkVisit('v2', 'c2', '2026-11-14T12:00', ['pedicure']),
      // Мария: маникюр 30 дней назад, но уже записана на завтра → напоминать не нужно
      mkVisit('v3', 'c3', '2026-11-09T10:00', ['manicure']),
      mkVisit('v4', 'c3', '2026-12-10T10:00', ['manicure']),
    ];

    const candidates = findRepeatCandidates(clients, visits, services, '2026-12-09');
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.client.name).toBe('Анна');
    expect(candidates[0]?.daysSince).toBe(25);
    expect(candidates[0]?.repeatDays).toBe(21);
  });
});
