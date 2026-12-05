const mongoose = require('mongoose');
const { createModel } = require('./createModel');

const User = createModel('User', {
  username: {
    type: String,
    required: true,
    trim: true,
    minlength: 2,
    maxlength: 40,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  password: {
    type: String,
    required: true,
  },
  role: {
    type: String,
    enum: ['user', 'moderator', 'admin'],
    default: 'user',
  },
});

/**
 * Strips sensitive fields such as the bcrypt password hash before returning user data.
 */
function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: String(user._id),
    username: user.username,
    email: user.email,
    role: user.role || 'user',
    createdAt: user.createdAt,
  };
}

module.exports = {
  User,
  sanitizeUser,
  ObjectId: mongoose.Types.ObjectId,
};
