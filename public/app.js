const state = {
  authMode: 'login',
  token: localStorage.getItem('sc_token') || '',
  user: null,
  activeTab: 'overview',
  notes: [],
  noteFilter: 'all',
  noteSearch: '',
  selectedColor: 'indigo',
  events: [],
  eventFilter: 'all',
  activeRoom: 'general',
  rooms: [
    { name: 'general', onlineCount: 0, isDefault: true },
    { name: 'engineering', onlineCount: 0, isDefault: true },
    { name: 'security-ops', onlineCount: 0, isDefault: true },
    { name: 'random', onlineCount: 0, isDefault: true },
  ],
  onlineUsers: [],
  typingUsers: new Set(),
  socket: null,
  typingTimer: null,
};

const TAB_META = {
  overview: {
    title: 'Command Overview',
    subtitle: 'Real-time security telemetry, personal notes, and active rooms',
  },
  notes: {
    title: 'Secure Notes Vault',
    subtitle: 'JWT-protected personal notes with full CRUD & ownership isolation',
  },
  chat: {
    title: 'Real-Time Comms',
    subtitle: 'Authenticated Socket.IO channels, presence, and live typing telemetry',
  },
  events: {
    title: 'EventEmitter Audit Stream',
    subtitle: 'Live server-side Node.js EventEmitter events persisted & streamed',
  },
  admin: {
    title: 'RBAC & Admin Console',
    subtitle: 'Role-Based Access Control enforcement, user roles, and moderation',
  },
};

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function showToast(message, type = 'info') {
  const container = $('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3400);
}

async function apiFetch(url, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (state.token && !options.skipAuth) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

/* ---------------- AUTH FLOW ---------------- */

function setAuthMode(mode) {
  state.authMode = mode;
  const isSignup = mode === 'signup';
  $('tab-btn-login').classList.toggle('active', !isSignup);
  $('tab-btn-signup').classList.toggle('active', isSignup);
  $('signup-username-group').classList.toggle('hidden', !isSignup);
  $('auth-submit-btn').querySelector('span').textContent = isSignup
    ? 'Create Secure Account'
    : 'Sign In to Workspace';
  $('auth-endpoint-preview').textContent = isSignup
    ? 'POST /api/auth/signup'
    : 'POST /api/auth/login';
  $('auth-error').classList.add('hidden');
}

function showAuthError(msg) {
  const el = $('auth-error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  $('auth-error').classList.add('hidden');

  const email = $('auth-email').value.trim();
  const password = $('auth-password').value;
  const username = $('auth-username').value.trim();

  if (state.authMode === 'signup' && username.length < 2) {
    return showAuthError('Please enter a username (at least 2 characters).');
  }
  if (!email || !password) {
    return showAuthError('Email and password are required.');
  }

  const btn = $('auth-submit-btn');
  btn.disabled = true;

  try {
    if (state.authMode === 'signup') {
      const res = await apiFetch('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({ username, email, password }),
        skipAuth: true,
      });
      state.token = res.token;
      localStorage.setItem('sc_token', res.token);
      state.user = {
        id: res.id,
        username: res.username,
        email: res.email,
        role: res.role || 'user',
      };
      showToast(`Welcome aboard, ${res.username}!`, 'success');
    } else {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
        skipAuth: true,
      });
      state.token = res.token;
      localStorage.setItem('sc_token', res.token);
      state.user = res.user;
      showToast(`Signed in as ${res.user.username}`, 'success');
    }

    await enterWorkspace();
  } catch (err) {
    showAuthError(err.message);
  } finally {
    btn.disabled = false;
  }
}

async function handleLogout() {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore logout network issues
  }
  if (state.socket) {
    state.socket.disconnect();
    state.socket = null;
  }
  state.token = '';
  state.user = null;
  state.notes = [];
  state.events = [];
  localStorage.removeItem('sc_token');

  $('workspace-view').classList.add('hidden');
  $('auth-view').classList.remove('hidden');
  showToast('Signed out cleanly', 'info');
}

