import { describe, expect, it } from 'vitest';
import { stripUndefined } from './sync';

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
});
