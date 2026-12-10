import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, type Material, type Visit } from '../db';
import {
  ValidationError,
  addExpense,
  addMaterial,
  adjustMaterialQuantity,
  archiveMaterial,
  deleteExpense,
  getWorkingDays,
  updateMaterial,
} from '../data/repo';
import { computeMonthUtilization, computePopularServices } from '../lib/analytics';
import {
  findLowStockMaterials,
  isLowStock,
  summarizeDayFinance,
  summarizeMonthExpenses,
  summarizeMonthFinance,
} from '../lib/finance';
import { WEEKDAY_SHORT } from '../lib/schedule';
import {
  addDays,
  addMonths,
  datePart,
  formatDateLong,
  formatDateShort,
  formatDuration,
  formatMoney,
  formatMoneyRange,
  formatMonthLong,
  monthPart,
  timePart,
  toDateTimeKey,
  today,
} from '../lib/time';
import { visitEnd } from '../lib/visit';

export type FinanceMode = 'income' | 'expenses' | 'materials' | 'overview';

interface Props {
  initialMode?: FinanceMode;
  onOpenVisit: (visit: Visit) => void;
  onOpenDay: (date: string) => void;
}

const toInt = (s: string) => (s.trim() === '' ? NaN : Number(s));

export function FinanceView({ initialMode, onOpenVisit, onOpenDay }: Props) {
  const [mode, setMode] = useState<FinanceMode>(initialMode ?? 'income');
  useEffect(() => {
    if (initialMode) setMode(initialMode);
  }, [initialMode]);
  const [selectedDate, setSelectedDate] = useState(today());
  const [selectedMonth, setSelectedMonth] = useState(monthPart(today()));
  const [popularScope, setPopularScope] = useState<'month' | 'all'>('month');

  // Форма расхода
  const [expDate, setExpDate] = useState(today());
  const [expAmount, setExpAmount] = useState('');
  const [expMaterialId, setExpMaterialId] = useState('');
  const [expQtyAdded, setExpQtyAdded] = useState('1');
  const [expTitle, setExpTitle] = useState('');
  const [expNote, setExpNote] = useState('');
  const [expError, setExpError] = useState<string | null>(null);

  // Форма материала
  const [editingMatId, setEditingMatId] = useState<string | null>(null);
  const [matName, setMatName] = useState('');
  const [matUnit, setMatUnit] = useState('шт.');
  const [matQty, setMatQty] = useState('0');
  const [matMinQty, setMatMinQty] = useState('1');
  const [matError, setMatError] = useState<string | null>(null);

  const data = useLiveQuery(async () => {
    const [visits, clients, materials, expenses, workingDays, closedPeriods] = await Promise.all([
      db.visits.toArray(),
      db.clients.toArray(),
      db.materials.toArray(),
      db.expenses.toArray(),
      getWorkingDays(),
      db.closedPeriods.toArray(),
    ]);
    const activeMats = materials
      .filter((m) => !m.archived)
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    return {
      visits,
      clientsById: new Map(clients.map((c) => [c.id, c])),
      materials: activeMats,
      materialsById: new Map(materials.map((m) => [m.id, m])),
      expenses,
      workingDays,
      closedPeriods,
    };
  }, []);

  const changeDate = (nextDate: string) => {
    setSelectedDate(nextDate);
    setSelectedMonth(monthPart(nextDate));
  };

  if (!data) return null;

  const nowKey = toDateTimeKey(new Date());
  const day = summarizeDayFinance(data.visits, selectedDate);
  const month = summarizeMonthFinance(data.visits, selectedMonth, nowKey);
  const monthExpenses = summarizeMonthExpenses(data.expenses, selectedMonth);
  const netProfit = month.earned - monthExpenses.totalExpenses;
  const lowStock = findLowStockMaterials(data.materials);
  const utilization = computeMonthUtilization(
    selectedMonth,
    data.visits,
    data.workingDays,
    data.closedPeriods,
  );
  const popular = computePopularServices(
    data.visits,
    popularScope === 'month' ? selectedMonth : 'all',
  );
  const topServiceCount = popular.items[0]?.count ?? 1;
  const activeWeekdays = utilization.byWeekday.filter(
    (w) => w.availableMinutes > 0 || w.visitsCount > 0,
  );
  const isToday = selectedDate === today();

  const submitExpense = async () => {
    try {
      const qty =
        expMaterialId && expQtyAdded.trim() !== '' ? toInt(expQtyAdded) : undefined;
      await addExpense({
        date: expDate,
        title: expTitle,
        amount: toInt(expAmount),
        materialId: expMaterialId || undefined,
        quantityAdded: qty,
        note: expNote,
      });
      setExpAmount('');
      setExpTitle('');
      setExpNote('');
      setExpMaterialId('');
      setExpQtyAdded('1');
      setExpError(null);
      setSelectedMonth(monthPart(expDate));
    } catch (e) {
      setExpError(e instanceof ValidationError ? e.message : 'Не удалось сохранить расход');
    }
  };

  const resetMaterialForm = () => {
    setEditingMatId(null);
    setMatName('');
    setMatUnit('шт.');
    setMatQty('0');
    setMatMinQty('1');
    setMatError(null);
  };

  const startEditMaterial = (m: Material) => {
    setEditingMatId(m.id);
    setMatName(m.name);
    setMatUnit(m.unit);
    setMatQty(String(m.quantity));
    setMatMinQty(String(m.minQuantity));
    setMatError(null);
  };

  const submitMaterial = async () => {
    try {
      const draft = {
        name: matName,
        unit: matUnit,
        quantity: toInt(matQty),
        minQuantity: toInt(matMinQty),
      };
      if (editingMatId) {
        await updateMaterial(editingMatId, draft);
      } else {
        await addMaterial(draft);
      }
      resetMaterialForm();
    } catch (e) {
      setMatError(e instanceof ValidationError ? e.message : 'Не удалось сохранить материал');
    }
  };

  const openRestockExpense = (m: Material) => {
    setExpMaterialId(m.id);
    setExpTitle(m.name);
    setExpQtyAdded('1');
    setExpError(null);
    setMode('expenses');
  };

  const selectedExpenseMaterial = expMaterialId ? data.materialsById.get(expMaterialId) : undefined;

  return (
    <section className="screen">
      <h1>Деньги и материалы</h1>

      <div className="segmented" role="tablist" aria-label="Раздел финансов">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'income'}
          onClick={() => setMode('income')}
        >
          Доходы
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'expenses'}
          onClick={() => setMode('expenses')}
        >
          Расходы
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'materials'}
          onClick={() => setMode('materials')}
        >
          Материалы{lowStock.length > 0 ? ` (${lowStock.length})` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'overview'}
          onClick={() => setMode('overview')}
        >
          Обзор
        </button>
      </div>

      {mode !== 'materials' && lowStock.length > 0 && (
        <div className="notice notice--warn backup-banner" role="status">
          <span>
            Заканчиваются материалы ({lowStock.length}):{' '}
            <strong>{lowStock.map((m) => m.name).join(', ')}</strong>
          </span>
          <button type="button" className="link-btn" onClick={() => setMode('materials')}>
            Открыть
          </button>
        </div>
      )}

      {mode === 'income' && (
        <>
          <section className="subform finance-card">
            <div className="day-header">
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label="Предыдущий день заработка"
                onClick={() => changeDate(addDays(selectedDate, -1))}
              >
                ‹
              </button>
              <div className="day-header__title">
                <span className="hint">{isToday ? 'За сегодня' : 'За день'}</span>
                <label className="day-header__date">
                  <strong>{formatDateLong(selectedDate)}</strong>
                  <input
                    type="date"
                    aria-label="Дата для расчёта заработка"
                    value={selectedDate}
                    onChange={(e) => e.target.value && changeDate(e.target.value)}
                  />
                </label>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label="Следующий день заработка"
                onClick={() => changeDate(addDays(selectedDate, 1))}
              >
                ›
              </button>
            </div>

            <p className="finance-amount" data-testid="day-earned">
              {formatMoney(day.earned)}
            </p>
            <p className="hint">
              {day.totalPlannedCount === 0
                ? 'Записей на этот день нет'
                : `Оплачено визитов: ${day.paidCount} из ${day.totalPlannedCount}`}
            </p>
            {day.unpaidCount > 0 && (
              <p className="hint">
                С учётом неоплаченных записей: {formatMoneyRange(day.expectedMin, day.expectedMax)}
              </p>
            )}
          </section>

          <section className="subform finance-card">
            <div className="day-header">
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label="Предыдущий месяц"
                onClick={() => setSelectedMonth((m) => addMonths(m, -1))}
              >
                ‹
              </button>
              <div className="day-header__title">
                <span className="hint">За месяц</span>
                <div>
                  <strong>{formatMonthLong(selectedMonth)}</strong>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label="Следующий месяц"
                onClick={() => setSelectedMonth((m) => addMonths(m, 1))}
              >
                ›
              </button>
            </div>

            <p className="finance-amount" data-testid="month-earned">
              {formatMoney(month.earned)}
            </p>
            <p className="hint">
              {month.totalPlannedCount === 0
                ? 'В этом месяце пока нет записей'
                : `Оплачено визитов: ${month.paidCount} из ${month.totalPlannedCount}`}
            </p>

            {(monthExpenses.totalExpenses > 0 || month.earned > 0) && (
              <dl className="summary" style={{ textAlign: 'left' }}>
                <dt>Расходы на материалы</dt>
                <dd data-testid="month-expenses">{formatMoney(monthExpenses.totalExpenses)}</dd>
                <dt>Чистый остаток</dt>
                <dd data-testid="month-net">
                  <strong>{formatMoney(netProfit)}</strong>
                </dd>
              </dl>
            )}
          </section>

          {month.unpaidPastVisits.length > 0 && (
            <section className="screen" style={{ gap: '8px' }}>
              <h2>Не отмечена оплата ({month.unpaidPastVisits.length})</h2>
              <p className="hint">Прошедшие записи без фактической суммы — нажмите, чтобы отметить оплату:</p>
              <ul className="visit-list">
                {month.unpaidPastVisits.map((v) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      className="visit-card visit-card--unpaid"
                      onClick={() => onOpenVisit(v)}
                    >
                      <span className="visit-card__time">
                        {formatDateShort(datePart(v.start))}
                        <small>
                          {timePart(v.start)}–{timePart(visitEnd(v))}
                        </small>
                      </span>
                      <span className="visit-card__body">
                        <strong>{data.clientsById.get(v.clientId)?.name ?? '…'}</strong>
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

          {month.days.length > 0 && (
            <section className="screen" style={{ gap: '8px' }}>
              <h2>По дням месяца</h2>
              <ul className="plain-list">
                {month.days.map((d) => (
                  <li key={d.date}>
                    <button type="button" className="finance-day-row" onClick={() => onOpenDay(d.date)}>
                      <span className="grow">
                        <strong>{formatDateShort(d.date)}</strong>
                        <small>
                          {' '}
                          · оплачено {d.paidCount} из {d.totalPlannedCount}
                        </small>
                      </span>
                      <strong>{formatMoney(d.earned)}</strong>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {mode === 'expenses' && (
        <>
          <section className="subform finance-card">
            <div className="day-header">
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label="Предыдущий месяц расходов"
                onClick={() => setSelectedMonth((m) => addMonths(m, -1))}
              >
                ‹
              </button>
              <div className="day-header__title">
                <span className="hint">Расходы за месяц</span>
                <div>
                  <strong>{formatMonthLong(selectedMonth)}</strong>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label="Следующий месяц расходов"
                onClick={() => setSelectedMonth((m) => addMonths(m, 1))}
              >
                ›
              </button>
            </div>
            <p className="finance-amount" data-testid="expenses-total">
              {formatMoney(monthExpenses.totalExpenses)}
            </p>
            <p className="hint">Закупок за месяц: {monthExpenses.count}</p>
          </section>

          <form
            className="subform"
            onSubmit={(e) => {
              e.preventDefault();
              void submitExpense();
            }}
          >
            <h2>Новый расход</h2>
            <div className="row">
              <label className="grow">
                Дата закупки
                <input
                  type="date"
                  value={expDate}
                  onChange={(e) => e.target.value && setExpDate(e.target.value)}
                />
              </label>
              <label className="grow">
                Сумма, ₽
                <input
                  inputMode="numeric"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                />
              </label>
            </div>

            {data.materials.length > 0 && (
              <label>
                Пополнить материал из списка
                <select
                  value={expMaterialId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setExpMaterialId(nextId);
                    const mat = nextId ? data.materialsById.get(nextId) : undefined;
                    if (mat && !expTitle.trim()) setExpTitle(mat.name);
                  }}
                >
                  <option value="">Без привязки к остаткам</option>
                  {data.materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (сейчас: {m.quantity} {m.unit})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {selectedExpenseMaterial && (
              <label>
                Добавить к остатку, {selectedExpenseMaterial.unit}
                <input
                  inputMode="numeric"
                  value={expQtyAdded}
                  onChange={(e) => setExpQtyAdded(e.target.value)}
                />
              </label>
            )}

            <label>
              Что куплено
              <input
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                placeholder={selectedExpenseMaterial ? selectedExpenseMaterial.name : 'База, пилки, перчатки…'}
              />
            </label>

            <label>
              Комментарий (необязательно)
              <input
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                placeholder="Магазин, оттенок…"
              />
            </label>

            {expError && <p className="error">{expError}</p>}
            <button type="submit" className="btn btn--primary">
              Добавить расход
            </button>
          </form>

          {monthExpenses.items.length === 0 ? (
            <p className="empty">В этом месяце расходов пока нет</p>
          ) : (
            <ul className="plain-list">
              {monthExpenses.items.map((e) => {
                const mat = e.materialId ? data.materialsById.get(e.materialId) : undefined;
                return (
                  <li key={e.id}>
                    <span className="grow">
                      <strong>{e.title}</strong>
                      <small> · {formatDateShort(e.date)}</small>
                      {e.quantityAdded && (
                        <small>
                          {' '}
                          (+{e.quantityAdded} {mat?.unit ?? 'ед.'})
                        </small>
                      )}
                      {e.note && <small> · {e.note}</small>}
                    </span>
                    <strong>{formatMoney(e.amount)}</strong>
                    <button
                      type="button"
                      className="icon-btn icon-btn--small"
                      aria-label={`Удалить расход «${e.title}»`}
                      onClick={() => void deleteExpense(e.id)}
                    >
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {mode === 'materials' && (
        <>
          {lowStock.length > 0 && (
            <div className="notice notice--warn" role="alert">
              <strong>Пора пополнить ({lowStock.length})</strong>
              <ul className="affected-list" style={{ marginTop: '6px' }}>
                {lowStock.map((m) => (
                  <li key={m.id} className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>
                      {m.name}: <strong>{m.quantity} {m.unit}</strong> (порог {m.minQuantity})
                    </span>
                    <button type="button" className="link-btn" onClick={() => openRestockExpense(m)}>
                      Закупить
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.materials.length === 0 ? (
            <p className="empty">Список расходных материалов пока пуст</p>
          ) : (
            <ul className="visit-list">
              {data.materials.map((m) => {
                const low = isLowStock(m);
                return (
                  <li key={m.id} className={low ? 'material-card material-card--low' : 'material-card'}>
                    <div className="material-card__top">
                      <div className="visit-card__body">
                        <strong>{m.name}</strong>
                        <span>
                          Остаток: <strong>{m.quantity} {m.unit}</strong> · порог: {m.minQuantity} {m.unit}
                        </span>
                        {low && (
                          <em className="badge-warn">
                            {m.quantity === 0 ? 'Закончился — нужно купить' : 'Заканчивается — пора пополнить'}
                          </em>
                        )}
                      </div>
                      <div className="material-stepper">
                        <button
                          type="button"
                          className="icon-btn icon-btn--stepper"
                          aria-label={`Списать 1 «${m.name}»`}
                          disabled={m.quantity === 0}
                          onClick={() => void adjustMaterialQuantity(m.id, -1)}
                        >
                          −
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn--stepper"
                          aria-label={`Добавить 1 «${m.name}»`}
                          onClick={() => void adjustMaterialQuantity(m.id, 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <div className="material-card__actions">
                      <button type="button" className="link-btn" onClick={() => openRestockExpense(m)}>
                        Закупить
                      </button>
                      <button
                        type="button"
                        className="link-btn"
                        aria-label={`Изменить «${m.name}»`}
                        onClick={() => startEditMaterial(m)}
                      >
                        Изм.
                      </button>
                      <button
                        type="button"
                        className="link-btn"
                        aria-label={`Убрать «${m.name}»`}
                        onClick={() => {
                          if (editingMatId === m.id) resetMaterialForm();
                          void archiveMaterial(m.id);
                        }}
                      >
                        Убрать
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <form
            className="subform"
            onSubmit={(e) => {
              e.preventDefault();
              void submitMaterial();
            }}
          >
            <h2>{editingMatId ? 'Редактирование материала' : 'Новый материал'}</h2>
            <div className="row">
              <label className="grow">
                Название материала
                <input
                  value={matName}
                  onChange={(e) => setMatName(e.target.value)}
                  placeholder="База каучуковая"
                />
              </label>
              <label style={{ width: '96px' }}>
                Ед. изм.
                <input
                  value={matUnit}
                  onChange={(e) => setMatUnit(e.target.value)}
                  placeholder="шт."
                />
              </label>
            </div>
            <div className="row">
              <label className="grow">
                Остаток сейчас
                <input
                  inputMode="numeric"
                  value={matQty}
                  onChange={(e) => setMatQty(e.target.value)}
                />
              </label>
              <label className="grow">
                Предупреждать при ≤
                <input
                  inputMode="numeric"
                  value={matMinQty}
                  onChange={(e) => setMatMinQty(e.target.value)}
                />
              </label>
            </div>
            {matError && <p className="error">{matError}</p>}
            <div className="row">
              <button type="submit" className="btn btn--primary grow">
                {editingMatId ? 'Сохранить изменения' : 'Добавить материал'}
              </button>
              {editingMatId && (
                <button type="button" className="btn" onClick={resetMaterialForm}>
                  Отмена
                </button>
              )}
            </div>
          </form>
        </>
      )}

      {mode === 'overview' && (
        <>
          <section className="subform finance-card">
            <div className="day-header">
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label="Предыдущий месяц аналитики"
                onClick={() => setSelectedMonth((m) => addMonths(m, -1))}
              >
                ‹
              </button>
              <div className="day-header__title">
                <span className="hint">Загрузка расписания</span>
                <div>
                  <strong>{formatMonthLong(selectedMonth)}</strong>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label="Следующий месяц аналитики"
                onClick={() => setSelectedMonth((m) => addMonths(m, 1))}
              >
                ›
              </button>
            </div>

            <p className="finance-amount" data-testid="utilization-percent">
              {utilization.utilizationPercent}%
            </p>
            <div className="bar-track" aria-hidden="true">
              <div
                className="bar-fill"
                style={{ width: `${Math.min(100, utilization.utilizationPercent)}%` }}
              />
            </div>

            <dl className="summary" style={{ textAlign: 'left' }}>
              <dt>Рабочих дней</dt>
              <dd>{utilization.workingDaysCount}</dd>
              <dt>Занято записями</dt>
              <dd>
                {formatDuration(utilization.bookedMinutes)} ({utilization.visitsCount} зап.)
              </dd>
              <dt>Рабочее время всего</dt>
              <dd>{formatDuration(utilization.availableMinutes)}</dd>
              <dt>Свободно в графике</dt>
              <dd>{formatDuration(utilization.freeMinutes)}</dd>
            </dl>

            {activeWeekdays.length > 0 && (
              <div className="weekday-bars">
                <h3 style={{ textAlign: 'left' }}>По дням недели</h3>
                {activeWeekdays.map((w) => (
                  <div key={w.weekday} className="weekday-bar-row">
                    <span className="weekday-bar-row__label">{WEEKDAY_SHORT[w.weekday]}</span>
                    <div className="bar-track grow" aria-hidden="true">
                      <div
                        className="bar-fill"
                        style={{ width: `${Math.min(100, w.utilizationPercent)}%` }}
                      />
                    </div>
                    <span className="weekday-bar-row__val">
                      {w.utilizationPercent}% <small>({w.visitsCount})</small>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="subform">
            <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <h2>Популярные услуги</h2>
              <div className="pill-row" role="tablist" aria-label="Период статистики услуг">
                <button
                  type="button"
                  role="tab"
                  aria-selected={popularScope === 'month'}
                  className={popularScope === 'month' ? 'pill pill--active' : 'pill'}
                  onClick={() => setPopularScope('month')}
                >
                  Месяц
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={popularScope === 'all'}
                  className={popularScope === 'all' ? 'pill pill--active' : 'pill'}
                  onClick={() => setPopularScope('all')}
                >
                  Всё время
                </button>
              </div>
            </div>

            {popular.items.length === 0 ? (
              <p className="empty">Пока нет записей для оценки популярности услуг</p>
            ) : (
              <ul className="popular-list">
                {popular.items.map((item) => (
                  <li key={item.serviceId} className="popular-row">
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <strong>{item.name}</strong>
                      <span className="hint">
                        {item.count} зап. · {item.visitSharePercent}%
                        {item.paidRevenue > 0 ? ` · ${formatMoney(item.paidRevenue)}` : ''}
                      </span>
                    </div>
                    <div className="bar-track" aria-hidden="true">
                      <div
                        className="bar-fill"
                        style={{ width: `${Math.round((item.count / topServiceCount) * 100)}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </section>
  );
}
