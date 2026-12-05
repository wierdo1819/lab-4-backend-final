const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_lab4';
process.env.BCRYPT_SALT_ROUNDS = '4';
process.env.MONGO_URI = '';

const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-platform-test-'));
process.env.LOCAL_DATA_DIR = tempDataDir;

const { connectDatabase, disconnectDatabase } = require('../config/db');
const { createServerApp } = require('../app');
const { seedDemoData } = require('../utils/seed');
const { User } = require('../models/User');
const { resetListenersForTest } = require('../events/registerListeners');
const { clearPresenceForTest } = require('../sockets/presence');

let baseUrl = '';
let wsBaseUrl = '';
let serverInstance = null;
let ioInstance = null;

test.before(async () => {
  await connectDatabase();
  await seedDemoData();
  const { server, io } = createServerApp();
  serverInstance = server;
  ioInstance = io;

  await new Promise((resolve) => {
    serverInstance.listen(0, '127.0.0.1', () => {
      const addr = serverInstance.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      wsBaseUrl = `ws://127.0.0.1:${addr.port}/socket.io/?EIO=4&transport=websocket`;
      resolve();
    });
  });
});

test.after(async () => {
  if (ioInstance) ioInstance.close();
  if (serverInstance) {
    await new Promise((resolve) => serverInstance.close(resolve));
  }
  resetListenersForTest();
  clearPresenceForTest();
  await disconnectDatabase();
  fs.rmSync(tempDataDir, { recursive: true, force: true });
});

function extractCookieValue(setCookieHeader, name) {
  if (!setCookieHeader) return '';
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
  return match ? match[1] : '';
}

function connectSocketIoRaw(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsBaseUrl);
    const messages = [];
    let connected = false;

    const timer = setTimeout(() => {
      if (!connected) {
        ws.close();
        reject(new Error('Timed out waiting for Socket.IO handshake'));
      }
    }, 5000);

    ws.addEventListener('message', (event) => {
      const data = String(event.data);
      messages.push(data);

      if (data.startsWith('0')) {
        const authPayload = token ? JSON.stringify({ token }) : '{}';
        ws.send(`40${authPayload}`);
      } else if (data === '2') {
        ws.send('3');
      } else if (data.startsWith('40')) {
        connected = true;
        clearTimeout(timer);
        resolve({ ws, messages });
      } else if (data.startsWith('44')) {
        clearTimeout(timer);
        reject(new Error(data));
      }
    });

    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

