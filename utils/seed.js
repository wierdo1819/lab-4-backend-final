const bcrypt = require('bcrypt');
const { User } = require('../models/User');
const { Note } = require('../models/Note');
const { Message } = require('../models/Message');

async function seedDemoData() {
  const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS) || 10;

  let admin = await User.findOne({ email: 'admin@secureconnect.dev' });
  if (!admin) {
    const adminPassword = await bcrypt.hash('Admin@123', saltRounds);
    admin = await User.create({
      username: 'SysAdmin',
      email: 'admin@secureconnect.dev',
      password: adminPassword,
      role: 'admin',
    });

    await Note.create({
      title: 'Zero-Trust JWT Policy',
      content:
        'All protected endpoints verify stateless JWT signatures via Authorization Bearer headers or HTTP-only cookies. Role-based guards enforce least-privilege access.',
      owner: String(admin._id),
      ownerUsername: admin.username,
      tags: ['security', 'jwt', 'rbac'],
      pinned: true,
      color: 'indigo',
    });
  }

  let mod = await User.findOne({ email: 'mod@secureconnect.dev' });
  if (!mod) {
    const modPassword = await bcrypt.hash('Mod@123', saltRounds);
    mod = await User.create({
      username: 'Aditi',
      email: 'mod@secureconnect.dev',
      password: modPassword,
      role: 'moderator',
    });
  }

  const existingGeneral = await Message.find({ room: 'general' }, { limit: 1 });
  if (existingGeneral.length === 0) {
    await Message.create({
      room: 'general',
      senderId: String(mod._id),
      senderUsername: mod.username,
      senderRole: mod.role,
      text: 'Welcome to SecureConnect! Real-time Socket.IO channels and EventEmitter telemetry are online.',
    });
  }
}

module.exports = { seedDemoData };
