import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type Client } from '../db';
import { ValidationError, addClient, allClients } from '../data/repo';
import { findDuplicatePhoneClient, matchesClient } from '../lib/phone';

interface Props {
  onOpenClient: (clientId: string) => void;
}

export function ClientsView({ onOpenClient }: Props) {
  const clients = useLiveQuery(() => allClients(), []);
  const visitCounts = useLiveQuery(async () => {
    const all = await db.visits.toArray();
    const map = new Map<string, number>();
    for (const v of all) {
      if (v.status === 'planned') map.set(v.clientId, (map.get(v.clientId) ?? 0) + 1);
    }
    return map;
  }, []);

  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const filtered = (clients ?? []).filter((c) => matchesClient(c, query));
  const duplicate = creating ? findDuplicatePhoneClient(clients ?? [], phone) : undefined;

  const create = async () => {
    try {
      const created: Client = await addClient(name, phone, notes);
      setName('');
      setPhone('');
      setNotes('');
      setCreating(false);
      setError(null);
      onOpenClient(created.id);
    } catch (e) {
      setError(e instanceof ValidationError ? e.message : 'Не удалось добавить клиента');
    }
  };

  return (
    <section className="screen">
      <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <h1>Клиенты</h1>
        <button type="button" className="btn btn--primary" onClick={() => setCreating((v) => !v)}>
          {creating ? 'Скрыть' : '+ Новый'}
        </button>
      </div>

      {creating && (
        <form
          className="subform"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <h2>Новый клиент</h2>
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
                  setCreating(false);
                  onOpenClient(duplicate.id);
                }}
              >
                Открыть карточку
              </button>
            </div>
          )}
          <label>
            Пожелания и особенности
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Форма ногтей, любимые оттенки, аллергии…"
            />
          </label>
          {error && <p className="error">{error}</p>}
          <button type="submit" className="btn btn--primary">
            Сохранить клиента
          </button>
        </form>
      )}

      <input
        type="search"
        placeholder="Поиск по имени или телефону"
        aria-label="Поиск по клиентам"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {clients === undefined ? null : filtered.length === 0 ? (
        <p className="empty">
          {clients.length === 0 ? 'Клиентов пока нет' : 'Никого не найдено'}
        </p>
      ) : (
        <ul className="visit-list">
          {filtered.map((c) => {
            const count = visitCounts?.get(c.id) ?? 0;
            return (
              <li key={c.id}>
                <button type="button" className="client-card" onClick={() => onOpenClient(c.id)}>
                  <span className="client-card__main">
                    <strong>{c.name}</strong>
                    {c.phone && <small>{c.phone}</small>}
                    {c.notes && <span className="client-card__notes">{c.notes}</span>}
                  </span>
                  <span className="hint">{count > 0 ? `Визитов: ${count}` : 'Нет визитов'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
