import type { User } from 'firebase/auth';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { db, type Client, type TemplateKind, type Visit } from './db';
import {
  FreeSlotsShareSheet,
  type FreeSlotsShareTarget,
} from './components/FreeSlotsShareSheet';
import { MessageComposer } from './components/MessageComposer';
import { SearchSheet } from './components/SearchSheet';
import { daysSinceBackup, getLastBackupAt, isBackupOverdue } from './lib/backup';
import { findLowStockMaterials } from './lib/finance';
import { firestore, signInWithGoogle, signOutGoogle, subscribeAuth } from './lib/firebase';
import { findRepeatCandidates, splitUpcomingVisits } from './lib/reminders';
import { startCloudSync, type SyncState } from './lib/sync';
import { addDays, datePart, timePart, toDateTimeKey, today } from './lib/time';
import { BackupView } from './screens/BackupView';
import { ClientDetails } from './screens/ClientDetails';
import { ClientsView } from './screens/ClientsView';
import { DayView } from './screens/DayView';
import { FinanceView, type FinanceMode } from './screens/FinanceView';
import { NotesView } from './screens/NotesView';
import { RemindersView } from './screens/RemindersView';
import { ScheduleView } from './screens/ScheduleView';
import { ServicesView } from './screens/ServicesView';
import { VisitDetails } from './screens/VisitDetails';
import { VisitForm } from './screens/VisitForm';
import { WeekView } from './screens/WeekView';

type Tab = 'calendar' | 'clients' | 'finance' | 'schedule' | 'services' | 'backup' | 'notes';
type CalendarMode = 'day' | 'week' | 'reminders';
type Overlay =
  | { kind: 'newVisit'; date: string; time?: string; client?: Client }
  | { kind: 'editVisit'; visit: Visit; client?: Client }
  | { kind: 'visit'; visit: Visit }
  | { kind: 'client'; clientId: string }
  | { kind: 'message'; client?: Client; visit?: Visit; initialKind?: TemplateKind }
  | { kind: 'freeSlots'; target: FreeSlotsShareTarget }
  | { kind: 'search' }
  | null;

