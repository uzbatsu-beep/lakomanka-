import { afterEach, describe, expect, it } from 'vitest';
import { PlannerDb } from '../db';
import {
  DEFAULT_TEMPLATES,
  getTemplatesMap,
  renderTemplate,
  resetTemplate,
  saveTemplate,
} from './messages';

const db = new PlannerDb('lakomanka-messages-test');
afterEach(() => db.delete().then(() => db.open()));

describe('messages', () => {
  const visit = {
    start: '2026-12-09T14:00',
    services: [
      { serviceId: 's1', name: 'Маникюр', minPrice: 1500, maxPrice: 2000, minMinutes: 60, maxMinutes: 90 },
      { serviceId: 's2', name: 'Снятие', minPrice: 500, maxPrice: 500, minMinutes: 15, maxMinutes: 20 },
    ],
    agreedMinPrice: 2000,
    agreedMaxPrice: 2500,
  };

  it('подставляет имя, дату, время, услуги и диапазон цены', () => {
    const text = renderTemplate(DEFAULT_TEMPLATES.confirm, {
      client: { name: 'Анна' },
      visit,
    });
    expect(text).toContain('Здравствуйте, Анна!');
    expect(text).toContain('14:00');
    expect(text).toContain('Маникюр + Снятие');
    expect(text).toMatch(/2\s000 – 2\s500 ₽/);
  });

  it('аккуратно обрабатывает повторный визит без конкретного визита', () => {
    const text = renderTemplate(DEFAULT_TEMPLATES.repeat, {
      client: { name: 'Ольга' },
    });
    expect(text).toBe(
      'Здравствуйте, Ольга! Пора обновить маникюр. Подсказать свободные окна на ближайшие дни?',
    );
  });

  it('сохраняет и сбрасывает пользовательский шаблон в БД', async () => {
    await saveTemplate('reminder', 'Привет, {имя}! Жду в {время}', db);
    const map = await getTemplatesMap(db);
    expect(map.reminder).toBe('Привет, {имя}! Жду в {время}');
    expect(map.confirm).toBe(DEFAULT_TEMPLATES.confirm);

    await resetTemplate('reminder', db);
    const afterReset = await getTemplatesMap(db);
    expect(afterReset.reminder).toBe(DEFAULT_TEMPLATES.reminder);
  });
});
