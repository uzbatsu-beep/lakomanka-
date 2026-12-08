import { afterEach, describe, expect, it } from 'vitest';
import { PlannerDb } from '../db';
import { snapshot } from '../lib/visit';
import {
  ConflictError,
  ValidationError,
  activeServices,
  addClient,
  addService,
  createVisit,
  searchClients,
  visitsOnDate,
} from './repo';

const db = new PlannerDb('lakomanka-repo-test');
afterEach(() => db.delete().then(() => db.open()));

describe('repo', () => {
  it('DEV-01: услуга, клиент и визит сохраняются и видны в календаре дня после переоткрытия', async () => {
    const service = await addService({ name: 'Маникюр', price: 1500, minMinutes: 60, maxMinutes: 90 }, db);
    const client = await addClient('Анна', '+7 (912) 345-67-89', db);
    await createVisit(
      { clientId: client.id, start: '2026-12-09T10:00', durationMinutes: 90, services: [snapshot(service)] },
      db,
    );

    db.close();
    const reopened = new PlannerDb('lakomanka-repo-test');
    const day = await visitsOnDate('2026-12-09', reopened);
    expect(day).toHaveLength(1);
    expect(day[0]).toMatchObject({ clientId: client.id, basePrice: 1500, agreedPrice: 1500 });
    expect(await visitsOnDate('2026-12-10', reopened)).toHaveLength(0);
    reopened.close();
    await db.open();
  });

  it('проверяет услугу по правилу 1 и скрывает архивные', async () => {
    await expect(addService({ name: 'X', price: 100, minMinutes: 90, maxMinutes: 60 }, db)).rejects.toThrow(
      ValidationError,
    );
    await addService({ name: 'Педикюр', price: 2000, minMinutes: 90, maxMinutes: 120 }, db);
    expect((await activeServices(db)).map((s) => s.name)).toEqual(['Педикюр']);
  });

  it('QA-03: находит клиента по части номера в любом формате', async () => {
    const anna = await addClient('Анна', '+7 912 345-67-89', db);
    await addClient('Ольга', '8 (900) 111-22-33', db);
    expect((await searchClients('345 67', 20, db)).map((c) => c.id)).toEqual([anna.id]);
    expect(await searchClients('', 20, db)).toHaveLength(2);
  });

  it('не сохраняет пересекающийся визит, но разрешает вплотную', async () => {
    const service = await addService({ name: 'Маникюр', price: 1500, minMinutes: 60, maxMinutes: 60 }, db);
    const client = await addClient('Анна', '', db);
    const base = { clientId: client.id, durationMinutes: 60, services: [snapshot(service)] };

    await createVisit({ ...base, start: '2026-12-09T10:00' }, db);
    await expect(createVisit({ ...base, start: '2026-12-09T10:30' }, db)).rejects.toThrow(ConflictError);
    await createVisit({ ...base, start: '2026-12-09T11:00' }, db);
    expect(await visitsOnDate('2026-12-09', db)).toHaveLength(2);
  });
});
