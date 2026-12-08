import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Visit } from '../db';
import { activeServices, visitsOnDate } from '../data/repo';
import { addDays, formatDateLong, formatMoneyRange, timePart, today } from '../lib/time';
import { visitEnd } from '../lib/visit';

interface Props {
  date: string;
  onDateChange: (date: string) => void;
  onNewVisit: (time?: string) => void;
  onOpenVisit: (visit: Visit) => void;
  onGoToServices: () => void;
}

export function DayView({ date, onDateChange, onNewVisit, onOpenVisit, onGoToServices }: Props) {
  const visits = useLiveQuery(() => visitsOnDate(date), [date]);
  const clients = useLiveQuery(async () => {
    const ids = [...new Set((visits ?? []).map((v) => v.clientId))];
    const list = await db.clients.bulkGet(ids);
    return new Map(list.filter((c) => c !== undefined).map((c) => [c.id, c]));
  }, [visits]);
  const hasServices = useLiveQuery(async () => (await activeServices()).length > 0, []);

  const planned = (visits ?? []).filter((v) => v.status === 'planned');
  const isToday = date === today();

  return (
    <section className="screen">
      <header className="day-header">
        <button type="button" className="icon-btn" aria-label="Предыдущий день" onClick={() => onDateChange(addDays(date, -1))}>
          ‹
        </button>
        <div className="day-header__title">
          <h1>{isToday ? 'Сегодня' : formatDateLong(date).split(',')[0]}</h1>
          <label className="day-header__date">
            {formatDateLong(date)}
            <input
              type="date"
              value={date}
              onChange={(e) => e.target.value && onDateChange(e.target.value)}
              aria-label="Выбрать дату"
            />
          </label>
        </div>
        <button type="button" className="icon-btn" aria-label="Следующий день" onClick={() => onDateChange(addDays(date, 1))}>
          ›
        </button>
      </header>

      {!isToday && (
        <button type="button" className="link-btn" onClick={() => onDateChange(today())}>
          Вернуться к сегодняшнему дню
        </button>
      )}

      {hasServices === false && (
        <div className="notice">
          Сначала добавьте услуги с ценами и длительностью.{' '}
          <button type="button" className="link-btn" onClick={onGoToServices}>
            Открыть услуги
          </button>
        </div>
      )}

      {visits === undefined ? null : planned.length === 0 ? (
        <p className="empty">Записей нет</p>
      ) : (
        <ul className="visit-list">
          {planned.map((v) => (
            <li key={v.id}>
              <button type="button" className="visit-card" onClick={() => onOpenVisit(v)}>
                <span className="visit-card__time">
                  {timePart(v.start)}
                  <small>{timePart(visitEnd(v))}</small>
                </span>
                <span className="visit-card__body">
                  <strong>{clients?.get(v.clientId)?.name ?? '…'}</strong>
                  <span>{v.services.map((s) => s.name).join(' + ')}</span>
                </span>
                <span className="visit-card__price">
                  {formatMoneyRange(v.agreedMinPrice, v.agreedMaxPrice)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <button type="button" className="fab" onClick={() => onNewVisit()} disabled={!hasServices}>
        + Запись
      </button>
    </section>
  );
}
