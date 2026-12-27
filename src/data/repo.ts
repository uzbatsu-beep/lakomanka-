import {
  db as defaultDb,
  newId,
  type Client,
  type ClosedKind,
  type ClosedPeriod,
  type Expense,
  type MasterNote,
  type Material,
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

export const DEFAULT_SERVICES_PRESET: readonly ServiceDraft[] = [
  { name: 'Маникюр с покрытием', minPrice: 1500, maxPrice: 1800, minMinutes: 75, maxMinutes: 90, repeatDays: 21 },
  { name: 'Снятие чужого покрытия', minPrice: 300, maxPrice: 400, minMinutes: 15, maxMinutes: 20 },
  { name: 'Укрепление / ремонт', minPrice: 300, maxPrice: 500, minMinutes: 15, maxMinutes: 30 },
  { name: 'Дизайн', minPrice: 100, maxPrice: 500, minMinutes: 10, maxMinutes: 30 },
  { name: 'Педикюр с покрытием', minPrice: 2000, maxPrice: 2500, minMinutes: 90, maxMinutes: 120, repeatDays: 35 },
];

export async function seedDefaultServices(db: PlannerDb = defaultDb): Promise<Service[]> {
  const existing = await activeServices(db);
  if (existing.length > 0) return existing;
  const created: Service[] = [];
  for (const draft of DEFAULT_SERVICES_PRESET) {
    created.push(await addService(draft, db));
  }
  return created;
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
  note?: string;
}

export async function createVisit(input: NewVisit, db: PlannerDb = defaultDb): Promise<Visit> {
  if (input.services.length === 0) throw new ValidationError('Выберите хотя бы одну услугу');
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes <= 0)
    throw new ValidationError('Длительность должна быть больше 0');
  const note = input.note?.trim() || undefined;
  if (note && note.length > 500) {
    throw new ValidationError('Комментарий к визиту не должен превышать 500 символов');
  }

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
    ...(note ? { note } : {}),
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
  const note = input.note?.trim() || undefined;
  if (note && note.length > 500) {
    throw new ValidationError('Комментарий к визиту не должен превышать 500 символов');
  }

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

    const { note: _oldNote, ...restExisting } = existing;
    updated = {
      ...restExisting,
      clientId: input.clientId,
      start: input.start,
      durationMinutes: input.durationMinutes,
      services: input.services,
      minBasePrice,
      maxBasePrice,
      agreedMinPrice: priced.agreedMinPrice,
      agreedMaxPrice: priced.agreedMaxPrice,
      adjustment,
      ...(note ? { note } : {}),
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

// ---------- Материалы и остатки ----------

export interface MaterialDraft {
  name: string;
  unit: string;
  quantity: number;
  minQuantity: number;
}

function validateMaterial(draft: MaterialDraft): void {
  if (!draft.name.trim()) throw new ValidationError('Укажите название материала');
  if (!draft.unit.trim() || draft.unit.trim().length > 30) {
    throw new ValidationError('Укажите единицу измерения (до 30 символов)');
  }
  if (!Number.isInteger(draft.quantity) || draft.quantity < 0 || draft.quantity > 1_000_000) {
    throw new ValidationError('Остаток должен быть целым числом не меньше 0');
  }
  if (!Number.isInteger(draft.minQuantity) || draft.minQuantity < 0 || draft.minQuantity > 1_000_000) {
    throw new ValidationError('Минимальный остаток должен быть целым числом не меньше 0');
  }
}

export async function addMaterial(
  draft: MaterialDraft,
  db: PlannerDb = defaultDb,
): Promise<Material> {
  validateMaterial(draft);
  const material: Material = {
    id: newId(),
    name: draft.name.trim(),
    unit: draft.unit.trim(),
    quantity: draft.quantity,
    minQuantity: draft.minQuantity,
    archived: false,
    updatedAt: now(),
  };
  await db.materials.add(material);
  return material;
}

export async function updateMaterial(
  id: string,
  draft: MaterialDraft,
  db: PlannerDb = defaultDb,
): Promise<Material> {
  validateMaterial(draft);
  const existing = await db.materials.get(id);
  if (!existing) throw new ValidationError('Материал не найден');
  const updated: Material = {
    ...existing,
    name: draft.name.trim(),
    unit: draft.unit.trim(),
    quantity: draft.quantity,
    minQuantity: draft.minQuantity,
    updatedAt: now(),
  };
  await db.materials.put(updated);
  return updated;
}

export async function adjustMaterialQuantity(
  id: string,
  delta: number,
  db: PlannerDb = defaultDb,
): Promise<Material> {
  if (!Number.isInteger(delta)) throw new ValidationError('Изменение остатка должно быть целым числом');
  const existing = await db.materials.get(id);
  if (!existing) throw new ValidationError('Материал не найден');
  const nextQuantity = Math.max(0, Math.min(1_000_000, existing.quantity + delta));
  const updated: Material = { ...existing, quantity: nextQuantity, updatedAt: now() };
  await db.materials.put(updated);
  return updated;
}

export async function archiveMaterial(id: string, db: PlannerDb = defaultDb): Promise<void> {
  await db.materials.update(id, { archived: true, updatedAt: now() });
}

export function activeMaterials(db: PlannerDb = defaultDb): Promise<Material[]> {
  return db.materials
    .filter((m) => !m.archived)
    .toArray()
    .then((list) => list.sort((a, b) => a.name.localeCompare(b.name, 'ru')));
}

// ---------- Расходы ----------

export interface ExpenseDraft {
  date: string;
  title: string;
  amount: number;
  materialId?: string;
  quantityAdded?: number;
  note?: string;
}

export async function addExpense(draft: ExpenseDraft, db: PlannerDb = defaultDb): Promise<Expense> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) {
    throw new ValidationError('Укажите корректную дату расхода');
  }
  if (!Number.isInteger(draft.amount) || draft.amount <= 0 || draft.amount > 10_000_000) {
    throw new ValidationError('Сумма расхода должна быть целым числом больше 0 ₽');
  }
  if (
    draft.quantityAdded !== undefined &&
    (!Number.isInteger(draft.quantityAdded) || draft.quantityAdded <= 0 || draft.quantityAdded > 1_000_000)
  ) {
    throw new ValidationError('Количество пополнения должно быть целым числом больше 0');
  }

  let created!: Expense;
  await db.transaction('rw', [db.expenses, db.materials], async () => {
    const linkedMaterial = draft.materialId ? await db.materials.get(draft.materialId) : undefined;
    if (draft.materialId && !linkedMaterial) {
      throw new ValidationError('Выбранный материал не найден');
    }

    const title = draft.title.trim() || linkedMaterial?.name || '';
    if (!title) throw new ValidationError('Укажите, на что потрачены средства');

    const timestamp = now();
    created = {
      id: newId(),
      date: draft.date,
      title,
      amount: draft.amount,
      materialId: linkedMaterial?.id,
      quantityAdded: linkedMaterial && draft.quantityAdded ? draft.quantityAdded : undefined,
      note: draft.note?.trim() || undefined,
      createdAt: timestamp,
    };
    await db.expenses.add(created);

    if (linkedMaterial && created.quantityAdded) {
      const nextQuantity = Math.min(1_000_000, linkedMaterial.quantity + created.quantityAdded);
      await db.materials.put({ ...linkedMaterial, quantity: nextQuantity, updatedAt: timestamp });
    }
  });
  return created;
}

