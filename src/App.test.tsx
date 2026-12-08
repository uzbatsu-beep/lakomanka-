// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { saveWorkingDay } from './data/repo';
import { db } from './db';
import { today, weekdayOf } from './lib/time';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: () => {} }),
}));

beforeEach(async () => {
  // Делаем сегодняшний день рабочим 09:00–18:00, чтобы тесты не зависели от выходных
  await saveWorkingDay({ weekday: weekdayOf(today()), isWorking: true, start: '09:00', end: '18:00' });
});

afterEach(async () => {
  cleanup();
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
