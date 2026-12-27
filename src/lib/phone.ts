/** Оставляет только цифры: '+7 (912) 345-67-89' → '79123456789' */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

/** Приводит номер к международному цифровому виду ('89123456789' → '79123456789', '9123456789' → '79123456789') */
export function normalizeIntlDigits(phone: string): string {
  const digits = phoneDigits(phone);
  if (digits.length === 11 && digits.startsWith('8')) return `7${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith('9')) return `7${digits}`;
  return digits;
}

/** Ключ для проверки дублей телефона (не короче 7 цифр, иначе пустая строка) */
export function canonicalPhoneKey(phone: string): string {
  const intl = normalizeIntlDigits(phone);
  return intl.length >= 7 ? intl : '';
}

/** Ищет существующего клиента с тем же номером телефона */
export function findDuplicatePhoneClient<T extends { id: string; phone: string; phoneDigits: string }>(
  clients: readonly T[],
  phone: string,
  excludeId?: string,
): T | undefined {
  const key = canonicalPhoneKey(phone);
  if (!key) return undefined;
  return clients.find((c) => c.id !== excludeId && canonicalPhoneKey(c.phone || c.phoneDigits) === key);
}

/** Ссылка на чат в WhatsApp по номеру телефона (или null, если цифр недостаточно) */
export function whatsappUrl(phone: string): string | null {
  const intl = normalizeIntlDigits(phone);
  return intl.length >= 10 ? `https://wa.me/${intl}` : null;
}

/** Ссылка на чат в Telegram по номеру телефона (или null, если цифр недостаточно) */
export function telegramPhoneUrl(phone: string): string | null {
  const intl = normalizeIntlDigits(phone);
  return intl.length >= 10 ? `https://t.me/+${intl}` : null;
}

/**
 * Совпадает ли клиент с поисковой строкой: часть имени без учёта регистра
 * или последовательность цифр телефона (не короче двух цифр).
 */
export function matchesClient(
  client: { name: string; phoneDigits: string },
  query: string,
): boolean {
  const q = query.trim();
  if (!q) return true;
  const digits = phoneDigits(q);
  if (digits.length >= 2 && client.phoneDigits.includes(digits)) return true;
  return client.name.toLocaleLowerCase('ru').includes(q.toLocaleLowerCase('ru'));
}
