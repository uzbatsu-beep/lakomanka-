import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, type Client, type Visit } from '../db';
import { ValidationError, cancelVisit, clearVisitPayment, recordVisitPayment } from '../data/repo';
import { isVisitPaid } from '../lib/finance';
import { telegramPhoneUrl, whatsappUrl } from '../lib/phone';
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
  visit: initialVisit,
  onClose,
  onEdit,
  onRepeat,
  onOpenClient,
  onMessage,
  onCancelled,
}: Props) {
  const visit = useLiveQuery(() => db.visits.get(initialVisit.id), [initialVisit.id]) ?? initialVisit;
  const client = useLiveQuery(() => db.clients.get(visit.clientId), [visit.clientId]);

  const paid = isVisitPaid(visit);
  const [editingPayment, setEditingPayment] = useState(false);
  const [amountInput, setAmountInput] = useState(() =>
    String(visit.paidAmount ?? visit.agreedMinPrice),
  );
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  useEffect(() => {
    if (!editingPayment) {
      setAmountInput(String(visit.paidAmount ?? visit.agreedMinPrice));
    }
  }, [visit.paidAmount, visit.agreedMinPrice, editingPayment]);

  const handleSavePayment = async () => {
    const parsed = amountInput.trim() === '' ? NaN : Number(amountInput);
    try {
      await recordVisitPayment(visit.id, parsed);
      setEditingPayment(false);
      setPaymentError(null);
    } catch (e) {
      setPaymentError(e instanceof ValidationError ? e.message : 'Не удалось сохранить оплату');
    }
  };

  const handleClearPayment = async () => {
    await clearVisitPayment(visit.id);
    setEditingPayment(false);
    setPaymentError(null);
  };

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
          )}
          {client?.notes && <p className="client-note-inline">{client.notes}</p>}
          {visit.note && (
            <p className="visit-note-box">
              <strong>К этому визиту:</strong> {visit.note}
            </p>
          )}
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
          <dt>Договорённость</dt>
          <dd className="summary__price">{formatMoneyRange(visit.agreedMinPrice, visit.agreedMaxPrice)}</dd>
        </dl>

        {visit.status === 'planned' && (
          <section className="subform">
            <h3>Фактическая оплата</h3>
            {paid && !editingPayment ? (
              <div className="payment-done">
                <strong className="payment-done__sum">✓ Оплачено: {formatMoney(visit.paidAmount!)}</strong>
                <div className="row">
                  <button
                    type="button"
                    className="btn grow"
                    onClick={() => {
                      setAmountInput(String(visit.paidAmount ?? visit.agreedMinPrice));
                      setEditingPayment(true);
                    }}
                  >
                    Изменить сумму
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void handleClearPayment()}
                  >
                    Сбросить
                  </button>
                </div>
              </div>
            ) : (
              <form
                className="screen"
                style={{ gap: '10px' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSavePayment();
                }}
              >
                <label>
                  Получено от клиента, ₽
                  <input
                    inputMode="numeric"
                    value={amountInput}
                    onChange={(e) => {
                      setAmountInput(e.target.value);
                      setPaymentError(null);
                    }}
                  />
                </label>
                {visit.agreedMinPrice !== visit.agreedMaxPrice && (
                  <div className="pill-row">
                    <button
                      type="button"
                      className="pill"
                      onClick={() => setAmountInput(String(visit.agreedMinPrice))}
                    >
                      {formatMoney(visit.agreedMinPrice)}
                    </button>
                    <button
                      type="button"
                      className="pill"
                      onClick={() => setAmountInput(String(visit.agreedMaxPrice))}
                    >
                      {formatMoney(visit.agreedMaxPrice)}
                    </button>
                  </div>
                )}
                {paymentError && <p className="error">{paymentError}</p>}
                <div className="row">
                  <button type="submit" className="btn btn--primary grow">
                    {paid ? 'Сохранить оплату' : 'Отметить оплату'}
                  </button>
                  {editingPayment && (
                    <button type="button" className="btn" onClick={() => setEditingPayment(false)}>
                      Отмена
                    </button>
                  )}
                </div>
              </form>
            )}
          </section>
        )}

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
