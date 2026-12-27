import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import type { Client } from '../db';
import { ValidationError, addClient, allClients, searchClients } from '../data/repo';
import { findDuplicatePhoneClient, phoneDigits } from '../lib/phone';

interface Props {
  value: Client | null;
  onChange: (client: Client | null) => void;
}

/** Поиск клиента по имени или телефону и создание нового прямо в форме записи */
export function ClientPicker({ value, onChange }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Client[]>([]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const existingClients = useLiveQuery(() => allClients(), []);

  useEffect(() => {
    if (value) return;
    let cancelled = false;
    searchClients(query, 8).then((list) => !cancelled && setResults(list));
    return () => {
      cancelled = true;
    };
  }, [query, value]);

  if (value) {
    return (
      <div className="client-chip">
        <span>
          <strong>{value.name}</strong>
          {value.phone && <small>{value.phone}</small>}
        </span>
        <button type="button" className="link-btn" onClick={() => onChange(null)}>
          Изменить
        </button>
      </div>
    );
  }

  if (creating) {
    const duplicate = findDuplicatePhoneClient(existingClients ?? [], phone);
    const save = async () => {
      try {
        onChange(await addClient(name, phone));
        setCreating(false);
        setError(null);
      } catch (e) {
        setError(e instanceof ValidationError ? e.message : 'Не удалось сохранить клиента');
      }
    };
    return (
      <div className="subform">
        <label>
          Имя
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
        <label>
          Телефон
          <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        {duplicate && (
          <div className="notice notice--warn" role="status">
            <span>Этот номер уже есть у клиента «{duplicate.name}». </span>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                onChange(duplicate);
                setCreating(false);
                setError(null);
              }}
            >
              Выбрать «{duplicate.name}»
            </button>
          </div>
        )}
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button type="button" className="btn btn--primary" onClick={save}>
            Добавить клиента
          </button>
          <button type="button" className="btn" onClick={() => setCreating(false)}>
            Отмена
          </button>
        </div>
      </div>
    );
  }

  const startCreating = () => {
    const q = query.trim();
    const looksLikePhone = phoneDigits(q).length >= 3 && /^[\d\s()+-]+$/.test(q);
    setName(looksLikePhone ? '' : q);
    setPhone(looksLikePhone ? q : '');
    setCreating(true);
  };

  return (
    <div className="client-picker">
      <input
        type="search"
        placeholder="Имя или телефон"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Поиск клиента"
      />
      {results.length > 0 && (
        <ul className="client-results">
          {results.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onChange(c)}>
                <strong>{c.name}</strong>
                {c.phone && <small>{c.phone}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.trim() && results.length === 0 && <p className="hint">Клиент не найден</p>}
      <button type="button" className="link-btn" onClick={startCreating}>
        + Новый клиент
      </button>
    </div>
  );
}
