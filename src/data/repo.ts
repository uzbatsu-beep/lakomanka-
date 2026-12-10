import {
  db as defaultDb,
  newId,
  type Client,
  type ClosedKind,
  type ClosedPeriod,
  type PlannerDb,
  type PriceAdjustment,
  type Service,
  type Visit,
  type VisitService,
  type WorkingDay,
} from '../db';
import { matchesClient, phoneDigits } from '../lib/phone';
import {
  checkSlot,
  defaultWorkingDays,
  isVisitAffected,
  workingDayFor,
} from '../lib/schedule';
import { addDays, combine, datePart, toDateTimeKey } from '../lib/time';
import { applyPriceAdjustment, summarize, validateService, type ServiceDraft } from '../lib/visit';

export class ValidationError extends Error {}

export class ConflictError extends Error {
  constructor(readonly conflict: Visit) {
    super('Время пересекается с другой записью');
  }
}

const now = () => toDateTimeKey(new Date());

// ---------- Услуги ----------

export async function addService(draft: ServiceDraft, db: PlannerDb = defaultDb): Promise<Service> {
  const error = validateService(draft);
  if (error) throw new ValidationError(error);
  const service: Service = { id: newId(), ...draft, name: draft.name.trim(), archived: false };
  await db.services.add(service);
  return service;
}

export function activeServices(db: PlannerDb = defaultDb): Promise<Service[]> {
  return db.services
    .filter((s) => !s.archived)
    .toArray()
    .then((list) => list.sort((a, b) => a.name.localeCompare(b.name, 'ru')));
}

export async function archiveService(id: string, db: PlannerDb = defaultDb): Promise<void> {
  await db.services.update(id, { archived: true });
}

/** Правило 6: правка каталога не меняет уже оформленные визиты */
export async function updateService(
  id: string,
  draft: ServiceDraft,
  db: PlannerDb = defaultDb,
): Promise<Service> {
  const error = validateService(draft);
  if (error) throw new ValidationError(error);
  const existing = await db.services.get(id);
  if (!existing) throw new ValidationError('Услуга не найдена');
  const updated: Service = { ...existing, ...draft, name: draft.name.trim() };
  await db.services.put(updated);
  return updated;
}

// ---------- Клиенты ----------

export async function addClient(
  name: string,
  phone: string,
  dbOrNotes: PlannerDb | string | undefined = defaultDb,
  maybeDb: PlannerDb = defaultDb,
): Promise<Client> {
  const isNotes = typeof dbOrNotes === 'string' || dbOrNotes === undefined;
  const notes = isNotes ? dbOrNotes?.trim() || undefined : undefined;
  const db = isNotes ? maybeDb : dbOrNotes;

  if (!name.trim()) throw new ValidationError('Укажите имя клиента');
  const client: Client = {
    id: newId(),
    name: name.trim(),
    phone: phone.trim(),
    phoneDigits: phoneDigits(phone),
    notes,
    createdAt: now(),
  };
  await db.clients.add(client);
  return client;
}

export async function updateClient(
  id: string,
  patch: { name: string; phone: string; notes?: string },
  db: PlannerDb = defaultDb,
): Promise<Client> {
  if (!patch.name.trim()) throw new ValidationError('Укажите имя клиента');
  const existing = await db.clients.get(id);
  if (!existing) throw new ValidationError('Клиент не найден');
  const updated: Client = {
    ...existing,
    name: patch.name.trim(),
    phone: patch.phone.trim(),
    phoneDigits: phoneDigits(patch.phone),
    notes: patch.notes?.trim() || undefined,
  };
  await db.clients.put(updated);
  return updated;
}

