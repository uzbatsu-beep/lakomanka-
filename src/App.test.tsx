// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import {
  addClient,
  addMaterial,
  addService as addServiceRepo,
  createVisit,
  recordVisitPayment,
  saveWorkingDay,
} from './data/repo';
import { db } from './db';
import { exportBackup } from './lib/backup';
import { addDays, combine, today, weekdayOf } from './lib/time';
import { snapshot } from './lib/visit';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: () => {} }),
}));

vi.mock('./lib/firebase', () => ({
  auth: {},
  firestore: {},
  signInWithGoogle: vi.fn().mockResolvedValue(undefined),
  signOutGoogle: vi.fn().mockResolvedValue(undefined),
  subscribeAuth: (cb: (u: null) => void) => {
    cb(null);
    return () => {};
  },
}));

beforeEach(async () => {
  // Делаем сегодняшний день рабочим 09:00–18:00, чтобы тесты не зависели от выходных
  await saveWorkingDay({ weekday: weekdayOf(today()), isWorking: true, start: '09:00', end: '18:00' });
});

afterEach(async () => {
  cleanup();
  localStorage.clear();
  await db.delete();
  await db.open();
});

async function addService(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  minPrice: string,
  maxPrice: string,
  min: string,
  max: string,
) {
  await user.type(screen.getByLabelText('Название'), name);
  await user.type(screen.getByLabelText('Цена от, ₽'), minPrice);
  if (maxPrice) await user.type(screen.getByLabelText('До, ₽'), maxPrice);
  await user.type(screen.getByLabelText('От, мин'), min);
  if (max) await user.type(screen.getByLabelText('До, мин'), max);
  await user.click(screen.getByRole('button', { name: 'Добавить услугу' }));
  await screen.findByText(name);
}

describe('DEV-01 в интерфейсе', () => {
  it('создать услуги, клиента и визит; после повторного открытия визит в календаре дня', async () => {
    const user = userEvent.setup();
    const first = render(<App />);

    await user.click(screen.getByRole('button', { name: 'Услуги' }));
    await addService(user, 'Маникюр', '1500', '2000', '60', '90');
    await addService(user, 'Снятие', '500', '', '15', '20');

    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    await screen.findByText(/Свободно/);
    const fab = screen.getByRole<HTMLButtonElement>('button', { name: '+ Запись' });
    await vi.waitFor(() => expect(fab.disabled).toBe(false));
    await user.click(fab);

    const form = screen.getByRole('dialog', { name: 'Новая запись' });
    await user.type(within(form).getByLabelText('Поиск клиента'), 'Анна');
    await within(form).findByText('Клиент не найден');
    await user.click(within(form).getByRole('button', { name: '+ Новый клиент' }));
    expect(within(form).getByLabelText<HTMLInputElement>('Имя').value).toBe('Анна');
    await user.type(within(form).getByLabelText('Телефон'), '+7 912 345-67-89');
    await user.click(within(form).getByRole('button', { name: 'Добавить клиента' }));
    await within(form).findByText('+7 912 345-67-89');

    await user.click(await within(form).findByRole('checkbox', { name: /Маникюр/ }));
    await user.click(within(form).getByRole('checkbox', { name: /Снятие/ }));
    expect(within(form).getByText('1 ч 15 мин – 1 ч 50 мин')).toBeTruthy();
    expect(within(form).getByText('1 ч 50 мин, до 11:50')).toBeTruthy();
    expect(within(form).getByText(/^2\s000 – 2\s500 ₽$/)).toBeTruthy();

    await user.click(within(form).getByRole('button', { name: 'Сохранить запись' }));
    await screen.findByText('Анна');
    first.unmount();

    // «Повторное открытие приложения»
    render(<App />);
    const card = await screen.findByRole('button', { name: /Анна/ });
    expect(card.textContent).toContain('10:00');
    expect(card.textContent).toContain('11:50');
    expect(card.textContent).toMatch(/2\s000 – 2\s500 ₽/);
    expect(card.textContent).toMatch(/Маникюр \+ Снятие|Снятие \+ Маникюр/);
  });
});

