/** Оставляет только цифры: '+7 (912) 345-67-89' → '79123456789' */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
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
