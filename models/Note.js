const mongoose = require('mongoose');
const { createModel } = require('./createModel');

const Note = createModel('Note', {
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 160,
  },
  content: {
    type: String,
    required: true,
    trim: true,
    maxlength: 10000,
  },
  owner: {
    type: mongoose.Schema.Types.Mixed,
    required: true,
    index: true,
  },
  ownerUsername: {
    type: String,
    default: '',
  },
  tags: {
    type: [String],
    default: [],
  },
  pinned: {
    type: Boolean,
    default: false,
  },
  color: {
    type: String,
    default: 'indigo',
  },
});

module.exports = { Note };