describe('DEV-02 в интерфейсе', () => {
  it('QA-01: перерыв 13:00–14:00 и визит 10:00–11:00 дают три окна в видах дня и недели', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Добавляем услугу на 60 мин
    await user.click(screen.getByRole('button', { name: 'Услуги' }));
    await addService(user, 'Маникюр', '1500', '', '60', '');

    // Добавляем перерыв 13:00–14:00 на сегодня (значения по умолчанию в форме)
    await user.click(screen.getByRole('button', { name: 'График' }));
    await user.click(screen.getByRole('button', { name: 'Добавить' }));
    await screen.findByText(/13:00–14:00/);

    // Создаём запись на 10:00–11:00
    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    const fab = screen.getByRole<HTMLButtonElement>('button', { name: '+ Запись' });
    await vi.waitFor(() => expect(fab.disabled).toBe(false));
    await user.click(fab);

    const form = screen.getByRole('dialog', { name: 'Новая запись' });
    await user.type(within(form).getByLabelText('Поиск клиента'), 'Ольга');
    await user.click(within(form).getByRole('button', { name: '+ Новый клиент' }));
    await user.click(within(form).getByRole('button', { name: 'Добавить клиента' }));
    await user.click(await within(form).findByRole('checkbox', { name: /Маникюр/ }));
    await user.click(within(form).getByRole('button', { name: 'Сохранить запись' }));

    // В виде дня видны 3 свободных окна и перерыв
    await screen.findByText('Ольга');
    expect(screen.getByText('Свободно · 1 ч')).toBeTruthy();
    expect(screen.getByText('Свободно · 2 ч')).toBeTruthy();
    expect(screen.getByText('Свободно · 4 ч')).toBeTruthy();
    expect(screen.getByText('Перерыв')).toBeTruthy();

    // В виде недели те же 3 окна для сегодняшнего дня
    await user.click(screen.getByRole('tab', { name: 'Неделя' }));
    await screen.findByRole('button', { name: '09:00–10:00' });
    expect(screen.getByRole('button', { name: '11:00–13:00' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '14:00–18:00' })).toBeTruthy();
  });
});

describe('DEV-03 в интерфейсе', () => {
  it('QA-02 и QA-04: выбор длительности в окне 90 мин, скидка, индивидуальная цена и неизменность после правки каталога', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Добавляем услуги 500 ₽ (15–20 мин) и 1 500 ₽ (60–90 мин)
    await user.click(screen.getByRole('button', { name: 'Услуги' }));
    await addService(user, 'Снятие', '500', '', '15', '20');
    await addService(user, 'Маникюр', '1500', '', '60', '90');

    // Ставим перерыв с 11:30 до 12:00, чтобы окно с 10:00 было ровно 90 мин
    await user.click(screen.getByRole('button', { name: 'График' }));
    fireEvent.change(screen.getByLabelText('С'), { target: { value: '11:30' } });
    fireEvent.change(screen.getByLabelText('До'), { target: { value: '12:00' } });
    await user.click(screen.getByRole('button', { name: 'Добавить' }));
    await screen.findByText(/11:30–12:00/);

    // Открываем новую запись на 10:00
    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    const fab = screen.getByRole<HTMLButtonElement>('button', { name: '+ Запись' });
    await vi.waitFor(() => expect(fab.disabled).toBe(false));
    await user.click(fab);

    const form = screen.getByRole('dialog', { name: 'Новая запись' });
    await user.type(within(form).getByLabelText('Поиск клиента'), 'Мария');
    await user.click(within(form).getByRole('button', { name: '+ Новый клиент' }));
    await user.click(within(form).getByRole('button', { name: 'Добавить клиента' }));

    await user.click(await within(form).findByRole('checkbox', { name: /Снятие/ }));
    await user.click(within(form).getByRole('checkbox', { name: /Маникюр/ }));

    // QA-02: по умолчанию 110 мин не помещается в окно 90 мин
    expect(within(form).getByText(/Не хватает времени/)).toBeTruthy();
    // Выбираем 90 мин через кнопку «В окно: 90 мин»
    await user.click(within(form).getByRole('button', { name: 'В окно: 90 мин' }));
    expect(within(form).queryByText(/Не хватает времени/)).toBeNull();

    // QA-04: база 2 000 → скидка 200 = 1 800 → своя цена = 1 600
    await user.click(within(form).getByRole('radio', { name: 'Скидка, ₽' }));
    await user.type(within(form).getByLabelText('Размер скидки, ₽'), '200');
    expect(within(form).getByText(/^1\s800 ₽$/)).toBeTruthy();

    await user.click(within(form).getByRole('radio', { name: 'Своя цена' }));
    const customInput = within(form).getByLabelText('Индивидуальная цена, ₽');
    await user.clear(customInput);
    await user.type(customInput, '1600');
    expect(within(form).getByText(/^1\s600 ₽$/)).toBeTruthy();

    await user.click(within(form).getByRole('button', { name: 'Сохранить запись' }));
    const card = await screen.findByRole('button', { name: /Мария/ });
    expect(card.textContent).toMatch(/1\s600 ₽/);
    expect(card.textContent).toContain('11:30');

    // Меняем цену услуги «Маникюр» в каталоге на 2 500 ₽ — сохранённый визит остаётся 1 600 ₽
    await user.click(screen.getByRole('button', { name: 'Услуги' }));
    await user.click(await screen.findByRole('button', { name: 'Изменить «Маникюр»' }));
    const minPriceInput = screen.getByLabelText('Цена от, ₽');
    await user.clear(minPriceInput);
    await user.type(minPriceInput, '2500');
    await user.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
    await screen.findByText(/^2\s500 ₽$/);

    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    const updatedCard = await screen.findByRole('button', { name: /Мария/ });
    expect(updatedCard.textContent).toMatch(/1\s600 ₽/);
  });
});

