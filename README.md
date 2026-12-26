# Личный штаб — мини-CRM + планер

Личное приложение «для себя»: список клиентов и ежедневник в одном месте.
Работает на **Cloudflare Workers + D1** (Static Assets, бесплатный тариф), без сборки и фреймворков.

## Что умеет

- **Клиенты**: таблица, поиск, сортировка, статусы (новый / активный / закрытый), добавление, редактирование, удаление, экспорт и импорт CSV.
- **Планер**: задачи на день (дата, время, привязка к клиенту, заметка), просроченные задачи, отметка «выполнено».
- **Доска (канбан)**: три колонки — «Надо сделать», «В работе», «Готово». Карточка создаётся за секунду (поле в колонке + Enter), перетаскивается мышью между колонками (на телефоне — стрелками ← →). Отметка «выполнено» в планере и колонка «Готово» — одно и то же; карточка — та же задача, её можно открыть на редактирование с доски.
- **Ежедневник**: текстовая заметка на каждый день (кнопка «Сохранить» или Ctrl+S).
- **Вход по паролю**: все запросы к `/api/*` требуют `Authorization: Bearer <пароль>`.
- Данные — в базе **D1** (SQLite) в твоём аккаунте Cloudflare.

## Структура

```
index.html, style.css, app.js   — фронтенд (ванильный JS, без сборки)
worker.js                         — точка входа Cloudflare Worker: /api/* → API, остальное → статика (ASSETS)
functions/api/[[path]].js         — API: clients, tasks, notes, day, health
.assetsignore                     — что не отдавать как статику (functions/, wrangler.toml, .dev.vars и т.д.)
schema.sql                        — схема D1 (идемпотентная)
wrangler.toml                     — конфиг Worker + биндинги D1 (DB) и ассетов (ASSETS)
package.json                      — скрипты и devDependency wrangler
.dev.vars.example                 — пример локальных переменных
```

## Деплой

Проект живёт в Cloudflare как **Worker `mini-crm`** с Git-интеграцией (Workers Builds):
на каждый push в `main` Cloudflare ставит зависимости и выполняет `npx wrangler deploy`.

1. **Секрет с паролем** (один раз): Cloudflare Dashboard → **Workers & Pages → mini-crm → Settings → Variables and Secrets → Add → Secret** → имя `APP_PASSWORD`, значение — длинный случайный пароль (или тот же, что был раньше) → Save.
2. **База D1** `mini-crm` уже создана; её id прописан в `wrangler.toml`. Для новой базы:
   ```
   npx wrangler d1 create mini-crm        # database_id → в wrangler.toml
   npx wrangler d1 execute mini-crm --remote --file=./schema.sql
   ```
3. После push (или кнопки **Retry deployment** в разделе Deployments) сайт обновится сам.
   Без Git-сборки можно залить и с компьютера:
   ```
   npx wrangler login
   npx wrangler deploy
   ```

Адрес: `https://mini-crm.afandeev888.workers.dev` (и/или свой домен, привязанный к Worker).

## Локальная разработка

```
npm install
Copy-Item .dev.vars.example .dev.vars       # и поменяй пароль внутри
npx wrangler d1 execute mini-crm --local --file=./schema.sql
npx wrangler dev
```

Открой адрес из вывода wrangler (обычно http://localhost:8787) и введи пароль из `.dev.vars`.
`.dev.vars` в репозиторий не попадает.

## API

Все маршруты требуют заголовок `Authorization: Bearer <APP_PASSWORD>`.

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/health` | проверка входа; возвращает `ok`, `today`, `tz` |
| GET | `/api/clients` | список клиентов |
| POST | `/api/clients` | создать клиента `{name, phone, email, status, note}` |
| PUT | `/api/clients/:id` | обновить клиента |
| DELETE | `/api/clients/:id` | удалить клиента (задачи остаются, теряют привязку) |
| GET | `/api/tasks?date=&from=&to=&clientId=&open=1` | список задач |
| POST | `/api/tasks` | создать задачу `{title, note, clientId, dueDate, dueTime, status}` |
| PUT | `/api/tasks/:id` | обновить задачу (в т.ч. `{done: true}` или `{status: "todo" \| "doing" \| "done"}`) |
| DELETE | `/api/tasks/:id` | удалить задачу |
| GET | `/api/notes/:date` | заметка за день (или `?date=YYYY-MM-DD`) |
| PUT | `/api/notes/:date` | сохранить заметку `{text}` |
| GET | `/api/day?date=YYYY-MM-DD` | всё для планера: задачи на день, просроченные, заметка; `today` считается в Europe/Moscow |

## Обновление схемы D1 (если база создавалась до канбана)

В таблицу `tasks` добавлена колонка `status` (`todo` / `doing` / `done`). Для уже существующей базы миграция проходит сама при первом запросе к API: `ALTER TABLE tasks ADD COLUMN status ...`, затем старые выполненные задачи (`done = 1`) получают `status = 'done'`. Повторно запускать `schema.sql` не нужно; для новой базы `schema.sql` уже содержит колонку.

## Безопасность и ограничения

- В репозитории нет паролей: `APP_PASSWORD` — секрет Cloudflare (или `.dev.vars` локально).
- Если `APP_PASSWORD` не задан, API отвечает 503 и не отдаёт данных.
- Пароль один на все запросы — для личного использования этого достаточно. Делай его длинным случайным (20+ символов) и не публикуй URL.
- CORS-заголовков нет: API отвечает только на том же домене.
- Служебные файлы (`worker.js`, `functions/`, `schema.sql`, `wrangler.toml`, `package.json`, `README.md`, `.dev.vars`) закрыты от раздачи через `.assetsignore`.
- Для персональных данных клиентов (ФИО, телефон, email): база D1 физически находится в Cloudflare (вне РФ). Если ведёшь реальных клиентов, учитывай требования 152-ФЗ о локализации персональных данных.

## Перенос данных из старой версии

- В старой CRM был «Экспорт CSV» (`Имя;Телефон;Email;Статус;Примечание`) — здесь есть кнопка **«Импорт CSV»** в разделе «Клиенты».
- Старый бэкенд Vercel (`api/`, `vercel.json`) удалён; при желании его можно достать из истории коммитов.
