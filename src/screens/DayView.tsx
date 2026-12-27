import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Visit } from '../db';
import {
  activeServices,
  closedPeriodsOnDate,
  getWorkingDays,
  visitsOnDate,
} from '../data/repo';
import { isVisitPaid, summarizeDayFinance } from '../lib/finance';
import {
  CLOSED_KIND_LABELS,
  WEEKDAY_SHORT,
  buildDayTimeline,
  computeFreeWindows,
  fullDayClosure,
  type TimeInterval,
  workingDayFor,
} from '../lib/schedule';
import {
  addDays,
  formatDateLong,
  formatDuration,
  formatMoney,
  formatMoneyRange,
  timePart,
  today,
  weekDatesOf,
} from '../lib/time';
import { visitEnd } from '../lib/visit';

interface Props {
  date: string;
  onDateChange: (date: string) => void;
  onNewVisit: (date: string, time?: string) => void;
  onOpenVisit: (visit: Visit) => void;
  onGoToServices: () => void;
  onShareFreeSlots?: (date: string, windows: TimeInterval[]) => void;
}

export function DayView({
  date,
  onDateChange,
  onNewVisit,
  onOpenVisit,
  onGoToServices,
  onShareFreeSlots,
}: Props) {
  const visits = useLiveQuery(() => visitsOnDate(date), [date]);
  const workingDays = useLiveQuery(() => getWorkingDays(), []);
  const closed = useLiveQuery(() => closedPeriodsOnDate(date), [date]);
  const clients = useLiveQuery(async () => {
    const ids = [...new Set((visits ?? []).map((v) => v.clientId))];
    const list = await db.clients.bulkGet(ids);
    return new Map(list.filter((c) => c !== undefined).map((c) => [c.id, c]));
  }, [visits]);
  const hasServices = useLiveQuery(async () => (await activeServices()).length > 0, []);

  const isToday = date === today();
  const week = weekDatesOf(date);
  const workingDay = workingDays ? workingDayFor(date, workingDays) : undefined;
  const closure = workingDay && closed ? fullDayClosure(date, workingDay, closed) : undefined;
  const timeline =
    workingDay && closed && visits ? buildDayTimeline(date, workingDay, closed, visits) : undefined;
  const freeWindows =
    workingDay && closed && visits && !closure
      ? computeFreeWindows(date, workingDay, closed, visits)
      : [];
  const cancelled = (visits ?? []).filter((v) => v.status === 'cancelled');
  const dayFinance = visits ? summarizeDayFinance(visits, date) : undefined;

  return (
    <section className="screen">
      <header className="day-header">
        <button
          type="button"
          className="icon-btn"
          aria-label="Предыдущий день"
          onClick={() => onDateChange(addDays(date, -1))}
        >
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
        <button
          type="button"
          className="icon-btn"
          aria-label="Следующий день"
          onClick={() => onDateChange(addDays(date, 1))}
        >
          ›
        </button>
      </header>

      <div className="week-strip" role="tablist" aria-label="Дни недели">
        {week.map((d, i) => (
          <button
            key={d}
            type="button"
            role="tab"
            aria-selected={d === date}
            className={d === today() ? 'week-strip__day week-strip__day--today' : 'week-strip__day'}
            onClick={() => onDateChange(d)}
          >
            <small>{WEEKDAY_SHORT[i]}</small>
            <span>{Number(d.slice(8, 10))}</span>
          </button>
        ))}
      </div>

      <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        {!isToday ? (
          <button type="button" className="link-btn" onClick={() => onDateChange(today())}>
            Вернуться к сегодняшнему дню
          </button>
        ) : (
          <span />
        )}
        {onShareFreeSlots && freeWindows.length > 0 && (
          <button
            type="button"
            className="link-btn"
            onClick={() => onShareFreeSlots(date, freeWindows)}
          >
            Поделиться окнами
          </button>
        )}
      </div>

      {dayFinance && dayFinance.paidCount > 0 && (
        <p className="hint">
          Оплачено за день: <strong>{formatMoney(dayFinance.earned)}</strong> ({dayFinance.paidCount} из{' '}
          {dayFinance.totalPlannedCount})
        </p>
      )}

      {hasServices === false && (
        <div className="notice">
          Сначала добавьте услуги с ценами и длительностью.{' '}
          <button type="button" className="link-btn" onClick={onGoToServices}>
            Открыть услуги
          </button>
        </div>
      )}

      {closure && (
        <div className="notice notice--muted">
          <strong>{CLOSED_KIND_LABELS[closure.kind]}</strong>
          {closure.note ? ` — ${closure.note}` : ' — день закрыт для записи'}
        </div>
      )}

      {!closure && workingDay && !workingDay.isWorking && (
        <div className="notice notice--muted">Выходной день по графику</div>
      )}

      {timeline === undefined ? null : timeline.length === 0 ? (
        <p className="empty">Свободных окон и записей нет</p>
      ) : (
        <ul className="visit-list">
          {timeline.map((block) => {
            if (block.kind === 'visit') {
              const v = block.visit;
              return (
                <li key={v.id}>
                  <button
                    type="button"
                    className={block.conflict ? 'visit-card visit-card--conflict' : 'visit-card'}
                    onClick={() => onOpenVisit(v)}
                  >
                    <span className="visit-card__time">
                      {timePart(v.start)}
                      <small>{timePart(visitEnd(v))}</small>
                    </span>
                    <span className="visit-card__body">
                      <strong>{clients?.get(v.clientId)?.name ?? '…'}</strong>
                      <span>{v.services.map((s) => s.name).join(' + ')}</span>
                      {v.note && <span className="visit-card__note">{v.note}</span>}
                      {block.conflict && <em className="badge-warn">Затронута графиком — нужен перенос</em>}
                    </span>
                    <span
                      className={
                        isVisitPaid(v) ? 'visit-card__price visit-card__price--paid' : 'visit-card__price'
                      }
                    >
                      {isVisitPaid(v)
                        ? `✓ ${formatMoney(v.paidAmount!)}`
                        : formatMoneyRange(v.agreedMinPrice, v.agreedMaxPrice)}
                    </span>
                  </button>
                </li>
              );
            }

            if (block.kind === 'closed') {
              return (
                <li key={`c-${block.period.id}-${block.start}`} className="slot-closed">
                  <span className="visit-card__time">
                    {timePart(block.start)}
                    <small>{timePart(block.end)}</small>
                  </span>
                  <span className="grow">
                    <strong>{CLOSED_KIND_LABELS[block.period.kind]}</strong>
                    {block.period.note && <small> · {block.period.note}</small>}
                  </span>
                </li>
              );
            }

            return (
              <li key={`f-${block.start}`}>
                <button
                  type="button"
                  className="slot-free"
                  disabled={!hasServices}
                  onClick={() => onNewVisit(date, timePart(block.start))}
                >
                  <span className="visit-card__time">
                    {timePart(block.start)}
                    <small>{timePart(block.end)}</small>
                  </span>
                  <span className="grow">
                    Свободно · {formatDuration(block.minutes)}
                  </span>
                  <span className="slot-free__cta">+ Записать</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {cancelled.length > 0 && (
        <section className="cancelled-section">
          <h3 className="hint">Отменённые ({cancelled.length})</h3>
          <ul className="visit-list">
            {cancelled.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  className="visit-card visit-card--cancelled"
                  onClick={() => onOpenVisit(v)}
                >
                  <span className="visit-card__time">
                    {timePart(v.start)}
                    <small>{timePart(visitEnd(v))}</small>
                  </span>
                  <span className="visit-card__body">
                    <strong>{clients?.get(v.clientId)?.name ?? '…'}</strong>
                    <span>{v.services.map((s) => s.name).join(' + ')}</span>
                  </span>
                  <span className="hint">Отменена</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <button
        type="button"
        className="fab"
        onClick={() => onNewVisit(date)}
        disabled={!hasServices}
      >
        + Запись
      </button>
    </section>
  );
}
