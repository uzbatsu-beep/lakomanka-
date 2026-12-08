import { useLiveQuery } from 'dexie-react-hooks';
import {
  activeServices,
  closedPeriodsInRange,
  getWorkingDays,
  visitsInRange,
} from '../data/repo';
import {
  CLOSED_KIND_LABELS,
  computeFreeWindows,
  fullDayClosure,
  workingDayFor,
} from '../lib/schedule';
import {
  addDays,
  datePart,
  formatDateShort,
  timePart,
  today,
  weekDatesOf,
} from '../lib/time';

interface Props {
  date: string;
  onDateChange: (date: string) => void;
  onOpenDay: (date: string) => void;
  onNewVisit: (date: string, time: string) => void;
}

export function WeekView({ date, onDateChange, onOpenDay, onNewVisit }: Props) {
  const days = weekDatesOf(date);
  const startDate = days[0]!;
  const endExclusive = addDays(days[6]!, 1);

  const workingDays = useLiveQuery(() => getWorkingDays(), []);
  const closed = useLiveQuery(() => closedPeriodsInRange(startDate, endExclusive), [startDate, endExclusive]);
  const visits = useLiveQuery(() => visitsInRange(startDate, endExclusive), [startDate, endExclusive]);
  const hasServices = useLiveQuery(async () => (await activeServices()).length > 0, []);

  return (
    <section className="screen">
      <header className="day-header">
        <button
          type="button"
          className="icon-btn"
          aria-label="Предыдущая неделя"
          onClick={() => onDateChange(addDays(date, -7))}
        >
          ‹
        </button>
        <div className="day-header__title">
          <h1>Неделя</h1>
          <span className="hint">
            {formatDateShort(startDate)} – {formatDateShort(days[6]!)}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Следующая неделя"
          onClick={() => onDateChange(addDays(date, 7))}
        >
          ›
        </button>
      </header>

      {!workingDays || !closed || !visits ? null : (
        <ul className="week-list">
          {days.map((d) => {
            const wd = workingDayFor(d, workingDays);
            const dayVisits = visits.filter((v) => v.status === 'planned' && datePart(v.start) === d);
            const closure = fullDayClosure(d, wd, closed);
            const free = closure ? [] : computeFreeWindows(d, wd, closed, dayVisits);

            return (
              <li key={d} className={d === today() ? 'week-card week-card--today' : 'week-card'}>
                <button type="button" className="week-card__head" onClick={() => onOpenDay(d)}>
                  <strong>{formatDateShort(d)}</strong>
                  <span className="hint">
                    {closure
                      ? CLOSED_KIND_LABELS[closure.kind]
                      : !wd.isWorking
                        ? 'Выходной'
                        : dayVisits.length > 0
                          ? `Записей: ${dayVisits.length}`
                          : `${wd.start}–${wd.end}`}
                  </span>
                </button>

                {free.length > 0 ? (
                  <div className="pill-row">
                    {free.map((w) => (
                      <button
                        key={w.start}
                        type="button"
                        className="pill"
                        disabled={!hasServices}
                        onClick={() => onNewVisit(d, timePart(w.start))}
                      >
                        {timePart(w.start)}–{timePart(w.end)}
                      </button>
                    ))}
                  </div>
                ) : (
                  !closure && wd.isWorking && <p className="hint">Свободных окон нет</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