describe('DEV-04 в интерфейсе', () => {
  it('QA-06 и QA-08: перенос с добавлением услуги, повторная запись и отмена с сохранением статуса', async () => {
    const user = userEvent.setup();
    const first = render(<App />);

    await user.click(screen.getByRole('button', { name: 'Услуги' }));
    await addService(user, 'Маникюр', '1500', '', '60', '');
    await addService(user, 'Снятие', '500', '', '20', '');

    // Создаём визит на 10:00 (Маникюр)
    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    const fab = screen.getByRole<HTMLButtonElement>('button', { name: '+ Запись' });
    await vi.waitFor(() => expect(fab.disabled).toBe(false));
    await user.click(fab);

    const form = screen.getByRole('dialog', { name: 'Новая запись' });
    await user.type(within(form).getByLabelText('Поиск клиента'), 'Елена');
    await user.click(within(form).getByRole('button', { name: '+ Новый клиент' }));
    await user.click(within(form).getByRole('button', { name: 'Добавить клиента' }));
    await user.click(await within(form).findByRole('checkbox', { name: /Маникюр/ }));
    await user.click(within(form).getByRole('button', { name: 'Сохранить запись' }));

    // QA-08: открываем визит, переносим на 14:00 и добавляем Снятие
    await user.click(await screen.findByRole('button', { name: /Елена/ }));
    await user.click(screen.getByRole('button', { name: 'Перенести или изменить' }));

    const editForm = screen.getByRole('dialog', { name: 'Изменить запись' });
    fireEvent.change(within(editForm).getByLabelText('Начало'), { target: { value: '14:00' } });
    await user.click(await within(editForm).findByRole('checkbox', { name: /Снятие/ }));
    expect(within(editForm).getByText('1 ч 20 мин, до 15:20')).toBeTruthy();
    expect(within(editForm).getByText(/^2\s000 ₽$/)).toBeTruthy();
    await user.click(within(editForm).getByRole('button', { name: 'Сохранить изменения' }));

    // Переоткрываем приложение: прежнее время освободилось (окно 09:00–14:00 = 5 ч), визит на 14:00–15:20
    await screen.findByText('Свободно · 5 ч');
    first.unmount();

    render(<App />);
    const movedCard = await screen.findByRole('button', { name: /Елена/ });
    expect(movedCard.textContent).toContain('14:00');
    expect(movedCard.textContent).toContain('15:20');
    expect(movedCard.textContent).toMatch(/Маникюр \+ Снятие|Снятие \+ Маникюр/);

    // QA-06: «Записать снова» создаёт отдельный визит через 3 недели, затем отменяем его
    await user.click(movedCard);
    await user.click(await screen.findByRole('button', { name: 'Записать снова' }));

    const repeatForm = screen.getByRole('dialog', { name: 'Новая запись' });
    expect(within(repeatForm).getByText('Елена')).toBeTruthy();
    await user.click(await within(repeatForm).findByRole('checkbox', { name: /Маникюр/ }));
    await user.click(within(repeatForm).getByRole('button', { name: 'Сохранить запись' }));

    // Переключились на дату через 3 недели (новый визит на 14:00–15:00 за 1 500 ₽)
    await screen.findByText('Вернуться к сегодняшнему дню');
    const nextVisitCard = await screen.findByRole('button', { name: /Елена.*1\s500 ₽/ });
    await user.click(nextVisitCard);
    await user.click(await screen.findByRole('button', { name: 'Отменить запись' }));
    await user.click(screen.getByRole('button', { name: 'Подтвердить отмену' }));

    await screen.findByText('Отменённые (1)');
    expect(screen.getByText('Отменена')).toBeTruthy();
  });
});

