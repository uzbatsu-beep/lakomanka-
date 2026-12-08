import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type Client } from '../db';
import { ClientPicker } from '../components/ClientPicker';
import { ConflictError, ValidationError, activeServices, createVisit } from '../data/repo';
import { addMinutes, combine, formatDuration, formatMoneyRange, formatRange, timePart } from '../lib/time';
import { snapshot, summarize, visitEnd } from '../lib/visit';

interface Props {
  initialDate: string;
  initialTime?: string;
  onClose: () => void;
  onSaved: (date: string) => void;
}

export function VisitForm({ initialDate, initialTime, onClose, onSaved }: Props) {
  const services = useLiveQuery(() => activeServices(), []);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime ?? '10:00');
  const [client, setClient] = useState<Client | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const chosen = (services ?? []).filter((s) => selected.includes(s.id)).map(snapshot);
  const { minMinutes, maxMinutes, minBasePrice, maxBasePrice } = summarize(chosen);
  // Правило 2: по умолчанию резервируется верхняя граница
  const duration = maxMinutes;
  const start = combine(date, time);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const save = async () => {
    if (!client) return setError('Выберите или добавьте клиента');
    setSaving(true);
    try {
      await createVisit({ clientId: client.id, start, durationMinutes: duration, services: chosen });
      onSaved(date);
    } catch (e) {
      if (e instanceof ConflictError) {
        const other = await db.clients.get(e.conflict.clientId);
        setError(
          `Пересекается с записью ${timePart(e.conflict.start)}–${timePart(visitEnd(e.conflict))}` +
            (other ? ` (${other.name})` : ''),
        );
      } else {
        setError(e instanceof ValidationError ? e.message : 'Не удалось сохранить запись');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="visit-form-title">
      <header className="sheet__header">
        <button type="button" className="link-btn" onClick={onClose}>
          Отмена
        </button>
        <h2 id="visit-form-title">Новая запись</h2>
        <span />
      </header>

      <div className="sheet__body">
        <div className="row">
          <label className="grow">
            Дата
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
          <label className="grow">
            Начало
            <input type="time" step={300} value={time} onChange={(e) => e.target.value && setTime(e.target.value)} />
          </label>
        </div>

        <fieldset>
          <legend>Клиент</legend>
          <ClientPicker value={client} onChange={setClient} />
        </fieldset>

        <fieldset>
          <legend>Услуги</legend>
          <ul className="service-options">
            {(services ?? []).map((s) => (
              <li key={s.id}>
                <label className="check">
                  <input type="checkbox" checked={selected.includes(s.id)} onChange={() => toggle(s.id)} />
                  <span className="grow">{s.name}</span>
                  <small>{formatRange(s.minMinutes, s.maxMinutes)}</small>
                  <span>{formatMoneyRange(s.minPrice, s.maxPrice)}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        {chosen.length > 0 && (
          <dl className="summary">
            <dt>Длительность</dt>
            <dd>{formatRange(minMinutes, maxMinutes)}</dd>
            <dt>Резерв</dt>
            <dd>
              {formatDuration(duration)}, до {timePart(addMinutes(start, duration))}
            </dd>
            <dt>Стоимость</dt>
            <dd className="summary__price">{formatMoneyRange(minBasePrice, maxBasePrice)}</dd>
          </dl>
        )}

        {error && <p className="error">{error}</p>}
      </div>

      <footer className="sheet__footer">
        <button
          type="button"
          className="btn btn--primary btn--wide"
          onClick={save}
          disabled={saving || chosen.length === 0 || !client}
        >
          Сохранить запись
        </button>
      </footer>
    </div>
  );
}
