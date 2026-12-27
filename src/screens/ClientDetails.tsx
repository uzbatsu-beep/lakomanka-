import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type Client, type Visit } from '../db';
import { ValidationError, updateClient, visitsByClient } from '../data/repo';
import { isVisitPaid } from '../lib/finance';
import { telegramPhoneUrl, whatsappUrl } from '../lib/phone';
import {
  datePart,
  formatDateShort,
  formatMoney,
  formatMoneyRange,
  timePart,
  toDateTimeKey,
} from '../lib/time';
import { visitEnd } from '../lib/visit';

interface Props {
  clientId: string;
  onClose: () => void;
  onOpenVisit: (visit: Visit) => void;
  onNewVisit: (client: Client) => void;
  onMessageRepeat: (client: Client, lastVisit?: Visit) => void;
}

export function ClientDetails({ clientId, onClose, onOpenVisit, onNewVisit, onMessageRepeat }: Props) {
  const client = useLiveQuery(
    async () => (await db.clients.get(clientId)) ?? null,
    [clientId],
  );
  const visits = useLiveQuery(() => visitsByClient(clientId), [clientId]);

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const startEdit = () => {
    if (!client) return;
    setName(client.name);
    setPhone(client.phone);
    setNotes(client.notes ?? '');
    setError(null);
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!client) return;
    try {
      await updateClient(client.id, { name, phone, notes });
      setEditing(false);
      setError(null);
    } catch (e) {
      setError(e instanceof ValidationError ? e.message : 'Не удалось сохранить изменения');
    }
  };

  const nowKey = toDateTimeKey(new Date());
  const statusLabel = (v: Visit) => {
    if (v.status === 'cancelled') return 'Отменён';
    return v.start >= nowKey ? 'Предстоит' : 'Завершён';
  };

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="client-details-title">
      <header className="sheet__header">
        <button type="button" className="link-btn" onClick={onClose}>
          Назад
        </button>
        <h2 id="client-details-title">Карточка клиента</h2>
        {client && !editing ? (
          <button type="button" className="link-btn" style={{ justifySelf: 'end' }} onClick={startEdit}>
            Изменить
          </button>
        ) : (
          <span />
        )}
      </header>

      <div className="sheet__body">
        {client === undefined ? null : client === null ? (
          <p className="empty">Клиент не найден</p>
        ) : editing ? (
          <form
            className="subform"
            onSubmit={(e) => {
              e.preventDefault();
              void saveEdit();
            }}
          >
            <label>
              Имя
              <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </label>
            <label>
              Телефон
              <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label>
              Пожелания и особенности
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Форма ногтей, любимые оттенки, аллергии…"
              />
            </label>
            {error && <p className="error">{error}</p>}
            <div className="row">
              <button type="submit" className="btn btn--primary grow">
                Сохранить
              </button>
              <button type="button" className="btn grow" onClick={() => setEditing(false)}>
                Отмена
              </button>
            </div>
          </form>
        ) : (
          <>
            <section>
              <h1>{client.name}</h1>
              {client.phone ? (
                <div className="contact-links">
                  <a className="link-btn" href={`tel:${client.phoneDigits}`}>
                    {client.phone}
                  </a>
                  {whatsappUrl(client.phone) && (
                    <a
                      className="pill"
                      href={whatsappUrl(client.phone)!}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      WhatsApp
                    </a>
                  )}
                  {telegramPhoneUrl(client.phone) && (
                    <a
                      className="pill"
                      href={telegramPhoneUrl(client.phone)!}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Telegram
                    </a>
                  )}
                </div>
              ) : (
                <p className="hint">Телефон не указан</p>
              )}
            </section>

            <section className="subform">
              <h3>Пожелания и особенности</h3>
              {client.notes ? (
                <p className="notes-text">{client.notes}</p>
              ) : (
                <p className="hint">Пока пусто. Нажмите «Изменить», чтобы записать пожелания.</p>
              )}
            </section>

            <div className="actions-col">
              <button
                type="button"
                className="btn btn--primary btn--wide"
                onClick={() => onNewVisit(client)}
              >
                Записать на визит
              </button>
              <button
                type="button"
                className="btn btn--wide"
                onClick={() =>
                  onMessageRepeat(
                    client,
                    visits?.find((v) => v.status === 'planned'),
                  )
                }
              >
                Написать о повторном визите
              </button>
            </div>

            <section className="screen" style={{ gap: '10px' }}>
              <h3>История посещений ({visits?.length ?? 0})</h3>
              {visits === undefined ? null : visits.length === 0 ? (
                <p className="empty">Визитов пока нет</p>
              ) : (
                <ul className="visit-list">
                  {visits.map((v) => (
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
                          <small>
                            {timePart(v.start)}–{timePart(visitEnd(v))}
                          </small>
                        </span>
                        <span className="visit-card__body">
                          <strong>{v.services.map((s) => s.name).join(' + ')}</strong>
                          <span>{statusLabel(v)}</span>
                        </span>
                        <span
                          className={
                            isVisitPaid(v)
                              ? 'visit-card__price visit-card__price--paid'
                              : 'visit-card__price'
                          }
                        >
                          {isVisitPaid(v)
                            ? `✓ ${formatMoney(v.paidAmount!)}`
                            : formatMoneyRange(v.agreedMinPrice, v.agreedMaxPrice)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
