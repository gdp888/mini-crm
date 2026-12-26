# Личный штаб — мини-CRM + планер

Личное приложение «для себя»: список клиентов и ежедневник в одном месте.
Работает на **Cloudflare Pages + D1** (бесплатный тариф), без сборки и фреймворков.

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
functions/api/[[path]].js        — API (Cloudflare Pages Functions): clients, tasks, notes, day, health
schema.sql                        — схема D1 (идемпотентная)
wrangler.toml                     — конфиг Pages + биндинг D1 (DB)
package.json                      — скрипты и devDependency wrangler
.dev.vars.example                 — пример локальных переменных
```

## Деплой через веб-панель Cloudflare (рекомендуется)

1. **Создай базу D1**: Cloudflare Dashboard → **Storage & Databases → D1 SQL Database → Create** → имя `mini-crm`.
2. **Подключи репозиторий**: **Workers & Pages → Create → Pages → Connect to Git** → выбери `gdp888/mini-crm`.
   - Framework preset: **None**
   - Build command: **пусто**
   - Build output directory: **`/`**
   - Save and Deploy. Первый деплой может показать ошибку «нет базы» — это нормально, идём дальше.
3. **Привяжи базу**: проект Pages → **Settings → Bindings → Add → D1 database** → Variable name: `DB` → выбрать `mini-crm` → Save.
4. **Задай пароль**: **Settings → Variables and Secrets → Add secret** → имя `APP_PASSWORD`, значение — длинный случайный пароль (например, 24+ символа) → Save.
5. **Передеплой**, чтобы привязки и секрет применились: **Settings → Builds & deployments → Retry deployment** (или просто сделай новый коммит).
6. **Применить схему к удалённой базе** (один раз, со своего компьютера):
   ```
   npx wrangler login
   npx wrangler d1 execute mini-crm --remote --file=./schema.sql
   ```
7. Открой сайт → введи пароль.

## Деплой через wrangler CLI (альтернатива)

```
npx wrangler login
npx wrangler d1 create mini-crm            # выдаст database_id — вставь его в wrangler.toml
npx wrangler d1 execute mini-crm --remote --file=./schema.sql
npx wrangler pages project create mini-crm --production-branch main   # если проекта ещё нет
npx wrangler pages secret put APP_PASSWORD --project-name mini-crm
npx wrangler pages deploy . --project-name mini-crm
```

## Локальная разработка

```
npm install
Copy-Item .dev.vars.example .dev.vars       # и поменяй пароль внутри
npx wrangler d1 execute mini-crm --local --file=./schema.sql
npx wrangler pages dev .
```

Открой адрес из вывода wrangler (обычно http://localhost:8788) и введи пароль из `.dev.vars`.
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
| POST | `/api/tasks` | создать задачу `{title, note, clientId, dueDate, dueTime}` |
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
- Для персональных данных клиентов (ФИО, телефон, email): база D1 физически находится в Cloudflare (вне РФ). Если ведёшь реальных клиентов, учитывай требования 152-ФЗ о локализации персональных данных.

## Перенос данных из старой версии

- В старой CRM был «Экспорт CSV» (`Имя;Телефон;Email;Статус;Примечание`) — здесь есть кнопка **«Импорт CSV»** в разделе «Клиенты».
- Старый бэкенд Vercel (`api/`, `vercel.json`) удалён; при желании его можно достать из истории коммитов.