async function tryRestoreSession() {
  try {
    const health = await apiFetch('/api/health', { skipAuth: true });
    updateDbBadge(health.database);
  } catch {
    // non-fatal
  }

  if (!state.token) {
    $('auth-view').classList.remove('hidden');
    $('workspace-view').classList.add('hidden');
    return;
  }

  try {
    const me = await apiFetch('/api/auth/me');
    state.user = me.user;
    await enterWorkspace();
  } catch {
    state.token = '';
    localStorage.removeItem('sc_token');
    $('auth-view').classList.remove('hidden');
    $('workspace-view').classList.add('hidden');
  }
}

function updateDbBadge(db) {
  if (!db) return;
  $('db-mode-pill').textContent =
    db.mode === 'mongodb' ? 'DB: MongoDB' : 'DB: Local Store';
}

/* ---------------- WORKSPACE INIT ---------------- */

async function enterWorkspace() {
  $('auth-view').classList.add('hidden');
  $('workspace-view').classList.remove('hidden');

  const u = state.user;
  $('user-avatar').textContent = (u.username || 'U').slice(0, 2).toUpperCase();
  $('user-display-name').textContent = u.username;
  $('user-display-email').textContent = u.email;

  const rolePill = $('user-role-pill');
  rolePill.textContent = (u.role || 'user').toUpperCase();
  rolePill.className = `role-pill role-${u.role || 'user'}`;

  try {
    const health = await apiFetch('/api/health', { skipAuth: true });
    updateDbBadge(health.database);
  } catch {
    // non-fatal
  }

  connectSocket();
  await Promise.all([loadNotes(), loadEvents(), loadRoomHistory(state.activeRoom)]);
  switchTab(state.activeTab);
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });

  const meta = TAB_META[tabName] || TAB_META.overview;
  $('page-title').textContent = meta.title;
  $('page-subtitle').textContent = meta.subtitle;
  $('sidebar').classList.remove('open');

  if (tabName === 'admin') {
    loadAdminConsole();
  }
  if (tabName === 'chat') {
    scrollChatToBottom();
  }
}

/* ---------------- NOTES CRUD ---------------- */

