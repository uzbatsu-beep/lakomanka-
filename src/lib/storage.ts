/**
 * Просит браузер не удалять данные приложения при нехватке памяти.
 * На Android в Chrome для установленной PWA разрешение обычно выдаётся сразу.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}

export async function isStoragePersistent(): Promise<boolean> {
  return (await navigator.storage?.persisted?.()) ?? false;
}