export async function allClients(db: PlannerDb = defaultDb): Promise<Client[]> {
  const all = await db.clients.toArray();
  return all.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

export async function searchClients(query: string, limit = 20, db: PlannerDb = defaultDb): Promise<Client[]> {
  const all = await db.clients.toArray();
  return all
    .filter((c) => matchesClient(c, query))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
    .slice(0, limit);
}

/** История посещений клиента: от новых к старым */
export async function visitsByClient(clientId: string, db: PlannerDb = defaultDb): Promise<Visit[]> {
  const list = await db.visits.where('clientId').equals(clientId).sortBy('start');
  return list.reverse();
}

// ---------- Рабочий график и закрытые интервалы ----------

export async function getWorkingDays(db: PlannerDb = defaultDb): Promise<WorkingDay[]> {
  const stored = await db.workingDays.toArray();
  const byDay = new Map(stored.map((d) => [d.weekday, d]));
  return defaultWorkingDays().map((def) => byDay.get(def.weekday) ?? def);
}

export async function saveWorkingDay(day: WorkingDay, db: PlannerDb = defaultDb): Promise<void> {
  if (day.isWorking && day.start >= day.end) {
    throw new ValidationError('Начало рабочего дня должно быть раньше окончания');
  }
  await db.workingDays.put(day);
}

export interface ClosedPeriodDraft {
  kind: ClosedKind;
  start: string;
  end: string;
  note?: string;
}

export async function addClosedPeriod(
  draft: ClosedPeriodDraft,
  db: PlannerDb = defaultDb,
): Promise<ClosedPeriod> {
  if (!draft.start || !draft.end || draft.start >= draft.end) {
    throw new ValidationError('Начало интервала должно быть раньше окончания');
  }
  const period: ClosedPeriod = {
    id: newId(),
    kind: draft.kind,
    start: draft.start,
    end: draft.end,
    note: draft.note?.trim() || undefined,
  };
  await db.closedPeriods.add(period);
  return period;
}

export async function deleteClosedPeriod(id: string, db: PlannerDb = defaultDb): Promise<void> {
  await db.closedPeriods.delete(id);
}

export function allClosedPeriods(db: PlannerDb = defaultDb): Promise<ClosedPeriod[]> {
  return db.closedPeriods.orderBy('start').toArray();
}

export function closedPeriodsInRange(
  startDate: string,
  endDateExclusive: string,
  db: PlannerDb = defaultDb,
): Promise<ClosedPeriod[]> {
  const rangeStart = combine(startDate, '00:00');
  const rangeEnd = combine(endDateExclusive, '00:00');
  return db.closedPeriods
    .where('start')
    .below(rangeEnd)
    .filter((c) => c.end > rangeStart)
    .sortBy('start');
}

export function closedPeriodsOnDate(date: string, db: PlannerDb = defaultDb): Promise<ClosedPeriod[]> {
  return closedPeriodsInRange(date, addDays(date, 1), db);
}

/** Все запланированные визиты с указанной даты, которые перестали попадать в рабочее время */
export async function findAffectedVisits(fromDate: string, db: PlannerDb = defaultDb): Promise<Visit[]> {
  const [workingDays, closed, upcoming] = await Promise.all([
    getWorkingDays(db),
    db.closedPeriods.where('end').above(combine(fromDate, '00:00')).toArray(),
    db.visits.where('start').aboveOrEqual(fromDate).filter((v) => v.status === 'planned').sortBy('start'),
  ]);
  return upcoming.filter((v) => isVisitAffected(v, workingDayFor(datePart(v.start), workingDays), closed));
}

// ---------- Визиты ----------

export function visitsInRange(
  startDate: string,
  endDateExclusive: string,
  db: PlannerDb = defaultDb,
): Promise<Visit[]> {
  return db.visits.where('start').between(startDate, endDateExclusive).sortBy('start');
}

export function visitsOnDate(date: string, db: PlannerDb = defaultDb): Promise<Visit[]> {
  return visitsInRange(date, addDays(date, 1), db);
}

export interface NewVisit {
  clientId: string;
  start: string;
  durationMinutes: number;
  services: VisitService[];
  adjustment?: PriceAdjustment;
}

export async function createVisit(input: NewVisit, db: PlannerDb = defaultDb): Promise<Visit> {
  if (input.services.length === 0) throw new ValidationError('Выберите хотя бы одну услугу');
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes <= 0)
    throw new ValidationError('Длительность должна быть больше 0');

  const { minBasePrice, maxBasePrice } = summarize(input.services);
  const adjustment: PriceAdjustment = input.adjustment ?? { kind: 'none' };
  const priced = applyPriceAdjustment(minBasePrice, maxBasePrice, adjustment);
  if (priced.error) throw new ValidationError(priced.error);

  const timestamp = now();
  const visit: Visit = {
    id: newId(),
    clientId: input.clientId,
    start: input.start,
    durationMinutes: input.durationMinutes,
    status: 'planned',
    services: input.services,
    minBasePrice,
    maxBasePrice,
    agreedMinPrice: priced.agreedMinPrice,
    agreedMaxPrice: priced.agreedMaxPrice,
    adjustment,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  await db.transaction('rw', [db.visits, db.clients, db.workingDays, db.closedPeriods], async () => {
    if (!(await db.clients.get(input.clientId))) throw new ValidationError('Клиент не найден');
    const date = datePart(input.start);
    const [workingDays, closed, sameDay] = await Promise.all([
      getWorkingDays(db),
      closedPeriodsOnDate(date, db),
      visitsOnDate(date, db),
    ]);
    const check = checkSlot(
      input.start,
      input.durationMinutes,
      workingDayFor(date, workingDays),
      closed,
      sameDay,
    );
    if (!check.ok) {
      if (check.reason === 'visit' && check.visit) throw new ConflictError(check.visit);
      throw new ValidationError(check.message);
    }
    await db.visits.add(visit);
  });
  return visit;
}

/** Правило 4: перенос/правка визита. Проверка исключает исходный визит; при ошибке исходный не меняется */
export async function updateVisit(
  id: string,
  input: NewVisit,
  db: PlannerDb = defaultDb,
): Promise<Visit> {
  if (input.services.length === 0) throw new ValidationError('Выберите хотя бы одну услугу');
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes <= 0)
    throw new ValidationError('Длительность должна быть больше 0');

  const { minBasePrice, maxBasePrice } = summarize(input.services);
  const adjustment: PriceAdjustment = input.adjustment ?? { kind: 'none' };
  const priced = applyPriceAdjustment(minBasePrice, maxBasePrice, adjustment);
  if (priced.error) throw new ValidationError(priced.error);

  let updated!: Visit;
  await db.transaction('rw', [db.visits, db.clients, db.workingDays, db.closedPeriods], async () => {
    const existing = await db.visits.get(id);
    if (!existing) throw new ValidationError('Запись не найдена');
    if (existing.status === 'cancelled') throw new ValidationError('Отменённую запись нельзя изменить');
    if (!(await db.clients.get(input.clientId))) throw new ValidationError('Клиент не найден');

    const date = datePart(input.start);
    const [workingDays, closed, sameDay] = await Promise.all([
      getWorkingDays(db),
      closedPeriodsOnDate(date, db),
      visitsOnDate(date, db),
    ]);
    const check = checkSlot(
      input.start,
      input.durationMinutes,
      workingDayFor(date, workingDays),
      closed,
      sameDay,
      id,
    );
    if (!check.ok) {
      if (check.reason === 'visit' && check.visit) throw new ConflictError(check.visit);
      throw new ValidationError(check.message);
    }

    updated = {
      ...existing,
      clientId: input.clientId,
      start: input.start,
      durationMinutes: input.durationMinutes,
      services: input.services,
      minBasePrice,
      maxBasePrice,
      agreedMinPrice: priced.agreedMinPrice,
      agreedMaxPrice: priced.agreedMaxPrice,
      adjustment,
      updatedAt: now(),
    };
    await db.visits.put(updated);
  });
  return updated;
}

