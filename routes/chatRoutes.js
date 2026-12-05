const express = require('express');
const { getRoomHistory, listRooms } = require('../controllers/chatController');
const { authenticateToken } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(authenticateToken);

router.get('/rooms', listRooms);
router.get('/rooms/:room/messages', getRoomHistory);

module.exports = router;
