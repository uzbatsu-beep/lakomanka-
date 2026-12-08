import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, type Client, type PriceAdjustment } from '../db';
import { ClientPicker } from '../components/ClientPicker';
import {
  ConflictError,
  ValidationError,
  activeServices,
  closedPeriodsOnDate,
  createVisit,
  getWorkingDays,
  visitsOnDate,
} from '../data/repo';
import { availableMinutesFrom, checkSlot, workingDayFor } from '../lib/schedule';
import {
  addMinutes,
  combine,
  formatDuration,
  formatMoney,
  formatMoneyRange,
  formatRange,
  timePart,
} from '../lib/time';
import { applyPriceAdjustment, snapshot, summarize, visitEnd } from '../lib/visit';

interface Props {
  initialDate: string;
  initialTime?: string;
  onClose: () => void;
  onSaved: (date: string) => void;
}

const toInt = (s: string) => (s.trim() === '' ? 0 : Number(s));

export function VisitForm({ initialDate, initialTime, onClose, onSaved }: Props) {
  const services = useLiveQuery(() => activeServices(), []);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime ?? '10:00');
  const [client, setClient] = useState<Client | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [durationInput, setDurationInput] = useState('');
  const [adjKind, setAdjKind] = useState<PriceAdjustment['kind']>('none');
  const [discountInput, setDiscountInput] = useState('');
  const [customPriceInput, setCustomPriceInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const workingDays = useLiveQuery(() => getWorkingDays(), []);
  const closed = useLiveQuery(() => closedPeriodsOnDate(date), [date]);
  const sameDayVisits = useLiveQuery(() => visitsOnDate(date), [date]);

  const chosen = (services ?? []).filter((s) => selected.includes(s.id)).map(snapshot);
  const { minMinutes, maxMinutes, minBasePrice, maxBasePrice } = summarize(chosen);

  // Правило 2: при изменении состава услуг по умолчанию резервируется верхняя граница
  useEffect(() => {
    setDurationInput(maxMinutes > 0 ? String(maxMinutes) : '');
  }, [maxMinutes]);

  const parsedDuration = durationInput.trim() === '' ? NaN : Number(durationInput);
  const duration = Number.isInteger(parsedDuration) && parsedDuration > 0 ? parsedDuration : 0;
  const start = combine(date, time);

  const adjustment: PriceAdjustment =
    adjKind === 'discount'
      ? { kind: 'discount', amount: toInt(discountInput) }
      : adjKind === 'custom'
        ? { kind: 'custom', total: customPriceInput.trim() === '' ? NaN : Number(customPriceInput) }
        : { kind: 'none' };

  const priced = applyPriceAdjustment(minBasePrice, maxBasePrice, adjustment);

  const workingDay = workingDays ? workingDayFor(date, workingDays) : undefined;
  const availMinutes =
    workingDay && closed && sameDayVisits
      ? availableMinutesFrom(start, workingDay, closed, sameDayVisits)
      : undefined;
  const slotHint =
    workingDay && closed && sameDayVisits && duration > 0
      ? checkSlot(start, duration, workingDay, closed, sameDayVisits)
      : undefined;

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const save = async () => {
    if (!client) return setError('Выберите или добавьте клиента');
    if (duration <= 0) return setError('Укажите длительность визита больше 0');
    if (priced.error) return setError(priced.error);
    setSaving(true);
    setError(null);
    try {
      await createVisit({
        clientId: client.id,
        start,
        durationMinutes: duration,
        services: chosen,
        adjustment,
      });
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

  const canSave = !saving && chosen.length > 0 && Boolean(client) && duration > 0 && !priced.error;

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
          <>
            <fieldset>
              <legend>Длительность</legend>
              <p className="hint">Диапазон по услугам: {formatRange(minMinutes, maxMinutes)}</p>
              <div className="row">
                <label className="grow">
                  Плановая длительность, мин
                  <input
                    inputMode="numeric"
                    value={durationInput}
                    onChange={(e) => {
                      setDurationInput(e.target.value);
                      setError(null);
                    }}
                  />
                </label>
                {duration > 0 && (
                  <span className="hint" style={{ paddingBottom: '12px' }}>
                    до {timePart(addMinutes(start, duration))}
                  </span>
                )}
              </div>
              {minMinutes < maxMinutes && (
                <div className="pill-row">
                  <button
                    type="button"
                    className="pill"
                    onClick={() => {
                      setDurationInput(String(minMinutes));
                      setError(null);
                    }}
                  >
                    Мин: {minMinutes} мин
                  </button>
                  {availMinutes !== undefined && availMinutes >= minMinutes && availMinutes < maxMinutes && (
                    <button
                      type="button"
                      className="pill"
                      onClick={() => {
                        setDurationInput(String(availMinutes));
                        setError(null);
                      }}
                    >
                      В окно: {availMinutes} мин
                    </button>
                  )}
                  <button
                    type="button"
                    className="pill"
                    onClick={() => {
                      setDurationInput(String(maxMinutes));
                      setError(null);
                    }}
                  >
                    Макс: {maxMinutes} мин
                  </button>
                </div>
              )}
            </fieldset>

            <fieldset>
              <legend>Стоимость</legend>
              <div className="segmented" role="radiogroup" aria-label="Коррекция цены">
                <button
                  type="button"
                  role="radio"
                  aria-checked={adjKind === 'none'}
                  onClick={() => {
                    setAdjKind('none');
                    setError(null);
                  }}
                >
                  По прайсу
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={adjKind === 'discount'}
                  onClick={() => {
                    setAdjKind('discount');
                    setError(null);
                  }}
                >
                  Скидка, ₽
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={adjKind === 'custom'}
                  onClick={() => {
                    setAdjKind('custom');
                    if (customPriceInput === '') setCustomPriceInput(String(minBasePrice));
                    setError(null);
                  }}
                >
                  Своя цена
                </button>
              </div>

              {adjKind === 'discount' && (
                <label>
                  Размер скидки, ₽
                  <input
                    inputMode="numeric"
                    value={discountInput}
                    onChange={(e) => {
                      setDiscountInput(e.target.value);
                      setError(null);
                    }}
                    placeholder="0"
                  />
                </label>
              )}

              {adjKind === 'custom' && (
                <label>
                  Индивидуальная цена, ₽
                  <input
                    inputMode="numeric"
                    value={customPriceInput}
                    onChange={(e) => {
                      setCustomPriceInput(e.target.value);
                      setError(null);
                    }}
                  />
                </label>
              )}
            </fieldset>

            <dl className="summary">
              <dt>Длительность</dt>
              <dd>{formatRange(minMinutes, maxMinutes)}</dd>
              {duration > 0 && (
                <>
                  <dt>Резерв</dt>
                  <dd>
                    {formatDuration(duration)}, до {timePart(addMinutes(start, duration))}
                  </dd>
                </>
              )}
              {availMinutes !== undefined && availMinutes > 0 && duration > availMinutes && (
                <>
                  <dt>Доступно в окне</dt>
                  <dd className="error">Не хватает времени ({formatDuration(availMinutes)})</dd>
                </>
              )}
              {adjKind !== 'none' && (
                <>
                  <dt>Базовая цена</dt>
                  <dd>{formatMoneyRange(minBasePrice, maxBasePrice)}</dd>
                </>
              )}
              {adjKind === 'discount' && !priced.error && toInt(discountInput) > 0 && (
                <>
                  <dt>Скидка</dt>
                  <dd>−{formatMoney(toInt(discountInput))}</dd>
                </>
              )}
              <dt>Итого</dt>
              <dd className="summary__price">
                {formatMoneyRange(priced.agreedMinPrice, priced.agreedMaxPrice)}
              </dd>
            </dl>
          </>
        )}

        {priced.error && <p className="error">{priced.error}</p>}
        {slotHint && !slotHint.ok && !error && <p className="error">{slotHint.message}</p>}
        {error && <p className="error">{error}</p>}
      </div>

      <footer className="sheet__footer">
        <button type="button" className="btn btn--primary btn--wide" onClick={save} disabled={!canSave}>
          Сохранить запись
        </button>
      </footer>
    </div>
  );
}
