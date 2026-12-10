import type { User } from 'firebase/auth';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { db } from '../db';
import {
  BACKUP_REMINDER_DAYS,
  daysSinceBackup,
  exportBackup,
  getLastBackupAt,
  isBackupOverdue,
  parseBackup,
  restoreBackup,
  shareOrDownloadBackup,
  type BackupPayload,
} from '../lib/backup';
import { isStoragePersistent } from '../lib/storage';
import type { SyncState } from '../lib/sync';

interface Props {
  lastBackupAt: string | null;
  onBackupSaved: (iso: string) => void;
  user: User | null;
  syncState: SyncState;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function BackupView({
  lastBackupAt,
  onBackupSaved,
  user,
  syncState,
  onSignIn,
  onSignOut,
}: Props) {
  const counts = useLiveQuery(async () => {
    const [services, clients, visits] = await Promise.all([
      db.services.count(),
      db.clients.count(),
      db.visits.count(),
    ]);
    return { services, clients, visits };
  }, []);

  const [persistent, setPersistent] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<BackupPayload | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    isStoragePersistent().then(setPersistent);
  }, []);

  const hasData = Boolean(counts && counts.services + counts.clients + counts.visits > 0);
  const overdue = isBackupOverdue(lastBackupAt, hasData);
  const days = daysSinceBackup(lastBackupAt);

  const handleExport = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const payload = await exportBackup();
      const outcome = await shareOrDownloadBackup(payload);
      if (outcome.status === 'cancelled') {
        setMessage('Сохранение копии отменено');
      } else {
        const savedAt = getLastBackupAt() ?? new Date().toISOString();
        onBackupSaved(savedAt);
        setMessage(
          outcome.status === 'shared'
            ? `Копия передана: ${outcome.filename}`
            : `Файл сохранён: ${outcome.filename}`,
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось создать резервную копию');
    } finally {
      setBusy(false);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setMessage(null);
    try {
      const text = await file.text();
      setPendingRestore(parseBackup(text));
    } catch (e) {
      setPendingRestore(null);
      setError(e instanceof Error ? e.message : 'Не удалось прочитать файл');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const confirmRestore = async () => {
    if (!pendingRestore) return;
    setBusy(true);
    setError(null);
    try {
      const stats = await restoreBackup(pendingRestore);
      setPendingRestore(null);
      setMessage(
        `Восстановлено: услуг — ${stats.services}, клиентов — ${stats.clients}, визитов — ${stats.visits}.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось восстановить данные');
    } finally {
      setBusy(false);
    }
  };

  const formattedLastBackup = lastBackupAt
    ? new Date(lastBackupAt).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'long',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await onSignIn();
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Не удалось войти через Google');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await onSignOut();
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Не удалось выйти');
    } finally {
      setAuthBusy(false);
    }
  };

  const syncStatusText =
    syncState.status === 'syncing'
      ? 'Синхронизация…'
      : syncState.status === 'synced'
        ? `Синхронизировано (${new Date(syncState.lastSyncAt).toLocaleTimeString('ru-RU', {
            hour: '2-digit',
            minute: '2-digit',
          })})`
        : syncState.status === 'error'
          ? syncState.message
          : 'Не подключено';

  return (
    <section className="screen">
      <h1>Синхронизация и копия</h1>

      <div className="subform">
        <h2>Облако (телефон + ноутбук)</h2>
        {user ? (
          <>
            <p className="hint">
              Аккаунт: <strong>{user.email ?? user.displayName ?? 'Google'}</strong>
            </p>
            <p className={syncState.status === 'error' ? 'error' : 'hint'}>
              Статус: {syncStatusText}
            </p>
            <p className="hint">
              Войдите под этим же аккаунтом на другом устройстве — записи, клиенты, услуги и график будут
              обновляться автоматически.
            </p>
            <button
              type="button"
              className="btn btn--wide"
              disabled={authBusy}
              onClick={() => void handleSignOut()}
            >
              Выйти из аккаунта
            </button>
          </>
        ) : (
          <>
            <p className="hint">
              Войдите через Google, чтобы синхронизировать расписание между телефоном и ноутбуком в реальном
              времени. Локальные данные автоматически перенесутся в облако при первом входе.
            </p>
            <button
              type="button"
              className="btn btn--primary btn--wide"
              disabled={authBusy}
              onClick={() => void handleSignIn()}
            >
              Войти через Google
            </button>
          </>
        )}
        {authError && (
          <p className="error" role="alert">
            {authError}
          </p>
        )}
      </div>

      {!user && overdue && (
        <div className="notice notice--warn" role="status">
          {days === null
            ? 'Копия ещё не сохранялась. Сохраните её на Google Диск, чтобы не потерять записи при смене или сбросе телефона.'
            : `Последняя копия была ${days} дн. назад (напоминаем каждые ${BACKUP_REMINDER_DAYS} дн.).`}
        </div>
      )}

      <div className="subform">
        <h2>Сохранить на Google Диск</h2>
        <p className="hint">
          На телефоне откроется меню «Поделиться» — выберите Google Диск. На компьютере файл скачается в «Загрузки».
        </p>
        {counts && (
          <p className="hint">
            Сейчас в приложении: услуг — {counts.services}, клиентов — {counts.clients}, визитов — {counts.visits}.
          </p>
        )}
        <p className="hint">
          Последняя копия: {formattedLastBackup ?? 'ещё не сохранялась'}
        </p>
        <button
          type="button"
          className="btn btn--primary btn--wide"
          disabled={busy}
          onClick={() => void handleExport()}
        >
          Сохранить копию
        </button>
      </div>

      <div className="subform">
        <h2>Восстановить из файла</h2>
        <p className="hint">
          Выберите ранее сохранённый файл <code>.lakomanka-backup.json</code> с Google Диска или устройства.
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.lakomanka-backup.json,application/json"
          aria-label="Выбрать файл резервной копии"
          className="sr-only"
          onChange={(e) => void handleFileSelected(e.target.files?.[0])}
        />
        <button
          type="button"
          className="btn btn--wide"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
        >
          Выбрать файл для восстановления
        </button>

        {pendingRestore && (
          <div className="notice notice--warn">
            <p style={{ margin: '0 0 8px' }}>
              В файле: услуг — {pendingRestore.data.services.length}, клиентов —{' '}
              {pendingRestore.data.clients.length}, визитов — {pendingRestore.data.visits.length}. Текущие
              данные на устройстве будут заменены.
            </p>
            <div className="row">
              <button
                type="button"
                className="btn btn--primary grow"
                disabled={busy}
                onClick={() => void confirmRestore()}
              >
                Восстановить
              </button>
              <button
                type="button"
                className="btn grow"
                disabled={busy}
                onClick={() => setPendingRestore(null)}
              >
                Отмена
              </button>
            </div>
          </div>
        )}
      </div>

      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <p className="hint">
        Хранилище на устройстве:{' '}
        {persistent === null ? '…' : persistent ? 'постоянное' : 'может быть очищено браузером'}
      </p>
    </section>
  );
}
