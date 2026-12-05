const { createModel } = require('./createModel');

const Message = createModel('Message', {
  room: {
    type: String,
    required: true,
    trim: true,
    index: true,
  },
  senderId: {
    type: String,
    required: true,
  },
  senderUsername: {
    type: String,
    required: true,
  },
  senderRole: {
    type: String,
    default: 'user',
  },
  text: {
    type: String,
    required: true,
    trim: true,
    maxlength: 2000,
  },
});

module.exports = { Message };
