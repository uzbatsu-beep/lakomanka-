import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { db, type Client, type PriceAdjustment, type Visit, type VisitService } from '../db';
import { ClientPicker } from '../components/ClientPicker';
import {
  ConflictError,
  ValidationError,
  activeServices,
  closedPeriodsOnDate,
  createVisit,
  getWorkingDays,
  updateVisit,
  visitsOnDate,
} from '../data/repo';
import {
  availableMinutesFrom,
  checkSlot,
  computeFreeWindows,
  fullDayClosure,
  workingDayFor,
} from '../lib/schedule';
import {
  addMinutes,
  combine,
  datePart,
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
  initialClient?: Client;
  editingVisit?: Visit;
  onClose: () => void;
  onSaved: (date: string) => void;
}

const toInt = (s: string) => (s.trim() === '' ? 0 : Number(s));

export function VisitForm({
  initialDate,
  initialTime,
  initialClient,
  editingVisit,
  onClose,
  onSaved,
}: Props) {
  const catalog = useLiveQuery(() => activeServices(), []);
  const [date, setDate] = useState(editingVisit ? datePart(editingVisit.start) : initialDate);
  const [time, setTime] = useState(editingVisit ? timePart(editingVisit.start) : (initialTime ?? '10:00'));
  const [client, setClient] = useState<Client | null>(initialClient ?? null);
  const [selected, setSelected] = useState<string[]>(
    editingVisit ? editingVisit.services.map((s) => s.serviceId) : [],
  );
  const [durationInput, setDurationInput] = useState(
    editingVisit ? String(editingVisit.durationMinutes) : '',
  );
  const [adjKind, setAdjKind] = useState<PriceAdjustment['kind']>(
    editingVisit ? editingVisit.adjustment.kind : 'none',
  );
  const [discountInput, setDiscountInput] = useState(
    editingVisit?.adjustment.kind === 'discount' ? String(editingVisit.adjustment.amount) : '',
  );
  const [customPriceInput, setCustomPriceInput] = useState(
    editingVisit?.adjustment.kind === 'custom' ? String(editingVisit.adjustment.total) : '',
  );
  const [visitNote, setVisitNote] = useState(editingVisit?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Если редактируем визит и клиент не передан напрямую — подгружаем из БД
  useEffect(() => {
    if (!editingVisit || client) return;
    void db.clients.get(editingVisit.clientId).then((c) => c && setClient(c));
  }, [editingVisit, client]);

  const workingDays = useLiveQuery(() => getWorkingDays(), []);
  const closed = useLiveQuery(() => closedPeriodsOnDate(date), [date]);
  const sameDayVisits = useLiveQuery(() => visitsOnDate(date), [date]);

  // Собираем список доступных услуг: активный каталог + снимки из редактируемого визита (если что-то в архиве)
  const existingMap = useMemo(
    () => new Map((editingVisit?.services ?? []).map((s) => [s.serviceId, s])),
    [editingVisit],
  );

  const serviceOptions: VisitService[] = useMemo(() => {
    const list: VisitService[] = [];
    const seen = new Set<string>();
    for (const s of catalog ?? []) {
      const preserved = existingMap.get(s.id);
      list.push(preserved ?? snapshot(s));
      seen.add(s.id);
    }
    for (const s of editingVisit?.services ?? []) {
      if (!seen.has(s.serviceId)) list.push(s);
    }
    return list;
  }, [catalog, editingVisit, existingMap]);

  const chosen = serviceOptions.filter((s) => selected.includes(s.serviceId));
  const { minMinutes, maxMinutes, minBasePrice, maxBasePrice } = summarize(chosen);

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
  const dayClosure = workingDay && closed ? fullDayClosure(date, workingDay, closed) : undefined;
  const freeWindows =
    workingDay && closed && sameDayVisits && !dayClosure
      ? computeFreeWindows(date, workingDay, closed, sameDayVisits, editingVisit?.id)
      : [];
  const availMinutes =
    workingDay && closed && sameDayVisits
      ? availableMinutesFrom(start, workingDay, closed, sameDayVisits, editingVisit?.id)
      : undefined;
  const slotHint =
    workingDay && closed && sameDayVisits && duration > 0
      ? checkSlot(start, duration, workingDay, closed, sameDayVisits, editingVisit?.id)
      : undefined;

  const toggle = (serviceId: string) => {
    const nextSelected = selected.includes(serviceId)
      ? selected.filter((x) => x !== serviceId)
      : [...selected, serviceId];
    setSelected(nextSelected);
    // Правило 2: при изменении состава услуг по умолчанию резервируется верхняя граница
    const nextChosen = serviceOptions.filter((s) => nextSelected.includes(s.serviceId));
    const nextSummary = summarize(nextChosen);
    setDurationInput(nextSummary.maxMinutes > 0 ? String(nextSummary.maxMinutes) : '');
    setError(null);
  };

  const save = async () => {
    if (!client) return setError('Выберите или добавьте клиента');
    if (duration <= 0) return setError('Укажите длительность визита больше 0');
    if (priced.error) return setError(priced.error);
    setSaving(true);
    setError(null);
    try {
      const payload = {
        clientId: client.id,
        start,
        durationMinutes: duration,
        services: chosen,
        adjustment,
        note: visitNote,
      };
      if (editingVisit) {
        await updateVisit(editingVisit.id, payload);
      } else {
        await createVisit(payload);
      }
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
        <h2 id="visit-form-title">{editingVisit ? 'Изменить запись' : 'Новая запись'}</h2>
        <span />
      </header>

      <div className="sheet__body">
        <div className="row">
          <label className="grow">
            Дата
            <input
              type="date"
              value={date}
              onChange={(e) => {
                if (e.target.value) {
                  setDate(e.target.value);
                  setError(null);
                }
              }}
            />
          </label>
          <label className="grow">
            Начало
            <input
              type="time"
              step={300}
              value={time}
              onChange={(e) => {
                if (e.target.value) {
                  setTime(e.target.value);
                  setError(null);
                }
              }}
            />
          </label>
        </div>

        {freeWindows.length > 0 && (
          <div>
            <p className="hint" style={{ marginBottom: '6px' }}>
              Свободные окна на выбранный день:
            </p>
            <div className="pill-row">
              {freeWindows.map((w) => {
                const slotStart = timePart(w.start);
                return (
                  <button
                    key={w.start}
                    type="button"
                    className={time === slotStart ? 'pill pill--active' : 'pill'}
                    onClick={() => {
                      setTime(slotStart);
                      setError(null);
                    }}
                  >
                    {slotStart}–{timePart(w.end)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <fieldset>
          <legend>Клиент</legend>
          <ClientPicker value={client} onChange={setClient} />
        </fieldset>

        <fieldset>
          <legend>Услуги</legend>
          <ul className="service-options">
            {serviceOptions.map((s) => (
              <li key={s.serviceId}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={selected.includes(s.serviceId)}
                    onChange={() => toggle(s.serviceId)}
                  />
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

        <label>
          Заметка к визиту (необязательно)
          <input
            value={visitNote}
            onChange={(e) => setVisitNote(e.target.value)}
            placeholder="Дизайн, повод, детали именно на этот раз…"
          />
        </label>

        {priced.error && <p className="error">{priced.error}</p>}
        {slotHint && !slotHint.ok && !error && <p className="error">{slotHint.message}</p>}
        {error && <p className="error">{error}</p>}
      </div>

      <footer className="sheet__footer">
        <button type="button" className="btn btn--primary btn--wide" onClick={save} disabled={!canSave}>
          {editingVisit ? 'Сохранить изменения' : 'Сохранить запись'}
        </button>
      </footer>
    </div>
  );
}
