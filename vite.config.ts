/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// На GitHub Pages приложение живёт по адресу /<имя-репозитория>/.
// Workflow передаёт BASE_PATH; локально используется корень.
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg'],
      pwaAssets: { config: true },
      manifest: {
        name: 'Лакоманка — планировщик мастера',
        short_name: 'Лакоманка',
        description: 'Запись клиентов, свободные окна и стоимость визита',
        lang: 'ru',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#fff7f9',
        theme_color: '#c2185b',
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
      },
    }),
  ],
  test: {
    environment: 'node',
    setupFiles: ['fake-indexeddb/auto'],
  },
});
