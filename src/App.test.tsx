// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { db } from './db';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: () => {} }),
}));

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
    await screen.findByText('Записей нет');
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
