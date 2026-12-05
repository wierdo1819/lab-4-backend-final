const { Message } = require('../models/Message');
const { getRoomList } = require('../sockets/presence');

async function getRoomHistory(req, res, next) {
  try {
    const room = (req.params.room || 'general').trim().toLowerCase();
    const messages = await Message.find(
      { room },
      { sort: { createdAt: -1 }, limit: 60 }
    );
    messages.reverse();

    return res.status(200).json({
      room,
      messages,
      rooms: getRoomList(),
    });
  } catch (err) {
    return next(err);
  }
}

async function listRooms(req, res) {
  return res.status(200).json({ rooms: getRoomList() });
}

module.exports = {
  getRoomHistory,
  listRooms,
};
