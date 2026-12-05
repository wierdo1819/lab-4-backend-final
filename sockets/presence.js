const DEFAULT_ROOMS = ['general', 'engineering', 'security-ops', 'random'];

const connectedSockets = new Map();
const customRooms = new Set();

function registerSocketUser(socketId, userInfo, room = 'general') {
  connectedSockets.set(socketId, {
    socketId,
    id: userInfo.id,
    username: userInfo.username,
    role: userInfo.role || 'user',
    room,
    connectedAt: new Date().toISOString(),
  });
}

function updateSocketRoom(socketId, room) {
  const entry = connectedSockets.get(socketId);
  if (entry) {
    entry.room = room;
  }
  if (room && !DEFAULT_ROOMS.includes(room)) {
    customRooms.add(room);
  }
}

function unregisterSocketUser(socketId) {
  const entry = connectedSockets.get(socketId);
  connectedSockets.delete(socketId);
  return entry;
}

function getOnlineUsers(room = null) {
  const users = Array.from(connectedSockets.values());
  if (!room) return users;
  return users.filter((u) => u.room === room);
}

function getOnlineCount() {
  return connectedSockets.size;
}

function getRoomList() {
  const counts = {};
  for (const room of DEFAULT_ROOMS) counts[room] = 0;
  for (const room of customRooms) counts[room] = 0;

  for (const entry of connectedSockets.values()) {
    counts[entry.room] = (counts[entry.room] || 0) + 1;
  }

  return Object.entries(counts).map(([name, onlineCount]) => ({
    name,
    onlineCount,
    isDefault: DEFAULT_ROOMS.includes(name),
  }));
}

function clearPresenceForTest() {
  connectedSockets.clear();
  customRooms.clear();
}

module.exports = {
  DEFAULT_ROOMS,
  registerSocketUser,
  updateSocketRoom,
  unregisterSocketUser,
  getOnlineUsers,
  getOnlineCount,
  getRoomList,
  clearPresenceForTest,
};
