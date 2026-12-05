const { createModel } = require('./createModel');

const AuditLog = createModel('AuditLog', {
  event: {
    type: String,
    required: true,
    index: true,
  },
  actorId: {
    type: String,
    default: 'system',
  },
  actorUsername: {
    type: String,
    default: 'system',
  },
  actorRole: {
    type: String,
    default: 'system',
  },
  summary: {
    type: String,
    required: true,
  },
  metadata: {
    type: Object,
    default: {},
  },
});

module.exports = { AuditLog };
