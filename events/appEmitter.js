const EventEmitter = require('events');

/**
 * Central application EventEmitter for decoupled audit logging,
 * security telemetry, and real-time Socket.IO event broadcasting.
 */
class AppEventEmitter extends EventEmitter {
  emitDomainEvent(eventName, payload = {}) {
    const envelope = {
      event: eventName,
      timestamp: new Date().toISOString(),
      ...payload,
    };
    this.emit(eventName, envelope);
    this.emit('*', envelope);
    return envelope;
  }
}

const appEmitter = new AppEventEmitter();
appEmitter.setMaxListeners(30);

module.exports = { appEmitter };
