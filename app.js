const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');

const authRoutes = require('./routes/authRoutes');
const notesRoutes = require('./routes/notesRoutes');
const adminRoutes = require('./routes/adminRoutes');
const chatRoutes = require('./routes/chatRoutes');
const { notFoundHandler, errorHandler } = require('./middleware/errorMiddleware');
const { registerEventListeners } = require('./events/registerListeners');
const { setupChatSocket } = require('./sockets/chatSocket');
const { getDatabaseStatus } = require('./config/db');

function createServerApp() {
  const app = express();
  app.set('trust proxy', 1);
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: true,
      credentials: true,
    },
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'Secure Connect and Communication Platform',
      database: getDatabaseStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/notes', notesRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/chat', chatRoutes);

  const publicDir = path.join(__dirname, 'public');
  app.use(express.static(publicDir));

  app.use(notFoundHandler);

  app.get('*', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use(errorHandler);

  registerEventListeners(io);
  setupChatSocket(io);

  return { app, server, io };
}

module.exports = { createServerApp };
