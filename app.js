// «Личный штаб» — клиент: CRM + планер. Ванильный JS, без сборки.
const API = '/api';

const $ = (s) => document.querySelector(s);

let key = localStorage.getItem('shtab_key') || '';
let clients = [];
let state = {
  view: 'today',
  date: null,
  day: null,
  board: null,
  sortKey: null,
  sortAsc: true,
  editingClientId: null,
  editingTaskId: null,
  noteSavedText: '',
};

// ---------- HTTP ----------

class AuthError extends Error {}

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + key,
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) throw new AuthError('Неверный пароль');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка сервера (${res.status})`);
  return data;
}

// ---------- Утилиты ----------

function esc(str) {
  const d = document.createElement('div');
  d.textContent = str ?? '';
  return d.innerHTML;
}

let statusTimer = null;
function setStatus(msg, isError = true) {
  const el = $('#status');
  el.textContent = msg || '';
  el.style.background = isError ? '#ffe9e9' : '#e2f8ec';
  el.style.color = isError ? '#a12a1f' : '#1a6a3f';
  el.classList.toggle('hidden', !msg);
  clearTimeout(statusTimer);
  if (msg) statusTimer = setTimeout(() => el.classList.add('hidden'), 5000);
}

function fmtDateLabel(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  const s = d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function shiftDate(dateStr, days) {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('en-CA');
}

function localToday() {
  return new Date().toLocaleDateString('en-CA');
}

// ---------- Вход ----------

function showLogin(message) {
  $('#app').classList.add('hidden');
  $('#loginScreen').classList.remove('hidden');
  const err = $('#loginError');
  if (message) {
    err.textContent = message;
    err.classList.remove('hidden');
  } else {
    err.classList.add('hidden');
  }
  $('#loginPassword').focus();
}

async function boot() {
  if (!key) return showLogin();
  try {
    await api('/health');
  } catch (e) {
    if (e instanceof AuthError) {
      key = '';
      localStorage.removeItem('shtab_key');
      return showLogin();
    }
    return showLogin(e.message);
  }
  $('#loginScreen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  try {
    await refreshAll();
  } catch (e) {
    if (e instanceof AuthError) return showLogin();
    setStatus(e.message);
  }
  switchView(state.view);
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const val = $('#loginPassword').value;
  if (!val) return;
  const prev = key;
  key = val;
  try {
    await api('/health');
    localStorage.setItem('shtab_key', key);
    $('#loginPassword').value = '';
    boot();
  } catch (err) {
    key = prev;
    const errEl = $('#loginError');
    errEl.textContent = err instanceof AuthError ? 'Неверный пароль' : err.message;
    errEl.classList.remove('hidden');
  }
});

$('#logoutBtn').addEventListener('click', () => {
  key = '';
  localStorage.removeItem('shtab_key');
  showLogin();
});

// ---------- Вкладки ----------

function switchView(view) {
  state.view = view;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
  $('#view-today').classList.toggle('hidden', view !== 'today');
  $('#view-board').classList.toggle('hidden', view !== 'board');
  $('#view-clients').classList.toggle('hidden', view !== 'clients');
  if (view === 'today') loadDay().catch(handleErr);
  else if (view === 'board') loadBoard().catch(handleErr);
  else if (view === 'clients') loadClients().catch(handleErr);
}

document.querySelectorAll('.tab').forEach((t) =>
  t.addEventListener('click', () => switchView(t.dataset.view))
);

// ---------- Клиенты ----------

const STATUS = {
  new: { label: 'Новый', cls: 'badge-new' },
  active: { label: 'Активный', cls: 'badge-active' },
  closed: { label: 'Закрытый', cls: 'badge-closed' },
};

async function loadClients() {
  clients = await api('/clients');
  renderClients();
}

function renderClients() {
  const q = $('#search').value.trim().toLowerCase();
  let list = clients.filter(
    (c) => !q || [c.name, c.phone, c.email, c.note].some((v) => (v || '').toLowerCase().includes(q))
  );

  if (state.sortKey) {
    list = [...list].sort((a, b) => {
      const va = (a[state.sortKey] || '').toString().toLowerCase();
      const vb = (b[state.sortKey] || '').toString().toLowerCase();
      return state.sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
    });
  }

  $('#tbody').innerHTML = list
    .map(
      (c) => `
    <tr>
      <td>${esc(c.name)}</td>
      <td>${esc(c.phone)}</td>
      <td>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}</td>
      <td><span class="badge ${STATUS[c.status]?.cls || ''}">${STATUS[c.status]?.label || esc(c.status)}</span></td>
      <td>${esc(c.note)}</td>
      <td class="actions">
        <button class="btn" data-edit="${esc(c.id)}" title="Редактировать">✏️</button>
        <button class="btn btn-danger" data-del="${esc(c.id)}" title="Удалить">🗑</button>
      </td>
    </tr>`
    )
    .join('');

  $('#empty').classList.toggle('hidden', list.length > 0);
  $('#totalCount').textContent = clients.length;
  $('#newCount').textContent = clients.filter((c) => c.status === 'new').length;
  $('#activeCount').textContent = clients.filter((c) => c.status === 'active').length;
  $('#closedCount').textContent = clients.filter((c) => c.status === 'closed').length;
}

$('#search').addEventListener('input', renderClients);

document.querySelectorAll('th[data-sort]').forEach((th) =>
  th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (state.sortKey === k) state.sortAsc = !state.sortAsc;
    else {
      state.sortKey = k;
      state.sortAsc = true;
    }
    renderClients();
  })
);

$('#tbody').addEventListener('click', async (e) => {
  const editId = e.target.dataset.edit;
  const delId = e.target.dataset.del;
  if (editId) openClientModal(clients.find((c) => c.id === editId));
  if (delId) {
    const c = clients.find((x) => x.id === delId);
    if (!c || !confirm(`Удалить клиента «${c.name}»? Задачи останутся, но потеряют привязку.`)) return;
    try {
      await api('/clients/' + encodeURIComponent(delId), { method: 'DELETE' });
      await refreshAll();
    } catch (err) {
      if (err instanceof AuthError) return showLogin();
      setStatus(err.message);
    }
  }
});

// Модальное окно клиента

function openClientModal(client) {
  state.editingClientId = client ? client.id : null;
  $('#clientModalTitle').textContent = client ? 'Редактировать клиента' : 'Новый клиент';
  const f = $('#clientForm');
  f.elements.name.value = client?.name || '';
  f.elements.phone.value = client?.phone || '';
  f.elements.email.value = client?.email || '';
  f.elements.status.value = client?.status || 'new';
  f.elements.note.value = client?.note || '';
  $('#clientModal').classList.remove('hidden');
  f.name.focus();
}

function closeClientModal() {
  $('#clientModal').classList.add('hidden');
  state.editingClientId = null;
}

$('#addBtn').addEventListener('click', () => openClientModal(null));
$('#clientCancelBtn').addEventListener('click', closeClientModal);
$('#clientModal').addEventListener('click', (e) => {
  if (e.target === $('#clientModal')) closeClientModal();
});

$('#clientForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const data = {
    name: f.elements.name.value.trim(),
    phone: f.elements.phone.value.trim(),
    email: f.elements.email.value.trim(),
    status: f.elements.status.value,
    note: f.elements.note.value.trim(),
  };
  if (!data.name) return;
  try {
    if (state.editingClientId) {
      await api('/clients/' + encodeURIComponent(state.editingClientId), {
        method: 'PUT',
        body: JSON.stringify(data),
      });
    } else {
      await api('/clients', { method: 'POST', body: JSON.stringify(data) });
    }
    closeClientModal();
    await refreshAll();
  } catch (err) {
    if (err instanceof AuthError) return showLogin();
    setStatus(err.message);
  }
});

// Экспорт CSV (как в старой версии: ;, BOM, заголовки)

$('#exportBtn').addEventListener('click', () => {
  const rows = [['Имя', 'Телефон', 'Email', 'Статус', 'Примечание']].concat(
    clients.map((c) => [c.name, c.phone, c.email, STATUS[c.status]?.label || c.status, c.note])
  );
  const csv =
    '\uFEFF' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'clients.csv';
  a.click();
});

// Импорт CSV

const STATUS_FROM_LABEL = {
  'новый': 'new', new: 'new',
  'активный': 'active', active: 'active',
  'закрытый': 'closed', closed: 'closed',
};

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = false;
      } else cur += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ';') {
      row.push(cur); cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  return rows;
}

$('#importBtn').addEventListener('click', () => $('#importFile').click());

$('#importFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const rows = parseCsv(text);
    if (rows.length && /^имя$/i.test(rows[0][0].trim())) rows.shift();
    let added = 0;
    let skipped = 0;
    for (const r of rows) {
      const name = (r[0] || '').trim();
      if (!name) { skipped++; continue; }
      const statusLabel = (r[3] || '').trim().toLowerCase();
      try {
        await api('/clients', {
          method: 'POST',
          body: JSON.stringify({
            name,
            phone: (r[1] || '').trim(),
            email: (r[2] || '').trim(),
            status: STATUS_FROM_LABEL[statusLabel] || 'new',
            note: (r[4] || '').trim(),
          }),
        });
        added++;
      } catch (err) {
        if (err instanceof AuthError) throw err;
        skipped++;
      }
    }
    await loadClients();
    setStatus(`Импорт завершён: добавлено ${added}, пропущено ${skipped}.`, false);
  } catch (err) {
    if (err instanceof AuthError) return showLogin();
    setStatus('Ошибка импорта: ' + err.message);
  }
});

// ---------- Планер ----------

async function loadDay(date) {
  const target = date !== undefined ? date : state.date;
  const data = await api('/day' + (target ? '?date=' + encodeURIComponent(target) : ''));
  state.date = data.date;
  state.day = data;
  state.noteSavedText = data.note?.text || '';
  renderDay();
}

function taskItem(t, dateForEdit) {
  const client = t.clientId ? clients.find((c) => c.id === t.clientId) : null;
  const time = t.dueTime ? `<span class="task-time">${esc(t.dueTime)}</span>` : '';
  const clientTag = client ? `<span class="task-client">${esc(client.name)}</span>` : '';
  const dateHint =
    dateForEdit && dateForEdit !== state.date
      ? `<span class="muted">${esc(fmtShortDate(dateForEdit))}</span>`
      : '';
  return `<li class="task ${t.done ? 'done' : ''}" data-task="${esc(t.id)}">
    <input type="checkbox" data-toggle="${esc(t.id)}" data-date="${esc(t.dueDate || '')}" ${t.done ? 'checked' : ''} title="Выполнено" />
    ${time}
    <div class="task-body">
      <div class="task-title">${esc(t.title)}</div>
      ${t.note ? `<div class="task-note">${esc(t.note)}</div>` : ''}
    </div>
    ${dateHint}
    ${clientTag}
    <button class="btn btn-icon" data-edit-task="${esc(t.id)}" title="Редактировать">✏️</button>
    <button class="btn btn-icon btn-danger" data-del-task="${esc(t.id)}" title="Удалить">🗑</button>
  </li>`;
}

function fmtShortDate(dateStr) {
  return new Date(dateStr + 'T12:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

function renderDay() {
  const d = state.day;
  if (!d) return;
  $('#datePicker').value = d.date;
  $('#dateLabel').textContent = fmtDateLabel(d.date);

  const tasks = d.tasks || [];
  $('#taskList').innerHTML = tasks.map((t) => taskItem(t, d.date)).join('');
  $('#taskEmpty').classList.toggle('hidden', tasks.length > 0);
  const left = tasks.filter((t) => !t.done).length;
  $('#dayCount').textContent = tasks.length ? `(${left} из ${tasks.length} не выполнено)` : '';

  const overdue = d.overdue || [];
  $('#overdueBlock').classList.toggle('hidden', overdue.length === 0);
  $('#overdueCount').textContent = overdue.length ? `(${overdue.length})` : '';
  $('#overdueList').innerHTML = overdue.map((t) => taskItem(t, t.dueDate)).join('');

  $('#dayNote').value = d.note?.text || '';
  $('#noteStatus').textContent = d.note?.updatedAt
    ? 'Сохранено ' + new Date(d.note.updatedAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '';
}

$('#prevDay').addEventListener('click', () => loadDay(shiftDate(state.date, -1)).catch(handleErr));
$('#nextDay').addEventListener('click', () => loadDay(shiftDate(state.date, 1)).catch(handleErr));
$('#todayBtn').addEventListener('click', () => {
  const t = state.day?.today || localToday();
  loadDay(t).catch(handleErr);
});
$('#datePicker').addEventListener('change', (e) => {
  if (e.target.value) loadDay(e.target.value).catch(handleErr);
});

function handleErr(err) {
  if (err instanceof AuthError) return showLogin();
  setStatus(err.message);
}

// Делегирование по списку задач
async function onTaskListEvent(e) {
  const editId = e.target.dataset.editTask;
  const delId = e.target.dataset.delTask;

  if (e.target.matches('input[data-toggle]')) {
    const id = e.target.dataset.toggle;
    try {
      await api('/tasks/' + encodeURIComponent(id), {
        method: 'PUT',
        body: JSON.stringify({ done: e.target.checked }),
      });
      await refreshAll();
    } catch (err) {
      e.target.checked = !e.target.checked;
      handleErr(err);
    }
    return;
  }
  if (editId) {
    const all = [...(state.day?.tasks || []), ...(state.day?.overdue || [])];
    const t = all.find((x) => x.id === editId);
    if (t) openTaskModal(t);
  }
  if (delId) {
    if (!confirm('Удалить задачу?')) return;
    try {
      await api('/tasks/' + encodeURIComponent(delId), { method: 'DELETE' });
      await refreshAll();
    } catch (err) {
      handleErr(err);
    }
  }
}

$('#taskList').addEventListener('click', onTaskListEvent);
$('#overdueList').addEventListener('click', onTaskListEvent);

// Модальное окно задачи

function openTaskModal(task) {
  state.editingTaskId = task ? task.id : null;
  $('#taskModalTitle').textContent = task ? 'Редактировать задачу' : 'Новая задача';
  const f = $('#taskForm');

  f.elements.clientId.innerHTML =
    '<option value="">— не привязан —</option>' +
    clients
      .map((c) => `<option value="${esc(c.id)}">${esc(c.name)}${c.phone ? ' — ' + esc(c.phone) : ''}</option>`)
      .join('');

  f.elements.title.value = task?.title || '';
  f.elements.dueDate.value = task?.dueDate || state.date || '';
  f.elements.dueTime.value = task?.dueTime || '';
  f.elements.clientId.value = task?.clientId || '';
  f.elements.note.value = task?.note || '';

  $('#taskModal').classList.remove('hidden');
  f.title.focus();
}

function closeTaskModal() {
  $('#taskModal').classList.add('hidden');
  state.editingTaskId = null;
}

$('#addTaskBtn').addEventListener('click', () => openTaskModal(null));
$('#taskCancelBtn').addEventListener('click', closeTaskModal);
$('#taskModal').addEventListener('click', (e) => {
  if (e.target === $('#taskModal')) closeTaskModal();
});

$('#taskForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const data = {
    title: f.elements.title.value.trim(),
    dueDate: f.elements.dueDate.value || null,
    dueTime: f.elements.dueTime.value || null,
    clientId: f.elements.clientId.value || null,
    note: f.elements.note.value.trim(),
  };
  if (!data.title) return;
  try {
    if (state.editingTaskId) {
      await api('/tasks/' + encodeURIComponent(state.editingTaskId), {
        method: 'PUT',
        body: JSON.stringify(data),
      });
    } else {
      await api('/tasks', { method: 'POST', body: JSON.stringify(data) });
    }
    closeTaskModal();
    await refreshAll();
  } catch (err) {
    handleErr(err);
  }
});

// Заметки за день

$('#dayNote').addEventListener('input', () => {
  const dirty = $('#dayNote').value !== state.noteSavedText;
  $('#noteStatus').textContent = dirty ? 'Есть несохранённые изменения…' : '';
});

$('#saveNoteBtn').addEventListener('click', saveNote);
$('#dayNote').addEventListener('keydown', (e) => {
  if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    saveNote();
  }
});

async function saveNote() {
  const date = state.date;
  const text = $('#dayNote').value;
  try {
    const res = await api('/notes/' + date, { method: 'PUT', body: JSON.stringify({ text }) });
    state.noteSavedText = text;
    if (state.day) state.day.note = res;
    $('#noteStatus').textContent =
      'Сохранено ' +
      new Date(res.updatedAt).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
  } catch (err) {
    handleErr(err);
  }
}

// ---------- Канбан-доска ----------

const BOARD_COLS = [
  { key: 'todo', title: 'Надо сделать' },
  { key: 'doing', title: 'В работе' },
  { key: 'done', title: 'Готово' },
];

async function loadBoard() {
  state.board = await api('/tasks');
  renderBoard();
}

function boardCard(t) {
  const status = t.status || 'todo';
  const idx = BOARD_COLS.findIndex((c) => c.key === status);
  const client = t.clientId ? clients.find((c) => c.id === t.clientId) : null;
  const today = state.day?.today || localToday();
  const dateTag = t.dueDate
    ? `<span class="bdate ${t.dueDate < today && status !== 'done' ? 'overdue' : ''}">${esc(fmtShortDate(t.dueDate))}${t.dueTime ? ', ' + esc(t.dueTime) : ''}</span>`
    : '';
  const clientTag = client ? `<span class="task-client">${esc(client.name)}</span>` : '';
  const meta = dateTag || clientTag ? `<div class="bcard-meta">${dateTag}${clientTag}</div>` : '';
  return `<div class="bcard" draggable="true" data-card="${esc(t.id)}">
    <div class="bcard-title">${esc(t.title)}</div>
    ${t.note ? `<div class="bcard-note">${esc(t.note)}</div>` : ''}
    ${meta}
    <div class="bcard-actions">
      <button type="button" class="btn btn-icon" data-move="${esc(t.id)}" data-dir="-1" title="В предыдущую колонку" ${idx === 0 ? 'disabled' : ''}>←</button>
      <button type="button" class="btn btn-icon" data-move="${esc(t.id)}" data-dir="1" title="В следующую колонку" ${idx === BOARD_COLS.length - 1 ? 'disabled' : ''}>→</button>
      <span class="push-right"></span>
      <button type="button" class="btn btn-icon" data-edit-task="${esc(t.id)}" title="Редактировать">✏️</button>
      <button type="button" class="btn btn-icon btn-danger" data-del-task="${esc(t.id)}" title="Удалить">🗑</button>
    </div>
  </div>`;
}

function renderBoard() {
  const tasks = state.board || [];
  $('#board').innerHTML = BOARD_COLS.map((col) => {
    const cards = tasks.filter((t) => (t.status || 'todo') === col.key);
    return `<div class="bcol" data-col="${col.key}">
      <div class="bcol-head"><span>${col.title}</span><span class="muted">${cards.length}</span></div>
      <div class="bcol-cards" data-drop="${col.key}">
        ${cards.map(boardCard).join('')}
        ${cards.length ? '' : '<p class="bempty">Пусто — добавь карточку</p>'}
      </div>
      <form class="bquick" data-add="${col.key}">
        <input type="text" maxlength="120" placeholder="+ Карточка и Enter…" autocomplete="off" aria-label="Новая карточка: ${col.title}" />
      </form>
    </div>`;
  }).join('');
}

async function moveCard(id, status) {
  const t = (state.board || []).find((x) => x.id === id);
  if (!t) return;
  const prev = t.status || 'todo';
  if (prev === status) return;
  t.status = status;
  renderBoard();
  try {
    const saved = await api('/tasks/' + encodeURIComponent(id), {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
    Object.assign(t, saved);
  } catch (err) {
    t.status = prev;
    renderBoard();
    handleErr(err);
  }
}

const boardEl = $('#board');
let dragCardId = null;

boardEl.addEventListener('dragstart', (e) => {
  const card = e.target.closest('.bcard');
  if (!card) return;
  dragCardId = card.dataset.card;
  e.dataTransfer.effectAllowed = 'move';
  try {
    e.dataTransfer.setData('text/plain', dragCardId);
  } catch {}
  card.classList.add('dragging');
});

boardEl.addEventListener('dragend', (e) => {
  const card = e.target.closest('.bcard');
  if (card) card.classList.remove('dragging');
  boardEl.querySelectorAll('.bcol-cards').forEach((z) => z.classList.remove('drag-over'));
  dragCardId = null;
});

boardEl.addEventListener('dragover', (e) => {
  const zone = e.target.closest('.bcol-cards');
  if (!zone) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  zone.classList.add('drag-over');
});

boardEl.addEventListener('dragleave', (e) => {
  const zone = e.target.closest('.bcol-cards');
  if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
});

boardEl.addEventListener('drop', (e) => {
  const zone = e.target.closest('.bcol-cards');
  if (!zone) return;
  e.preventDefault();
  zone.classList.remove('drag-over');
  const id = dragCardId || e.dataTransfer.getData('text/plain');
  if (id) moveCard(id, zone.dataset.drop);
});

boardEl.addEventListener('click', async (e) => {
  const moveBtn = e.target.closest('[data-move]');
  if (moveBtn) {
    const t = (state.board || []).find((x) => x.id === moveBtn.dataset.move);
    if (!t) return;
    const idx = BOARD_COLS.findIndex((c) => c.key === (t.status || 'todo'));
    const next = BOARD_COLS[idx + Number(moveBtn.dataset.dir)];
    if (next) moveCard(t.id, next.key);
    return;
  }
  const editBtn = e.target.closest('[data-edit-task]');
  if (editBtn) {
    const t = (state.board || []).find((x) => x.id === editBtn.dataset.editTask);
    if (t) openTaskModal(t);
    return;
  }
  const delBtn = e.target.closest('[data-del-task]');
  if (delBtn) {
    if (!confirm('Удалить задачу?')) return;
    try {
      await api('/tasks/' + encodeURIComponent(delBtn.dataset.delTask), { method: 'DELETE' });
      await refreshAll();
    } catch (err) {
      handleErr(err);
    }
  }
});

boardEl.addEventListener('submit', async (e) => {
  const form = e.target.closest('.bquick');
  if (!form) return;
  e.preventDefault();
  const input = form.querySelector('input');
  const title = input.value.trim();
  if (!title) return;
  const status = form.dataset.add;
  try {
    const created = await api('/tasks', { method: 'POST', body: JSON.stringify({ title, status }) });
    if (state.board) state.board.push(created);
    renderBoard();
    const again = boardEl.querySelector(`.bquick[data-add="${status}"] input`);
    if (again) again.focus();
  } catch (err) {
    handleErr(err);
  }
});

async function refreshAll() {
  await Promise.all([loadClients(), loadDay(), loadBoard()]);
}

// ---------- Общие обработчики ----------

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeClientModal();
    closeTaskModal();
  }
});

boot();