test('GET /api/health and frontend static index', async () => {
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.database.mode, 'local-json');

  const htmlRes = await fetch(`${baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.match(html, /SecureConnect/);
});

test('Protected route returns 403 No token provided when unauthenticated', async () => {
  const res = await fetch(`${baseUrl}/api/notes`);
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.deepEqual(body, { message: 'No token provided' });
});

test('Full auth, bcrypt, JWT cookie & bearer, Notes CRUD, RBAC, and EventEmitter flow', async () => {
  // 1. Signup Victor
  const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'victor',
      email: 'victor@example.com',
      password: '123456',
    }),
  });
  assert.equal(signupRes.status, 201);
  const signupBody = await signupRes.json();
  assert.equal(signupBody.message, 'User registered');
  assert.equal(signupBody.username, 'victor');
  assert.equal(signupBody.email, 'victor@example.com');
  assert.equal(signupBody.role, 'user');
  assert.ok(signupBody.id);
  assert.ok(signupBody.token);

  // Verify password was hashed with bcrypt in DB
  const storedUser = await User.findOne({ email: 'victor@example.com' });
  assert.ok(storedUser);
  assert.notEqual(storedUser.password, '123456');
  assert.match(storedUser.password, /^\$2[aby]\$/);

  // 2. Login fails with bad password, succeeds with correct password & sets cookie
  const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'victor@example.com', password: 'wrong' }),
  });
  assert.equal(badLogin.status, 401);

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'victor@example.com', password: '123456' }),
  });
  assert.equal(loginRes.status, 200);
  const loginBody = await loginRes.json();
  assert.ok(loginBody.token);
  const cookieToken = extractCookieValue(loginRes.headers.get('set-cookie'), 'token');
  assert.ok(cookieToken);

  // 3. Create Note using HTTP-only Cookie auth
  const createNoteRes = await fetch(`${baseUrl}/api/notes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `token=${cookieToken}`,
    },
    body: JSON.stringify({
      title: 'My First Note',
      content: 'This is my first note of web dev -III',
      tags: ['webdev', 'jwt'],
    }),
  });
  assert.equal(createNoteRes.status, 201);
  const createdNote = await createNoteRes.json();
  assert.equal(createdNote.title, 'My First Note');
  assert.equal(createdNote.owner, signupBody.id);
  assert.ok(createdNote._id);

  // 4. List Notes using Bearer token
  const listRes = await fetch(`${baseUrl}/api/notes`, {
    headers: { Authorization: `Bearer ${loginBody.token}` },
  });
  assert.equal(listRes.status, 200);
  const notes = await listRes.json();
  assert.equal(notes.length, 1);
  assert.equal(notes[0]._id, createdNote._id);

  // 5. Update Note
  const updateRes = await fetch(`${baseUrl}/api/notes/${createdNote._id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginBody.token}`,
    },
    body: JSON.stringify({ title: 'Updated Note Title', pinned: true }),
  });
  assert.equal(updateRes.status, 200);
  const updatedNote = await updateRes.json();
  assert.equal(updatedNote.title, 'Updated Note Title');
  assert.equal(updatedNote.pinned, true);

  // 6. RBAC: Standard user cannot access admin routes
  const userAdminAttempt = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Authorization: `Bearer ${loginBody.token}` },
  });
  assert.equal(userAdminAttempt.status, 403);

  // 7. Second user cannot access Victor's note
  const bobSignup = await fetch(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'bob',
      email: 'bob@example.com',
      password: 'password123',
    }),
  });
  const bobData = await bobSignup.json();
  const forbiddenNoteRes = await fetch(`${baseUrl}/api/notes/${createdNote._id}`, {
    headers: { Authorization: `Bearer ${bobData.token}` },
  });
  assert.equal(forbiddenNoteRes.status, 403);

  // 8. Admin login & RBAC user role promotion
  const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@secureconnect.dev',
      password: 'Admin@123',
    }),
  });
  assert.equal(adminLogin.status, 200);
  const adminData = await adminLogin.json();

  const statsRes = await fetch(`${baseUrl}/api/admin/stats`, {
    headers: { Authorization: `Bearer ${adminData.token}` },
  });
  assert.equal(statsRes.status, 200);
  const stats = await statsRes.json();
  assert.ok(stats.stats.users >= 4);

  const promoteRes = await fetch(`${baseUrl}/api/admin/users/${signupBody.id}/role`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminData.token}`,
    },
    body: JSON.stringify({ role: 'moderator' }),
  });
  assert.equal(promoteRes.status, 200);
  const promoted = await promoteRes.json();
  assert.equal(promoted.user.role, 'moderator');

  // 9. Delete Note
  const delRes = await fetch(`${baseUrl}/api/notes/${createdNote._id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${loginBody.token}` },
  });
  assert.equal(delRes.status, 200);

  // 10. Verify EventEmitter audit logs captured events
  const eventsRes = await fetch(`${baseUrl}/api/admin/events`, {
    headers: { Authorization: `Bearer ${adminData.token}` },
  });
  assert.equal(eventsRes.status, 200);
  const eventsBody = await eventsRes.json();
  const eventTypes = new Set(eventsBody.events.map((e) => e.event));
  assert.ok(eventTypes.has('user:registered'));
  assert.ok(eventTypes.has('user:loggedIn'));
  assert.ok(eventTypes.has('auth:unauthorized'));
  assert.ok(eventTypes.has('auth:rbac_denied'));
  assert.ok(eventTypes.has('note:created'));
  assert.ok(eventTypes.has('note:updated'));
  assert.ok(eventTypes.has('note:deleted'));
  assert.ok(eventTypes.has('user:roleUpdated'));
});

test('Socket.IO enforces JWT handshake and broadcasts real-time room messages', async () => {
  // Unauthenticated socket should be rejected
  await assert.rejects(() => connectSocketIoRaw(null));

  const loginA = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@secureconnect.dev', password: 'Admin@123' }),
  });
  const tokenA = (await loginA.json()).token;

  const loginB = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'mod@secureconnect.dev', password: 'Mod@123' }),
  });
  const tokenB = (await loginB.json()).token;

  const clientA = await connectSocketIoRaw(tokenA);
  const clientB = await connectSocketIoRaw(tokenB);

  try {
    const receivedPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Did not receive chat:message')), 4000);
      clientB.ws.addEventListener('message', (ev) => {
        const raw = String(ev.data);
        if (raw.startsWith('42') && raw.includes('chat:message') && raw.includes('Socket check ok!')) {
          clearTimeout(timeout);
          resolve(raw);
        }
      });
    });

    clientA.ws.send(
      '42' + JSON.stringify(['chatMessage', { room: 'general', text: 'Socket check ok!' }])
    );

    const frame = await receivedPromise;
    assert.match(frame, /Socket check ok!/);
    assert.match(frame, /SysAdmin/);
  } finally {
    clientA.ws.close();
    clientB.ws.close();
  }
});
