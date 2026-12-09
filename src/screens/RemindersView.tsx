import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type Client, type TemplateKind, type Visit } from '../db';
import {
  findRepeatCandidates,
  getRemindedSet,
  markRemindedKey,
  splitUpcomingVisits,
  toggleRemindedKey,
} from '../lib/reminders';
import { datePart, formatDateShort, timePart, toDateTimeKey, today } from '../lib/time';
import { visitEnd } from '../lib/visit';

interface Props {
  onOpenVisit: (visit: Visit) => void;
  onMessage: (client: Client | undefined, visit: Visit, kind: TemplateKind) => void;
  onNewVisit: (client: Client) => void;
}

export function RemindersView({ onOpenVisit, onMessage, onNewVisit }: Props) {
  const data = useLiveQuery(async () => {
    const [clients, visits, services] = await Promise.all([
      db.clients.toArray(),
      db.visits.toArray(),
      db.services.toArray(),
    ]);
    return {
      clients,
      clientsById: new Map(clients.map((c) => [c.id, c])),
      visits,
      services,
    };
  }, []);

  const [reminded, setReminded] = useState<Set<string>>(() => getRemindedSet());

  if (!data) return null;

  const nowKey = toDateTimeKey(new Date());
  const todayDate = today();
  const { todayVisits, tomorrowVisits } = splitUpcomingVisits(data.visits, nowKey);
  const repeatList = findRepeatCandidates(data.clients, data.visits, data.services, todayDate);

  const handleToggle = (key: string) => setReminded(toggleRemindedKey(key));
  const handleSend = (key: string, client: Client | undefined, visit: Visit, kind: TemplateKind) => {
    setReminded(markRemindedKey(key));
    onMessage(client, visit, kind);
  };

  return (
    <section className="screen">
      <h1>Напоминания</h1>

      <section className="screen" style={{ gap: '8px' }}>
        <h2>Сегодня ещё предстоит ({todayVisits.length})</h2>
        {todayVisits.length === 0 ? (
          <p className="hint">На сегодня записей больше нет</p>
        ) : (
          <ul className="visit-list">
            {todayVisits.map((v) => (
              <li key={v.id}>
                <button type="button" className="visit-card" onClick={() => onOpenVisit(v)}>
                  <span className="visit-card__time">
                    {timePart(v.start)}
                    <small>{timePart(visitEnd(v))}</small>
                  </span>
                  <span className="visit-card__body">
                    <strong>{data.clientsById.get(v.clientId)?.name ?? '…'}</strong>
                    <span>{v.services.map((s) => s.name).join(' + ')}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="screen" style={{ gap: '8px' }}>
        <h2>Напомнить о завтрашнем визите ({tomorrowVisits.length})</h2>
        {tomorrowVisits.length === 0 ? (
          <p className="hint">На завтра записей нет</p>
        ) : (
          <ul className="visit-list">
            {tomorrowVisits.map((v) => {
              const client = data.clientsById.get(v.clientId);
              const key = `visit:${v.id}`;
              const isDone = reminded.has(key);
              return (
                <li key={v.id} className={isDone ? 'reminder-card reminder-card--done' : 'reminder-card'}>
                  <div className="reminder-card__top" onClick={() => onOpenVisit(v)}>
                    <span className="visit-card__time">
                      {timePart(v.start)}
                      <small>{timePart(visitEnd(v))}</small>
                    </span>
                    <span className="visit-card__body">
                      <strong>{client?.name ?? '…'}</strong>
                      <span>{v.services.map((s) => s.name).join(' + ')}</span>
                    </span>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn--primary grow"
                      onClick={() => handleSend(key, client, v, 'reminder')}
                    >
                      Напомнить
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => handleToggle(key)}
                    >
                      {isDone ? '✓ Отправлено' : 'Отметить'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="screen" style={{ gap: '8px' }}>
        <h2>Пора на повторный визит ({repeatList.length})</h2>
        {repeatList.length === 0 ? (
          <p className="hint">Пока никому не пора напоминать о повторном визите</p>
        ) : (
          <ul className="visit-list">
            {repeatList.map(({ client, lastVisit, daysSince, repeatDays }) => {
              const key = `repeat:${lastVisit.id}`;
              const isDone = reminded.has(key);
              return (
                <li key={client.id} className={isDone ? 'reminder-card reminder-card--done' : 'reminder-card'}>
                  <div className="visit-card__body">
                    <strong>{client.name}</strong>
                    <span>
                      Последний визит: {formatDateShort(datePart(lastVisit.start))} ({daysSince} дн. назад · интервал {repeatDays} дн.)
                    </span>
                    <span>{lastVisit.services.map((s) => s.name).join(' + ')}</span>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn--primary grow"
                      onClick={() => handleSend(key, client, lastVisit, 'repeat')}
                    >
                      Написать
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onNewVisit(client)}
                    >
                      Записать
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => handleToggle(key)}
                    >
                      {isDone ? '✓' : 'Отм.'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </section>
  );
}
