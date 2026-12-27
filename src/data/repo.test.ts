import { afterEach, describe, expect, it } from 'vitest';
import { PlannerDb } from '../db';
import { snapshot } from '../lib/visit';
import {
  ConflictError,
  ValidationError,
  activeMaterials,
  activeServices,
  addClient,
  addClosedPeriod,
  addExpense,
  addMaterial,
  addNote,
  addService,
  adjustMaterialQuantity,
  allNotes,
  cancelVisit,
  clearVisitPayment,
  createVisit,
  deleteExpense,
  deleteNote,
  findAffectedVisits,
  recordVisitPayment,
  saveWorkingDay,
  searchClients,
  seedDefaultServices,
  toggleNotePinned,
  updateClient,
  updateNote,
  updateService,
  updateVisit,
  visitsByClient,
  visitsOnDate,
} from './repo';

const db = new PlannerDb('lakomanka-repo-test');
afterEach(() => db.delete().then(() => db.open()));

describe('repo', () => {
  it('DEV-01: услуга, клиент и визит сохраняются и видны в календаре дня после переоткрытия', async () => {
    const service = await addService(
      { name: 'Маникюр', minPrice: 1500, maxPrice: 2000, minMinutes: 60, maxMinutes: 90 },
      db,
    );
    const client = await addClient('Анна', '+7 (912) 345-67-89', db);
    await createVisit(
      { clientId: client.id, start: '2026-12-09T10:00', durationMinutes: 90, services: [snapshot(service)] },
      db,
    );

    db.close();
    const reopened = new PlannerDb('lakomanka-repo-test');
    const day = await visitsOnDate('2026-12-09', reopened);
    expect(day).toHaveLength(1);
    expect(day[0]).toMatchObject({
      clientId: client.id,
      minBasePrice: 1500,
      maxBasePrice: 2000,
      agreedMinPrice: 1500,
      agreedMaxPrice: 2000,
    });
    expect(await visitsOnDate('2026-12-10', reopened)).toHaveLength(0);
    reopened.close();
    await db.open();
  });

  it('проверяет услугу по правилу 1 и скрывает архивные', async () => {
    await expect(
      addService({ name: 'X', minPrice: 100, maxPrice: 100, minMinutes: 90, maxMinutes: 60 }, db),
    ).rejects.toThrow(ValidationError);
    await expect(
      addService({ name: 'X', minPrice: 2000, maxPrice: 1500, minMinutes: 60, maxMinutes: 90 }, db),
    ).rejects.toThrow(ValidationError);
    await addService({ name: 'Педикюр', minPrice: 2000, maxPrice: 2500, minMinutes: 90, maxMinutes: 120 }, db);
    expect((await activeServices(db)).map((s) => s.name)).toEqual(['Педикюр']);
  });

  it('QA-03: находит клиента по части номера в любом формате', async () => {
    const anna = await addClient('Анна', '+7 912 345-67-89', db);
    await addClient('Ольга', '8 (900) 111-22-33', db);
    expect((await searchClients('345 67', 20, db)).map((c) => c.id)).toEqual([anna.id]);
    expect(await searchClients('', 20, db)).toHaveLength(2);
  });

  it('не сохраняет пересекающийся визит, но разрешает вплотную', async () => {
    const service = await addService(
      { name: 'Маникюр', minPrice: 1500, maxPrice: 1500, minMinutes: 60, maxMinutes: 60 },
      db,
    );
    const client = await addClient('Анна', '', db);
    const base = { clientId: client.id, durationMinutes: 60, services: [snapshot(service)] };

    await createVisit({ ...base, start: '2026-12-09T10:00' }, db);
    await expect(createVisit({ ...base, start: '2026-12-09T10:30' }, db)).rejects.toThrow(ConflictError);
    await createVisit({ ...base, start: '2026-12-09T11:00' }, db);
    expect(await visitsOnDate('2026-12-09', db)).toHaveLength(2);
  });

  it('QA-07: не даёт записать в отпуск и находит затронутые записи при изменении графика', async () => {
    const service = await addService(
      { name: 'Маникюр', minPrice: 1500, maxPrice: 1500, minMinutes: 60, maxMinutes: 60 },
      db,
    );
    const client = await addClient('Анна', '', db);
    await createVisit(
      { clientId: client.id, start: '2026-12-10T10:00', durationMinutes: 60, services: [snapshot(service)] },
      db,
    );

    await addClosedPeriod({ kind: 'vacation', start: '2026-12-10T00:00', end: '2026-12-12T00:00' }, db);
    await expect(
      createVisit(
        { clientId: client.id, start: '2026-12-11T10:00', durationMinutes: 60, services: [snapshot(service)] },
        db,
      ),
    ).rejects.toThrow(ValidationError);

    const affected = await findAffectedVisits('2026-12-09', db);
    expect(affected).toHaveLength(1);
    expect(affected[0]?.start).toBe('2026-12-10T10:00');

    // Сокращение рабочего дня также помечает визит как затронутый
    await saveWorkingDay({ weekday: 2, isWorking: true, start: '12:00', end: '18:00' }, db);
    await createVisit(
      { clientId: client.id, start: '2026-12-09T12:00', durationMinutes: 60, services: [snapshot(service)] },
      db,
    );
    await saveWorkingDay({ weekday: 2, isWorking: false, start: '12:00', end: '18:00' }, db);
    expect(await findAffectedVisits('2026-12-09', db)).toHaveLength(2);
  });

  it('QA-04: правка каталога не меняет цену уже сохранённого визита с индивидуальной ценой', async () => {
    const s1 = await addService({ name: 'Снятие', minPrice: 500, maxPrice: 500, minMinutes: 15, maxMinutes: 20 }, db);
    const s2 = await addService({ name: 'Маникюр', minPrice: 1500, maxPrice: 1500, minMinutes: 60, maxMinutes: 90 }, db);
    const client = await addClient('Анна', '', db);

    const visit = await createVisit(
      {
        clientId: client.id,
        start: '2026-12-09T10:00',
        durationMinutes: 90,
        services: [snapshot(s1), snapshot(s2)],
        adjustment: { kind: 'custom', total: 1600 },
      },
      db,
    );

    await updateService(s2.id, { name: 'Маникюр', minPrice: 2200, maxPrice: 2500, minMinutes: 60, maxMinutes: 90 }, db);
    const stored = await db.visits.get(visit.id);
    expect(stored).toMatchObject({
      minBasePrice: 2000,
      maxBasePrice: 2000,
      agreedMinPrice: 1600,
      agreedMaxPrice: 1600,
      adjustment: { kind: 'custom', total: 1600 },
    });
  });

  it('QA-05 и QA-06: перенос на занятое время оставляет исходный визит; отмена освобождает окно и сохраняет статус', async () => {
    const service = await addService(
      { name: 'Маникюр', minPrice: 1500, maxPrice: 1500, minMinutes: 60, maxMinutes: 60 },
      db,
    );
    const client = await addClient('Анна', '', db);
    const v1 = await createVisit(
      { clientId: client.id, start: '2026-12-09T10:00', durationMinutes: 60, services: [snapshot(service)] },
      db,
    );
    await createVisit(
      { clientId: client.id, start: '2026-12-09T12:00', durationMinutes: 60, services: [snapshot(service)] },
      db,
    );

    // Попытка перенести v1 на занятое время 12:00 → ошибка, v1 на месте
    await expect(
      updateVisit(
        v1.id,
        { clientId: client.id, start: '2026-12-09T12:00', durationMinutes: 60, services: v1.services },
        db,
      ),
    ).rejects.toThrow(ConflictError);
    expect((await db.visits.get(v1.id))?.start).toBe('2026-12-09T10:00');

    // Перенос на свободное время 10:30 (перекрывается со старым 10:00–11:00, но это тот же визит)
    await updateVisit(
      v1.id,
      { clientId: client.id, start: '2026-12-09T10:30', durationMinutes: 60, services: v1.services },
      db,
    );
    expect((await db.visits.get(v1.id))?.start).toBe('2026-12-09T10:30');

    // Отмена v1 освобождает 10:30 и сохраняет статус 'cancelled'
    const cancelled = await cancelVisit(v1.id, db);
    expect(cancelled.status).toBe('cancelled');
    await createVisit(
      { clientId: client.id, start: '2026-12-09T10:30', durationMinutes: 60, services: [snapshot(service)] },
      db,
    );
    const all = await visitsOnDate('2026-12-09', db);
    expect(all.filter((v) => v.status === 'cancelled')).toHaveLength(1);
    expect(all.filter((v) => v.status === 'planned')).toHaveLength(2);
  });

  it('DEV-06: обновляет контакты и пожелания клиента, возвращает историю визитов от новых к старым', async () => {
    const service = await addService(
      { name: 'Маникюр', minPrice: 1500, maxPrice: 1500, minMinutes: 60, maxMinutes: 60, repeatDays: 28 },
      db,
    );
    expect(service.repeatDays).toBe(28);

    const client = await addClient('Анна', '+7 912 000-00-01', 'Любит квадратную форму', db);
    expect(client.notes).toBe('Любит квадратную форму');

    const updated = await updateClient(
      client.id,
      { name: 'Анна Петрова', phone: '+7 (912) 111-22-33', notes: 'Аллергия на базу X' },
      db,
    );
    expect(updated.phoneDigits).toBe('79121112233');
    expect(updated.notes).toBe('Аллергия на базу X');

    await createVisit(
      { clientId: client.id, start: '2026-12-09T10:00', durationMinutes: 60, services: [snapshot(service)] },
      db,
    );
    await createVisit(
      { clientId: client.id, start: '2026-12-10T14:00', durationMinutes: 60, services: [snapshot(service)] },
      db,
    );

    const history = await visitsByClient(client.id, db);
    expect(history.map((v) => v.start)).toEqual(['2026-12-10T14:00', '2026-12-09T10:00']);
  });

  it('DEV-11: фиксирует и сбрасывает фактическую оплату визита, отклоняет некорректную сумму', async () => {
    const service = await addService(
      { name: 'Маникюр', minPrice: 1500, maxPrice: 2000, minMinutes: 60, maxMinutes: 60 },
      db,
    );
    const client = await addClient('Анна', '', db);
    const visit = await createVisit(
      { clientId: client.id, start: '2026-12-09T10:00', durationMinutes: 60, services: [snapshot(service)] },
      db,
    );

    await expect(recordVisitPayment(visit.id, -100, db)).rejects.toThrow(ValidationError);

    const paid = await recordVisitPayment(visit.id, 1800, db);
    expect(paid.paidAmount).toBe(1800);
    expect(paid.paidAt).toBeTruthy();

    const cleared = await clearVisitPayment(visit.id, db);
    expect(cleared.paidAmount).toBeUndefined();
    expect(cleared.paidAt).toBeUndefined();
  });

  it('DEV-12: ведёт остатки материалов, пополняет их при закупке и откатывает при удалении расхода', async () => {
    const base = await addMaterial(
      { name: 'База каучуковая', unit: 'фл.', quantity: 1, minQuantity: 1 },
      db,
    );
    expect((await activeMaterials(db)).map((m) => m.name)).toEqual(['База каучуковая']);

    // Списываем 1 фл. → остаток 0
    const afterUse = await adjustMaterialQuantity(base.id, -1, db);
    expect(afterUse.quantity).toBe(0);

    // Записываем закупку 3 фл. на 1 350 ₽ — название подставляется от материала, остаток становится 3
    const expense = await addExpense(
      {
        date: '2026-12-10',
        title: '',
        amount: 1350,
        materialId: base.id,
        quantityAdded: 3,
      },
      db,
    );
    expect(expense.title).toBe('База каучуковая');
    expect((await db.materials.get(base.id))?.quantity).toBe(3);

    // Удаление ошибочного расхода возвращает остаток обратно к 0
    await deleteExpense(expense.id, db);
    expect((await db.materials.get(base.id))?.quantity).toBe(0);
    expect(await db.expenses.count()).toBe(0);
  });

  it('DEV-14: создаёт, редактирует, закрепляет и удаляет личные заметки и инструкции', async () => {
    const n1 = await addNote({ title: 'Идеи дизайна', content: 'Френч + втирка' }, db);
    const n2 = await addNote({ title: 'Стерилизация', content: '180 °C — 60 минут', pinned: false }, db);

    await toggleNotePinned(n2.id, db);
    await updateNote(n1.id, { title: 'Идеи дизайна 2027', content: 'Френч + хромовая втирка' }, db);

    const list = await allNotes(db);
    expect(list.map((n) => n.title)).toEqual(['Стерилизация', 'Идеи дизайна 2027']);

    await deleteNote(n1.id, db);
    expect((await allNotes(db)).map((n) => n.id)).toEqual([n2.id]);
  });

  it('DEV-15 и DEV-17: заполняет стартовый набор услуг и сохраняет заметку к конкретному визиту', async () => {
    const seeded = await seedDefaultServices(db);
    expect(seeded.length).toBe(5);
    // Повторный вызов на непустом каталоге не дублирует услуги
    expect((await seedDefaultServices(db)).length).toBe(5);

    const client = await addClient('Полина', '', db);
    const v = await createVisit(
      {
        clientId: client.id,
        start: '2026-12-09T10:00',
        durationMinutes: 90,
        services: [snapshot(seeded[0]!)],
        note: 'Красный френч к отпуску',
      },
      db,
    );
    expect(v.note).toBe('Красный френч к отпуску');

    const cleared = await updateVisit(
      v.id,
      {
        clientId: client.id,
        start: '2026-12-09T10:00',
        durationMinutes: 90,
        services: [snapshot(seeded[0]!)],
        note: '   ',
      },
      db,
    );
    expect(cleared.note).toBeUndefined();
  });
});
