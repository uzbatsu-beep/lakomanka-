import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Visit } from '../db';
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
}

/** Просмотр записи. Перенос, отмена и «Записать снова» появятся в DEV-04 */
export function VisitDetails({ visit, onClose }: Props) {
  const client = useLiveQuery(() => db.clients.get(visit.clientId), [visit.clientId]);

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
        <p className="big">
          {timePart(visit.start)}–{timePart(visitEnd(visit))}
          <small>{formatDateLong(datePart(visit.start))}</small>
        </p>

        <section>
          <h3>{client?.name ?? '…'}</h3>
          {client?.phone && (
            <a className="link-btn" href={`tel:${client.phoneDigits}`}>
              {client.phone}
            </a>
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
          <dt>Стоимость</dt>
          <dd className="summary__price">{formatMoneyRange(visit.agreedMinPrice, visit.agreedMaxPrice)}</dd>
        </dl>
      </div>
    </div>
  );
}
