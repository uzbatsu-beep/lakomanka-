import { db as defaultDb, newId, type Client, type PlannerDb, type Service, type Visit, type VisitService } from '../db';
import { matchesClient, phoneDigits } from '../lib/phone';
import { addDays, datePart, toDateTimeKey } from '../lib/time';
import { findConflict, summarize, validateService, type ServiceDraft } from '../lib/visit';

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

// ---------- Клиенты ----------

export async function addClient(name: string, phone: string, db: PlannerDb = defaultDb): Promise<Client> {
  if (!name.trim()) throw new ValidationError('Укажите имя клиента');
  const client: Client = {
    id: newId(),
    name: name.trim(),
    phone: phone.trim(),
    phoneDigits: phoneDigits(phone),
    createdAt: now(),
  };
  await db.clients.add(client);
  return client;
}

export async function searchClients(query: string, limit = 20, db: PlannerDb = defaultDb): Promise<Client[]> {
  const all = await db.clients.toArray();
  return all
    .filter((c) => matchesClient(c, query))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
    .slice(0, limit);
}

// ---------- Визиты ----------

export function visitsOnDate(date: string, db: PlannerDb = defaultDb): Promise<Visit[]> {
  return db.visits.where('start').between(date, addDays(date, 1)).sortBy('start');
}

export interface NewVisit {
  clientId: string;
  start: string;
  durationMinutes: number;
  services: VisitService[];
}

export async function createVisit(input: NewVisit, db: PlannerDb = defaultDb): Promise<Visit> {
  if (input.services.length === 0) throw new ValidationError('Выберите хотя бы одну услугу');
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes <= 0)
    throw new ValidationError('Длительность должна быть больше 0');

  const { minBasePrice, maxBasePrice } = summarize(input.services);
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
    agreedMinPrice: minBasePrice,
    agreedMaxPrice: maxBasePrice,
    adjustment: { kind: 'none' },
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  await db.transaction('rw', db.visits, db.clients, async () => {
    if (!(await db.clients.get(input.clientId))) throw new ValidationError('Клиент не найден');
    const sameDay = await visitsOnDate(datePart(input.start), db);
    const conflict = findConflict(input.start, input.durationMinutes, sameDay);
    if (conflict) throw new ConflictError(conflict);
    await db.visits.add(visit);
  });
  return visit;
}