export function App() {
  const [tab, setTab] = useState<Tab>('calendar');
  const [financeMode, setFinanceMode] = useState<FinanceMode | undefined>(undefined);
  const [focusedNoteId, setFocusedNoteId] = useState<string | undefined>(undefined);
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('day');
  const [date, setDate] = useState(today());
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => getLastBackupAt());
  const [reminderDismissed, setReminderDismissed] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [syncState, setSyncState] = useState<SyncState>({ status: 'offline' });

  useEffect(() => subscribeAuth(setUser), []);

  useEffect(() => {
    if (!user) {
      setSyncState({ status: 'offline' });
      return;
    }
    return startCloudSync(user.uid, db, firestore, setSyncState);
  }, [user]);
  const hasData = useLiveQuery(async () => {
    const [s, c, v] = await Promise.all([db.services.count(), db.clients.count(), db.visits.count()]);
    return s + c + v > 0;
  }, []);
  const remindersCount = useLiveQuery(async () => {
    const [clients, visits, services] = await Promise.all([
      db.clients.toArray(),
      db.visits.toArray(),
      db.services.toArray(),
    ]);
    const { tomorrowVisits } = splitUpcomingVisits(visits, toDateTimeKey(new Date()));
    const repeats = findRepeatCandidates(clients, visits, services, today());
    return tomorrowVisits.length + repeats.length;
  }, []);
  const lowStockCount = useLiveQuery(async () => {
    const materials = await db.materials.toArray();
    return findLowStockMaterials(materials).length;
  }, []);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  const backupOverdue = !user && isBackupOverdue(lastBackupAt, Boolean(hasData));
  const backupDays = daysSinceBackup(lastBackupAt);

  const openDay = (targetDate: string) => {
    setDate(targetDate);
    setCalendarMode('day');
    setTab('calendar');
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar__left">
          <span className="topbar__brand">Лакоманка</span>
          {user && (
            <button
              type="button"
              className={`sync-badge sync-badge--${syncState.status}`}
              aria-label={
                syncState.status === 'synced'
                  ? 'Облако синхронизировано'
                  : syncState.status === 'syncing'
                    ? 'Синхронизация с облаком'
                    : 'Ошибка синхронизации с облаком'
              }
              onClick={() => setTab('backup')}
            >
              <span className="sync-badge__dot" aria-hidden="true" />
              <span>
                {syncState.status === 'synced'
                  ? 'Облако'
                  : syncState.status === 'syncing'
                    ? 'Синхр…'
                    : 'Ошибка'}
              </span>
            </button>
          )}
        </div>
        <div className="topbar__actions">
          <button
            type="button"
            className={tab === 'notes' ? 'pill pill--active' : 'pill'}
            aria-current={tab === 'notes'}
            onClick={() => {
              setFocusedNoteId(undefined);
              setTab((prev) => (prev === 'notes' ? 'calendar' : 'notes'));
            }}
          >
            Заметки
          </button>
          <button
            type="button"
            className="pill"
            onClick={() => setOverlay({ kind: 'search' })}
          >
            Поиск
          </button>
        </div>
      </header>

      <main className="app__main">
        {tab === 'calendar' && (
          <>
            {backupOverdue && !reminderDismissed && (
              <div className="notice notice--warn backup-banner" role="status">
                <span>
                  {backupDays === null
                    ? 'Сохраните первую резервную копию на Google Диск.'
                    : `Копия не сохранялась ${backupDays} дн.`}
                </span>
                <div className="backup-banner__actions">
                  <button type="button" className="link-btn" onClick={() => setTab('backup')}>
                    Сохранить
                  </button>
                  <button type="button" className="link-btn" onClick={() => setReminderDismissed(true)}>
                    Позже
                  </button>
                </div>
              </div>
            )}
            <div className="segmented segmented--top" role="tablist" aria-label="Режим календаря">
              <button
                type="button"
                role="tab"
                aria-selected={calendarMode === 'day'}
                onClick={() => setCalendarMode('day')}
              >
                День
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={calendarMode === 'week'}
                onClick={() => setCalendarMode('week')}
              >
                Неделя
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={calendarMode === 'reminders'}
                onClick={() => setCalendarMode('reminders')}
              >
                Напоминания{remindersCount ? ` (${remindersCount})` : ''}
              </button>
            </div>
            {calendarMode === 'day' ? (
              <DayView
                date={date}
                onDateChange={setDate}
                onNewVisit={(visitDate, time) => setOverlay({ kind: 'newVisit', date: visitDate, time })}
                onOpenVisit={(visit) => setOverlay({ kind: 'visit', visit })}
                onGoToServices={() => setTab('services')}
                onShareFreeSlots={(targetDate, windows) =>
                  setOverlay({ kind: 'freeSlots', target: { kind: 'day', date: targetDate, windows } })
                }
              />
            ) : calendarMode === 'week' ? (
              <WeekView
                date={date}
                onDateChange={setDate}
                onOpenDay={openDay}
                onNewVisit={(visitDate, time) => setOverlay({ kind: 'newVisit', date: visitDate, time })}
                onShareWeekSlots={(days) =>
                  setOverlay({ kind: 'freeSlots', target: { kind: 'week', days } })
                }
              />
            ) : (
              <RemindersView
                onOpenVisit={(visit) => setOverlay({ kind: 'visit', visit })}
                onMessage={(client, visit, initialKind) =>
                  setOverlay({ kind: 'message', client, visit, initialKind })
                }
                onNewVisit={(client) => setOverlay({ kind: 'newVisit', date: today(), client })}
              />
            )}
          </>
        )}
        {tab === 'clients' && (
          <ClientsView onOpenClient={(clientId) => setOverlay({ kind: 'client', clientId })} />
        )}
        {tab === 'finance' && (
          <FinanceView
            initialMode={financeMode}
            onOpenVisit={(visit) => setOverlay({ kind: 'visit', visit })}
            onOpenDay={openDay}
          />
        )}
        {tab === 'notes' && <NotesView focusedNoteId={focusedNoteId} />}
        {tab === 'schedule' && <ScheduleView onOpenDate={openDay} />}
        {tab === 'services' && <ServicesView />}
        {tab === 'backup' && (
          <BackupView
            lastBackupAt={lastBackupAt}
            onBackupSaved={setLastBackupAt}
            user={user}
            syncState={syncState}
            onSignIn={signInWithGoogle}
            onSignOut={signOutGoogle}
          />
        )}
      </main>

      <nav className="tabs">
        <button type="button" aria-current={tab === 'calendar'} onClick={() => setTab('calendar')}>
          Календарь
        </button>
        <button type="button" aria-current={tab === 'clients'} onClick={() => setTab('clients')}>
          Клиенты
        </button>
        <button
          type="button"
          aria-current={tab === 'finance'}
          onClick={() => {
            setFinanceMode(undefined);
            setTab('finance');
          }}
        >
          Деньги{lowStockCount ? ' •' : ''}
        </button>
        <button type="button" aria-current={tab === 'schedule'} onClick={() => setTab('schedule')}>
          График
        </button>
        <button type="button" aria-current={tab === 'services'} onClick={() => setTab('services')}>
          Услуги
        </button>
        <button type="button" aria-current={tab === 'backup'} onClick={() => setTab('backup')}>
          Копия{backupOverdue ? ' •' : ''}
        </button>
      </nav>

      {overlay?.kind === 'newVisit' && (
        <VisitForm
          initialDate={overlay.date}
          initialTime={overlay.time}
          initialClient={overlay.client}
          onClose={() => setOverlay(null)}
          onSaved={(visitDate) => {
            setDate(visitDate);
            setCalendarMode('day');
            setTab('calendar');
            setOverlay(null);
          }}
        />
      )}
      {overlay?.kind === 'editVisit' && (
        <VisitForm
          initialDate={datePart(overlay.visit.start)}
          initialClient={overlay.client}
          editingVisit={overlay.visit}
          onClose={() => setOverlay(null)}
          onSaved={(visitDate) => {
            setDate(visitDate);
            setCalendarMode('day');
            setTab('calendar');
            setOverlay(null);
          }}
        />
      )}
      {overlay?.kind === 'visit' && (
        <VisitDetails
          visit={overlay.visit}
          onClose={() => setOverlay(null)}
          onEdit={(visit, client) => setOverlay({ kind: 'editVisit', visit, client })}
          onRepeat={(visit, client) =>
            setOverlay({
              kind: 'newVisit',
              date: addDays(datePart(visit.start), 21),
              time: timePart(visit.start),
              client,
            })
          }
          onOpenClient={(clientId) => setOverlay({ kind: 'client', clientId })}
          onMessage={(visit, client) => setOverlay({ kind: 'message', visit, client })}
          onCancelled={() => setOverlay(null)}
        />
      )}
      {overlay?.kind === 'client' && (
        <ClientDetails
          clientId={overlay.clientId}
          onClose={() => setOverlay(null)}
          onOpenVisit={(visit) => setOverlay({ kind: 'visit', visit })}
          onNewVisit={(client) => setOverlay({ kind: 'newVisit', date, client })}
          onMessageRepeat={(client, lastVisit) =>
            setOverlay({ kind: 'message', client, visit: lastVisit, initialKind: 'repeat' })
          }
        />
      )}
      {overlay?.kind === 'message' && (
        <MessageComposer
          client={overlay.client}
          visit={overlay.visit}
          initialKind={overlay.initialKind}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.kind === 'freeSlots' && (
        <FreeSlotsShareSheet target={overlay.target} onClose={() => setOverlay(null)} />
      )}
      {overlay?.kind === 'search' && (
        <SearchSheet
          onClose={() => setOverlay(null)}
          onOpenClient={(clientId) => setOverlay({ kind: 'client', clientId })}
          onOpenVisit={(visit) => setOverlay({ kind: 'visit', visit })}
          onOpenNote={(noteId) => {
            setFocusedNoteId(noteId);
            setTab('notes');
            setOverlay(null);
          }}
          onGoToServices={() => {
            setTab('services');
            setOverlay(null);
          }}
          onGoToFinance={(mode) => {
            setFinanceMode(mode);
            setTab('finance');
            setOverlay(null);
          }}
        />
      )}

      {needRefresh && (
        <div className="update" role="status">
          Доступна новая версия
          <button type="button" onClick={() => updateServiceWorker(true)}>
            Обновить
          </button>
        </div>
      )}
    </div>
  );
}
