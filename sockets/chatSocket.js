const {
  extractTokenFromHeaders,
  verifyJwtToken,
} = require('../middleware/authMiddleware');
const { Message } = require('../models/Message');
const { appEmitter } = require('../events/appEmitter');
const {
  registerSocketUser,
  updateSocketRoom,
  unregisterSocketUser,
  getOnlineUsers,
  getRoomList,
} = require('./presence');

function normalizeRoomName(rawRoom) {
  const cleaned = String(rawRoom || 'general')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 32);
  return cleaned || 'general';
}

/**
 * Configures Socket.IO JWT authentication and real-time room chat events.
 */
function setupChatSocket(io) {
  io.use((socket, next) => {
    const authToken = socket.handshake.auth && socket.handshake.auth.token;
    const queryToken = socket.handshake.query && socket.handshake.query.token;
    const headerToken = extractTokenFromHeaders(socket.handshake.headers);
    const token = authToken || queryToken || headerToken;

    if (!token) {
      return next(new Error('Authentication error: No token provided'));
    }

    try {
      const decoded = verifyJwtToken(token);
      socket.user = {
        id: String(decoded.id),
        username: decoded.username,
        email: decoded.email,
        role: decoded.role || 'user',
      };
      return next();
    } catch {
      return next(new Error('Authentication error: Invalid or expired token'));
    }
  });

  io.on('connection', async (socket) => {
    const initialRoom = normalizeRoomName(
      (socket.handshake.auth && socket.handshake.auth.room) || 'general'
    );

    if (process.env.NODE_ENV !== 'test') {
      console.log(`User connected: ${socket.id}`);
    }

    registerSocketUser(socket.id, socket.user, initialRoom);
    socket.join(initialRoom);

    if (process.env.NODE_ENV !== 'test') {
      console.log(`${socket.id} joined room ${initialRoom}`);
    }

    io.emit('presence:update', {
      onlineUsers: getOnlineUsers(),
      rooms: getRoomList(),
    });

    socket.to(initialRoom).emit('chat:system', {
      room: initialRoom,
      text: `${socket.user.username} joined #${initialRoom}`,
      timestamp: new Date().toISOString(),
    });

    const handleJoinRoom = async (payload = {}) => {
      const targetRoom = normalizeRoomName(
        typeof payload === 'string' ? payload : payload.room
      );
      const currentEntry = getOnlineUsers().find((u) => u.socketId === socket.id);
      const previousRoom = currentEntry ? currentEntry.room : null;

      if (previousRoom && previousRoom !== targetRoom) {
        socket.leave(previousRoom);
        socket.to(previousRoom).emit('chat:system', {
          room: previousRoom,
          text: `${socket.user.username} left #${previousRoom}`,
          timestamp: new Date().toISOString(),
        });
      }

      socket.join(targetRoom);
      updateSocketRoom(socket.id, targetRoom);

      if (process.env.NODE_ENV !== 'test') {
        console.log(`${socket.id} joined room ${targetRoom}`);
      }

      const history = await Message.find(
        { room: targetRoom },
        { sort: { createdAt: -1 }, limit: 60 }
      );
      history.reverse();

      socket.emit('chat:history', { room: targetRoom, messages: history });
      io.emit('presence:update', {
        onlineUsers: getOnlineUsers(),
        rooms: getRoomList(),
      });

      if (previousRoom !== targetRoom) {
        socket.to(targetRoom).emit('chat:system', {
          room: targetRoom,
          text: `${socket.user.username} joined #${targetRoom}`,
          timestamp: new Date().toISOString(),
        });

        appEmitter.emitDomainEvent('chat:roomJoined', {
          actorId: socket.user.id,
          actorUsername: socket.user.username,
          actorRole: socket.user.role,
          summary: `${socket.user.username} joined room #${targetRoom}`,
          metadata: { room: targetRoom },
        });
      }
    };

    const handleChatMessage = async (payload = {}, ack) => {
      const text = String(payload.text || payload.message || '').trim();
      const room = normalizeRoomName(payload.room || initialRoom);

      if (!text) {
        if (typeof ack === 'function') ack({ error: 'Message text cannot be empty' });
        return;
      }

      const saved = await Message.create({
        room,
        senderId: socket.user.id,
        senderUsername: socket.user.username,
        senderRole: socket.user.role,
        text: text.slice(0, 2000),
      });

      if (process.env.NODE_ENV !== 'test') {
        console.log(`[${room}] ${socket.user.username}: ${saved.text}`);
      }

      io.to(room).emit('chat:message', saved);

      appEmitter.emitDomainEvent('chat:messageSent', {
        actorId: socket.user.id,
        actorUsername: socket.user.username,
        actorRole: socket.user.role,
        summary: `[#${room}] ${socket.user.username}: ${saved.text.slice(0, 60)}`,
        metadata: { room, messageId: saved._id },
      });

      if (typeof ack === 'function') ack({ ok: true, message: saved });
    };

    socket.on('joinRoom', handleJoinRoom);
    socket.on('chat:join', handleJoinRoom);

    socket.on('chatMessage', handleChatMessage);
    socket.on('chat:message', handleChatMessage);

    socket.on('chat:typing', (payload = {}) => {
      const room = normalizeRoomName(payload.room || initialRoom);
      socket.to(room).emit('chat:typing', {
        room,
        username: socket.user.username,
        isTyping: Boolean(payload.isTyping),
      });
    });

    socket.on('disconnect', () => {
      const removed = unregisterSocketUser(socket.id);
      io.emit('presence:update', {
        onlineUsers: getOnlineUsers(),
        rooms: getRoomList(),
      });
      if (removed) {
        socket.to(removed.room).emit('chat:system', {
          room: removed.room,
          text: `${removed.username} disconnected`,
          timestamp: new Date().toISOString(),
        });
      }
    });
  });
}

module.exports = { setupChatSocket };
