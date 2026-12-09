import { afterEach, describe, expect, it } from 'vitest';
import { PlannerDb } from '../db';
import { addClient, addClosedPeriod, addService, createVisit, saveWorkingDay } from '../data/repo';
import {
  daysSinceBackup,
  exportBackup,
  isBackupOverdue,
  parseBackup,
  restoreBackup,
} from './backup';
import { snapshot } from './visit';

const db = new PlannerDb('lakomanka-backup-test');
afterEach(() => db.delete().then(() => db.open()));

describe('backup', () => {
  it('QA-09: экспорт, очистка БД и восстановление возвращают услуги, клиентов, визиты и график', async () => {
    const service = await addService(
      { name: 'Маникюр', minPrice: 1500, maxPrice: 2000, minMinutes: 60, maxMinutes: 90 },
      db,
    );
    const client = await addClient('Анна', '+7 912 345-67-89', db);
    await saveWorkingDay({ weekday: 5, isWorking: true, start: '10:00', end: '16:00' }, db);
    await addClosedPeriod(
      { kind: 'break', start: '2026-12-09T13:00', end: '2026-12-09T14:00', note: 'Обед' },
      db,
    );
    await createVisit(
      {
        clientId: client.id,
        start: '2026-12-09T10:00',
        durationMinutes: 90,
        services: [snapshot(service)],
        adjustment: { kind: 'discount', amount: 200 },
      },
      db,
    );

    const payload = await exportBackup(db);
    const json = JSON.stringify(payload);

    // Имитируем полную очистку данных Chrome
    await db.delete();
    await db.open();
    expect(await db.visits.count()).toBe(0);
    expect(await db.services.count()).toBe(0);

    const parsed = parseBackup(json);
    const stats = await restoreBackup(parsed, db);
    expect(stats).toEqual({
      clients: 1,
      services: 1,
      workingDays: 1,
      closedPeriods: 1,
      visits: 1,
    });

    expect((await db.services.get(service.id))?.name).toBe('Маникюр');
    expect((await db.clients.get(client.id))?.phone).toBe('+7 912 345-67-89');
    expect((await db.workingDays.get(5))?.start).toBe('10:00');
    expect((await db.closedPeriods.toArray())[0]?.note).toBe('Обед');
    expect((await db.visits.toArray())[0]?.agreedMinPrice).toBe(1300);
  });

  it('отклоняет повреждённый или чужой JSON', () => {
    expect(() => parseBackup('not-json')).toThrow();
    expect(() => parseBackup(JSON.stringify({ app: 'other', schemaVersion: 2, data: {} }))).toThrow();
  });

  it('напоминает о копии, если есть данные и прошло ≥ 7 дней или копии не было', () => {
    const now = new Date('2026-12-16T12:00:00Z');
    expect(isBackupOverdue(null, false, now)).toBe(false);
    expect(isBackupOverdue(null, true, now)).toBe(true);
    expect(isBackupOverdue('2026-12-10T12:00:00Z', true, now)).toBe(false);
    expect(daysSinceBackup('2026-12-10T12:00:00Z', now)).toBe(6);
    expect(isBackupOverdue('2026-12-09T12:00:00Z', true, now)).toBe(true);
  });
});
