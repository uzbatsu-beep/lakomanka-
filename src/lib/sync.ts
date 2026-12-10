import type { Table } from 'dexie';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import type { PlannerDb } from '../db';

export type SyncState =
  | { status: 'offline' }
  | { status: 'syncing' }
  | { status: 'synced'; lastSyncAt: string }
  | { status: 'error'; message: string };

const COLLECTIONS = [
  'clients',
  'services',
  'workingDays',
  'closedPeriods',
  'visits',
  'messageTemplates',
  'materials',
  'expenses',
  'notes',
] as const;

type CollectionName = (typeof COLLECTIONS)[number];

/** Firestore отклоняет поля со значением undefined — удаляем их рекурсивно перед записью */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(stripUndefined) as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

function getTable(db: PlannerDb, name: CollectionName): Table<Record<string, unknown>, unknown> {
  return db[name] as unknown as Table<Record<string, unknown>, unknown>;
}

function primaryKeyOf(name: CollectionName, item: Record<string, unknown>): string {
  if (name === 'workingDays') return String(item.weekday);
  if (name === 'messageTemplates') return String(item.kind);
  return String(item.id);
}

function normalizeRemoteDoc(name: CollectionName, data: Record<string, unknown>): Record<string, unknown> {
  if (name === 'workingDays' && typeof data.weekday === 'string') {
    return { ...data, weekday: Number(data.weekday) };
  }
  return data;
}

function formatSyncError(err: unknown): string {
  const code = (err as { code?: string })?.code;
  if (code === 'permission-denied') {
    return 'Нет доступа к Firestore — опубликуйте правила firestore.rules в консоли Firebase';
  }
  if (code === 'unavailable') {
    return 'Нет соединения с интернетом — изменения синхронизируются автоматически при появлении сети';
  }
  return err instanceof Error ? err.message : 'Ошибка синхронизации';
}

/**
 * Двусторонняя синхронизация в реальном времени между локальной Dexie и Firestore (`users/{uid}/...`).
 * - При первом входе, если облако пустое, выгружает текущие локальные данные в Firestore.
 * - Изменения на других устройствах приходят через `onSnapshot` и сразу обновляют Dexie (и UI).
 * - Локальные правки через Dexie hooks автоматически отправляются в Firestore.
 */
export function startCloudSync(
  uid: string,
  db: PlannerDb,
  fs: Firestore,
  onStateChange: (state: SyncState) => void,
): () => void {
  let stopped = false;
  let applyingRemote = false;
  const unsubscribers: Unsubscribe[] = [];
  const hookCleanups: Array<() => void> = [];

  const userCol = (name: CollectionName) => collection(fs, 'users', uid, name);
  const userDoc = (name: CollectionName, key: string | number) =>
    doc(fs, 'users', uid, name, String(key));

  const markSynced = () => {
    if (!stopped) onStateChange({ status: 'synced', lastSyncAt: new Date().toISOString() });
  };

  const reportError = (err: unknown) => {
    if (!stopped) onStateChange({ status: 'error', message: formatSyncError(err) });
  };

  // Подключаем Dexie hooks для отправки локальных изменений в Firestore
  for (const name of COLLECTIONS) {
    const table = getTable(db, name);

    const onCreating = function (
      this: { onsuccess?: (primKey: unknown) => void },
      primKey: unknown,
      obj: Record<string, unknown>,
    ) {
      if (applyingRemote || stopped) return;
      const payload = stripUndefined(obj);
      const id = primKey !== undefined ? String(primKey) : primaryKeyOf(name, payload);
      this.onsuccess = () => {
        if (stopped) return;
        void setDoc(userDoc(name, id), payload).then(markSynced, reportError);
      };
    };

    const onUpdating = function (
      this: { onsuccess?: (updatedObj: Record<string, unknown>) => void },
      modifications: object,
      primKey: unknown,
      obj: Record<string, unknown>,
    ) {
      if (applyingRemote || stopped) return;
      const payload = stripUndefined({ ...obj, ...(modifications as Record<string, unknown>) });
      this.onsuccess = () => {
        if (stopped) return;
        void setDoc(userDoc(name, String(primKey)), payload).then(markSynced, reportError);
      };
    };

    const onDeleting = function (this: { onsuccess?: () => void }, primKey: unknown) {
      if (applyingRemote || stopped) return;
      this.onsuccess = () => {
        if (stopped) return;
        void deleteDoc(userDoc(name, String(primKey))).then(markSynced, reportError);
      };
    };

    table.hook('creating', onCreating);
    table.hook('updating', onUpdating);
    table.hook('deleting', onDeleting);

    hookCleanups.push(() => {
      table.hook('creating').unsubscribe(onCreating);
      table.hook('updating').unsubscribe(onUpdating);
      table.hook('deleting').unsubscribe(onDeleting);
    });
  }

  onStateChange({ status: 'syncing' });

  // Начальная синхронизация + подписка на изменения в реальном времени
  void (async () => {
    try {
      const remoteSnapshots = await Promise.all(COLLECTIONS.map((name) => getDocs(userCol(name))));
      if (stopped) return;

      const cloudHasData = remoteSnapshots.some((snap) => !snap.empty);

      if (!cloudHasData) {
        // Первый вход: переносим локальные данные в облако
        const batch = writeBatch(fs);
        let ops = 0;
        for (const name of COLLECTIONS) {
          const rows = await getTable(db, name).toArray();
          for (const row of rows) {
            const payload = stripUndefined(row);
            batch.set(userDoc(name, primaryKeyOf(name, payload)), payload);
            ops++;
          }
        }
        if (ops > 0) await batch.commit();
      } else {
        // В облаке уже есть данные — применяем их локально
        applyingRemote = true;
        try {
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
              for (let i = 0; i < COLLECTIONS.length; i++) {
                const name = COLLECTIONS[i]!;
                const snap = remoteSnapshots[i]!;
                const table = getTable(db, name);
                await table.clear();
                const items = snap.docs.map((d) => normalizeRemoteDoc(name, d.data()));
                if (items.length > 0) await table.bulkPut(items);
              }
            },
          );
        } finally {
          applyingRemote = false;
        }
      }

      if (stopped) return;

      // Подписываемся на обновления в реальном времени
      for (const name of COLLECTIONS) {
        const unsub = onSnapshot(
          userCol(name),
          (snap) => {
            if (stopped || snap.metadata.hasPendingWrites) return;
            const changes = snap.docChanges();
            if (changes.length === 0) return;
            void (async () => {
              applyingRemote = true;
              try {
                const table = getTable(db, name);
                for (const change of changes) {
                  if (change.type === 'removed') {
                    const key = name === 'workingDays' ? Number(change.doc.id) : change.doc.id;
                    await table.delete(key);
                  } else {
                    await table.put(normalizeRemoteDoc(name, change.doc.data()));
                  }
                }
              } finally {
                applyingRemote = false;
              }
              markSynced();
            })();
          },
          reportError,
        );
        unsubscribers.push(unsub);
      }

      markSynced();
    } catch (err) {
      reportError(err);
    }
  })();

  return () => {
    stopped = true;
    for (const unsub of unsubscribers) unsub();
    for (const cleanup of hookCleanups) cleanup();
  };
}
