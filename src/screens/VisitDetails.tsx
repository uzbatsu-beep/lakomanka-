import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type Client, type Visit } from '../db';
import { cancelVisit } from '../data/repo';
import {
  datePart,
  formatDateLong,
  formatDuration,
  formatMoney,
  formatMoneyRange,
  formatRange,
  timePart,
} from '../lib/time';
import { visitEnd } from '../lib/visit';

interface Props {
  visit: Visit;
  onClose: () => void;
  onEdit: (visit: Visit, client?: Client) => void;
  onRepeat: (visit: Visit, client: Client) => void;
  onOpenClient: (clientId: string) => void;
  onMessage: (visit: Visit, client?: Client) => void;
  onCancelled: () => void;
}

export function VisitDetails({
  visit,
  onClose,
  onEdit,
  onRepeat,
  onOpenClient,
  onMessage,
  onCancelled,
}: Props) {
  const client = useLiveQuery(() => db.clients.get(visit.clientId), [visit.clientId]);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const handleCancel = async () => {
    await cancelVisit(visit.id);
    onCancelled();
  };

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="visit-details-title">
      <header className="sheet__header">
        <button type="button" className="link-btn" onClick={onClose}>
          Назад
        </button>
        <h2 id="visit-details-title">Запись</h2>
        <span />
      </header>

      <div className="sheet__body">
        {visit.status === 'cancelled' && <div className="notice notice--muted">Запись отменена</div>}

        <p className="big">
          {timePart(visit.start)}–{timePart(visitEnd(visit))}
          <small>{formatDateLong(datePart(visit.start))}</small>
        </p>

        <section>
          <button
            type="button"
            className="client-heading-btn"
            onClick={() => onOpenClient(visit.clientId)}
          >
            <h3>{client?.name ?? '…'} ›</h3>
          </button>
          {client?.phone && (
            <a className="link-btn" href={`tel:${client.phoneDigits}`}>
              {client.phone}
            </a>
          )}
          {client?.notes && <p className="client-note-inline">{client.notes}</p>}
        </section>

        <ul className="plain-list">
          {visit.services.map((s) => (
            <li key={s.serviceId}>
              <span className="grow">{s.name}</span>
              <small>{formatRange(s.minMinutes, s.maxMinutes)}</small>
              <span>{formatMoneyRange(s.minPrice, s.maxPrice)}</span>
            </li>
          ))}
        </ul>

        <dl className="summary">
          <dt>Резерв</dt>
          <dd>{formatDuration(visit.durationMinutes)}</dd>
          {visit.adjustment.kind !== 'none' && (
            <>
              <dt>Базовая цена</dt>
              <dd>{formatMoneyRange(visit.minBasePrice, visit.maxBasePrice)}</dd>
            </>
          )}
          {visit.adjustment.kind === 'discount' && (
            <>
              <dt>Скидка</dt>
              <dd>−{formatMoney(visit.adjustment.amount)}</dd>
            </>
          )}
          {visit.adjustment.kind === 'custom' && (
            <>
              <dt>Коррекция</dt>
              <dd>Индивидуальная цена</dd>
            </>
          )}
          <dt>Стоимость</dt>
          <dd className="summary__price">{formatMoneyRange(visit.agreedMinPrice, visit.agreedMaxPrice)}</dd>
        </dl>

        <div className="actions-col">
          <button
            type="button"
            className="btn btn--primary btn--wide"
            onClick={() => onMessage(visit, client)}
          >
            Написать клиенту
          </button>

          {visit.status === 'planned' && (
            <button
              type="button"
              className="btn btn--wide"
              onClick={() => onEdit(visit, client)}
            >
              Перенести или изменить
            </button>
          )}

          {client && (
            <button
              type="button"
              className="btn btn--wide"
              onClick={() => onRepeat(visit, client)}
            >
              Записать снова
            </button>
          )}

          {visit.status === 'planned' &&
            (!confirmCancel ? (
              <button
                type="button"
                className="btn btn--danger btn--wide"
                onClick={() => setConfirmCancel(true)}
              >
                Отменить запись
              </button>
            ) : (
              <div className="notice notice--warn">
                <p style={{ margin: '0 0 8px' }}>Отменить запись? Время в расписании освободится.</p>
                <div className="row">
                  <button type="button" className="btn btn--danger grow" onClick={() => void handleCancel()}>
                    Подтвердить отмену
                  </button>
                  <button type="button" className="btn grow" onClick={() => setConfirmCancel(false)}>
                    Оставить
                  </button>
                </div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
