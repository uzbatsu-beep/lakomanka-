import type { Client, Service, Visit } from '../db';
import { addDays, datePart, parseDateTime } from './time';
import { DEFAULT_REPEAT_DAYS } from './visit';

export interface RepeatCandidate {
  client: Client;
  lastVisit: Visit;
  repeatDays: number;
  daysSince: number;
  overdueDays: number;
}

function diffDays(fromDate: string, toDate: string): number {
  const ms =
    parseDateTime(`${toDate}T12:00`).getTime() - parseDateTime(`${fromDate}T12:00`).getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

/** Оставшиеся записи на сегодня и все запланированные записи на завтра */
export function splitUpcomingVisits(
  visits: readonly Visit[],
  nowKey: string,
): { todayVisits: Visit[]; tomorrowVisits: Visit[] } {
  const todayDate = datePart(nowKey);
  const tomorrowDate = addDays(todayDate, 1);

  const planned = visits
    .filter((v) => v.status === 'planned')
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));

  return {
    todayVisits: planned.filter((v) => datePart(v.start) === todayDate && v.start >= nowKey),
    tomorrowVisits: planned.filter((v) => datePart(v.start) === tomorrowDate),
  };
}

/** Интервал повторного визита для набора услуг визита: минимальный из заданных (или 21 день) */
export function repeatDaysForVisit(visit: Visit, servicesById: ReadonlyMap<string, Service>): number {
  const custom = visit.services
    .map((vs) => servicesById.get(vs.serviceId)?.repeatDays)
    .filter((d): d is number => typeof d === 'number' && d > 0);
  return custom.length > 0 ? Math.min(...custom) : DEFAULT_REPEAT_DAYS;
}

/**
 * Клиенты, которым пора на повторный визит:
 * - нет будущих (начиная с todayDate) запланированных записей;
 * - с последнего прошедшего визита прошло ≥ repeatDays (по интервалу услуги или 21 день).
 */
export function findRepeatCandidates(
  clients: readonly Client[],
  visits: readonly Visit[],
  services: readonly Service[],
  todayDate: string,
): RepeatCandidate[] {
  const servicesById = new Map(services.map((s) => [s.id, s]));
  const visitsByClient = new Map<string, Visit[]>();

  for (const v of visits) {
    if (v.status !== 'planned') continue;
    const list = visitsByClient.get(v.clientId);
    if (list) list.push(v);
    else visitsByClient.set(v.clientId, [v]);
  }

  const result: RepeatCandidate[] = [];
  for (const client of clients) {
    const list = visitsByClient.get(client.id);
    if (!list || list.length === 0) continue;

    // Уже есть запись на сегодня или будущее — напоминать не нужно
    if (list.some((v) => datePart(v.start) >= todayDate)) continue;

    // Берём самый последний прошедший визит
    const lastVisit = list.reduce((latest, v) => (v.start > latest.start ? v : latest));
    const repeatDays = repeatDaysForVisit(lastVisit, servicesById);
    const daysSince = diffDays(datePart(lastVisit.start), todayDate);

    if (daysSince >= repeatDays) {
      result.push({
        client,
        lastVisit,
        repeatDays,
        daysSince,
        overdueDays: daysSince - repeatDays,
      });
    }
  }

  return result.sort((a, b) => b.overdueDays - a.overdueDays);
}

// ---------- Отметки «уже напомнила» в localStorage ----------

const REMINDED_KEY = 'lakomanka:reminded';

export function getRemindedSet(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(REMINDED_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function toggleRemindedKey(key: string): Set<string> {
  const next = getRemindedSet();
  if (next.has(key)) next.delete(key);
  else next.add(key);
  try {
    if (typeof localStorage !== 'undefined') {
      // Храним не более 200 последних отметок
      localStorage.setItem(REMINDED_KEY, JSON.stringify([...next].slice(-200)));
    }
  } catch {
    // игнорируем
  }
  return next;
}

export function markRemindedKey(key: string): Set<string> {
  const next = getRemindedSet();
  next.add(key);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(REMINDED_KEY, JSON.stringify([...next].slice(-200)));
    }
  } catch {
    // игнорируем
  }
  return next;
}