async function loadNotes() {
  try {
    const notes = await apiFetch('/api/notes');
    state.notes = Array.isArray(notes) ? notes : [];
    renderNotes();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function getFilteredNotes() {
  const q = state.noteSearch.trim().toLowerCase();
  return state.notes.filter((note) => {
    if (state.noteFilter === 'pinned' && !note.pinned) return false;
    if (!q) return true;
    const inTitle = (note.title || '').toLowerCase().includes(q);
    const inContent = (note.content || '').toLowerCase().includes(q);
    const inTags = (note.tags || []).some((t) => t.toLowerCase().includes(q));
    return inTitle || inContent || inTags;
  });
}

function renderNoteCard(note) {
  const tagsHtml = (note.tags || [])
    .map((t) => `<span class="note-tag">#${escapeHtml(t)}</span>`)
    .join('');

  return `
    <article class="note-card glass-card accent-${escapeHtml(note.color || 'indigo')}" data-note-id="${escapeHtml(note._id)}">
      <div class="note-top">
        <h4 class="note-title">${escapeHtml(note.title)}</h4>
        <div class="note-actions">
          <button type="button" class="note-icon-btn ${note.pinned ? 'pinned' : ''}" data-action="pin" data-id="${escapeHtml(note._id)}" title="Toggle Pin">${note.pinned ? '★' : '☆'}</button>
          <button type="button" class="note-icon-btn" data-action="edit" data-id="${escapeHtml(note._id)}" title="Edit Note">Edit</button>
          <button type="button" class="note-icon-btn" data-action="delete" data-id="${escapeHtml(note._id)}" title="Delete Note">✕</button>
        </div>
      </div>
      <div class="note-body">${escapeHtml(note.content)}</div>
      ${tagsHtml ? `<div class="note-tags">${tagsHtml}</div>` : ''}
      <div class="note-foot">
        <span>Updated ${escapeHtml(formatTime(note.updatedAt))}</span>
        <span>${escapeHtml(formatDate(note.updatedAt))}</span>
      </div>
    </article>
  `;
}

function renderNotes() {
  $('nav-notes-count').textContent = state.notes.length;
  $('kpi-notes').textContent = state.notes.length;

  const filtered = getFilteredNotes();
  const vaultGrid = $('vault-notes-grid');
  vaultGrid.innerHTML = filtered.length
    ? filtered.map(renderNoteCard).join('')
    : '<div class="empty-state glass-card">No matching notes yet. Click <strong>+ Create Note</strong> to add one.</div>';

  const recent = state.notes.slice(0, 3);
  $('overview-notes-grid').innerHTML = recent.length
    ? recent.map(renderNoteCard).join('')
    : '<div class="empty-state-sm">Your personal encrypted notes will appear here.</div>';
}

function openNoteModal(note = null) {
  $('modal-note-id').value = note ? note._id : '';
  $('modal-note-title').value = note ? note.title : '';
  $('modal-note-content').value = note ? note.content : '';
  $('modal-note-tags').value = note && note.tags ? note.tags.join(', ') : '';
  $('modal-note-pinned').checked = Boolean(note && note.pinned);
  $('note-modal-title').textContent = note ? 'Edit Secure Note' : 'Create Secure Note';

  state.selectedColor = (note && note.color) || 'indigo';
  document.querySelectorAll('#color-swatches .swatch').forEach((sw) => {
    sw.classList.toggle('active', sw.dataset.color === state.selectedColor);
  });

  $('note-modal').classList.remove('hidden');
  $('modal-note-title').focus();
}

function closeNoteModal() {
  $('note-modal').classList.add('hidden');
}

async function handleSaveModalNote(e) {
  e.preventDefault();
  const id = $('modal-note-id').value;
  const title = $('modal-note-title').value.trim();
  const content = $('modal-note-content').value.trim();
  const tags = $('modal-note-tags')
    .value.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const pinned = $('modal-note-pinned').checked;
  const color = state.selectedColor;

  if (!title || !content) {
    return showToast('Title and content are required', 'error');
  }

  try {
    if (id) {
      await apiFetch(`/api/notes/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ title, content, tags, pinned, color }),
      });
      showToast('Note updated', 'success');
    } else {
      await apiFetch('/api/notes', {
        method: 'POST',
        body: JSON.stringify({ title, content, tags, pinned, color }),
      });
      showToast('Note saved to vault', 'success');
    }
    closeNoteModal();
    await loadNotes();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleQuickNoteSubmit(e) {
  e.preventDefault();
  const title = $('quick-note-title').value.trim();
  const content = $('quick-note-content').value.trim();
  const tags = $('quick-note-tags')
    .value.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!title || !content) return;

  try {
    await apiFetch('/api/notes', {
      method: 'POST',
      body: JSON.stringify({ title, content, tags }),
    });
    $('quick-note-form').reset();
    showToast('Quick note saved', 'success');
    await loadNotes();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleNoteCardClick(e) {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const { action, id } = btn.dataset;
  const note = state.notes.find((n) => n._id === id);
  if (!note) return;

  if (action === 'edit') {
    openNoteModal(note);
  } else if (action === 'pin') {
    try {
      await apiFetch(`/api/notes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pinned: !note.pinned }),
      });
      await loadNotes();
    } catch (err) {
      showToast(err.message, 'error');
    }
  } else if (action === 'delete') {
    try {
      await apiFetch(`/api/notes/${id}`, { method: 'DELETE' });
      showToast('Note deleted', 'info');
      await loadNotes();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }
}

/* ---------------- SOCKET.IO REAL-TIME CHAT ---------------- */