describe('DEV-05 в интерфейсе', () => {
  it('QA-09: показывает напоминание о копии, восстанавливает данные из файла после очистки', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Добавляем услугу — должно появиться напоминание о первой копии
    await user.click(screen.getByRole('button', { name: 'Услуги' }));
    await addService(user, 'Педикюр', '2000', '2500', '90', '120');

    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    await screen.findByText(/Сохраните первую резервную копию/);

    // Формируем файл копии и очищаем БД (имитация удаления данных Chrome)
    const backup = await exportBackup();
    const file = new File([JSON.stringify(backup)], 'test.lakomanka-backup.json', {
      type: 'application/json',
    });
    await db.delete();
    await db.open();

    // Восстанавливаем через экран «Копия»
    await user.click(screen.getByRole('button', { name: /Копия/ }));
    const fileInput = screen.getByLabelText('Выбрать файл резервной копии');
    await user.upload(fileInput, file);
    await screen.findByText(/В файле: услуг — 1/);
    await user.click(screen.getByRole('button', { name: 'Восстановить' }));
    await screen.findByText(/Восстановлено: услуг — 1/);

    // Услуга снова в каталоге
    await user.click(screen.getByRole('button', { name: 'Услуги' }));
    await screen.findByText('Педикюр');
  });
});

describe('DEV-06 в интерфейсе', () => {
  it('карточка клиента: пожелания, редактирование, запись из карточки и история визитов', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Услуги' }));
    await addService(user, 'Маникюр', '1500', '', '60', '');

    // Создаём клиента на вкладке «Клиенты» с пожеланиями
    await user.click(screen.getByRole('button', { name: 'Клиенты' }));
    await user.click(screen.getByRole('button', { name: '+ Новый' }));
    await user.type(screen.getByLabelText('Имя'), 'Светлана');
    await user.type(screen.getByLabelText('Телефон'), '+7 900 555-44-33');
    await user.type(screen.getByLabelText('Пожелания и особенности'), 'Миндальная форма');
    await user.click(screen.getByRole('button', { name: 'Сохранить клиента' }));

    // Открылась карточка клиента — редактируем пожелания
    const card = await screen.findByRole('dialog', { name: 'Карточка клиента' });
    await within(card).findByText('Миндальная форма');
    await user.click(within(card).getByRole('button', { name: 'Изменить' }));
    const notesInput = within(card).getByLabelText('Пожелания и особенности');
    await user.clear(notesInput);
    await user.type(notesInput, 'Миндальная форма, чай без сахара');
    await user.click(within(card).getByRole('button', { name: 'Сохранить' }));
    await within(card).findByText('Миндальная форма, чай без сахара');

    // Записываем на визит прямо из карточки
    await user.click(within(card).getByRole('button', { name: 'Записать на визит' }));
    const form = screen.getByRole('dialog', { name: 'Новая запись' });
    await user.click(await within(form).findByRole('checkbox', { name: /Маникюр/ }));
    await user.click(within(form).getByRole('button', { name: 'Сохранить запись' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // В деталях визита видны пожелания и ссылка на карточку клиента с историей
    await user.click(await screen.findByRole('button', { name: /Светлана/ }));
    await screen.findByText('Миндальная форма, чай без сахара');
    await user.click(screen.getByRole('button', { name: /Светлана ›/ }));
    const reopenedCard = await screen.findByRole('dialog', { name: 'Карточка клиента' });
    await within(reopenedCard).findByText('История посещений (1)');
    expect(within(reopenedCard).getByText('Маникюр')).toBeTruthy();
  });
});

describe('DEV-07 в интерфейсе', () => {
  it('готовит сообщение из записи по шаблонам, даёт отредактировать шаблон и поделиться', async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: shareMock, configurable: true });

    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Услуги' }));
    await addService(user, 'Маникюр', '1500', '', '60', '');

    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    const fab = screen.getByRole<HTMLButtonElement>('button', { name: '+ Запись' });
    await vi.waitFor(() => expect(fab.disabled).toBe(false));
    await user.click(fab);

    const form = screen.getByRole('dialog', { name: 'Новая запись' });
    await user.type(within(form).getByLabelText('Поиск клиента'), 'Ирина');
    await user.click(within(form).getByRole('button', { name: '+ Новый клиент' }));
    await user.click(within(form).getByRole('button', { name: 'Добавить клиента' }));
    await user.click(await within(form).findByRole('checkbox', { name: /Маникюр/ }));
    await user.click(within(form).getByRole('button', { name: 'Сохранить запись' }));

    // Открываем запись → Написать клиенту
    await user.click(await screen.findByRole('button', { name: /Ирина/ }));
    await user.click(screen.getByRole('button', { name: 'Написать клиенту' }));

    const composer = screen.getByRole('dialog', { name: 'Сообщение клиенту' });
    const textarea = within(composer).getByLabelText<HTMLTextAreaElement>('Текст сообщения');
    await vi.waitFor(() => expect(textarea.value).toContain('Ирина'));
    expect(textarea.value).toContain('10:00');
    expect(textarea.value).toContain('Маникюр');

    // Переключаемся на шаблон «Перенос», редактируем его и сохраняем
    await user.click(within(composer).getByRole('tab', { name: 'Перенос' }));
    await vi.waitFor(() => expect(textarea.value).toContain('перенесена'));
    await user.click(within(composer).getByRole('button', { name: 'Изменить шаблон' }));
    const tplInput = within(composer).getByLabelText('Текст шаблона');
    fireEvent.change(tplInput, { target: { value: 'Перенос для {имя} на {время}' } });
    await user.click(within(composer).getByRole('button', { name: 'Сохранить шаблон' }));
    await vi.waitFor(() => expect(textarea.value).toBe('Перенос для Ирина на 10:00'));

    // Нажимаем «Поделиться»
    await user.click(within(composer).getByRole('button', { name: 'Поделиться' }));
    expect(shareMock).toHaveBeenCalledWith({ text: 'Перенос для Ирина на 10:00' });
  });
});

