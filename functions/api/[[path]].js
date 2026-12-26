// «Личный штаб» — API на Cloudflare Pages Functions + D1.
// Все маршруты требуют заголовок Authorization: Bearer <APP_PASSWORD>.
// Данные лежат в D1 (биндинг DB), таблицы: clients, tasks, notes.

const TZ = 'Europe/Moscow';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });

const str = (v, max) => String(v ?? '').trim().slice(0, max);

function validDate(d) {
  if (!DATE_RE.test(d)) return false;
  const t = Date.parse(d + 'T00:00:00Z');
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

function validTime(t) {
  return t === null || TIME_RE.test(t);
}

function todayInTz() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function sha256(text) {
  const buf = new TextEncoder().encode(text);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function authorized(request, env) {
  const secret = env.APP_PASSWORD;
  if (!secret) return false;
  const header = request.headers.get('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return false;
  const [a, b] = await Promise.all([sha256(token), sha256(secret)]);
  return safeEqual(a, b);
}

async function readBody(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

const CLIENT_COLS = 'id, name, phone, email, status, note, created_at AS createdAt';
const TASK_COLS =
  'id, title, note, client_id AS clientId, due_date AS dueDate, due_time AS dueTime, done, status, created_at AS createdAt, done_at AS doneAt';
const TASK_STATUSES = ['todo', 'doing', 'done'];

// Миграция для старых баз D1, созданных до появления канбана:
// добавляем колонку status, если её ещё нет, и переносим в неё done.
let migrated = false;
async function ensureSchema(env) {
  if (migrated) return;
  const info = await env.DB.prepare('PRAGMA table_info(tasks)').all();
  const cols = (info.results || []).map((r) => r.name);
  if (cols.length && !cols.includes('status')) {
    try {
      await env.DB.prepare("ALTER TABLE tasks ADD COLUMN status TEXT NOT NULL DEFAULT 'todo'").run();
    } catch (e) {
      // колонку мог добавить параллельный запрос — не страшно
    }
    await env.DB.prepare("UPDATE tasks SET status = 'done' WHERE done = 1").run();
  }
  migrated = true;
}

function resolveStatus(body, existing) {
  if (TASK_STATUSES.includes(body.status)) return body.status;
  if (body.status === undefined && body.done !== undefined) {
    if (body.done) return 'done';
    return existing && existing.status && existing.status !== 'done' ? existing.status : 'todo';
  }
  return existing && TASK_STATUSES.includes(existing.status) ? existing.status : 'todo';
}

function sanitizeClient(c) {
  return {
    name: str(c.name, 60),
    phone: str(c.phone, 30),
    email: str(c.email, 60),
    status: ['new', 'active', 'closed'].includes(c.status) ? c.status : 'new',
    note: str(c.note, 200),
  };
}

function sanitizeTask(t) {
  return {
    title: str(t.title, 120),
    note: str(t.note, 400),
    clientId: t.clientId ? str(t.clientId, 64) : null,
    dueDate: t.dueDate ? str(t.dueDate, 10) : null,
    dueTime: t.dueTime ? str(t.dueTime, 5) : null,
    done: t.done ? 1 : 0,
  };
}

// ---------- Клиенты ----------

async function listClients(env) {
  const { results } = await env.DB.prepare(
    `SELECT ${CLIENT_COLS} FROM clients ORDER BY created_at DESC`
  ).all();
  return json(results);
}

async function createClient(request, env) {
  const body = await readBody(request);
  if (!body) return json({ error: 'Некорректный JSON' }, 400);
  const c = sanitizeClient(body);
  if (!c.name) return json({ error: 'Имя обязательно' }, 400);
  const id = crypto.randomUUID();
  const now = Date.now();
  await env.DB.prepare(
    'INSERT INTO clients (id, name, phone, email, status, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, c.name, c.phone, c.email, c.status, c.note, now)
    .run();
  return json({ id, ...c, createdAt: now }, 201);
}

async function updateClient(request, env, id) {
  const body = await readBody(request);
  if (!body) return json({ error: 'Некорректный JSON' }, 400);
  const existing = await env.DB.prepare(
    `SELECT ${CLIENT_COLS} FROM clients WHERE id = ?`
  )
    .bind(id)
    .first();
  if (!existing) return json({ error: 'Клиент не найден' }, 404);
  const merged = sanitizeClient({ ...existing, ...body });
  if (!merged.name) return json({ error: 'Имя обязательно' }, 400);
  await env.DB.prepare(
    'UPDATE clients SET name = ?, phone = ?, email = ?, status = ?, note = ? WHERE id = ?'
  )
    .bind(merged.name, merged.phone, merged.email, merged.status, merged.note, id)
    .run();
  return json({ ...existing, ...merged });
}

async function deleteClient(env, id) {
  await env.DB.prepare('UPDATE tasks SET client_id = NULL WHERE client_id = ?').bind(id).run();
  const res = await env.DB.prepare('DELETE FROM clients WHERE id = ?').bind(id).run();
  if (!res.meta || !res.meta.changes) return json({ error: 'Клиент не найден' }, 404);
  return json({ ok: true });
}

// ---------- Задачи ----------

async function listTasks(env, url) {
  const where = [];
  const args = [];
  const date = url.searchParams.get('date');
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const clientId = url.searchParams.get('clientId');
  const open = url.searchParams.get('open');

  if (date) {
    if (!validDate(date)) return json({ error: 'Неверная дата' }, 400);
    where.push('due_date = ?');
    args.push(date);
  }
  if (from) {
    if (!validDate(from)) return json({ error: 'Неверная дата' }, 400);
    where.push('due_date >= ?');
    args.push(from);
  }
  if (to) {
    if (!validDate(to)) return json({ error: 'Неверная дата' }, 400);
    where.push('due_date <= ?');
    args.push(to);
  }
  if (clientId) {
    where.push('client_id = ?');
    args.push(clientId);
  }
  if (open === '1') where.push('done = 0');

  const sql = `SELECT ${TASK_COLS} FROM tasks
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY done ASC,
      CASE WHEN due_date IS NULL THEN 1 ELSE 0 END,
      due_date ASC,
      CASE WHEN due_time IS NULL THEN 1 ELSE 0 END,
      due_time ASC,
      created_at ASC`;
  const { results } = await env.DB.prepare(sql)
    .bind(...args)
    .all();
  return json(results);
}

async function validateTaskRefs(env, t) {
  if (t.dueDate !== null && !validDate(t.dueDate)) return 'Неверная дата';
  if (!validTime(t.dueTime)) return 'Неверное время (нужно ЧЧ:ММ)';
  if (t.dueTime !== null && t.dueDate === null) return 'Время можно указать только вместе с датой';
  if (t.clientId !== null) {
    const client = await env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(t.clientId).first();
    if (!client) return 'Клиент не найден';
  }
  return null;
}

async function createTask(request, env) {
  const body = await readBody(request);
  if (!body) return json({ error: 'Некорректный JSON' }, 400);
  const t = sanitizeTask(body);
  if (!t.title) return json({ error: 'Название задачи обязательно' }, 400);
  const err = await validateTaskRefs(env, t);
  if (err) return json({ error: err }, 400);
  const status = resolveStatus(body, null);
  const done = status === 'done' ? 1 : 0;
  const id = crypto.randomUUID();
  const now = Date.now();
  await env.DB.prepare(
    'INSERT INTO tasks (id, title, note, client_id, due_date, due_time, done, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, t.title, t.note, t.clientId, t.dueDate, t.dueTime, done, status, now)
    .run();
  return json(
    { id, ...t, done, status, createdAt: now, doneAt: done ? now : null },
    201
  );
}

async function updateTask(request, env, id) {
  const body = await readBody(request);
  if (!body) return json({ error: 'Некорректный JSON' }, 400);
  const existing = await env.DB.prepare(`SELECT ${TASK_COLS} FROM tasks WHERE id = ?`).bind(id).first();
  if (!existing) return json({ error: 'Задача не найдена' }, 404);
  const merged = sanitizeTask({ ...existing, ...body });
  if (!merged.title) return json({ error: 'Название задачи обязательно' }, 400);
  const err = await validateTaskRefs(env, merged);
  if (err) return json({ error: err }, 400);

  const status = resolveStatus(body, existing);
  const done = status === 'done' ? 1 : 0;
  merged.done = done;

  let doneAt = existing.doneAt ?? null;
  if (done && !existing.done) doneAt = Date.now();
  if (!done) doneAt = null;

  await env.DB.prepare(
    'UPDATE tasks SET title = ?, note = ?, client_id = ?, due_date = ?, due_time = ?, done = ?, status = ?, done_at = ? WHERE id = ?'
  )
    .bind(merged.title, merged.note, merged.clientId, merged.dueDate, merged.dueTime, done, status, doneAt, id)
    .run();
  return json({ ...existing, ...merged, status, doneAt });
}

async function deleteTask(env, id) {
  const res = await env.DB.prepare('DELETE FROM tasks WHERE id = ?').bind(id).run();
  if (!res.meta || !res.meta.changes) return json({ error: 'Задача не найдена' }, 404);
  return json({ ok: true });
}

// ---------- Заметки за день ----------

async function getNote(env, date) {
  const row = await env.DB.prepare(
    'SELECT date, text, updated_at AS updatedAt FROM notes WHERE date = ?'
  )
    .bind(date)
    .first();
  return row || { date, text: '', updatedAt: null };
}

async function putNote(request, env, date) {
  if (!validDate(date)) return json({ error: 'Неверная дата' }, 400);
  const body = await readBody(request);
  if (!body) return json({ error: 'Некорректный JSON' }, 400);
  const text = String(body.text ?? '').slice(0, 20000);
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO notes (date, text, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at`
  )
    .bind(date, text, now)
    .run();
  return json({ date, text, updatedAt: now });
}

// ---------- День целиком (для планера) ----------

async function getDay(env, url) {
  const date = url.searchParams.get('date') || todayInTz();
  if (!validDate(date)) return json({ error: 'Неверная дата' }, 400);
  const today = todayInTz();

  const tasks = (
    await env.DB.prepare(
      `SELECT ${TASK_COLS} FROM tasks
       WHERE due_date = ?
       ORDER BY done ASC, CASE WHEN due_time IS NULL THEN 1 ELSE 0 END, due_time ASC, created_at ASC`
    )
      .bind(date)
      .all()
  ).results;

  const overdue = (
    await env.DB.prepare(
      `SELECT ${TASK_COLS} FROM tasks
       WHERE done = 0 AND due_date IS NOT NULL AND due_date < ?
       ORDER BY due_date ASC, CASE WHEN due_time IS NULL THEN 1 ELSE 0 END, due_time ASC, created_at ASC`
    )
      .bind(today)
      .all()
  ).results;

  const note = await getNote(env, date);
  return json({ date, today, tasks, overdue, note });
}

// ---------- Роутер ----------

export async function onRequest(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);
  const method = request.method.toUpperCase();

  try {
    if (!env.DB) {
      return json(
        { error: 'База D1 не подключена: привяжи базу к проекту Pages (переменная DB) и передеплой.' },
        500
      );
    }
    if (!env.APP_PASSWORD) {
      return json(
        { error: 'Пароль не задан: добавь секрет APP_PASSWORD в настройках проекта Pages и передеплой.' },
        503
      );
    }
    if (!(await authorized(request, env))) {
      return json({ error: 'Неверный пароль' }, 401);
    }
    await ensureSchema(env);

    const seg = Array.isArray(params.path)
      ? params.path
      : String(params.path || '')
          .split('/')
          .filter(Boolean);
    const resource = seg[0] || '';
    const id = seg[1] || null;

    if (resource === 'health') {
      if (method !== 'GET') return json({ error: 'Метод не поддерживается' }, 405);
      return json({ ok: true, time: new Date().toISOString(), today: todayInTz(), tz: TZ });
    }

    if (resource === 'clients') {
      if (!id) {
        if (method === 'GET') return await listClients(env);
        if (method === 'POST') return await createClient(request, env);
        return json({ error: 'Метод не поддерживается' }, 405);
      }
      if (method === 'PUT' || method === 'PATCH') return await updateClient(request, env, id);
      if (method === 'DELETE') return await deleteClient(env, id);
      return json({ error: 'Метод не поддерживается' }, 405);
    }

    if (resource === 'tasks') {
      if (!id) {
        if (method === 'GET') return await listTasks(env, url);
        if (method === 'POST') return await createTask(request, env);
        return json({ error: 'Метод не поддерживается' }, 405);
      }
      if (method === 'PUT' || method === 'PATCH') return await updateTask(request, env, id);
      if (method === 'DELETE') return await deleteTask(env, id);
      return json({ error: 'Метод не поддерживается' }, 405);
    }

    if (resource === 'notes') {
      if (method === 'GET') {
        const date = id || url.searchParams.get('date') || todayInTz();
        if (!validDate(date)) return json({ error: 'Неверная дата' }, 400);
        return json(await getNote(env, date));
      }
      if (method === 'PUT') return await putNote(request, env, id || '');
      return json({ error: 'Метод не поддерживается' }, 405);
    }

    if (resource === 'day') {
      if (method !== 'GET') return json({ error: 'Метод не поддерживается' }, 405);
      return await getDay(env, url);
    }

    return json({ error: 'Не найдено' }, 404);
  } catch (e) {
    return json({ error: e && e.message ? e.message : 'Ошибка сервера' }, 500);
  }
}