function connectSocket() {
  if (state.socket) {
    state.socket.disconnect();
  }

  state.socket = io({
    auth: {
      token: state.token,
      room: state.activeRoom,
    },
  });

  state.socket.on('connect', () => {
    $('ws-dot').className = 'status-dot online';
    $('ws-status-text').textContent = 'WS Connected';
  });

  state.socket.on('disconnect', () => {
    $('ws-dot').className = 'status-dot offline';
    $('ws-status-text').textContent = 'Reconnecting...';
  });

  state.socket.on('connect_error', (err) => {
    $('ws-dot').className = 'status-dot offline';
    $('ws-status-text').textContent = 'Auth Error';
    showToast(`Socket: ${err.message}`, 'error');
  });

  state.socket.on('presence:update', (payload) => {
    state.onlineUsers = payload.onlineUsers || [];
    if (Array.isArray(payload.rooms) && payload.rooms.length) {
      state.rooms = payload.rooms;
    }
    renderPresenceAndRooms();
  });

  state.socket.on('chat:history', ({ room, messages }) => {
    if (room === state.activeRoom) {
      renderChatMessages(messages || []);
    }
  });

  state.socket.on('chat:message', (msg) => {
    if (msg.room === state.activeRoom) {
      appendChatMessage(msg);
      scrollChatToBottom();
    }
  });

  state.socket.on('chat:system', (sys) => {
    if (sys.room === state.activeRoom) {
      appendSystemMessage(sys.text);
      scrollChatToBottom();
    }
  });

  state.socket.on('chat:typing', ({ room, username, isTyping }) => {
    if (room !== state.activeRoom || username === state.user?.username) return;
    if (isTyping) {
      state.typingUsers.add(username);
    } else {
      state.typingUsers.delete(username);
    }
    const list = Array.from(state.typingUsers);
    $('typing-indicator').textContent = list.length
      ? `${list.join(', ')} ${list.length === 1 ? 'is' : 'are'} typing...`
      : '';
  });

  state.socket.on('platform:event', (eventLog) => {
    state.events.unshift(eventLog);
    if (state.events.length > 100) state.events.pop();
    renderEvents();
  });
}