export async function deleteExpense(id: string, db: PlannerDb = defaultDb): Promise<void> {
  await db.transaction('rw', [db.expenses, db.materials], async () => {
    const existing = await db.expenses.get(id);
    if (!existing) return;
    if (existing.materialId && existing.quantityAdded) {
      const mat = await db.materials.get(existing.materialId);
      if (mat) {
        await db.materials.put({
          ...mat,
          quantity: Math.max(0, mat.quantity - existing.quantityAdded),
          updatedAt: now(),
        });
      }
    }
    await db.expenses.delete(id);
  });
}

// ---------- Заметки и инструкции мастера ----------

export interface NoteDraft {
  title: string;
  content: string;
  pinned?: boolean;
}

function validateNote(draft: NoteDraft): void {
  if (!draft.title.trim()) throw new ValidationError('Укажите заголовок заметки');
  if (draft.title.trim().length > 200) {
    throw new ValidationError('Заголовок не должен превышать 200 символов');
  }
  if (draft.content.length > 5000) {
    throw new ValidationError('Текст заметки не должен превышать 5 000 символов');
  }
}

export async function addNote(draft: NoteDraft, db: PlannerDb = defaultDb): Promise<MasterNote> {
  validateNote(draft);
  const timestamp = now();
  const note: MasterNote = {
    id: newId(),
    title: draft.title.trim(),
    content: draft.content.trim(),
    pinned: Boolean(draft.pinned),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await db.notes.add(note);
  return note;
}

export async function updateNote(
  id: string,
  draft: NoteDraft,
  db: PlannerDb = defaultDb,
): Promise<MasterNote> {
  validateNote(draft);
  const existing = await db.notes.get(id);
  if (!existing) throw new ValidationError('Заметка не найдена');
  const updated: MasterNote = {
    ...existing,
    title: draft.title.trim(),
    content: draft.content.trim(),
    pinned: draft.pinned !== undefined ? draft.pinned : existing.pinned,
    updatedAt: now(),
  };
  await db.notes.put(updated);
  return updated;
}

export async function toggleNotePinned(id: string, db: PlannerDb = defaultDb): Promise<MasterNote> {
  const existing = await db.notes.get(id);
  if (!existing) throw new ValidationError('Заметка не найдена');
  const updated: MasterNote = {
    ...existing,
    pinned: !existing.pinned,
    updatedAt: now(),
  };
  await db.notes.put(updated);
  return updated;
}

export async function deleteNote(id: string, db: PlannerDb = defaultDb): Promise<void> {
  await db.notes.delete(id);
}

/** Все заметки мастера: сначала закреплённые, внутри — по дате обновления (свежие выше) */
export async function allNotes(db: PlannerDb = defaultDb): Promise<MasterNote[]> {
  const list = await db.notes.toArray();
  return list.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return a.updatedAt > b.updatedAt ? -1 : a.updatedAt < b.updatedAt ? 1 : 0;
  });
}
