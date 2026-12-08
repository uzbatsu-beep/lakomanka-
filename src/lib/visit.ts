import type { Service, Visit, VisitService } from '../db';
import { addMinutes } from './time';

export interface ServiceDraft {
  name: string;
  price: number;
  minMinutes: number;
  maxMinutes: number;
}

/** Правило 1: цена ≥ 0, обе границы положительные, минимум не превышает максимум */
export function validateService(s: ServiceDraft): string | null {
  if (!s.name.trim()) return 'Укажите название услуги';
  if (!Number.isInteger(s.price) || s.price < 0) return 'Цена должна быть целым числом не меньше 0';
  if (!Number.isInteger(s.minMinutes) || s.minMinutes <= 0)
    return 'Минимальная длительность должна быть больше 0';
  if (!Number.isInteger(s.maxMinutes) || s.maxMinutes <= 0)
    return 'Максимальная длительность должна быть больше 0';
  if (s.minMinutes > s.maxMinutes) return 'Минимум не может быть больше максимума';
  return null;
}

/** Снимок услуги на момент записи */
export function snapshot(s: Service): VisitService {
  return {
    serviceId: s.id,
    name: s.name,
    price: s.price,
    minMinutes: s.minMinutes,
    maxMinutes: s.maxMinutes,
  };
}

/** Правила 2 и 5: границы длительности и цены складываются */
export function summarize(services: readonly VisitService[]) {
  return services.reduce(
    (acc, s) => ({
      minMinutes: acc.minMinutes + s.minMinutes,
      maxMinutes: acc.maxMinutes + s.maxMinutes,
      basePrice: acc.basePrice + s.price,
    }),
    { minMinutes: 0, maxMinutes: 0, basePrice: 0 },
  );
}

export function visitEnd(v: Pick<Visit, 'start' | 'durationMinutes'>): string {
  return addMinutes(v.start, v.durationMinutes);
}

/** Правило 4: интервалы [start, end) пересекаются; визиты вплотную допустимы */
export function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** Первый действующий визит, с которым пересекается интервал (кроме исключённого) */
export function findConflict(
  start: string,
  durationMinutes: number,
  visits: readonly Visit[],
  excludeId?: string,
): Visit | undefined {
  const end = addMinutes(start, durationMinutes);
  return visits.find(
    (v) =>
      v.id !== excludeId && v.status === 'planned' && overlaps(start, end, v.start, visitEnd(v)),
  );
}
