import type { Client, Expense, MasterNote, Material, Service, Visit } from '../db';
import { matchesClient } from './phone';
import { datePart, formatDateLong, formatDateShort } from './time';

export interface SearchDataset {
  clients: readonly Client[];
  visits: readonly Visit[];
  notes: readonly MasterNote[];
  services: readonly Service[];
  materials: readonly Material[];
  expenses: readonly Expense[];
}

export interface GlobalSearchResults {
  clients: Client[];
  visits: Array<{ visit: Visit; client?: Client }>;
  notes: MasterNote[];
  services: Service[];
  materials: Material[];
  expenses: Expense[];
  totalCount: number;
}

const norm = (s: string): string => s.toLocaleLowerCase('ru');

/**
 * Единый поиск по всем данным мастера:
 * клиенты (имя, телефон, пожелания), записи (клиент, услуги, дата),
 * заметки и инструкции, услуги, материалы и расходы.
 */
export function searchAllData(
  query: string,
  dataset: SearchDataset,
  limitPerGroup = 10,
): GlobalSearchResults {
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      clients: [],
      visits: [],
      notes: [],
      services: [],
      materials: [],
      expenses: [],
      totalCount: 0,
    };
  }

  const q = norm(trimmed);
  const clientsById = new Map(dataset.clients.map((c) => [c.id, c]));

  const clients = dataset.clients
    .filter((c) => matchesClient(c, trimmed) || (c.notes ? norm(c.notes).includes(q) : false))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
    .slice(0, limitPerGroup);

  const visits = [...dataset.visits]
    .filter((v) => {
      const client = clientsById.get(v.clientId);
      if (client && matchesClient(client, trimmed)) return true;
      if (v.services.some((s) => norm(s.name).includes(q))) return true;
      if (v.note && norm(v.note).includes(q)) return true;
      const d = datePart(v.start);
      if (d.includes(q)) return true;
      if (norm(formatDateShort(d)).includes(q) || norm(formatDateLong(d)).includes(q)) return true;
      return false;
    })
    .sort((a, b) => (a.start > b.start ? -1 : a.start < b.start ? 1 : 0))
    .slice(0, limitPerGroup)
    .map((visit) => ({ visit, client: clientsById.get(visit.clientId) }));

  const notes = [...dataset.notes]
    .filter((n) => norm(n.title).includes(q) || norm(n.content).includes(q))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return a.updatedAt > b.updatedAt ? -1 : a.updatedAt < b.updatedAt ? 1 : 0;
    })
    .slice(0, limitPerGroup);

  const services = dataset.services
    .filter((s) => !s.archived && norm(s.name).includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
    .slice(0, limitPerGroup);

  const materials = dataset.materials
    .filter((m) => !m.archived && (norm(m.name).includes(q) || norm(m.unit).includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
    .slice(0, limitPerGroup);

  const expenses = [...dataset.expenses]
    .filter(
      (e) =>
        norm(e.title).includes(q) ||
        e.date.includes(q) ||
        (e.note ? norm(e.note).includes(q) : false),
    )
    .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0))
    .slice(0, limitPerGroup);

  return {
    clients,
    visits,
    notes,
    services,
    materials,
    expenses,
    totalCount:
      clients.length +
      visits.length +
      notes.length +
      services.length +
      materials.length +
      expenses.length,
  };
}