/** Отмена записи: время освобождается, запись сохраняет статус 'cancelled', отметка оплаты сбрасывается */
export async function cancelVisit(id: string, db: PlannerDb = defaultDb): Promise<Visit> {
  const existing = await db.visits.get(id);
  if (!existing) throw new ValidationError('Запись не найдена');
  const { paidAmount: _a, paidAt: _t, ...rest } = existing;
  const updated: Visit = { ...rest, status: 'cancelled', updatedAt: now() };
  await db.visits.put(updated);
  return updated;
}

/** Фиксация фактически полученной оплаты за визит */
export async function recordVisitPayment(
  id: string,
  amount: number,
  db: PlannerDb = defaultDb,
): Promise<Visit> {
  if (!Number.isInteger(amount) || amount < 0 || amount > 10_000_000) {
    throw new ValidationError('Сумма оплаты должна быть целым числом от 0 ₽');
  }
  const existing = await db.visits.get(id);
  if (!existing) throw new ValidationError('Запись не найдена');
  if (existing.status === 'cancelled') {
    throw new ValidationError('Нельзя отметить оплату для отменённой записи');
  }
  const timestamp = now();
  const updated: Visit = {
    ...existing,
    paidAmount: amount,
    paidAt: timestamp,
    updatedAt: timestamp,
  };
  await db.visits.put(updated);
  return updated;
}

/** Сброс отметки оплаты визита */
export async function clearVisitPayment(id: string, db: PlannerDb = defaultDb): Promise<Visit> {
  const existing = await db.visits.get(id);
  if (!existing) throw new ValidationError('Запись не найдена');
  const { paidAmount: _a, paidAt: _t, ...rest } = existing;
  const updated: Visit = { ...rest, updatedAt: now() };
  await db.visits.put(updated);
  return updated;
}
