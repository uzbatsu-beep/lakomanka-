import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type Visit } from '../db';
import { summarizeDayFinance, summarizeMonthFinance } from '../lib/finance';
import {
  addDays,
  addMonths,
  datePart,
  formatDateLong,
  formatDateShort,
  formatMoney,
  formatMoneyRange,
  formatMonthLong,
  monthPart,
  timePart,
  toDateTimeKey,
  today,
} from '../lib/time';
import { visitEnd } from '../lib/visit';

interface Props {
  onOpenVisit: (visit: Visit) => void;
  onOpenDay: (date: string) => void;
}

export function FinanceView({ onOpenVisit, onOpenDay }: Props) {
  const [selectedDate, setSelectedDate] = useState(today());
  const [selectedMonth, setSelectedMonth] = useState(monthPart(today()));

  const data = useLiveQuery(async () => {
    const [visits, clients] = await Promise.all([db.visits.toArray(), db.clients.toArray()]);
    return {
      visits,
      clientsById: new Map(clients.map((c) => [c.id, c])),
    };
  }, []);

  const changeDate = (nextDate: string) => {
    setSelectedDate(nextDate);
    setSelectedMonth(monthPart(nextDate));
  };

  if (!data) return null;

  const nowKey = toDateTimeKey(new Date());
  const day = summarizeDayFinance(data.visits, selectedDate);
  const month = summarizeMonthFinance(data.visits, selectedMonth, nowKey);
  const isToday = selectedDate === today();

  return (
    <section className="screen">
      <h1>Деньги</h1>

      <section className="subform finance-card">
        <div className="day-header">
          <button
            type="button"
            className="icon-btn icon-btn--small"
            aria-label="Предыдущий день заработка"
            onClick={() => changeDate(addDays(selectedDate, -1))}
          >
            ‹
          </button>
          <div className="day-header__title">
            <span className="hint">{isToday ? 'За сегодня' : 'За день'}</span>
            <label className="day-header__date">
              <strong>{formatDateLong(selectedDate)}</strong>
              <input
                type="date"
                aria-label="Дата для расчёта заработка"
                value={selectedDate}
                onChange={(e) => e.target.value && changeDate(e.target.value)}
              />
            </label>
          </div>
          <button
            type="button"
            className="icon-btn icon-btn--small"
            aria-label="Следующий день заработка"
            onClick={() => changeDate(addDays(selectedDate, 1))}
          >
            ›
          </button>
        </div>

        <p className="finance-amount" data-testid="day-earned">
          {formatMoney(day.earned)}
        </p>
        <p className="hint">
          {day.totalPlannedCount === 0
            ? 'Записей на этот день нет'
            : `Оплачено визитов: ${day.paidCount} из ${day.totalPlannedCount}`}
        </p>
        {day.unpaidCount > 0 && (
          <p className="hint">
            С учётом неоплаченных записей: {formatMoneyRange(day.expectedMin, day.expectedMax)}
          </p>
        )}
      </section>

      <section className="subform finance-card">
        <div className="day-header">
          <button
            type="button"
            className="icon-btn icon-btn--small"
            aria-label="Предыдущий месяц"
            onClick={() => setSelectedMonth((m) => addMonths(m, -1))}
          >
            ‹
          </button>
          <div className="day-header__title">
            <span className="hint">За месяц</span>
            <div>
              <strong>{formatMonthLong(selectedMonth)}</strong>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn icon-btn--small"
            aria-label="Следующий месяц"
            onClick={() => setSelectedMonth((m) => addMonths(m, 1))}
          >
            ›
          </button>
        </div>

        <p className="finance-amount" data-testid="month-earned">
          {formatMoney(month.earned)}
        </p>
        <p className="hint">
          {month.totalPlannedCount === 0
            ? 'В этом месяце пока нет записей'
            : `Оплачено визитов: ${month.paidCount} из ${month.totalPlannedCount}`}
        </p>
      </section>

      {month.unpaidPastVisits.length > 0 && (
        <section className="screen" style={{ gap: '8px' }}>
          <h2>Не отмечена оплата ({month.unpaidPastVisits.length})</h2>
          <p className="hint">Прошедшие записи без фактической суммы — нажмите, чтобы отметить оплату:</p>
          <ul className="visit-list">
            {month.unpaidPastVisits.map((v) => (
              <li key={v.id}>
                <button type="button" className="visit-card visit-card--unpaid" onClick={() => onOpenVisit(v)}>
                  <span className="visit-card__time">
                    {formatDateShort(datePart(v.start))}
                    <small>
                      {timePart(v.start)}–{timePart(visitEnd(v))}
                    </small>
                  </span>
                  <span className="visit-card__body">
                    <strong>{data.clientsById.get(v.clientId)?.name ?? '…'}</strong>
                    <span>{v.services.map((s) => s.name).join(' + ')}</span>
                  </span>
                  <span className="visit-card__price">
                    {formatMoneyRange(v.agreedMinPrice, v.agreedMaxPrice)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {month.days.length > 0 && (
        <section className="screen" style={{ gap: '8px' }}>
          <h2>По дням месяца</h2>
          <ul className="plain-list">
            {month.days.map((d) => (
              <li key={d.date}>
                <button type="button" className="finance-day-row" onClick={() => onOpenDay(d.date)}>
                  <span className="grow">
                    <strong>{formatDateShort(d.date)}</strong>
                    <small>
                      {' '}
                      · оплачено {d.paidCount} из {d.totalPlannedCount}
                    </small>
                  </span>
                  <strong>{formatMoney(d.earned)}</strong>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
