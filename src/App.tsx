import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { requestPersistentStorage } from './lib/storage';

export function App() {
  const [persistent, setPersistent] = useState<boolean | null>(null);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    requestPersistentStorage().then(setPersistent);
  }, []);

  const today = new Date().toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  return (
    <main className="app">
      <header className="app__header">
        <h1>Сегодня</h1>
        <p className="app__date">{today}</p>
      </header>

      <section className="placeholder">
        <p>Здесь появится календарь дня (DEV-01).</p>
      </section>

      <footer className="app__footer">
        Хранилище:{' '}
        {persistent === null ? '…' : persistent ? 'постоянное' : 'может быть очищено браузером'}
      </footer>

      {needRefresh && (
        <div className="update" role="status">
          Доступна новая версия
          <button type="button" onClick={() => updateServiceWorker(true)}>
            Обновить
          </button>
        </div>
      )}
    </main>
  );
}
