# Лакоманка — планировщик мастера маникюра и педикюра

Офлайн-первое PWA-приложение для телефона (Android) и ноутбука: расписание и свободные окна, клиенты и шаблоны сообщений, учёт фактической оплаты, расходных материалов, аналитика загрузки и личные инструкции мастера.

- **Опубликованное приложение:** https://uzbatsu-beep.github.io/lakomanka-/
- **Roadmap развития (Фазы 4–7):** [docs/Roadmap.md](docs/Roadmap.md)
- **Спецификация и статус этапов:** [docs/Nail_Planner_Start.md](docs/Nail_Planner_Start.md)
- **Контекст архитектуры и структуры для разработки:** [AGENTS.md](AGENTS.md)
- **Исходная анкета мастера:** [docs/Анкета_мастера_маникюра_и_педикюра.docx](docs/Анкета_мастера_маникюра_и_педикюра.docx)

## Стек

React 19 + TypeScript, Vite, `vite-plugin-pwa` (Workbox), Dexie (IndexedDB, схема v7), Firebase Auth + Cloud Firestore (бесплатный тариф Spark, синхронизация в реальном времени), Vitest + Testing Library.

## Первый запуск на новом ПК

Нужны [Git](https://git-scm.com/) и [Node.js 24](https://nodejs.org/) (версия указана в `.nvmrc`).

```powershell
git clone https://github.com/uzbatsu-beep/lakomanka-.git Lakomanka
cd Lakomanka
npm ci
npm run dev
```

Если папка проекта находится на диске с файловой системой без владельцев (exFAT/FAT32) и Git сообщает `detected dubious ownership`, один раз выполните:

```powershell
git config --global --add safe.directory F:/Workspace/Lakomanka
```

## Работа на нескольких ПК

```powershell
git pull               # в начале работы — забрать свежую версию
npm ci                 # если изменился package-lock.json
# ... разработка ...
npm run typecheck
npm test
npm run build
git add -A
git commit -m "Описание изменений"
git push               # в конце работы — отправить на GitHub
```

## Команды

| Команда | Что делает |
|---|---|
| `npm run dev` | Локальный сервер разработки |
| `npm run dev:phone` | Сервер разработки, доступный с телефона в той же Wi‑Fi сети |
| `npm test` | Запуск всех модульных и UI-тестов (Vitest) |
| `npm run typecheck` | Проверка типов TypeScript |
| `npm run build` | Продакшен-сборка PWA в `dist/` |
| `npm run preview` | Просмотр собранной PWA-версии |
| `npm run icons` | Пересоздать иконки из `public/favicon.svg` |

## Облачная синхронизация (Firebase) и правила безопасности

Приложение работает полностью офлайн (данные в IndexedDB). Если войти под одним Google-аккаунтом на вкладке **«Копия»** на телефоне и на ноутбуке, включается двусторонняя синхронизация через проект Firebase `lakomanka-46071` (`/users/{uid}/...`).

При изменении файла `firestore.rules` обновите правила в консоли Firebase:

```powershell
Get-Content F:\Workspace\Lakomanka\firestore.rules -Raw | Set-Clipboard
```

Затем вставьте (**Ctrl+A → Ctrl+V**) и нажмите **Publish** на странице:
https://console.firebase.google.com/project/lakomanka-46071/firestore/databases/-default-/security/rules

## Публикация для мастера (GitHub Pages)

При каждом `git push` в ветку `main`:

1. `CI` (`.github/workflows/ci.yml`) проверяет типы, прогоняет тесты и собирает проект.
2. `Deploy` (`.github/workflows/deploy.yml`) публикует новую версию на https://uzbatsu-beep.github.io/lakomanka-/.

Когда выходит обновление, установленная на телефоне PWA показывает внизу кнопку **«Обновить»**.

## Данные и резервные копии

- Схема локальной БД — `src/db.ts` (версии `1..7`). При изменении схемы всегда добавляйте новую версию `this.version(N)`, не удаляя предыдущие.
- Суммы хранятся в целых рублях, даты и время — локальными строками `YYYY-MM-DD` и `YYYY-MM-DDTHH:mm`.
- Локальные файлы резервных копий (`*.lakomanka-backup.json`, папка `backups/`) исключены из Git.
