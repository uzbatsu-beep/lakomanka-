import Dexie, { type EntityTable } from 'dexie';

/**
 * Схема данных первой версии (см. docs/Nail_Planner_Start.md, раздел 4).
 * Суммы — целые рубли. Дата и время — локальные строки без часового пояса:
 * дата 'YYYY-MM-DD', время 'HH:mm', начало визита 'YYYY-MM-DDTHH:mm'.
 */

export interface Client {
  id: string;
  name: string;
  phone: string;
  /** Только цифры телефона — для поиска независимо от пробелов, скобок и дефисов */
  phoneDigits: string;
  /** Пожелания и особенности клиента (аллергии, форма, предпочтения) */
  notes?: string;
  createdAt: string;
}

export interface Service {
  id: string;
  name: string;
  minPrice: number;
  maxPrice: number;
  minMinutes: number;
  maxMinutes: number;
  /** Через сколько дней напоминать о повторном визите (по умолчанию 21) */
  repeatDays?: number;
  archived: boolean;
}

/** Рабочие часы по дням недели: 0 — понедельник … 6 — воскресенье */
export interface WorkingDay {
  weekday: number;
  isWorking: boolean;
  start: string;
  end: string;
}

export type ClosedKind = 'break' | 'dayoff' | 'vacation';

/** Закрытый интервал или целые даты (перерыв, выходной, отпуск) */
export interface ClosedPeriod {
  id: string;
  kind: ClosedKind;
  /** 'YYYY-MM-DDTHH:mm' включительно */
  start: string;
  /** 'YYYY-MM-DDTHH:mm' не включительно */
  end: string;
  note?: string;
}

/** Снимок услуги на момент записи — правка каталога его не меняет */
export interface VisitService {
  serviceId: string;
  name: string;
  minPrice: number;
  maxPrice: number;
  minMinutes: number;
  maxMinutes: number;
}

export type VisitStatus = 'planned' | 'cancelled';
export type PriceAdjustment =
  | { kind: 'none' }
  | { kind: 'discount'; amount: number }
  | { kind: 'custom'; total: number };

