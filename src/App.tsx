import { useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import type { Visit } from './db';
import { today } from './lib/time';
import { DayView } from './screens/DayView';
import { ScheduleView } from './screens/ScheduleView';
import { ServicesView } from './screens/ServicesView';
import { VisitDetails } from './screens/VisitDetails';
import { VisitForm } from './screens/VisitForm';
import { WeekView } from './screens/WeekView';

type Tab = 'calendar' | 'schedule' | 'services';
type CalendarMode = 'day' | 'week';
type Overlay = { kind: 'newVisit'; date: string; time?: string } | { kind: 'visit'; visit: Visit } | null;

export function App() {
  const [tab, setTab] = useState<Tab>('calendar');
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('day');
  const [date, setDate] = useState(today());
  const [overlay, setOverlay] = useState<Overlay>(null);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  const openDay = (targetDate: string) => {
    setDate(targetDate);
    setCalendarMode('day');
    setTab('calendar');
  };

  return (
    <div className="app">
      <main className="app__main">
        {tab === 'calendar' && (
          <>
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
            </div>
            {calendarMode === 'day' ? (
              <DayView
                date={date}
                onDateChange={setDate}
                onNewVisit={(visitDate, time) => setOverlay({ kind: 'newVisit', date: visitDate, time })}
                onOpenVisit={(visit) => setOverlay({ kind: 'visit', visit })}
                onGoToServices={() => setTab('services')}
              />
            ) : (
              <WeekView
                date={date}
                onDateChange={setDate}
                onOpenDay={openDay}
                onNewVisit={(visitDate, time) => setOverlay({ kind: 'newVisit', date: visitDate, time })}
              />
            )}
          </>
        )}
        {tab === 'schedule' && <ScheduleView onOpenDate={openDay} />}
        {tab === 'services' && <ServicesView />}
      </main>

      <nav className="tabs">
        <button type="button" aria-current={tab === 'calendar'} onClick={() => setTab('calendar')}>
          Календарь
        </button>
        <button type="button" aria-current={tab === 'schedule'} onClick={() => setTab('schedule')}>
          График
        </button>
        <button type="button" aria-current={tab === 'services'} onClick={() => setTab('services')}>
          Услуги
        </button>
      </nav>

      {overlay?.kind === 'newVisit' && (
        <VisitForm
          initialDate={overlay.date}
          initialTime={overlay.time}
          onClose={() => setOverlay(null)}
          onSaved={(visitDate) => {
            setDate(visitDate);
            setCalendarMode('day');
            setTab('calendar');
            setOverlay(null);
          }}
        />
      )}
      {overlay?.kind === 'visit' && <VisitDetails visit={overlay.visit} onClose={() => setOverlay(null)} />}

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
