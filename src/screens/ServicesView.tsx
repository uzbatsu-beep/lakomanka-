import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { ValidationError, activeServices, addService, archiveService } from '../data/repo';
import { isStoragePersistent } from '../lib/storage';
import { formatMoneyRange, formatRange } from '../lib/time';

const toInt = (s: string) => (s.trim() === '' ? NaN : Number(s));

export function ServicesView() {
  const services = useLiveQuery(() => activeServices(), []);
  const [name, setName] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [persistent, setPersistent] = useState<boolean | null>(null);

  useEffect(() => {
    isStoragePersistent().then(setPersistent);
  }, []);

  const add = async () => {
    try {
      // Пустой максимум означает фиксированную цену или длительность
      const priceFrom = toInt(minPrice);
      const minutes = toInt(min);
      await addService({
        name,
        minPrice: priceFrom,
        maxPrice: maxPrice.trim() === '' ? priceFrom : toInt(maxPrice),
        minMinutes: minutes,
        maxMinutes: max.trim() === '' ? minutes : toInt(max),
      });
      setName('');
      setMinPrice('');
      setMaxPrice('');
      setMin('');
      setMax('');
      setError(null);
    } catch (e) {
      setError(e instanceof ValidationError ? e.message : 'Не удалось сохранить услугу');
    }
  };

  return (
    <section className="screen">
      <h1>Услуги</h1>

      {services && services.length > 0 && (
        <ul className="plain-list">
          {services.map((s) => (
            <li key={s.id}>
              <span className="grow">{s.name}</span>
              <small>{formatRange(s.minMinutes, s.maxMinutes)}</small>
              <span>{formatMoneyRange(s.minPrice, s.maxPrice)}</span>
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label={`Убрать «${s.name}»`}
                onClick={() => confirm(`Убрать «${s.name}» из списка? Сохранённые записи не изменятся.`) && archiveService(s.id)}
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
          void add();
        }}
      >
        <h2>Новая услуга</h2>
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
        {error && <p className="error">{error}</p>}
        <button type="submit" className="btn btn--primary">
          Добавить услугу
        </button>
      </form>

      <p className="hint">
        Хранилище: {persistent === null ? '…' : persistent ? 'постоянное' : 'может быть очищено браузером'}
      </p>
    </section>
  );
}
