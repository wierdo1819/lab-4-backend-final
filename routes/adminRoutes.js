const express = require('express');
const {
  getStats,
  getAllUsers,
  getAllNotes,
  updateUserRole,
  getEvents,
} = require('../controllers/adminController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(authenticateToken);

router.get('/events', getEvents);
router.get('/stats', authorizeRoles('admin', 'moderator'), getStats);
router.get('/users', authorizeRoles('admin', 'moderator'), getAllUsers);
router.get('/notes', authorizeRoles('admin', 'moderator'), getAllNotes);
router.patch('/users/:id/role', authorizeRoles('admin'), updateUserRole);

module.exports = router;
