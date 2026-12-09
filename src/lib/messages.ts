import { db as defaultDb, type Client, type PlannerDb, type TemplateKind, type Visit } from '../db';
import { datePart, formatDateLong, formatMoneyRange, timePart } from './time';

export const TEMPLATE_KINDS: readonly TemplateKind[] = [
  'confirm',
  'reminder',
  'reschedule',
  'cancel',
  'repeat',
];

export const TEMPLATE_LABELS: Record<TemplateKind, string> = {
  confirm: 'Запись',
  reminder: 'Напоминание',
  reschedule: 'Перенос',
  cancel: 'Отмена',
  repeat: 'Повторный визит',
};

export const DEFAULT_TEMPLATES: Record<TemplateKind, string> = {
  confirm:
    'Здравствуйте, {имя}! Записала вас на {дата} в {время} ({услуги}). Стоимость: {цена}. Жду вас!',
  reminder:
    'Здравствуйте, {имя}! Напоминаю о вашей записи {дата} в {время} ({услуги}). До встречи!',
  reschedule:
    'Здравствуйте, {имя}! Ваша запись перенесена на {дата} в {время} ({услуги}). Стоимость: {цена}. Подскажите, удобно ли вам это время?',
  cancel:
    'Здравствуйте, {имя}! Ваша запись на {дата} в {время} отменена. Если захотите подобрать другое время — напишите мне!',
  repeat:
    'Здравствуйте, {имя}! Пора обновить {услуги}. Подсказать свободные окна на ближайшие дни?',
};

export const TEMPLATE_PLACEHOLDERS = ['{имя}', '{дата}', '{время}', '{услуги}', '{цена}'] as const;

export interface MessageContext {
  client?: Pick<Client, 'name'>;
  visit?: Pick<Visit, 'start' | 'services' | 'agreedMinPrice' | 'agreedMaxPrice'>;
}

/** Подставляет данные клиента и визита в шаблон сообщения */
export function renderTemplate(template: string, ctx: MessageContext): string {
  const name = ctx.client?.name?.trim() || '';
  const date = ctx.visit ? formatDateLong(datePart(ctx.visit.start)) : '';
  const time = ctx.visit ? timePart(ctx.visit.start) : '';
  const services = ctx.visit?.services.map((s) => s.name).join(' + ') || 'маникюр';
  const price = ctx.visit
    ? formatMoneyRange(ctx.visit.agreedMinPrice, ctx.visit.agreedMaxPrice)
    : '';

  return template
    .replaceAll('{имя}', name)
    .replaceAll('{дата}', date)
    .replaceAll('{время}', time)
    .replaceAll('{услуги}', services)
    .replaceAll('{цена}', price)
    .replace(/,\s*!/g, '!')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export async function getTemplatesMap(
  db: PlannerDb = defaultDb,
): Promise<Record<TemplateKind, string>> {
  const stored = await db.messageTemplates.toArray();
  const map: Record<TemplateKind, string> = { ...DEFAULT_TEMPLATES };
  for (const t of stored) {
    if (t.text.trim()) map[t.kind] = t.text;
  }
  return map;
}

export async function saveTemplate(
  kind: TemplateKind,
  text: string,
  db: PlannerDb = defaultDb,
): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed || trimmed === DEFAULT_TEMPLATES[kind]) {
    await db.messageTemplates.delete(kind);
  } else {
    await db.messageTemplates.put({ kind, text: trimmed });
  }
}

export async function resetTemplate(kind: TemplateKind, db: PlannerDb = defaultDb): Promise<void> {
  await db.messageTemplates.delete(kind);
}

export type SendTextResult = 'shared' | 'copied' | 'cancelled' | 'failed';

/** Копирует текст в буфер обмена */
export async function copyMessageText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // пробуем запасной способ ниже
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    el.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Открывает системное меню «Поделиться» с готовым текстом.
 * Если Web Share недоступен (например, на ПК), копирует текст в буфер.
 */
export async function shareMessageText(text: string): Promise<SendTextResult> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyMessageText(text)) ? 'copied' : 'failed';
}
