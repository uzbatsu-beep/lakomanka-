import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import type { Service } from '../db';
import {
  ValidationError,
  activeServices,
  addService,
  archiveService,
  seedDefaultServices,
  updateService,
} from '../data/repo';
import { formatMoneyRange, formatRange } from '../lib/time';
import { DEFAULT_REPEAT_DAYS } from '../lib/visit';

const toInt = (s: string) => (s.trim() === '' ? NaN : Number(s));

export function ServicesView() {
  const services = useLiveQuery(() => activeServices(), []);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [repeatDays, setRepeatDays] = useState('');
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setMinPrice('');
    setMaxPrice('');
    setMin('');
    setMax('');
    setRepeatDays('');
    setError(null);
  };

  const startEdit = (s: Service) => {
    setEditingId(s.id);
    setName(s.name);
    setMinPrice(String(s.minPrice));
    setMaxPrice(s.maxPrice === s.minPrice ? '' : String(s.maxPrice));
    setMin(String(s.minMinutes));
    setMax(s.maxMinutes === s.minMinutes ? '' : String(s.maxMinutes));
    setRepeatDays(s.repeatDays ? String(s.repeatDays) : '');
    setError(null);
  };

  const submit = async () => {
    try {
      // Пустой максимум означает фиксированную цену или длительность
      const priceFrom = toInt(minPrice);
      const minutes = toInt(min);
      const draft = {
        name,
        minPrice: priceFrom,
        maxPrice: maxPrice.trim() === '' ? priceFrom : toInt(maxPrice),
        minMinutes: minutes,
        maxMinutes: max.trim() === '' ? minutes : toInt(max),
        repeatDays: repeatDays.trim() === '' ? undefined : toInt(repeatDays),
      };
      if (editingId) {
        await updateService(editingId, draft);
      } else {
        await addService(draft);
      }
      resetForm();
    } catch (e) {
      setError(e instanceof ValidationError ? e.message : 'Не удалось сохранить услугу');
    }
  };

  return (
    <section className="screen">
      <h1>Услуги</h1>

      {services && services.length === 0 && (
        <div className="notice">
          <p style={{ margin: '0 0 8px' }}>
            Каталог пока пуст. Можно добавить услуги вручную ниже или заполнить типовой стартовый набор и
            поправить цены под себя.
          </p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void seedDefaultServices()}
          >
            Заполнить типовые услуги
          </button>
        </div>
      )}

      {services && services.length > 0 && (
        <ul className="plain-list">
          {services.map((s) => (
            <li key={s.id}>
              <span className="grow">{s.name}</span>
              <small>{formatRange(s.minMinutes, s.maxMinutes)}</small>
              <span>{formatMoneyRange(s.minPrice, s.maxPrice)}</span>
              <button
                type="button"
                className="link-btn"
                aria-label={`Изменить «${s.name}»`}
                onClick={() => startEdit(s)}
              >
                Изм.
              </button>
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label={`Убрать «${s.name}»`}
                onClick={() => {
                  if (confirm(`Убрать «${s.name}» из списка? Сохранённые записи не изменятся.`)) {
                    if (editingId === s.id) resetForm();
                    void archiveService(s.id);
                  }
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        className="subform"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2>{editingId ? 'Редактирование услуги' : 'Новая услуга'}</h2>
        <label>
          Название
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Маникюр с покрытием" />
        </label>
        <div className="row">
          <label className="grow">
            Цена от, ₽
            <input inputMode="numeric" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} />
          </label>
          <label className="grow">
            До, ₽
            <input
              inputMode="numeric"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="как «от»"
            />
          </label>
        </div>
        <div className="row">
          <label className="grow">
            От, мин
            <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} />
          </label>
          <label className="grow">
            До, мин
            <input inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} placeholder="как «от»" />
          </label>
        </div>
        <label>
          Повторный визит через, дн.
          <input
            inputMode="numeric"
            value={repeatDays}
            onChange={(e) => setRepeatDays(e.target.value)}
            placeholder={String(DEFAULT_REPEAT_DAYS)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button type="submit" className="btn btn--primary grow">
            {editingId ? 'Сохранить изменения' : 'Добавить услугу'}
          </button>
          {editingId && (
            <button type="button" className="btn" onClick={resetForm}>
              Отмена
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
