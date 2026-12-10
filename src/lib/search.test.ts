import { describe, expect, it } from 'vitest';
import type { SearchDataset } from './search';
import { searchAllData } from './search';

const dataset: SearchDataset = {
  clients: [
    {
      id: 'c1',
      name: 'Анна Петрова',
      phone: '+7 (912) 345-67-89',
      phoneDigits: '79123456789',
      notes: 'Аллергия на базу Luxio, любит миндаль',
      createdAt: '2026-12-01T10:00',
    },
  ],
  visits: [
    {
      id: 'v1',
      clientId: 'c1',
      start: '2026-12-15T14:00',
      durationMinutes: 90,
      status: 'planned',
      services: [
        { serviceId: 's1', name: 'Японский маникюр', minPrice: 1800, maxPrice: 1800, minMinutes: 60, maxMinutes: 60 },
      ],
      minBasePrice: 1800,
      maxBasePrice: 1800,
      agreedMinPrice: 1800,
      agreedMaxPrice: 1800,
      adjustment: { kind: 'none' },
      createdAt: '2026-12-10T10:00',
      updatedAt: '2026-12-10T10:00',
    },
  ],
  notes: [
    {
      id: 'n1',
      title: 'Регламент сухожара',
      content: 'Крафт-пакеты держать 60 мин при 180 градусах',
      pinned: true,
      createdAt: '2026-12-01T10:00',
      updatedAt: '2026-12-01T10:00',
    },
  ],
  services: [
    {
      id: 's1',
      name: 'Японский маникюр',
      minPrice: 1800,
      maxPrice: 1800,
      minMinutes: 60,
      maxMinutes: 60,
      archived: false,
    },
  ],
  materials: [
    {
      id: 'm1',
      name: 'Крафт-пакеты 100×200',
      unit: 'уп.',
      quantity: 2,
      minQuantity: 1,
      archived: false,
      updatedAt: '2026-12-01T10:00',
    },
  ],
  expenses: [
    {
      id: 'e1',
      date: '2026-12-05',
      title: 'Заказ фрез КМИЗ',
      amount: 1200,
      note: 'Wildberries',
      createdAt: '2026-12-05T12:00',
    },
  ],
};

describe('searchAllData', () => {
  it('возвращает пустой ответ на пустой запрос', () => {
    expect(searchAllData('   ', dataset).totalCount).toBe(0);
  });

  it('находит клиента по тексту из его пожеланий и по части номера', () => {
    expect(searchAllData('luxio', dataset).clients.map((c) => c.id)).toEqual(['c1']);
    const byPhone = searchAllData('345-67', dataset);
    expect(byPhone.clients).toHaveLength(1);
    expect(byPhone.visits).toHaveLength(1);
  });

  it('одновременно находит заметку и материал по общему слову', () => {
    const res = searchAllData('крафт', dataset);
    expect(res.notes.map((n) => n.id)).toEqual(['n1']);
    expect(res.materials.map((m) => m.id)).toEqual(['m1']);
  });

  it('находит визит и услугу по названию процедуры, а расход — по комментарию', () => {
    const res1 = searchAllData('японский', dataset);
    expect(res1.services).toHaveLength(1);
    expect(res1.visits).toHaveLength(1);

    const res2 = searchAllData('wildberries', dataset);
    expect(res2.expenses.map((e) => e.id)).toEqual(['e1']);
  });
});