async function loadRoomHistory(room) {
  try {
    const data = await apiFetch(`/api/chat/rooms/${encodeURIComponent(room)}/messages`);
    if (Array.isArray(data.rooms) && data.rooms.length) {
      state.rooms = data.rooms;
    }
    renderPresenceAndRooms();
    renderChatMessages(data.messages || []);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function joinRoom(roomName) {
  const cleaned = roomName.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
  if (!cleaned) return;
  state.activeRoom = cleaned;
  state.typingUsers.clear();
  $('typing-indicator').textContent = '';
  $('active-room-title').textContent = `#${cleaned}`;
  $('kpi-room').textContent = `#${cleaned}`;
  $('chat-input').placeholder = `Message #${cleaned}...`;

  if (!state.rooms.some((r) => r.name === cleaned)) {
    state.rooms.push({ name: cleaned, onlineCount: 1, isDefault: false });
  }
  renderPresenceAndRooms();

  if (state.socket && state.socket.connected) {
    state.socket.emit('joinRoom', { room: cleaned });
  } else {
    loadRoomHistory(cleaned);
  }
}

function renderPresenceAndRooms() {
  const uniqueUsers = state.onlineUsers.length;
  $('nav-online-count').textContent = uniqueUsers;
  $('kpi-online').textContent = uniqueUsers;
  $('peers-count-badge').textContent = uniqueUsers;

  $('rooms-list').innerHTML = state.rooms
    .map(
      (r) => `
      <button type="button" class="room-btn ${r.name === state.activeRoom ? 'active' : ''}" data-room="${escapeHtml(r.name)}">
        <span># ${escapeHtml(r.name)}</span>
        <span class="badge badge-subtle">${r.onlineCount || 0}</span>
      </button>
    `
    )
    .join('');

  $('online-peers-list').innerHTML = state.onlineUsers.length
    ? state.onlineUsers
        .map(
          (p) => `
        <div class="peer-row">
          <span class="status-dot online"></span>
          <div class="peer-info">
            <div class="peer-name">${escapeHtml(p.username)}</div>
            <div class="peer-room">#${escapeHtml(p.room)}</div>
          </div>
          <span class="role-pill role-${escapeHtml(p.role || 'user')}">${escapeHtml(p.role || 'user')}</span>
        </div>
      `
        )
        .join('')
    : '<div class="empty-state-sm">No active sockets</div>';
}

function renderChatMessages(messages) {
  const box = $('chat-messages');
  box.innerHTML = '';
  if (!messages.length) {
    box.innerHTML = '<div class="empty-state-sm">No messages in this channel yet. Say hello!</div>';
    return;
  }
  messages.forEach(appendChatMessage);
  scrollChatToBottom();
}

function appendChatMessage(msg) {
  const box = $('chat-messages');
  const empty = box.querySelector('.empty-state-sm');
  if (empty) empty.remove();

  const isSelf = state.user && String(msg.senderId) === String(state.user.id);
  const el = document.createElement('div');
  el.className = `chat-msg ${isSelf ? 'self' : ''}`;
  el.innerHTML = `
    <div class="chat-msg-head">
      <span class="chat-sender">${escapeHtml(msg.senderUsername)}</span>
      <span class="role-pill role-${escapeHtml(msg.senderRole || 'user')}">${escapeHtml(msg.senderRole || 'user')}</span>
      <span class="chat-time">${escapeHtml(formatTime(msg.createdAt))}</span>
    </div>
    <div class="chat-text">${escapeHtml(msg.text)}</div>
  `;
  box.appendChild(el);
}

function appendSystemMessage(text) {
  const box = $('chat-messages');
  const el = document.createElement('div');
  el.className = 'chat-system-msg';
  el.textContent = text;
  box.appendChild(el);
}

function scrollChatToBottom() {
  const box = $('chat-messages');
  box.scrollTop = box.scrollHeight;
}

function handleSendChat(e) {
  e.preventDefault();
  const input = $('chat-input');
  const text = input.value.trim();
  if (!text || !state.socket) return;

  state.socket.emit('chatMessage', { room: state.activeRoom, text });
  state.socket.emit('chat:typing', { room: state.activeRoom, isTyping: false });
  input.value = '';
}

function handleChatTyping() {
  if (!state.socket || !state.socket.connected) return;
  state.socket.emit('chat:typing', { room: state.activeRoom, isTyping: true });
  clearTimeout(state.typingTimer);
  state.typingTimer = setTimeout(() => {
    if (state.socket && state.socket.connected) {
      state.socket.emit('chat:typing', { room: state.activeRoom, isTyping: false });
    }
  }, 1200);
}

/* ---------------- EVENT STREAM ---------------- */

async function loadEvents() {
  try {
    const data = await apiFetch('/api/admin/events');
    state.events = data.events || [];
    renderEvents();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function getEventBadgeClass(eventName) {
  if (eventName.startsWith('note:')) return 'note';
  if (eventName.startsWith('chat:')) return 'chat';
  if (eventName.includes('unauthorized') || eventName.includes('denied') || eventName.includes('failed')) {
    return 'auth_bad';
  }
  return '';
}

function renderEvents() {
  $('kpi-events').textContent = state.events.length;

  const mini = state.events.slice(0, 5);
  $('overview-events-list').innerHTML = mini.length
    ? mini
        .map(
          (ev) => `
      <div class="mini-event-row">
        <span class="event-type ${getEventBadgeClass(ev.event)}">${escapeHtml(ev.event)}</span>
        <span class="mini-event-summary">${escapeHtml(ev.summary)}</span>
        <span class="mini-event-time">${escapeHtml(formatTime(ev.createdAt))}</span>
      </div>
    `
        )
        .join('')
    : '<div class="empty-state-sm">No events emitted yet.</div>';

  const filtered = state.events.filter((ev) => {
    if (state.eventFilter === 'all') return true;
    if (state.eventFilter === 'auth') {
      return ev.event.startsWith('auth:') || ev.event.startsWith('user:');
    }
    return ev.event.startsWith(`${state.eventFilter}:`);
  });

  $('events-stream-list').innerHTML = filtered.length
    ? filtered
        .map(
          (ev) => `
      <div class="event-log-item">
        <span class="event-type ${getEventBadgeClass(ev.event)}">${escapeHtml(ev.event)}</span>
        <span class="event-actor">@${escapeHtml(ev.actorUsername || 'system')}</span>
        <span class="event-summary">${escapeHtml(ev.summary)}</span>
        <span class="event-time">${escapeHtml(formatTime(ev.createdAt))}</span>
      </div>
    `
        )
        .join('')
    : '<div class="empty-state">No events match the active filter.</div>';
}

/* ---------------- RBAC & ADMIN CONSOLE ---------------- */

async function loadAdminConsole() {
  const role = state.user?.role || 'user';
  const isPrivileged = role === 'admin' || role === 'moderator';

  $('admin-guard-notice').classList.toggle('hidden', isPrivileged);
  $('admin-console-body').classList.toggle('hidden', !isPrivileged);

  if (!isPrivileged) {
    $('rbac-current-role').textContent = role;
    return;
  }

  try {
    const [statsRes, usersRes, notesRes] = await Promise.all([
      apiFetch('/api/admin/stats'),
      apiFetch('/api/admin/users'),
      apiFetch('/api/admin/notes'),
    ]);

    const s = statsRes.stats;
    $('admin-kpi-grid').innerHTML = `
      <div class="kpi-card glass-card"><span class="kpi-label">REGISTERED USERS</span><div class="kpi-value">${s.users}</div></div>
      <div class="kpi-card glass-card"><span class="kpi-label">TOTAL NOTES</span><div class="kpi-value">${s.notes}</div></div>
      <div class="kpi-card glass-card"><span class="kpi-label">CHAT MESSAGES</span><div class="kpi-value">${s.messages}</div></div>
      <div class="kpi-card glass-card"><span class="kpi-label">AUDIT LOGS</span><div class="kpi-value">${s.events}</div></div>
    `;

    const isAdmin = role === 'admin';
    $('admin-users-tbody').innerHTML = (usersRes.users || [])
      .map((u) => {
        const isSelf = String(u.id) === String(state.user.id);
        const roleControl = isAdmin && !isSelf
          ? `<select data-user-role-id="${escapeHtml(u.id)}">
               <option value="user" ${u.role === 'user' ? 'selected' : ''}>user</option>
               <option value="moderator" ${u.role === 'moderator' ? 'selected' : ''}>moderator</option>
               <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
             </select>`
          : `<span class="mono-label">${isSelf ? 'Active Session' : 'View Only'}</span>`;

        return `
          <tr>
            <td><strong>${escapeHtml(u.username)}</strong></td>
            <td>${escapeHtml(u.email)}</td>
            <td><span class="role-pill role-${escapeHtml(u.role)}">${escapeHtml(u.role)}</span></td>
            <td>${escapeHtml(formatDate(u.createdAt))}</td>
            <td>${roleControl}</td>
          </tr>
        `;
      })
      .join('');

    $('admin-notes-tbody').innerHTML = (notesRes || [])
      .map(
        (n) => `
      <tr>
        <td><strong>${escapeHtml(n.title)}</strong></td>
        <td>${escapeHtml(n.ownerUsername || n.owner)}</td>
        <td>${escapeHtml((n.tags || []).join(', ') || '—')}</td>
        <td>${escapeHtml(formatDate(n.updatedAt))}</td>
        <td>
          ${
            isAdmin
              ? `<button type="button" class="btn btn-danger-ghost btn-xs" data-admin-delete-note="${escapeHtml(n._id)}">Delete</button>`
              : '<span class="mono-label">Read Only</span>'
          }
        </td>
      </tr>
    `
      )
      .join('');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function probeRbacEndpoint(url, withAuth) {
  const headers = {};
  if (withAuth && state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }
  const res = await fetch(url, {
    headers,
    credentials: withAuth ? 'include' : 'omit',
  });
  const body = await res.json().catch(() => ({}));
  const out = $('rbac-probe-output');
  out.textContent = `HTTP ${res.status} ${res.statusText}\n${JSON.stringify(body, null, 2)}`;
  out.classList.remove('hidden');
}

/* ---------------- JWT INSPECTOR ---------------- */

function openJwtInspector() {
  const token = state.token || '(Stored in HTTP-Only Cookie)';
  $('jwt-raw-pre').textContent = token;
  let decodedText = 'HTTP-Only cookie active (token string hidden from JS if not stored locally).';
  if (state.token && state.token.split('.').length === 3) {
    try {
      const payload = JSON.parse(atob(state.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (payload.exp) {
        payload.expiresAt = new Date(payload.exp * 1000).toISOString();
      }
      decodedText = JSON.stringify(payload, null, 2);
    } catch {
      decodedText = 'Unable to decode token payload.';
    }
  }
  $('jwt-payload-pre').textContent = decodedText;
  $('jwt-modal').classList.remove('hidden');
}

/* ---------------- EVENT BINDINGS ---------------- */

function bindEvents() {
  document.querySelectorAll('[data-auth-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setAuthMode(btn.dataset.authMode));
  });

  document.querySelectorAll('[data-demo-email]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setAuthMode('login');
      $('auth-email').value = btn.dataset.demoEmail;
      $('auth-password').value = btn.dataset.demoPass;
    });
  });

  $('toggle-password-btn').addEventListener('click', () => {
    const input = $('auth-password');
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    $('toggle-password-btn').textContent = isHidden ? 'Hide' : 'Show';
  });

  $('auth-form').addEventListener('submit', handleAuthSubmit);
  $('logout-btn').addEventListener('click', handleLogout);

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('[data-jump-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.jumpTab));
  });

  $('mobile-menu-btn').addEventListener('click', () => {
    $('sidebar').classList.toggle('open');
  });

  // Notes actions
  $('topbar-new-note-btn').addEventListener('click', () => openNoteModal());
  $('vault-new-note-btn').addEventListener('click', () => openNoteModal());
  $('close-note-modal').addEventListener('click', closeNoteModal);
  $('cancel-note-modal').addEventListener('click', closeNoteModal);
  $('note-modal-form').addEventListener('submit', handleSaveModalNote);
  $('quick-note-form').addEventListener('submit', handleQuickNoteSubmit);

  $('vault-notes-grid').addEventListener('click', handleNoteCardClick);
  $('overview-notes-grid').addEventListener('click', handleNoteCardClick);

  $('notes-search-input').addEventListener('input', (e) => {
    state.noteSearch = e.target.value;
    renderNotes();
  });

  document.querySelectorAll('[data-note-filter]').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.noteFilter = pill.dataset.noteFilter;
      document
        .querySelectorAll('[data-note-filter]')
        .forEach((p) => p.classList.toggle('active', p === pill));
      renderNotes();
    });
  });

  document.querySelectorAll('#color-swatches .swatch').forEach((sw) => {
    sw.addEventListener('click', () => {
      state.selectedColor = sw.dataset.color;
      document
        .querySelectorAll('#color-swatches .swatch')
        .forEach((el) => el.classList.toggle('active', el === sw));
    });
  });

  // Chat actions
  $('rooms-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-room]');
    if (btn) joinRoom(btn.dataset.room);
  });

  $('custom-room-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = $('custom-room-input').value.trim();
    if (!val) return;
    $('custom-room-input').value = '';
    joinRoom(val);
  });

  $('chat-form').addEventListener('submit', handleSendChat);
  $('chat-input').addEventListener('input', handleChatTyping);

  // Events stream
  document.querySelectorAll('[data-event-filter]').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.eventFilter = pill.dataset.eventFilter;
      document
        .querySelectorAll('[data-event-filter]')
        .forEach((p) => p.classList.toggle('active', p === pill));
      renderEvents();
    });
  });
  $('refresh-events-btn').addEventListener('click', loadEvents);

  // RBAC & Admin
  $('test-rbac-admin-btn').addEventListener('click', () =>
    probeRbacEndpoint('/api/admin/users', true)
  );
  $('test-unauth-notes-btn').addEventListener('click', () =>
    probeRbacEndpoint('/api/notes', false)
  );

  $('admin-users-tbody').addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-user-role-id]');
    if (!sel) return;
    const userId = sel.dataset.userRoleId;
    try {
      await apiFetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: sel.value }),
      });
      showToast(`Updated user role to ${sel.value}`, 'success');
      await loadAdminConsole();
    } catch (err) {
      showToast(err.message, 'error');
      await loadAdminConsole();
    }
  });

  $('admin-notes-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-admin-delete-note]');
    if (!btn) return;
    try {
      await apiFetch(`/api/notes/${btn.dataset.adminDeleteNote}`, {
        method: 'DELETE',
      });
      showToast('Note removed by admin', 'info');
      await Promise.all([loadAdminConsole(), loadNotes()]);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // JWT Modal
  $('inspect-jwt-btn').addEventListener('click', openJwtInspector);
  $('close-jwt-modal').addEventListener('click', () =>
    $('jwt-modal').classList.add('hidden')
  );
}

document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  tryRestoreSession();
});