describe('DEV-08 в интерфейсе', () => {
  it('показывает завтрашние визиты и клиентов на повторный визит, открывает шаблон напоминания', async () => {
    const tomorrow = addDays(today(), 1);
    const oldDate = addDays(today(), -25);
    await saveWorkingDay({ weekday: weekdayOf(tomorrow), isWorking: true, start: '09:00', end: '18:00' });
    await saveWorkingDay({ weekday: weekdayOf(oldDate), isWorking: true, start: '09:00', end: '18:00' });

    const service = await addServiceRepo({
      name: 'Маникюр',
      minPrice: 1500,
      maxPrice: 1500,
      minMinutes: 60,
      maxMinutes: 60,
      repeatDays: 21,
    });
    const tomorrowClient = await addClient('Татьяна', '+7 900 111-11-11');
    const repeatClient = await addClient('Юлия', '+7 900 222-22-22');

    await createVisit({
      clientId: tomorrowClient.id,
      start: combine(tomorrow, '11:00'),
      durationMinutes: 60,
      services: [snapshot(service)],
    });
    await createVisit({
      clientId: repeatClient.id,
      start: combine(oldDate, '12:00'),
      durationMinutes: 60,
      services: [snapshot(service)],
    });

    const user = userEvent.setup();
    render(<App />);

    // В переключателе календаря видно счётчик «Напоминания (2)»
    const tab = await screen.findByRole('tab', { name: 'Напоминания (2)' });
    await user.click(tab);

    await screen.findByText('Татьяна');
    await screen.findByText('Юлия');
    expect(screen.getByText(/25 дн\. назад/)).toBeTruthy();

    // Нажимаем «Напомнить» у завтрашней записи — открывается шаблон «Напоминание»
    await user.click(screen.getByRole('button', { name: 'Напомнить' }));
    const composer = screen.getByRole('dialog', { name: 'Сообщение клиенту' });
    const textarea = within(composer).getByLabelText<HTMLTextAreaElement>('Текст сообщения');
    await vi.waitFor(() => expect(textarea.value).toContain('Напоминаю о вашей записи'));
    expect(textarea.value).toContain('Татьяна');
  });
});

