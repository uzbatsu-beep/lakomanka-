import {
  db as defaultDb,
  type Client,
  type ClosedPeriod,
  type Expense,
  type MasterNote,
  type Material,
  type MessageTemplate,
  type PlannerDb,
  type Service,
  type Visit,
  type WorkingDay,
} from '../db';
import { toDateKey } from './time';

export const BACKUP_REMINDER_DAYS = 7;
const LAST_BACKUP_KEY = 'lakomanka:lastBackupAt';

export interface BackupData {
  clients: Client[];
  services: Service[];
  workingDays: WorkingDay[];
  closedPeriods: ClosedPeriod[];
  visits: Visit[];
  messageTemplates?: MessageTemplate[];
  materials?: Material[];
  expenses?: Expense[];
  notes?: MasterNote[];
}

export interface BackupPayload {
  app: 'lakomanka';
  schemaVersion: 2 | 3 | 4 | 5 | 6 | 7 | 8;
  exportedAt: string;
  data: BackupData;
}

export interface RestoreStats {
  clients: number;
  services: number;
  workingDays: number;
  closedPeriods: number;
  visits: number;
}

export async function exportBackup(db: PlannerDb = defaultDb): Promise<BackupPayload> {
  const data = await db.transaction(
    'r',
    [
      db.clients,
      db.services,
      db.workingDays,
      db.closedPeriods,
      db.visits,
      db.messageTemplates,
      db.materials,
      db.expenses,
      db.notes,
    ],
    async () => ({
      clients: await db.clients.toArray(),
      services: await db.services.toArray(),
      workingDays: await db.workingDays.toArray(),
      closedPeriods: await db.closedPeriods.toArray(),
      visits: await db.visits.toArray(),
      messageTemplates: await db.messageTemplates.toArray(),
      materials: await db.materials.toArray(),
      expenses: await db.expenses.toArray(),
      notes: await db.notes.toArray(),
    }),
  );

  return {
    app: 'lakomanka',
    schemaVersion: 8,
    exportedAt: new Date().toISOString(),
    data,
  };
}

export function parseBackup(raw: string): BackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Файл повреждён или не является JSON');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Неверный формат файла резервной копии');
  }

  const obj = parsed as Record<string, unknown>;
  if (
    obj.app !== 'lakomanka' ||
    typeof obj.schemaVersion !== 'number' ||
    obj.schemaVersion < 2 ||
    obj.schemaVersion > 8
  ) {
    throw new Error('Этот файл не является резервной копией Лакоманки');
  }

  const data = obj.data as Record<string, unknown> | undefined;
  if (
    !data ||
    !Array.isArray(data.clients) ||
    !Array.isArray(data.services) ||
    !Array.isArray(data.workingDays) ||
    !Array.isArray(data.closedPeriods) ||
    !Array.isArray(data.visits)
  ) {
    throw new Error('В файле резервной копии отсутствуют нужные разделы');
  }

  return parsed as BackupPayload;
}

export async function restoreBackup(
  payload: BackupPayload,
  db: PlannerDb = defaultDb,
): Promise<RestoreStats> {
  const {
    clients,
    services,
    workingDays,
    closedPeriods,
    visits,
    messageTemplates = [],
    materials = [],
    expenses = [],
    notes = [],
  } = payload.data;

  await db.transaction(
    'rw',
    [
      db.clients,
      db.services,
      db.workingDays,
      db.closedPeriods,
      db.visits,
      db.messageTemplates,
      db.materials,
      db.expenses,
      db.notes,
    ],
    async () => {
      await Promise.all([
        db.clients.clear(),
        db.services.clear(),
        db.workingDays.clear(),
        db.closedPeriods.clear(),
        db.visits.clear(),
        db.messageTemplates.clear(),
        db.materials.clear(),
        db.expenses.clear(),
        db.notes.clear(),
      ]);
      if (clients.length > 0) await db.clients.bulkAdd(clients);
      if (services.length > 0) await db.services.bulkAdd(services);
      if (workingDays.length > 0) await db.workingDays.bulkAdd(workingDays);
      if (closedPeriods.length > 0) await db.closedPeriods.bulkAdd(closedPeriods);
      if (visits.length > 0) await db.visits.bulkAdd(visits);
      if (messageTemplates.length > 0) await db.messageTemplates.bulkAdd(messageTemplates);
      if (materials.length > 0) await db.materials.bulkAdd(materials);
      if (expenses.length > 0) await db.expenses.bulkAdd(expenses);
      if (notes.length > 0) await db.notes.bulkAdd(notes);
    },
  );

  return {
    clients: clients.length,
    services: services.length,
    workingDays: workingDays.length,
    closedPeriods: closedPeriods.length,
    visits: visits.length,
  };
}

export function backupFilename(now = new Date()): string {
  return `lakomanka-${toDateKey(now)}.lakomanka-backup.json`;
}

export type ShareOutcome =
  | { status: 'shared'; filename: string }
  | { status: 'downloaded'; filename: string }
  | { status: 'cancelled' };

/**
 * На Android в Chrome открывает системное меню «Поделиться» (→ Google Диск).
 * На ПК или в браузерах без Web Share для файлов скачивает файл напрямую.
 */
export async function shareOrDownloadBackup(payload: BackupPayload): Promise<ShareOutcome> {
  const filename = backupFilename();
  const json = JSON.stringify(payload, null, 2);
  const file = new File([json], filename, { type: 'application/json' });

  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({
        title: 'Резервная копия Лакоманка',
        files: [file],
      });
      recordBackupSaved();
      return { status: 'shared', filename };
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') {
        return { status: 'cancelled' };
      }
      // Если системное «Поделиться» не сработало, падаем в обычное скачивание
    }
  }

  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  recordBackupSaved();
  return { status: 'downloaded', filename };
}

// ---------- Отметка времени последней копии и напоминание ----------

export function getLastBackupAt(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_BACKUP_KEY) : null;
  } catch {
    return null;
  }
}

export function recordBackupSaved(iso = new Date().toISOString()): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_BACKUP_KEY, iso);
  } catch {
    // игнорируем, если хранилище недоступно
  }
}

export function daysSinceBackup(lastBackupAt: string | null, now = new Date()): number | null {
  if (!lastBackupAt) return null;
  const ms = now.getTime() - new Date(lastBackupAt).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.floor(ms / (24 * 60 * 60 * 1000)));
}

/** Напоминаем, если в приложении уже есть данные, а копия не делалась ≥ 7 дней (или никогда) */
export function isBackupOverdue(
  lastBackupAt: string | null,
  hasData: boolean,
  now = new Date(),
): boolean {
  if (!hasData) return false;
  const days = daysSinceBackup(lastBackupAt, now);
  return days === null || days >= BACKUP_REMINDER_DAYS;
}
