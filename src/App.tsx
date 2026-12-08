import { useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import type { Visit } from './db';
import { today } from './lib/time';
import { DayView } from './screens/DayView';
import { ServicesView } from './screens/ServicesView';
import { VisitDetails } from './screens/VisitDetails';
import { VisitForm } from './screens/VisitForm';

type Tab = 'calendar' | 'services';
type Overlay = { kind: 'newVisit'; date: string; time?: string } | { kind: 'visit'; visit: Visit } | null;

export function App() {
  const [tab, setTab] = useState<Tab>('calendar');
  const [date, setDate] = useState(today());
  const [overlay, setOverlay] = useState<Overlay>(null);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  return (
    <div className="app">
      <main className="app__main">
        {tab === 'calendar' ? (
          <DayView
            date={date}
            onDateChange={setDate}
            onNewVisit={(time) => setOverlay({ kind: 'newVisit', date, time })}
            onOpenVisit={(visit) => setOverlay({ kind: 'visit', visit })}
            onGoToServices={() => setTab('services')}
          />
        ) : (
          <ServicesView />
        )}
      </main>

      <nav className="tabs">
        <button type="button" aria-current={tab === 'calendar'} onClick={() => setTab('calendar')}>
          Календарь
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
