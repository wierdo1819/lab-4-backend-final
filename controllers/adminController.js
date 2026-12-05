const { User, sanitizeUser } = require('../models/User');
const { Note } = require('../models/Note');
const { Message } = require('../models/Message');
const { AuditLog } = require('../models/AuditLog');
const { getDatabaseStatus } = require('../config/db');
const { appEmitter } = require('../events/appEmitter');
const { getOnlineCount } = require('../sockets/presence');

const VALID_ROLES = ['user', 'moderator', 'admin'];

async function getStats(req, res, next) {
  try {
    const [usersCount, notesCount, messagesCount, eventsCount] = await Promise.all([
      User.count(),
      Note.count(),
      Message.count(),
      AuditLog.count(),
    ]);

    return res.status(200).json({
      stats: {
        users: usersCount,
        notes: notesCount,
        messages: messagesCount,
        events: eventsCount,
        onlineSockets: getOnlineCount(),
      },
      database: getDatabaseStatus(),
    });
  } catch (err) {
    return next(err);
  }
}

async function getAllUsers(req, res, next) {
  try {
    const users = await User.find({}, { sort: { createdAt: -1 } });
    return res.status(200).json({
      users: users.map(sanitizeUser),
    });
  } catch (err) {
    return next(err);
  }
}

async function getAllNotes(req, res, next) {
  try {
    const notes = await Note.find({}, { sort: { createdAt: -1 } });
    return res.status(200).json(notes);
  } catch (err) {
    return next(err);
  }
}

async function updateUserRole(req, res, next) {
  try {
    const { role } = req.body;
    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({ message: `Role must be one of: ${VALID_ROLES.join(', ')}` });
    }

    const target = await User.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (String(target._id) === String(req.user.id) && role !== 'admin') {
      return res.status(400).json({ message: 'Admins cannot demote their own active session' });
    }

    const updated = await User.updateById(req.params.id, { role });

    appEmitter.emitDomainEvent('user:roleUpdated', {
      actorId: req.user.id,
      actorUsername: req.user.username,
      actorRole: req.user.role,
      summary: `${req.user.username} changed ${updated.username}'s role to ${role}`,
      metadata: { targetUserId: String(updated._id), newRole: role },
    });

    return res.status(200).json({
      message: 'User role updated',
      user: sanitizeUser(updated),
    });
  } catch (err) {
    return next(err);
  }
}

async function getEvents(req, res, next) {
  try {
    const isPrivileged = ['admin', 'moderator'].includes(req.user.role);
    const allLogs = await AuditLog.find({}, { sort: { createdAt: -1 }, limit: 120 });

    const logs = isPrivileged
      ? allLogs
      : allLogs.filter(
          (log) =>
            String(log.actorId) === String(req.user.id) ||
            log.event === 'chat:roomJoined'
        );

    return res.status(200).json({ events: logs.slice(0, 60) });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getStats,
  getAllUsers,
  getAllNotes,
  updateUserRole,
  getEvents,
};