export interface Visit {
  id: string;
  clientId: string;
  start: string;
  durationMinutes: number;
  status: VisitStatus;
  services: VisitService[];
  minBasePrice: number;
  maxBasePrice: number;
  agreedMinPrice: number;
  agreedMaxPrice: number;
  adjustment: PriceAdjustment;
  /** Фактически полученная сумма в рублях (если не задана — оплата ещё не отмечена) */
  paidAmount?: number;
  /** Момент отметки оплаты ('YYYY-MM-DDTHH:mm') */
  paidAt?: string;
  /** Необязательный комментарий к конкретному визиту */
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export type TemplateKind = 'confirm' | 'reminder' | 'reschedule' | 'cancel' | 'repeat';

export interface MessageTemplate {
  kind: TemplateKind;
  text: string;
}

export interface Material {
  id: string;
  name: string;
  /** Единица измерения: 'шт.', 'фл.', 'уп.', 'мл' и т.п. */
  unit: string;
  /** Текущий остаток (целое число >= 0) */
  quantity: number;
  /** Порог предупреждения: если quantity <= minQuantity, материал заканчивается */
  minQuantity: number;
  archived: boolean;
  updatedAt: string;
}

export interface Expense {
  id: string;
  /** Дата расхода 'YYYY-MM-DD' */
  date: string;
  title: string;
  /** Сумма расхода в целых рублях (> 0) */
  amount: number;
  /** Необязательная привязка к расходному материалу */
  materialId?: string;
  /** На сколько единиц пополнен остаток материала при этой закупке */
  quantityAdded?: number;
  note?: string;
  createdAt: string;
}

export interface MasterNote {
  id: string;
  title: string;
  content: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export class PlannerDb extends Dexie {
  clients!: EntityTable<Client, 'id'>;
  services!: EntityTable<Service, 'id'>;
  workingDays!: EntityTable<WorkingDay, 'weekday'>;
  closedPeriods!: EntityTable<ClosedPeriod, 'id'>;
  visits!: EntityTable<Visit, 'id'>;
  messageTemplates!: EntityTable<MessageTemplate, 'kind'>;
  materials!: EntityTable<Material, 'id'>;
  expenses!: EntityTable<Expense, 'id'>;
  notes!: EntityTable<MasterNote, 'id'>;

  constructor(name = 'lakomanka') {
    super(name);
    // Меняя схему, добавляйте новую версию: this.version(2).stores({...}).upgrade(...)
    this.version(1).stores({
      clients: 'id, name, phoneDigits',
      services: 'id, name, archived',
      workingDays: 'weekday',
      closedPeriods: 'id, start, end',
      visits: 'id, start, clientId, status',
    });
    // v2: диапазон цен у услуг и визитов (minPrice..maxPrice)
    this.version(2)
      .stores({
        clients: 'id, name, phoneDigits',
        services: 'id, name, archived',
        workingDays: 'weekday',
        closedPeriods: 'id, start, end',
        visits: 'id, start, clientId, status',
      })
      .upgrade(async (tx) => {
        await tx
          .table('services')
          .toCollection()
          .modify((s: Record<string, unknown>) => {
            if (typeof s.price === 'number') {
              s.minPrice = s.price;
              s.maxPrice = s.price;
              delete s.price;
            }
          });
        await tx
          .table('visits')
          .toCollection()
          .modify((v: Record<string, unknown>) => {
            if (Array.isArray(v.services)) {
              for (const item of v.services as Record<string, unknown>[]) {
                if (typeof item.price === 'number') {
                  item.minPrice = item.price;
                  item.maxPrice = item.price;
                  delete item.price;
                }
              }
            }
            if (typeof v.basePrice === 'number') {
              v.minBasePrice = v.basePrice;
              v.maxBasePrice = v.basePrice;
              delete v.basePrice;
            }
            if (typeof v.agreedPrice === 'number') {
              v.agreedMinPrice = v.agreedPrice;
              v.agreedMaxPrice = v.agreedPrice;
              delete v.agreedPrice;
            }
          });
      });
    // v3: пожелания клиента (notes) и интервал повтора у услуги (repeatDays)
    this.version(3).stores({
      clients: 'id, name, phoneDigits',
      services: 'id, name, archived',
      workingDays: 'weekday',
      closedPeriods: 'id, start, end',
      visits: 'id, start, clientId, status',
    });
    // v4: пользовательские шаблоны сообщений клиентам
    this.version(4).stores({
      clients: 'id, name, phoneDigits',
      services: 'id, name, archived',
      workingDays: 'weekday',
      closedPeriods: 'id, start, end',
      visits: 'id, start, clientId, status',
      messageTemplates: 'kind',
    });
    // v5: фиксация фактической оплаты в визите (paidAmount, paidAt)
    this.version(5).stores({
      clients: 'id, name, phoneDigits',
      services: 'id, name, archived',
      workingDays: 'weekday',
      closedPeriods: 'id, start, end',
      visits: 'id, start, clientId, status',
      messageTemplates: 'kind',
    });
    // v6: расходные материалы (остатки и пороги) и журнал расходов
    this.version(6).stores({
      clients: 'id, name, phoneDigits',
      services: 'id, name, archived',
      workingDays: 'weekday',
      closedPeriods: 'id, start, end',
      visits: 'id, start, clientId, status',
      messageTemplates: 'kind',
      materials: 'id, name, archived',
      expenses: 'id, date, materialId',
    });
    // v7: личные заметки и инструкции мастера
    this.version(7).stores({
      clients: 'id, name, phoneDigits',
      services: 'id, name, archived',
      workingDays: 'weekday',
      closedPeriods: 'id, start, end',
      visits: 'id, start, clientId, status',
      messageTemplates: 'kind',
      materials: 'id, name, archived',
      expenses: 'id, date, materialId',
      notes: 'id, updatedAt',
    });
    // v8: необязательная заметка к конкретному визиту (visit.note)
    this.version(8).stores({
      clients: 'id, name, phoneDigits',
      services: 'id, name, archived',
      workingDays: 'weekday',
      closedPeriods: 'id, start, end',
      visits: 'id, start, clientId, status',
      messageTemplates: 'kind',
      materials: 'id, name, archived',
      expenses: 'id, date, materialId',
      notes: 'id, updatedAt',
    });
  }
}

export const db = new PlannerDb();

export const newId = (): string => crypto.randomUUID();
