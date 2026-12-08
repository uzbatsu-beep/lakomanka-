import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type ClosedKind, type WorkingDay } from '../db';
import {
  ValidationError,
  addClosedPeriod,
  allClosedPeriods,
  deleteClosedPeriod,
  findAffectedVisits,
  getWorkingDays,
  saveWorkingDay,
} from '../data/repo';
import { CLOSED_KIND_LABELS, WEEKDAY_NAMES } from '../lib/schedule';
import { addDays, combine, datePart, formatDateShort, timePart, today } from '../lib/time';

interface Props {
  onOpenDate: (date: string) => void;
}

export function ScheduleView({ onOpenDate }: Props) {
  const workingDays = useLiveQuery(() => getWorkingDays(), []);
  const closed = useLiveQuery(() => allClosedPeriods(), []);
  const affected = useLiveQuery(() => findAffectedVisits(today()), []);
  const affectedClients = useLiveQuery(async () => {
    const ids = [...new Set((affected ?? []).map((v) => v.clientId))];
    const list = await db.clients.bulkGet(ids);
    return new Map(list.filter((c) => c !== undefined).map((c) => [c.id, c]));
  }, [affected]);

  const [kind, setKind] = useState<ClosedKind>('break');
  const [date, setDate] = useState(today());
  const [endDate, setEndDate] = useState(addDays(today(), 2));
  const [startTime, setStartTime] = useState('13:00');
  const [endTime, setEndTime] = useState('14:00');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const updateDay = async (day: WorkingDay) => {
    try {
      await saveWorkingDay(day);
      setError(null);
    } catch (e) {
      setError(e instanceof ValidationError ? e.message : 'Не удалось сохранить график');
    }
  };

  const addClosure = async () => {
    try {
      if (kind === 'break') {
        await addClosedPeriod({
          kind,
          start: combine(date, startTime),
          end: combine(date, endTime),
          note,
        });
      } else if (kind === 'dayoff') {
        await addClosedPeriod({
          kind,
          start: combine(date, '00:00'),
          end: combine(addDays(date, 1), '00:00'),
          note,
        });
      } else {
        if (endDate < date) {
          throw new ValidationError('Дата окончания отпуска не может быть раньше начала');
        }
        await addClosedPeriod({
          kind,
          start: combine(date, '00:00'),
          end: combine(addDays(endDate, 1), '00:00'),
          note,
        });
      }
      setNote('');
      setError(null);
    } catch (e) {
      setError(e instanceof ValidationError ? e.message : 'Не удалось добавить интервал');
    }
  };

  const formatPeriod = (p: { kind: ClosedKind; start: string; end: string }) => {
    if (p.kind === 'break') {
      return `${formatDateShort(datePart(p.start))}, ${timePart(p.start)}–${timePart(p.end)}`;
    }
    const lastDay = addDays(datePart(p.end), -1);
    const firstDay = datePart(p.start);
    return firstDay === lastDay
      ? formatDateShort(firstDay)
      : `${formatDateShort(firstDay)} – ${formatDateShort(lastDay)}`;
  };

  return (
    <section className="screen">
      <h1>График работы</h1>

      {affected && affected.length > 0 && (
        <div className="notice notice--warn" role="alert">
          <strong>Затронуто записей: {affected.length}</strong>
          <p className="hint">Эти визиты не попадают в текущее рабочее время — согласуйте перенос:</p>
          <ul className="affected-list">
            {affected.map((v) => (
              <li key={v.id}>
                <button type="button" className="link-btn" onClick={() => onOpenDate(datePart(v.start))}>
                  {formatDateShort(datePart(v.start))}, {timePart(v.start)} —{' '}
                  {affectedClients?.get(v.clientId)?.name ?? 'клиент'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="subform">
        <h2>Рабочие часы по дням недели</h2>
        <ul className="workdays-list">
          {(workingDays ?? []).map((day) => (
            <li key={day.weekday} className="workday-row">
              <label className="workday-row__toggle">
                <input
                  type="checkbox"
                  checked={day.isWorking}
                  onChange={(e) => void updateDay({ ...day, isWorking: e.target.checked })}
                />
                <span>{WEEKDAY_NAMES[day.weekday]}</span>
              </label>
              {day.isWorking ? (
                <div className="workday-row__times">
                  <input
                    type="time"
                    aria-label={`${WEEKDAY_NAMES[day.weekday]} начало`}
                    value={day.start}
                    onChange={(e) => e.target.value && void updateDay({ ...day, start: e.target.value })}
                  />
                  <span>–</span>
                  <input
                    type="time"
                    aria-label={`${WEEKDAY_NAMES[day.weekday]} окончание`}
                    value={day.end}
                    onChange={(e) => e.target.value && void updateDay({ ...day, end: e.target.value })}
                  />
                </div>
              ) : (
                <span className="hint">Выходной</span>
              )}
            </li>
          ))}
        </ul>
      </div>

      <form
        className="subform"
        onSubmit={(e) => {
          e.preventDefault();
          void addClosure();
        }}
      >
        <h2>Перерыв, выходной или отпуск</h2>
        <div className="segmented" role="radiogroup" aria-label="Тип закрытого времени">
          {(['break', 'dayoff', 'vacation'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
            >
              {CLOSED_KIND_LABELS[k]}
            </button>
          ))}
        </div>

        {kind === 'break' && (
          <>
            <label>
              Дата
              <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </label>
            <div className="row">
              <label className="grow">
                С
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => e.target.value && setStartTime(e.target.value)}
                />
              </label>
              <label className="grow">
                До
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => e.target.value && setEndTime(e.target.value)}
                />
              </label>
            </div>
          </>
        )}

        {kind === 'dayoff' && (
          <label>
            Дата
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
        )}

        {kind === 'vacation' && (
          <div className="row">
            <label className="grow">
              С даты
              <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </label>
            <label className="grow">
              По дату
              <input
                type="date"
                value={endDate}
                onChange={(e) => e.target.value && setEndDate(e.target.value)}
              />
            </label>
          </div>
        )}

        <label>
          Комментарий (необязательно)
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Обед, поездка…" />
        </label>

        {error && <p className="error">{error}</p>}

        <button type="submit" className="btn btn--primary">
          Добавить
        </button>
      </form>

      {closed && closed.length > 0 && (
        <ul className="plain-list">
          {closed.map((p) => (
            <li key={p.id}>
              <span className="grow">
                <strong>{CLOSED_KIND_LABELS[p.kind]}</strong> · {formatPeriod(p)}
                {p.note && <small> ({p.note})</small>}
              </span>
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label={`Удалить ${CLOSED_KIND_LABELS[p.kind]}`}
                onClick={() => void deleteClosedPeriod(p.id)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
