import type { PriceAdjustment, Service, Visit, VisitService } from '../db';
import { addMinutes } from './time';

export const DEFAULT_REPEAT_DAYS = 21;

export interface ServiceDraft {
  name: string;
  minPrice: number;
  maxPrice: number;
  minMinutes: number;
  maxMinutes: number;
  repeatDays?: number;
}

/** Правило 1: цены ≥ 0, обе границы длительности > 0, минимум не превышает максимум */
export function validateService(s: ServiceDraft): string | null {
  if (!s.name.trim()) return 'Укажите название услуги';
  if (!Number.isInteger(s.minPrice) || s.minPrice < 0)
    return 'Минимальная цена должна быть целым числом не меньше 0';
  if (!Number.isInteger(s.maxPrice) || s.maxPrice < 0)
    return 'Максимальная цена должна быть целым числом не меньше 0';
  if (s.minPrice > s.maxPrice) return 'Минимальная цена не может быть больше максимальной';
  if (!Number.isInteger(s.minMinutes) || s.minMinutes <= 0)
    return 'Минимальная длительность должна быть больше 0';
  if (!Number.isInteger(s.maxMinutes) || s.maxMinutes <= 0)
    return 'Максимальная длительность должна быть больше 0';
  if (s.minMinutes > s.maxMinutes) return 'Минимум длительности не может быть больше максимума';
  if (s.repeatDays !== undefined && (!Number.isInteger(s.repeatDays) || s.repeatDays <= 0))
    return 'Интервал повтора должен быть целым числом дней больше 0';
  return null;
}

/** Снимок услуги на момент записи */
export function snapshot(s: Service): VisitService {
  return {
    serviceId: s.id,
    name: s.name,
    minPrice: s.minPrice,
    maxPrice: s.maxPrice,
    minMinutes: s.minMinutes,
    maxMinutes: s.maxMinutes,
  };
}

/** Правила 2 и 5: границы длительности и цен складываются */
export function summarize(services: readonly VisitService[]) {
  return services.reduce(
    (acc, s) => ({
      minMinutes: acc.minMinutes + s.minMinutes,
      maxMinutes: acc.maxMinutes + s.maxMinutes,
      minBasePrice: acc.minBasePrice + s.minPrice,
      maxBasePrice: acc.maxBasePrice + s.maxPrice,
    }),
    { minMinutes: 0, maxMinutes: 0, minBasePrice: 0, maxBasePrice: 0 },
  );
}

/** Правило 5: применяет скидку в рублях или индивидуальную итоговую цену */
export function applyPriceAdjustment(
  minBasePrice: number,
  maxBasePrice: number,
  adjustment: PriceAdjustment,
): { agreedMinPrice: number; agreedMaxPrice: number; error: string | null } {
  if (adjustment.kind === 'none') {
    return { agreedMinPrice: minBasePrice, agreedMaxPrice: maxBasePrice, error: null };
  }
  if (adjustment.kind === 'discount') {
    if (!Number.isInteger(adjustment.amount) || adjustment.amount < 0) {
      return {
        agreedMinPrice: minBasePrice,
        agreedMaxPrice: maxBasePrice,
        error: 'Скидка должна быть целым числом не меньше 0',
      };
    }
    if (adjustment.amount > maxBasePrice) {
      return {
        agreedMinPrice: minBasePrice,
        agreedMaxPrice: maxBasePrice,
        error: 'Скидка не может превышать базовую стоимость',
      };
    }
    return {
      agreedMinPrice: Math.max(0, minBasePrice - adjustment.amount),
      agreedMaxPrice: Math.max(0, maxBasePrice - adjustment.amount),
      error: null,
    };
  }
  if (!Number.isInteger(adjustment.total) || adjustment.total < 0) {
    return {
      agreedMinPrice: minBasePrice,
      agreedMaxPrice: maxBasePrice,
      error: 'Индивидуальная цена должна быть целым числом не меньше 0',
    };
  }
  return {
    agreedMinPrice: adjustment.total,
    agreedMaxPrice: adjustment.total,
    error: null,
  };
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
