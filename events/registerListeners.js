const { appEmitter } = require('./appEmitter');
const { AuditLog } = require('../models/AuditLog');

let listenersRegistered = false;

/**
 * Registers core EventEmitter listeners for console telemetry,
 * persistent audit logging, and real-time Socket.IO broadcasts.
 */
function registerEventListeners(io) {
  if (listenersRegistered) return;
  listenersRegistered = true;

  appEmitter.on('*', async (envelope) => {
    const actor = envelope.actorUsername || 'system';
    const summary = envelope.summary || envelope.event;

    if (process.env.NODE_ENV !== 'test') {
      console.log(`[event] ${envelope.event} | actor=${actor} | ${summary}`);
    }

    try {
      const saved = await AuditLog.create({
        event: envelope.event,
        actorId: envelope.actorId || 'system',
        actorUsername: actor,
        actorRole: envelope.actorRole || 'system',
        summary,
        metadata: envelope.metadata || {},
      });

      if (io) {
        io.emit('platform:event', saved);
      }
    } catch (err) {
      console.error('[event] Failed to persist audit log:', err.message);
    }
  });
}

function resetListenersForTest() {
  appEmitter.removeAllListeners();
  listenersRegistered = false;
}

module.exports = {
  registerEventListeners,
  resetListenersForTest,
};
