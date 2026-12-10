import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type Visit } from '../db';
import { searchAllData } from '../lib/search';
import {
  datePart,
  formatDateShort,
  formatMoney,
  formatMoneyRange,
  formatRange,
  timePart,
} from '../lib/time';

interface Props {
  onClose: () => void;
  onOpenClient: (clientId: string) => void;
  onOpenVisit: (visit: Visit) => void;
  onOpenNote: (noteId: string) => void;
  onGoToServices: () => void;
  onGoToFinance: (mode: 'expenses' | 'materials') => void;
}

export function SearchSheet({
  onClose,
  onOpenClient,
  onOpenVisit,
  onOpenNote,
  onGoToServices,
  onGoToFinance,
}: Props) {
  const [query, setQuery] = useState('');

  const dataset = useLiveQuery(async () => {
    const [clients, visits, notes, services, materials, expenses] = await Promise.all([
      db.clients.toArray(),
      db.visits.toArray(),
      db.notes.toArray(),
      db.services.toArray(),
      db.materials.toArray(),
      db.expenses.toArray(),
    ]);
    return { clients, visits, notes, services, materials, expenses };
  }, []);

  const results = dataset ? searchAllData(query, dataset) : null;

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="global-search-title">
      <header className="sheet__header">
        <button type="button" className="link-btn" onClick={onClose}>
          Закрыть
        </button>
        <h2 id="global-search-title">Поиск</h2>
        <span />
      </header>

      <div className="sheet__body">
        <input
          type="search"
          aria-label="Поиск по всем данным"
          placeholder="Имя, телефон, услуга, материал, заметка…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />

        {!query.trim() ? (
          <p className="hint">
            Ищет сразу по клиентам (и их пожеланиям), записям, личным заметкам, услугам, расходным
            материалам и закупкам.
          </p>
        ) : results && results.totalCount === 0 ? (
          <p className="empty">Ничего не найдено</p>
        ) : results ? (
          <div className="screen">
            {results.clients.length > 0 && (
              <section className="search-group">
                <h3>Клиенты ({results.clients.length})</h3>
                <ul className="visit-list">
                  {results.clients.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="client-card"
                        onClick={() => onOpenClient(c.id)}
                      >
                        <span className="client-card__main">
                          <strong>{c.name}</strong>
                          {c.phone && <small>{c.phone}</small>}
                          {c.notes && <span className="client-card__notes">{c.notes}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {results.visits.length > 0 && (
              <section className="search-group">
                <h3>Записи ({results.visits.length})</h3>
                <ul className="visit-list">
                  {results.visits.map(({ visit: v, client }) => (
                    <li key={v.id}>
                      <button
                        type="button"
                        className={
                          v.status === 'cancelled' ? 'visit-card visit-card--cancelled' : 'visit-card'
                        }
                        onClick={() => onOpenVisit(v)}
                      >
                        <span className="visit-card__time">
                          {formatDateShort(datePart(v.start))}
                          <small>{timePart(v.start)}</small>
                        </span>
                        <span className="visit-card__body">
                          <strong>{client?.name ?? 'Клиент'}</strong>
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

            {results.notes.length > 0 && (
              <section className="search-group">
                <h3>Заметки и инструкции ({results.notes.length})</h3>
                <ul className="visit-list">
                  {results.notes.map((n) => (
                    <li key={n.id}>
                      <button
                        type="button"
                        className="client-card"
                        onClick={() => onOpenNote(n.id)}
                      >
                        <span className="client-card__main">
                          <strong>{n.title}</strong>
                          {n.content && <span className="client-card__notes">{n.content}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {results.services.length > 0 && (
              <section className="search-group">
                <h3>Услуги ({results.services.length})</h3>
                <ul className="visit-list">
                  {results.services.map((s) => (
                    <li key={s.id}>
                      <button type="button" className="client-card" onClick={onGoToServices}>
                        <span className="client-card__main">
                          <strong>{s.name}</strong>
                          <small>{formatRange(s.minMinutes, s.maxMinutes)}</small>
                        </span>
                        <strong>{formatMoneyRange(s.minPrice, s.maxPrice)}</strong>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {results.materials.length > 0 && (
              <section className="search-group">
                <h3>Материалы ({results.materials.length})</h3>
                <ul className="visit-list">
                  {results.materials.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        className="client-card"
                        onClick={() => onGoToFinance('materials')}
                      >
                        <span className="client-card__main">
                          <strong>{m.name}</strong>
                          <small>
                            Остаток: {m.quantity} {m.unit}
                          </small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {results.expenses.length > 0 && (
              <section className="search-group">
                <h3>Расходы ({results.expenses.length})</h3>
                <ul className="visit-list">
                  {results.expenses.map((e) => (
                    <li key={e.id}>
                      <button
                        type="button"
                        className="client-card"
                        onClick={() => onGoToFinance('expenses')}
                      >
                        <span className="client-card__main">
                          <strong>{e.title}</strong>
                          <small>
                            {formatDateShort(e.date)}
                            {e.note ? ` · ${e.note}` : ''}
                          </small>
                        </span>
                        <strong>{formatMoney(e.amount)}</strong>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
