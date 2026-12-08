import { afterEach, describe, expect, it } from 'vitest';
import { PlannerDb, newId } from './db';

describe('PlannerDb', () => {
  const db = new PlannerDb('lakomanka-test');
  afterEach(() => db.delete().then(() => db.open()));

  it('сохраняет визит со снимком услуг и находит его по дате', async () => {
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
      services: [{ serviceId: 's1', name: 'Маникюр', price: 1500, minMinutes: 60, maxMinutes: 90 }],
      basePrice: 1500,
      agreedPrice: 1500,
      adjustment: { kind: 'none' },
      createdAt: '2026-12-08T10:00',
      updatedAt: '2026-12-08T10:00',
    });

    const day = await db.visits.where('start').between('2026-12-09', '2026-12-10').toArray();
    expect(day).toHaveLength(1);
    expect(day[0]?.services[0]?.name).toBe('Маникюр');
  });
});