describe('DEV-11 в интерфейсе', () => {
  it('показывает неоплаченный прошедший визит, фиксирует фактическую оплату и считает заработок за день и месяц', async () => {
    await saveWorkingDay({ weekday: weekdayOf(today()), isWorking: true, start: '00:00', end: '23:00' });

    const service = await addServiceRepo({
      name: 'Маникюр с дизайном',
      minPrice: 1500,
      maxPrice: 2000,
      minMinutes: 60,
      maxMinutes: 90,
    });
    const client = await addClient('Ксения', '+7 900 333-44-55');
    await createVisit({
      clientId: client.id,
      start: combine(today(), '00:00'),
      durationMinutes: 60,
      services: [snapshot(service)],
    });

    const user = userEvent.setup();
    render(<App />);

    // Переходим на вкладку «Деньги»: пока оплачено 0 ₽, визит в списке «Не отмечена оплата (1)»
    await user.click(screen.getByRole('button', { name: 'Деньги' }));
    await screen.findByText('Не отмечена оплата (1)');
    expect(screen.getByTestId('day-earned').textContent).toMatch(/^0 ₽$/);
    expect(screen.getByTestId('month-earned').textContent).toMatch(/^0 ₽$/);

    // Открываем неоплаченный визит прямо из списка и отмечаем фактическую сумму 1 850 ₽
    await user.click(screen.getByRole('button', { name: /Ксения/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Запись' });
    const paidInput = within(dialog).getByLabelText('Получено от клиента, ₽');
    await user.clear(paidInput);
    await user.type(paidInput, '1850');
    await user.click(within(dialog).getByRole('button', { name: 'Отметить оплату' }));
    await within(dialog).findByText(/Оплачено: 1\s850 ₽/);

    // Возвращаемся на экран «Деньги»: заработок за день и за месяц = 1 850 ₽, долгов нет
    await user.click(within(dialog).getByRole('button', { name: 'Назад' }));
    await vi.waitFor(() => expect(screen.getByTestId('day-earned').textContent).toMatch(/^1\s850 ₽$/));
    expect(screen.getByTestId('month-earned').textContent).toMatch(/^1\s850 ₽$/);
    expect(screen.queryByText(/Не отмечена оплата/)).toBeNull();

    // В календаре дня на карточке визита тоже видна фактическая сумма с галочкой
    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    const card = await screen.findByRole('button', { name: /Ксения/ });
    expect(card.textContent).toMatch(/✓ 1\s850 ₽/);
  });
});

describe('DEV-12 в интерфейсе', () => {
  it('ведёт остатки материалов, предупреждает о пополнении, записывает расход с пополнением и считает чистый остаток', async () => {
    const service = await addServiceRepo({
      name: 'Комплекс',
      minPrice: 3000,
      maxPrice: 3000,
      minMinutes: 90,
      maxMinutes: 90,
    });
    const client = await addClient('Дарья', '+7 900 777-88-99');
    const visit = await createVisit({
      clientId: client.id,
      start: combine(today(), '10:00'),
      durationMinutes: 90,
      services: [snapshot(service)],
    });
    await recordVisitPayment(visit.id, 3000);

    const user = userEvent.setup();
    render(<App />);

    // Открываем «Деньги» → «Материалы» и добавляем материал (2 фл., порог 1)
    await user.click(screen.getByRole('button', { name: 'Деньги' }));
    await user.click(await screen.findByRole('tab', { name: 'Материалы' }));

    await user.type(screen.getByLabelText('Название материала'), 'Топ без липкого слоя');
    const unitInput = screen.getByLabelText('Ед. изм.');
    await user.clear(unitInput);
    await user.type(unitInput, 'фл.');
    const qtyInput = screen.getByLabelText('Остаток сейчас');
    await user.clear(qtyInput);
    await user.type(qtyInput, '2');
    await user.click(screen.getByRole('button', { name: 'Добавить материал' }));
    await screen.findByText('Топ без липкого слоя');
    expect(screen.queryByText(/Пора пополнить/)).toBeNull();

    // Списываем 1 фл. → остаток 1 фл. (достиг порога 1) → появляется предупреждение
    await user.click(screen.getByRole('button', { name: 'Списать 1 «Топ без липкого слоя»' }));
    const alertBox = await screen.findByRole('alert');
    expect(alertBox.textContent).toContain('Пора пополнить (1)');

    // Нажимаем «Закупить» в предупреждении → переходим в «Расходы», покупаем +2 фл. за 900 ₽
    await user.click(within(alertBox).getByRole('button', { name: 'Закупить' }));
    await user.type(await screen.findByLabelText('Сумма, ₽'), '900');
    const addQtyInput = screen.getByLabelText('Добавить к остатку, фл.');
    await user.clear(addQtyInput);
    await user.type(addQtyInput, '2');
    await user.click(screen.getByRole('button', { name: 'Добавить расход' }));
    await vi.waitFor(() => expect(screen.getByTestId('expenses-total').textContent).toMatch(/^900 ₽$/));

    // В «Материалах» остаток стал 3 фл., предупреждение исчезло
    await user.click(screen.getByRole('tab', { name: 'Материалы' }));
    await screen.findByText(/3 фл\./);
    expect(screen.queryByText(/Пора пополнить/)).toBeNull();

    // В «Доходах» виден доход 3 000 ₽, расходы 900 ₽ и чистый остаток 2 100 ₽
    await user.click(screen.getByRole('tab', { name: 'Доходы' }));
    await vi.waitFor(() => expect(screen.getByTestId('month-earned').textContent).toMatch(/^3\s000 ₽$/));
    expect(screen.getByTestId('month-expenses').textContent).toMatch(/^900 ₽$/);
    expect(screen.getByTestId('month-net').textContent).toMatch(/^2\s100 ₽$/);
  });
});

describe('DEV-13 в интерфейсе', () => {
  it('показывает аналитику загрузки расписания и рейтинг популярных услуг с выручкой', async () => {
    const todayWeekday = weekdayOf(today());
    for (let wd = 0; wd < 7; wd++) {
      await saveWorkingDay({
        weekday: wd,
        isWorking: wd === todayWeekday,
        start: '09:00',
        end: '13:00',
      });
    }

    const manicure = await addServiceRepo({
      name: 'Маникюр',
      minPrice: 1500,
      maxPrice: 1500,
      minMinutes: 60,
      maxMinutes: 60,
    });
    const design = await addServiceRepo({
      name: 'Дизайн',
      minPrice: 300,
      maxPrice: 300,
      minMinutes: 15,
      maxMinutes: 15,
    });
    const client = await addClient('Алина', '+7 900 444-55-66');

    const v1 = await createVisit({
      clientId: client.id,
      start: combine(today(), '09:00'),
      durationMinutes: 60,
      services: [snapshot(manicure), snapshot(design)],
    });
    const v2 = await createVisit({
      clientId: client.id,
      start: combine(today(), '10:00'),
      durationMinutes: 60,
      services: [snapshot(manicure)],
    });
    await recordVisitPayment(v1.id, 1800);
    await recordVisitPayment(v2.id, 1500);

    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Деньги' }));
    await user.click(await screen.findByRole('tab', { name: 'Обзор' }));

    await screen.findByText('2 ч (2 зап.)');
    expect(screen.getByTestId('utilization-percent').textContent).toMatch(/^(10|13)%$/);

    // «Маникюр» — в 2 записях (100%, 3 000 ₽), «Дизайн» — в 1 записи (50%, 300 ₽)
    expect(screen.getByText(/2 зап\. · 100% · 3\s000 ₽/)).toBeTruthy();
    expect(screen.getByText(/1 зап\. · 50% · 300 ₽/)).toBeTruthy();
  });
});

describe('DEV-14 в интерфейсе', () => {
  it('сохраняет закреплённую инструкцию мастера и находит данные через общий поиск с переходом в карточку', async () => {
    await addClient('Вероника', '+7 900 888-77-66', 'Аллергия на кислотный праймер');
    await addMaterial({ name: 'Крафт-пакеты 100×200', unit: 'уп.', quantity: 4, minQuantity: 1 });

    const user = userEvent.setup();
    render(<App />);

    // Открываем «Заметки» из верхней панели и создаём закреплённую инструкцию
    await user.click(screen.getByRole('button', { name: 'Заметки' }));
    await user.click(screen.getByRole('button', { name: '+ Новая' }));
    await user.type(screen.getByLabelText('Заголовок'), 'Регламент сухожара');
    await user.type(
      screen.getByLabelText('Текст заметки или инструкции'),
      'Крафт-пакеты держать 60 мин при 180 °C',
    );
    await user.click(screen.getByRole('checkbox', { name: 'Закрепить наверху списка' }));
    await user.click(screen.getByRole('button', { name: 'Сохранить заметку' }));

    await screen.findByText('Регламент сухожара');
    expect(screen.getByText('Закреплено')).toBeTruthy();

    // Открываем общий поиск с любого экрана и ищем «крафт» → находит и заметку, и материал
    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    await user.click(screen.getByRole('button', { name: 'Поиск' }));

    const searchDialog = screen.getByRole('dialog', { name: 'Поиск' });
    const searchInput = within(searchDialog).getByLabelText('Поиск по всем данным');
    await user.type(searchInput, 'крафт');

    await within(searchDialog).findByText('Заметки и инструкции (1)');
    await within(searchDialog).findByText('Материалы (1)');

    // Ищем по тексту из пожеланий клиента («праймер») и переходим в её карточку
    await user.clear(searchInput);
    await user.type(searchInput, 'праймер');
    const clientHit = await within(searchDialog).findByRole('button', { name: /Вероника/ });
    await user.click(clientHit);

    const clientCard = await screen.findByRole('dialog', { name: 'Карточка клиента' });
    await within(clientCard).findByText('Аллергия на кислотный праймер');
  });
});

describe('DEV-15 и DEV-17 в интерфейсе (Фаза 4)', () => {
  it('заполняет типовые услуги, предупреждает о дубле номера, сохраняет заметку к визиту и готовит текст свободных окон', async () => {
    await addClient('Наталья', '+7 (912) 555-66-77');

    const user = userEvent.setup();
    render(<App />);

    // 1. Заполняем типовой каталог услуг одной кнопкой
    await user.click(screen.getByRole('button', { name: 'Услуги' }));
    await user.click(await screen.findByRole('button', { name: 'Заполнить типовые услуги' }));
    await screen.findByText('Маникюр с покрытием');

    // 2. Открываем запись, проверяем обнаружение дубликата телефона (через 8 вместо +7)
    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    const fab = screen.getByRole<HTMLButtonElement>('button', { name: '+ Запись' });
    await vi.waitFor(() => expect(fab.disabled).toBe(false));
    await user.click(fab);

    const form = screen.getByRole('dialog', { name: 'Новая запись' });
    await user.click(within(form).getByRole('button', { name: '+ Новый клиент' }));
    await user.type(within(form).getByLabelText('Телефон'), '8 912 555 66 77');
    await within(form).findByText(/Этот номер уже есть у клиента «Наталья»/);
    await user.click(within(form).getByRole('button', { name: 'Выбрать «Наталья»' }));

    // 3. Выбираем свободное окно плашкой, отмечаем услугу и пишем заметку к визиту
    await user.click(within(form).getByRole('button', { name: '09:00–18:00' }));
    await user.click(await within(form).findByRole('checkbox', { name: /Маникюр с покрытием/ }));
    await user.type(within(form).getByLabelText(/Заметка к визиту/), 'Красный френч к свадьбе');
    await user.click(within(form).getByRole('button', { name: 'Сохранить запись' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Заметка видна прямо на карточке визита в календаре и в деталях вместе с WhatsApp/Telegram
    const visitCard = await screen.findByRole('button', { name: /Наталья/ });
    expect(visitCard.textContent).toContain('09:00');
    expect(visitCard.textContent).toContain('Красный френч к свадьбе');

    await user.click(visitCard);
    const details = await screen.findByRole('dialog', { name: 'Запись' });
    expect(within(details).getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toBe(
      'https://wa.me/79125556677',
    );
    await user.click(within(details).getByRole('button', { name: 'Назад' }));

    // 4. Кнопка «Поделиться окнами» формирует готовый текст с оставшимся свободным окном 10:30–18:00
    await user.click(await screen.findByRole('button', { name: 'Поделиться окнами' }));
    const shareSheet = screen.getByRole('dialog', { name: 'Свободные окна' });
    const slotsText = within(shareSheet).getByLabelText<HTMLTextAreaElement>('Текст свободных окон');
    await vi.waitFor(() => expect(slotsText.value).toContain('10:30–18:00'));
  });
});
