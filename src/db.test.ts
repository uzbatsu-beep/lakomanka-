import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { PlannerDb, newId } from './db';

describe('PlannerDb', () => {
  const db = new PlannerDb('lakomanka-test');
  afterEach(() => db.delete().then(() => db.open()));

  it('сохраняет визит со снимком услуг (с диапазоном цен) и находит его по дате', async () => {
    const clientId = newId();
    await db.clients.add({
      id: clientId,
      name: 'Анна',
      phone: '+7 912 345-67-89',
      phoneDigits: '79123456789',
      createdAt: '2026-12-08T10:00',
    });
    await db.visits.add({
      id: newId(),
      clientId,
      start: '2026-12-09T10:00',
      durationMinutes: 90,
      status: 'planned',
      services: [
        {
          serviceId: 's1',
          name: 'Маникюр',
          minPrice: 1500,
          maxPrice: 2000,
          minMinutes: 60,
          maxMinutes: 90,
        },
      ],
      minBasePrice: 1500,
      maxBasePrice: 2000,
      agreedMinPrice: 1500,
      agreedMaxPrice: 2000,
      adjustment: { kind: 'none' },
      createdAt: '2026-12-08T10:00',
      updatedAt: '2026-12-08T10:00',
    });

    const day = await db.visits.where('start').between('2026-12-09', '2026-12-10').toArray();
    expect(day).toHaveLength(1);
    expect(day[0]?.services[0]?.name).toBe('Маникюр');
    expect(day[0]?.agreedMinPrice).toBe(1500);
    expect(day[0]?.agreedMaxPrice).toBe(2000);
  });

  it('мигрирует v1 → v2: переносит фиксированную цену в диапазон minPrice..maxPrice', async () => {
    const migrationName = 'lakomanka-migration-test';
    await Dexie.delete(migrationName);

    const v1 = new Dexie(migrationName);
    v1.version(1).stores({
      clients: 'id, name, phoneDigits',
      services: 'id, name, archived',
      workingDays: 'weekday',
      closedPeriods: 'id, start, end',
      visits: 'id, start, clientId, status',
    });
    await v1.open();
    await v1.table('services').add({
      id: 's1',
      name: 'Маникюр',
      price: 1500,
      minMinutes: 60,
      maxMinutes: 90,
      archived: false,
    });
    await v1.table('visits').add({
      id: 'v1',
      clientId: 'c1',
      start: '2026-12-09T10:00',
      durationMinutes: 90,
      status: 'planned',
      services: [{ serviceId: 's1', name: 'Маникюр', price: 1500, minMinutes: 60, maxMinutes: 90 }],
      basePrice: 1500,
      agreedPrice: 1500,
      adjustment: { kind: 'none' },
      createdAt: '2026-12-08T10:00',
      updatedAt: '2026-12-08T10:00',
    });
    v1.close();

    const v2 = new PlannerDb(migrationName);
    await v2.open();
    const migratedService = await v2.services.get('s1');
    const migratedVisit = await v2.visits.get('v1');
    expect(migratedService).toMatchObject({ minPrice: 1500, maxPrice: 1500 });
    expect(migratedVisit).toMatchObject({
      minBasePrice: 1500,
      maxBasePrice: 1500,
      agreedMinPrice: 1500,
      agreedMaxPrice: 1500,
    });
    expect(migratedVisit?.services[0]).toMatchObject({ minPrice: 1500, maxPrice: 1500 });
    await v2.delete();
  });
});
