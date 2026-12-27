import { describe, expect, it } from 'vitest';
import { planCollectionMerge, stripUndefined } from './sync';

describe('stripUndefined', () => {
  it('удаляет поля со значением undefined, включая вложенные объекты и массивы', () => {
    const input = {
      id: '1',
      name: 'Анна',
      notes: undefined,
      nested: { a: 1, b: undefined },
      list: [{ x: 1, y: undefined }],
    };
    expect(stripUndefined(input)).toEqual({
      id: '1',
      name: 'Анна',
      nested: { a: 1 },
      list: [{ x: 1 }],
    });
  });

  it('DEV-16: сохраняет локальные офлайн-записи и выбирает более свежую версию по updatedAt при входе', () => {
    const local = [
      { id: 'v-local-only', updatedAt: '2026-12-10T10:00', note: undefined },
      { id: 'v-newer-local', updatedAt: '2026-12-10T15:00' },
      { id: 'v-older-local', updatedAt: '2026-12-10T09:00' },
    ];
    const remote = [
      { id: 'v-remote-only', updatedAt: '2026-12-10T08:00' },
      { id: 'v-newer-local', updatedAt: '2026-12-10T12:00' },
      { id: 'v-older-local', updatedAt: '2026-12-10T14:00' },
    ];

    const plan = planCollectionMerge('visits', local, remote);
    expect(plan.toPutLocally.map((r) => r.id)).toEqual(['v-remote-only', 'v-older-local']);
    expect(plan.toUploadToCloud).toEqual([
      { id: 'v-newer-local', updatedAt: '2026-12-10T15:00' },
      { id: 'v-local-only', updatedAt: '2026-12-10T10:00' },
    ]);
  });
});
